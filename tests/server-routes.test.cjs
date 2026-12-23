'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test, before, after } = require('node:test');
const { once } = require('node:events');

let dir, server, origin, db, ya, call;

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ymm-server-routes-'));
  process.env.YMM_DATA_DIR = dir;
  process.env.YMM_ADMIN_LOGIN = 'Owner';
  process.env.YMM_DEBUG = '0';

  const client = require('../src/yandex/client');
  client.api = async (_, endpoint) => {
    if (endpoint === '/users/1/dislikes/tracks') return { library: { tracks: [] } };
    throw Error('Unexpected upstream call: ' + endpoint);
  };
  ya = require('../src/yandex');
  ({ db } = require('../src/store'));
  db.sessions.owner = { uid: '1', login: 'owner', token: 'fixture' };
  db.sessions.listener = { uid: '2', login: 'listener', token: 'fixture' };
  ({ server } = require('../src/router'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  call = (url, method = 'GET', body, session = 'owner') => fetch(origin + url, {
    method, headers: { Cookie: 'ymm_sid=' + session, 'Content-Type': 'application/json' }, body,
  });
});

after(async () => {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  if (dir) await fs.rm(dir, { recursive: true, force: true });
});

test('server dislikes shelf uses its real catalog adapter', async () => {
  const res = await call('/api/library/dislikes?limit=30&offset=0');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok:true, items:[], total:0, nextOffset:0, hasMore:false });
});

test('bad lyrics request does not erase the previous edit', async () => {
  const route = '/api/lyrics/custom?id=42';
  assert.equal((await call(route, 'PUT', JSON.stringify({ text:'original' }))).status, 200);
  for (const body of ['{', '{}', 'null', '{"text":4}']) {
    assert.equal((await call(route, 'PUT', body)).status, 400);
  }
  assert.equal((await call(route, 'PUT', JSON.stringify({ text:'x'.repeat(530000) }))).status, 413);
  assert.equal((await (await call(route)).json()).text, 'original');
  assert.equal((await call(route, 'DELETE')).status, 200);
  assert.equal((await (await call(route)).json()).text, null);
});

test('configured owner governs all shared-library writes; owners can still restore backups', async () => {
  const cfg = require('../src/config');
  const admin = require('../src/admin');
  const owner = db.sessions.owner, listener = db.sessions.listener;
  admin.ensureOwner(listener);
  assert.equal(db.meta.ownerUid, undefined);
  assert.equal(admin.isAdmin(owner), true);
  assert.equal(admin.isAdmin(listener), false);
  // An old automatic owner must not override an explicit administrative login.
  db.meta.ownerUid = listener.uid;
  assert.equal(admin.isAdmin(listener), false);
  assert.equal((await call('/api/import', 'POST', undefined, 'listener')).status, 403);
  const { zipWrite } = require('../src/zip');
  assert.equal((await call('/api/import', 'POST', zipWrite([
    { name:'manifest.json', data:JSON.stringify({ type:'ymm-backup' }) },
  ]))).status, 200);
  delete db.meta.ownerUid;
  const previous = cfg.ADMIN_LOGIN;
  try {
    cfg.ADMIN_LOGIN = '';
    admin.ensureOwner(owner);
    admin.ensureOwner(listener);
    assert.equal(admin.isAdmin(owner), true);
    assert.equal(admin.isAdmin(listener), false);
  } finally { cfg.ADMIN_LOGIN = previous; }
});

test('failing like migration retains local evidence for the next sync', async () => {
  db.likes['42'] = { addedAt:5, snapshot:{ title:'test' } };
  ya.likeTracks = async () => false;
  ya.likedTrackIds = async () => [];
  assert.deepEqual((await (await call('/api/likes')).json()).ids, ['42']);
  assert.ok(db.likes['42']);
  assert.equal((await call('/api/like/42', 'POST', '{}')).status, 502);
  assert.ok(db.likes['42']);
  ya.likeTracks = async () => true;
  assert.equal((await call('/api/like/42', 'POST', '{}')).status, 200);
  assert.equal(db.likes['42'], undefined);
});

test('pagination can pass the ten-thousandth item without repeating a page', async () => {
  ya.userPlaylists = async () => Array.from({ length:10020 }, (_, id) => ({ id }));
  const page = await (await call('/api/playlists?offset=10010&limit=10')).json();
  assert.equal(page.items[0].id, 10010);
  assert.equal(page.nextOffset, 10020);
  assert.equal(page.hasMore, false);
});

test('unrelated cookie encoding does not break an otherwise valid page request', async () => {
  const res = await fetch(origin + '/api/me', { headers:{ Cookie:'layout=100%; ymm_sid=owner' } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).me.login, 'owner');
});
