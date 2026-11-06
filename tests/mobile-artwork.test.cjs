const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/yandex/catalog.js'), 'utf8');
const normalize = require('../src/yandex/normalize');
let requests = [];
const context = { module: { exports: {} }, require(name) {
  if (name === './normalize') return normalize;
  if (name === './client') return { api: async (token, endpoint) => {
    requests.push(endpoint);
    if (endpoint === '/landing3') return { blocks: [] };
    const [uid, kind] = endpoint.match(/users\/(\d+)\/playlists\/(\d+)/).slice(1);
    return { uid, kind, title: 'Playlist', likesCount: 10, cover: { uri: 'avatars.yandex.net/current/' + kind + '/%%' } };
  } };
  return require(name);
}, Date, Map, Promise, URLSearchParams, process: { env: {} } };
vm.createContext(context);
vm.runInContext(source, context);
(async () => {
  const first = await context.module.exports.searchLanding('fixture');
  assert.equal(first[0].items[0].title, 'Осенняя');
  assert.equal(first[1].items[0].cover, 'https://avatars.yandex.net/current/2106/400x400');
  assert.equal(first[2].items[0].cover, 'https://avatars.yandex.net/current/2616/400x400');
  const count = requests.length;
  await context.module.exports.searchLanding('fixture');
  assert.equal(requests.length, count + 1, 'editorial artwork metadata is cached');
  assert.equal(normalize.cover({ uri: 'avatars.yandex.net/test/%%' }), 'https://avatars.yandex.net/test/400x400');
  assert.equal(normalize.cover({}), null);
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  const icons = { P: { explicit: { v: '0 0 16 16', p: '<path id="letter"/>' }, explicitWarning: { v: '0 0 18 18', p: '<path id="warning"/>' } }, getSetting: () => 1 };
  vm.createContext(icons);
  vm.runInContext(app.slice(app.indexOf('function svg('), app.indexOf('Object.assign(P,')), icons);
  assert.match(icons.svg('explicit'), /warning/);
  icons.getSetting = () => 0;
  assert.match(icons.svg('explicit'), /letter/);
  console.log('Mobile artwork: fresh playlist metadata/cache/object cover/Explicit SVG switching PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });
