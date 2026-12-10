const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { test } = require('node:test');

test('an upload joins only its album and keeps both credited artists', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ymm-album-upload-'));
  process.env.YMM_DATA_DIR = directory;
  try {
    const yandex = require('../src/yandex');
    const { db } = require('../src/store');
    const library = require('../src/routes/library');
    const catalog = require('../src/routes/catalog');
    db.meta.ownerUid = 'owner';
    const album = {
      id: '44', title: 'Release', cover: 'https://fixture/cover.jpg',
      artists: ['Artist'], artistList: [{ id: '51', name: 'Artist' }]
    };
    yandex.albumWithTracks = async (_, id) => ['44', '45'].includes(id)
      ? { album: { ...album, id }, tracks: [{ id: '10' }] }
      : null;
    yandex.search = async (_, name, type) => {
      assert.equal(name, 'Guest');
      assert.equal(type, 'artist');
      return [{ id: '99', name: 'Wrong match' }, { id: '52', name: 'Guest' }];
    };
    yandex.artistTracks = async () => [];
    const call = async (handler, route, method = 'GET', uid = 'owner') => {
      const u = new URL(route, 'https://fixture/');
      const req = Readable.from(method === 'POST' ? [Buffer.from('test audio')] : []);
      req.method = method;
      let status, data;
      const res = { writeHead: code => { status = code; }, end: body => { data = JSON.parse(body); } };
      assert.equal(await handler({ req, res, u, p: u.pathname, s: { uid, token: 'fixture' } }), true);
      return { status, data };
    };
    const upload = '/api/upload?title=Duet&artist=Artist%2C%20Guest&albumId=';
    assert.equal((await call(library, upload + '44', 'POST', 'listener')).status, 403);
    assert.equal((await call(library, upload + 'missing', 'POST')).status, 400);
    assert.equal((await call(library, upload + '99', 'POST')).status, 404);
    assert.deepEqual(await fs.readdir(path.join(directory, 'audio')), []);
    const added = await call(library, upload + '44', 'POST');
    assert.equal(added.status, 200);
    const id = added.data.id;
    const track = (await call(catalog, '/api/album?id=44')).data.items[1];
    assert.equal(track.id, id);
    assert.equal(track.albumId, '44');
    assert.equal(track.album, 'Release');
    assert.equal(track.cover, album.cover);
    assert.deepEqual(track.artistList.map(artist => artist.id), ['51', '52']);
    assert.equal((await call(catalog, '/api/album?id=45')).data.items.length, 1);
    assert.equal((await call(catalog, '/api/artist/tracks?id=52')).data.items[0].id, id);
    assert.equal((await call(library, '/api/uploaded')).data.items[0].albumId, '44');
    assert.equal(JSON.parse(await fs.readFile(path.join(directory, 'uploads.json'), 'utf8'))[id].albumId, '44');
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
