const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/app.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'public/css/app.css'), 'utf8');

test('mobile player supports a swipe-down dismiss gesture with a reduced-motion fallback', () => {
  assert.match(app, /fullSwipeState/);
  assert.match(app, /dy>105/);
  assert.match(app, /function closeFull\(\)[\s\S]*mobile-dismissing/);
  assert.match(css, /#full\.mobile-dismissing/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});

test('For You and Trends share one bottom navigation item and have independent tab URLs', () => {
  const mobileNav = html.slice(html.indexOf('<nav id="nav">'), html.indexOf('</nav>', html.indexOf('<nav id="nav">')));
  assert.equal((mobileNav.match(/data-v="foryou"/g) || []).length, 1);
  assert.match(mobileNav, /Для вас и Тренды/);
  assert.doesNotMatch(mobileNav, /data-v="trends"/);

  const nativeChrome = fs.readFileSync(path.join(root, 'ios/Sources/NativeChrome.swift'), 'utf8');
  assert.match(nativeChrome, /\("foryou", "[^"]+", "Для вас и Тренды"\)/);
  assert.doesNotMatch(nativeChrome, /\("trends",/);

  const vm = require('node:vm');
  const location = { hash: '#trends' };
  const views = [];
  const ctx = vm.createContext({
    window:{},
    location,
    history: {
      pushState(_, __, hash) { location.hash = hash; },
      replaceState(_, __, hash) { location.hash = hash; },
    },
    setMobilePageTop() {},
    setArtistShell() {},
    showForYou() { views.push(ctx.feedTab); },
  });
  vm.runInContext(
    app.slice(app.indexOf('function route('), app.indexOf('function router(')) +
    app.slice(app.indexOf('function feedRoute('), app.indexOf('function refreshRecommendations(')),
    ctx,
  );

  ctx.route('trends');
  assert.equal(location.hash, '#foryou/trends');
  assert.equal(views.at(-1), 'trends');
  ctx.feedSetTab('personal');
  assert.equal(location.hash, '#foryou');
  assert.equal(views.at(-1), 'personal');
  ctx.feedSetTab('trends');
  assert.equal(location.hash, '#foryou/trends');
  assert.equal(views.at(-1), 'trends');
  assert.equal(views.length, 3);
});

test('artist links keep a text-sized hit target on mobile', () => {
  assert.match(css, /#bar \.bar-artist-link\{display:inline;width:auto/);
  assert.match(css, /\.tr \.ar a\{display:inline;width:auto/);
});


test('mobile artist popular tracks show up to four pages, three tracks per page, with global queue indices', () => {
  const vm = require('node:vm');
  const ctx = vm.createContext({artistMobTrack: (track,index) => '<i data-index="'+index+'">'+track.id+'</i>'});
  vm.runInContext(app.slice(app.indexOf('const ARTIST_MOB_TRACK_ROWS='), app.indexOf('function artistMobDate(')), ctx);
  for (const n of [0,1,3,4,10,12,17]) {
    const tracks = Array.from({length:n}, (_,i) => ({id:i}));
    const output = ctx.artistMobTrackPages(tracks);
    const pages = output.match(/<div class="artist-mob-track-page">.*?<\/div>/g) || [];
    const count = Math.min(n,12);
    assert.equal(pages.length, Math.ceil(count/3));
    assert.deepEqual(Array.from(output.matchAll(/data-index="(\d+)"/g), m => Number(m[1])), Array.from({length:count}, (_,i)=>i));
    for (const page of pages) assert.ok((page.match(/data-index=/g)||[]).length<=3);
  }
  assert.match(app, /groups\.popular\.slice\(0,ARTIST_MOB_TRACK_ROWS\*ARTIST_MOB_TRACK_PAGES\)/);
  assert.match(app, /artistMobTrackPages\(_artistMobTracks\)/);
  assert.match(app, /carouselSelector\+[^\n]*#artistMobTracks/);
  assert.match(css, /#artistMobTracks\{[^}]*scroll-snap-type:x mandatory/);
  assert.match(css, /\.artist-mob-track-copy \.track-title-copy\{[^}]*font:inherit/);
  assert.match(css, /\.artist-mob-release h2,\.artist-mobile-body h2\{font-family:var\(--font-headline\)/);
});

test('artist photo opens on a tap or keyboard activation, without opening after a swipe', () => {
  const handlers = {};
  const sc = {
    dataset: {}, scrollLeft: 0, clientWidth: 100,
    setPointerCapture() {}, hasPointerCapture() { return false; },
    addEventListener(type, handler) { handlers[type] = handler; },
  };
  const photos = [], pages = [];
  const ctx = require('node:vm').createContext({
    artistPhotoOpen: index => photos.push(index),
    artistGalleryGo: index => pages.push(index),
  });
  const start = app.indexOf('function artistBindSwipe(');
  require('node:vm').runInContext(app.slice(start, app.indexOf('function artistMobInitGallery(', start)), ctx);
  ctx.artistBindSwipe(sc, {}, false);

  const pointer = (type, x, y) => handlers[type]({
    type, pointerId: 1, button: 0, clientX: x, clientY: y,
  });
  const click = detail => handlers.click({
    detail, target: { closest: () => ({ dataset: { photo: '0' } }) },
  });
  pointer('pointerdown', 70, 50);
  pointer('pointermove', 68, 80);
  pointer('pointerup', 70, 50);
  click(1);
  pointer('pointerdown', 70, 50);
  pointer('pointerup', 69, 90);
  click(1);
  pointer('pointerdown', 70, 50);
  pointer('pointercancel', 70, 50);
  click(1);
  pointer('pointerdown', 70, 50);
  pointer('pointermove', 20, 52);
  pointer('pointerup', 20, 52);
  click(1);
  assert.deepEqual(photos, []);
  assert.deepEqual(pages, [1]);

  sc.scrollLeft = 0;
  pointer('pointerdown', 70, 50);
  pointer('pointerup', 71, 52);
  click(1);
  click(0);
  assert.deepEqual(photos, [0, 0]);
});
