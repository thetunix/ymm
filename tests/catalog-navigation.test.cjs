const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const app = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
const read = (start, end) => app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
const context = values => vm.createContext({ URL, ...values });

test('album and track links from editorial promotions open inside the app', () => {
  const opened = [];
  const window = {
    _searchLandingItems: {
      album: { entityType: 'promotion', url: 'https://music.yandex.ru/album/42?from=feed' },
      track: { entityType: 'promotion', url: '/album/42/track/66' },
      other: { entityType: 'promotion', url: 'https://music.yandex.ru/tag/rock' },
    },
    open(url) { opened.push(url); },
  };
  const ctx = context({
    window,
    openAlbum: id => opened.push(id),
    openAlbumTrack: (album, track) => opened.push(album + '/' + track),
  });
  vm.runInContext(read('function yandexAlbumLink(', 'function openChart('), ctx);
  for (const key of ['album', 'track', 'other']) ctx.openLandingItem(key);
  assert.deepEqual(opened, ['42', '42/66', 'https://music.yandex.ru/tag/rock']);
  assert.equal(ctx.yandexAlbumLink('https://music.yandex.ru.example/album/42'), null);
});

test('In Style requests an artist station, skips its credits, and ignores a late response from the previous chip', async () => {
  const play = {}, title = {};
  const card = { dataset: { trackId: '5', albumId: '44' },
    querySelector: selector => selector === '.feed-style-play' ? play : title };
  const row = { isConnected: true, querySelectorAll: () => [card] };
  const requests = [];
  const played = [], opened = [];
  const ctx = context({
    $: () => row,
    document: { querySelectorAll: () => [] },
    waveFetch(station, min, seed, fresh, accept) {
      return new Promise(resolve => requests.push({ station, accept, resolve }));
    },
    rowNavSync() {},
    paintIcons() {},
    esc: String,
    svg: String,
    cardImg: String,
    albumVersion: () => '',
    explicitMarkup: () => '',
    rowActivate: (list, index) => played.push(list[index].id),
    openAlbumTrack: (...args) => opened.push(args),
  });
  vm.runInContext(read('var trackCoverFallback=', 'function trackRow('), ctx);
  vm.runInContext(read('function feedStyleCard(', 'function feedBlockByType('), ctx);
  const first = ctx.feedStyle('1');
  const second = ctx.feedStyle('2');
  assert.equal(requests[0].station, 'artist:1');
  assert.equal(requests[1].station, 'artist:2');
  assert.equal(requests[1].accept({ artistId: '2' }), false);
  assert.equal(requests[1].accept({ artistId: '3', artistList: [{ id: '2' }] }), false);
  assert.equal(requests[1].accept({ artistId: '5' }), true);
  requests[1].resolve({ items: [{ id: '5', albumId: '44', title: 'Похожий трек', artistList: [{ id: '15', name: 'Исполнитель' }] }] });
  await second;
  requests[0].resolve({ items: [{ id: '9', title: 'Старый запрос' }] });
  await first;
  assert.match(row.innerHTML, /Похожий трек/);
  assert.match(row.innerHTML, /href="#artist\/15"/);
  title.onclick();
  assert.deepEqual(opened, [['44', '5', false]]);
  assert.deepEqual(played, []);
  play.onclick();
  assert.deepEqual(played, ['5']);
});

test('carousel finds its heading across chips and does not adopt a previous carousel heading', () => {
  const item = (selector, previousElementSibling) => ({
    previousElementSibling,
    matches: value => value.split(',').includes(selector),
  });
  const ctx = context({ carouselSelector: '.row,.search-card-grid,.album-related-row' });
  vm.runInContext(read('function rowNavHeading(', 'function rowNavScroll('), ctx);
  const heading = item('h2', null);
  const row = item('.row', item('.feed-style-chips', heading));
  assert.equal(ctx.rowNavHeading(row), heading);
  assert.equal(ctx.rowNavHeading(item('.row', row)), null);
});

test('the release tile has a separate album playback action', () => {
  const ctx = context({ esc: String, svg: String });
  vm.runInContext(read('var trackCoverFallback=', 'function trackRow('), ctx);
  vm.runInContext(read('function feedReleaseKind(', 'function feedUniq('), ctx);
  const html = ctx.feedReleaseCard({ id: 44, title: 'Новый релиз' });
  assert.match(html, /class="feed-release-open" onclick="openAlbum/);
  assert.match(html, /class="feed-release-play" onclick="playAlbum/);
});
