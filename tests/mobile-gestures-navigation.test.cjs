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

test('For You and Trends are reachable from the mobile navigation', () => {
  assert.match(html, /data-v="foryou"/);
  assert.match(html, /data-v="trends"/);
  assert.match(app, /else if\(v==='trends'\)[\s\S]*feedTab='trends'/);
  assert.match(app, /setActive\(feedTab==='trends'\?'trends':'foryou'\)/);
});

test('artist links keep a text-sized hit target on mobile', () => {
  assert.match(css, /#bar \.bar-artist-link\{display:inline;width:auto/);
  assert.match(css, /\.tr \.ar a\{display:inline;width:auto/);
});
