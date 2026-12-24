'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launchChromium } = require('./helpers/browser.cjs');

const root = path.join(__dirname, '../public');
const origin = 'http://127.0.0.1:18770';
const seed = { id: '601', title: 'Seed', artistId: '51', artist: 'Style seed', artistList: [{ id: '51', name: 'Style seed' }] };
const album = { id: '44', title: 'Fixture album', artist: 'Fixture artist', artistId: '52' };
const similar = Array.from({ length: 14 }, (_, i) => ({
  id: String(701 + i), title: 'Fixture track ' + (i + 1), albumId: album.id, artist: album.artist,
  artistId: album.artistId, artistList: [{ id: album.artistId, name: album.artist }], durationMs: 120000,
}));
const wanted = similar[1];
const albumItems = [...Array.from({ length: 40 }, (_, i) => ({ id: String(800 + i), title: 'Album track ' + i })), ...similar];

async function check(browser, mode) {
  const touch = mode === 'touch';
  const page = await browser.newPage({ viewport: { width: touch ? 390 : 1280, height: 844 },
    isMobile: touch, hasTouch: touch, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const errors = [], streams = [], lookups = [];
  // Recommendations may omit albumId; exercise that existing lookup path on touch.
  const cards = touch ? similar.map(t => t.id === wanted.id ? { ...t, albumId: null } : t) : similar;
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.route('**/*', async route => {
      const url = new URL(route.request().url()), p = url.pathname;
      if (p === '/api/stream' || route.request().resourceType() === 'media') {
        streams.push(p); return route.abort();
      }
      if (url.origin !== origin) return route.abort();
      if (p.startsWith('/api/')) {
        if (p === '/api/track') {
          const id = url.searchParams.get('id'); lookups.push(id);
          return route.fulfill({ json: { ok: true, track: similar.find(t => t.id === id) || null } });
        }
        const responses = {
          '/api/me': { me: { uid: '42', name: 'Fixture' }, stats: {} },
          '/api/wave': { items: url.searchParams.get('station') === 'artist:51' ? cards : [seed] },
          '/api/album': { album, items: albumItems },
        };
        return route.fulfill({ json: { ok: true, ...(responses[p] || { items: [], blocks: [], ids: [] }) } });
      }
      const file = path.join(root, p === '/' ? 'app.html' : p);
      return route.fulfill(fs.existsSync(file) && fs.statSync(file).isFile() ? { path: file } : { status: 404 });
    });
    if (mode === 'tauri') {
      const bridge = fs.readFileSync(path.join(__dirname, '../src-tauri/desktop-bridge.js'), 'utf8');
      await page.addInitScript({ content: 'window.__TAURI__={core:{Channel:class {},invoke:async()=>({})}};\n' + bridge });
    }
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await page.locator('.home-quicks').first().waitFor();
    if (mode === 'tauri') assert.equal(await page.evaluate(() => window.ymmDesktop?.isTauri), true);
    const press = locator => touch ? locator.tap() : locator.click();
    await press(page.locator((touch ? '#nav' : '#side') + ' [data-v="foryou"]'));
    const card = page.locator('#feedStyleRow .feed-style-track[data-track-id="' + wanted.id + '"]');
    const art = card.locator('img').first();
    await art.waitFor();
    // Exercise the real recommendation fetch, selection and queue; replace only transport.
    await page.evaluate(() => {
      queue = [{ id: '500', title: 'Previous selection' }]; queueNatural = queue.slice(); qi = 0;
      window.transport = []; shuffle = false;
      playAt = index => { qi = index; window.transport.push(cur_track().id); };
      togglePlay = () => window.transport.push('toggle');
    });
    const state = () => page.evaluate(() => ({ selected: cur_track()?.id, queue: queue.map(t => t.id), transport: window.transport.slice() }));
    const previous = await state();
    await press(art);
    assert.deepEqual(await state(), previous, 'clicking artwork must not play, pause or replace the queue');
    const target = page.locator('.album-tracklist .album-track-target[data-id="' + wanted.id + '"]');
    async function checkAlbum() {
      await target.waitFor();
      assert.equal(new URL(page.url()).hash, '#album/' + album.id);
      assert.equal(await page.locator('.album-title').innerText(), album.title);
      await page.waitForFunction(id => {
        const row = document.querySelector('.album-track-target'), view = document.querySelector('#content');
        if (row?.dataset.id !== id) return false;
        const r = row.getBoundingClientRect(), v = view.getBoundingClientRect();
        return r.top >= v.top && r.bottom <= v.bottom;
      }, wanted.id);
    }
    await checkAlbum();
    assert.deepEqual(await state(), previous);
    await page.goBack();
    await art.waitFor();
    const play = card.getByRole('button', { name: 'Слушать: ' + wanted.title, exact: true });
    const [imageBox, playBox] = await Promise.all([art.boundingBox(), play.boundingBox()]);
    assert(playBox.y >= imageBox.y + imageBox.height - 1, 'Play must not cover the artwork');
    if (touch) {
      assert(playBox.width >= 44 && playBox.height >= 44, 'touch Play must keep a usable target');
      await play.tap();
    } else await play.press('Space');
    assert.deepEqual(await state(), { selected: wanted.id, queue: similar.map(t => t.id), transport: [wanted.id] });
    assert.equal(new URL(page.url()).hash, '#foryou');
    assert.equal(await target.count(), 0, 'Play must not navigate');
    const open = card.getByRole('button', { name: 'Открыть трек: ' + wanted.title, exact: true });
    if (touch) await open.tap(); else await open.press('Enter');
    await checkAlbum();
    assert.deepEqual((await state()).transport, [wanted.id], 'opening the current track must not toggle it');
    await page.goBack();
    await press(card.locator('.card-name'));
    await checkAlbum();
    assert.deepEqual((await state()).transport, [wanted.id]);
    if (touch) assert(lookups.includes(wanted.id), 'the missing album was looked up by the selected track id');
    assert.deepEqual(streams, []); assert.deepEqual(errors, []);
    console.log(mode + ': requested album and track open without playback; direct Play, title and Back stay independent');
  } finally { await page.close(); }
}

(async () => {
  const browser = await launchChromium();
  try { for (const mode of ['desktop', 'tauri', 'touch']) await check(browser, mode); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
