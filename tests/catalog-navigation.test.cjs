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
  const cover = {}, play = {}, title = {};
  const actions = { '.feed-style-open': cover, '.feed-style-play': play, '.card-name': title };
  const card = { dataset: { trackId: '5', albumId: '44' }, querySelector: selector => actions[selector] };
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
  cover.onclick();
  title.onclick();
  assert.deepEqual(opened, [['44', '5', false], ['44', '5', false]]);
  assert.deepEqual(played, []);
  play.onclick();
  assert.deepEqual(played, ['5']);
  assert.equal(opened.length, 2, 'Play must not also navigate');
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

test('music selections open actual tracks, skip empty playlists and ignore stale results',async()=>{
  const header={},tabs={children:[],appendChild(tab){this.children.push(tab);}};
  const results={lastElementChild:{},querySelector:()=>({})};
  const page={isConnected:true,querySelector:selector=>({
    '.selection-playlists':tabs,'.selection-results':results,'.chart-back':header
  })[selector]};
  const rendered=[];
  let finishSlow;
  const ctx=context({
    $:()=>({firstElementChild:page}),paintIcons(){},showSearch(){},esc:String,
    document:{createElement:()=>({setAttribute(){}})},
    rememberPlaylist:p=>({...p}),
    jget:async url=>{
      if(url.includes('type=playlist'))return {items:[1,2,3].map(n=>({id:'42:'+n,title:'List '+n}))};
      const id=new URL(url,'https://example.org').searchParams.get('id');
      if(id==='42:1')return {items:[]};
      if(id==='42:3')return new Promise(resolve=>{finishSlow=resolve;});
      return {items:[{id:'100'}]};
    },
    pagedTrackList(el,data,fetch,options){rendered.push([data.items[0].id,options.historyPlaylistId]);}
  });
  vm.runInContext(read('async function showMusicSelection(', 'function openChart('),ctx);
  await ctx.showMusicSelection({id:'autumn',title:'Осенняя'});
  assert.deepEqual(rendered,[['100','42:2']]);
  const slow=tabs.children[2].onclick();
  await tabs.children[1].onclick();
  finishSlow({items:[{id:'stale'}]});
  await slow;
  assert.deepEqual(rendered,[['100','42:2'],['100','42:2']]);
});
