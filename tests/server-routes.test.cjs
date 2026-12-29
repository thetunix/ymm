'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test, before, after } = require('node:test');
const { once } = require('node:events');

let dir, server, origin, db, ya, call, upstream;

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ymm-server-routes-'));
  process.env.YMM_DATA_DIR = dir;
  process.env.YMM_ADMIN_LOGIN = 'Owner';
  process.env.YMM_DEBUG = '0';

  const client = require('../src/yandex/client');
  client.api = (...args) => upstream(...args);
  upstream = async (_, endpoint) => {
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

test('playlist removal checks the selected occurrence against the displayed revision', async () => {
  let revision = 5, reads = 0;
  const changes = [], old = upstream;
  upstream = async (_, route, options) => {
    if (route === '/users/1/playlists/9') {
      reads++;
      return { revision, tracks:[null, { track:{id:42} }, { track:{id:42} }] };
    }
    assert.equal(route, '/users/1/playlists/9/change-relative');
    changes.push(options.form);
    return { ok:true };
  };
  try {
    const list = '/api/playlist?id=1:9&offset=0&limit=2';
    const page = await (await call(list)).json();
    assert.deepEqual(page.items.map(row => [row.id, row.playlistIndex, row.playlistRevision]), [
      ['42', 1, '5'], ['42', 2, '5'],
    ]);
    const url = '/api/playlist/remove?kind=9&index=2';
    assert.equal((await call(url, 'POST')).status, 409); // older client: no snapshot to verify
    assert.equal((await call(url + '&owner=2&track=42&revision=5', 'POST')).status, 403);
    revision++;
    assert.equal((await call(url + '&owner=1&track=42&revision=5', 'POST')).status, 409);
    assert.equal((await call(url + '&owner=1&track=76&revision=6', 'POST')).status, 409);
    assert.equal(changes.length, 0);
    const previousReads = reads;
    assert.equal((await (await call(list)).json()).items[0].playlistRevision, '6');
    assert.equal(reads, previousReads + 1);
    assert.equal((await call(url + '&owner=1&track=42&revision=6', 'POST')).status, 200);
    assert.deepEqual(JSON.parse(changes[0].diff), [{op:'delete', from:2, to:3}]);
    assert.equal(changes[0].revision, 6);
  } finally { upstream = old; }
});

test('playlist sheet offers removal only for an owned, ordinary, versioned playlist', async () => {
  const vm = require('node:vm');
  const js = await fs.readFile(require.resolve('../public/js/app.js'), 'utf8');
  const sheet = { insertAdjacentHTML() { added++; } };
  let added = 0, request;
  const ctx = { me:{uid:'1'}, openSheet(){}, $:()=>sheet, sit(){}, paintIcons(){}, closeSheet(){},
    window:{ymmTrackMenu:{addExtra(){added++;}}},
    toast(){}, URLSearchParams, location:{hash:'#elsewhere'}, encodeURIComponent,
    jaction:async url=>{ request=new URL(url, 'https://fixture'); return {ok:true}; } };
  vm.runInNewContext('let playlistRemovalContext = null;' +
    js.slice(js.indexOf('function playlistOwn('), js.indexOf('function openPlaylistActions(')) +
    js.slice(js.indexOf('function openPlaylistTrackSheet('), js.indexOf('async function act_pl_play(')), ctx);
  const track = {id:'42', playlistRevision:'8', playlistIndex:6};
  ctx.openPlaylistTrackSheet(track, '2:9', 5);
  ctx.openPlaylistTrackSheet(track, '1:3', 5);
  ctx.openPlaylistTrackSheet({id:'42'}, '1:9', 5);
  assert.equal(added, 0);
  ctx.openPlaylistTrackSheet(track, '1:9', 5);
  assert.equal(added, 1);
  await ctx.act_remove_playlist_track();
  assert.deepEqual(Object.fromEntries(request.searchParams), { owner:'1',kind:'9',index:'6',track:'42',revision:'8' });
});

test('invalid request bodies do not silently create likes or change a replacement', async () => {
  const key = 'u101';
  const route = '/api/like/' + key;
  for (const [body, status] of [['not JSON',400], ['[]',400], ['{"text":"'+'a'.repeat(1_000_100)+'"}',413]]) {
    assert.equal((await call(route, 'POST', body)).status, status);
    assert.equal(db.likes[key], undefined);
  }
  db.replacements['101']={enabled:false};
  assert.equal((await call('/api/replace/101', 'PATCH', '{}')).status, 400);
  assert.equal(db.replacements['101'].enabled, false);
  assert.equal((await call('/api/replace/101', 'PATCH', '{"enabled":true}')).status, 200);
  assert.equal(db.replacements['101'].enabled, true);
  assert.equal((await call('/api/login', 'POST', 'null')).status, 400);
});

test('bulk playlist insertion validates before mutation, preserves order, skips existing IDs and rereads revisions', async () => {
  const saved = upstream, hits = [], existing = [{id:'8'}];
  let revision = 16, conflict = false;
  upstream = async (_, path, o = {}) => {
    hits.push(path);
    if (path === '/users/1/playlists/9') return {uid:1, revision, trackCount:existing.length, tracks:existing};
    assert.equal(path, '/users/1/playlists/9/change-relative');
    assert.equal(o.method, 'POST');
    assert.equal(o.form.revision,revision);
    const diff = JSON.parse(o.form.diff); assert.equal(diff.length,1); assert.equal(diff[0].op,'insert'); assert.equal(diff[0].at,0);
    if (conflict) { revision++; throw Object.assign(Error('conflict'),{status:409}); }
    assert.deepEqual(diff[0].tracks,[{id:'7',albumId:'88'},{id:'4',albumId:''}]);
    existing.unshift(...diff[0].tracks);revision++;return {revision};
  };
  const path = '/api/playlist/add-tracks';
  const base = {owner:'1',kind:'9',tracks:[{id:'7',albumId:'88'},{id:'8'},{id:'7'},{id:'4',albumId:'a99'}]};
  const post = b => call(path,'POST',JSON.stringify(b));
  try {
    assert.equal((await call(path)).status,405);
    assert.equal((await call(path,'POST','{bad')).status,400);
    assert.equal((await call(path,'POST','x'.repeat(140000))).status,413);
    for(const [delta,status] of [[{owner:2},403],[{kind:'3'},403],[{tracks:[]},400],[{tracks:[{id:'u3'}]},400],[{tracks:Array(1001).fill({id:'42'})},400]]) {
      assert.equal((await post({...base,...delta})).status,status);
    }
    assert.equal(hits.length,0);
    conflict=true;assert.equal((await post(base)).status,409);assert.equal(hits.length,2);
    conflict=false;
    assert.deepEqual(await(await post(base)).json(),{ok:true,added:2,skipped:1}); assert.equal(hits.length,4);
    assert.deepEqual(await(await post(base)).json(),{ok:true,added:0,skipped:3}); assert.equal(hits.length,5);
  } finally { upstream=saved; }
});
