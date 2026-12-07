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
