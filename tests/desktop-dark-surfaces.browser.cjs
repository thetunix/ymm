'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.YMM_PLAYWRIGHT || 'playwright');
const root = path.join(__dirname, '../public');
const tracks = Array.from({length: 24}, (_, index) => ({
  id: String(index + 1), title: 'Трек ' + (index + 1), artist: 'Исполнитель',
  durationMs: 120000, cover: '/img/heart.png'
}));
const playlist = {id: '12:4', uid: '12', kind: '4', title: 'Плейлист', cover: '/img/heart.png', trackCount: tracks.length};

async function fixture(browser, width, material) {
  const page = await browser.newPage({viewport: {width, height: 768}, reducedMotion: 'reduce'});
  await page.addInitScript(m => localStorage.setItem('ymm.setting.desktopMaterial', String(m)), material);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'ymm.test') return route.abort();
    if (url.pathname === '/api/vibe-shader') return route.fulfill({path: path.join(root, 'js/vibe-shader.json')});
    if (url.pathname === '/api/img') return route.fulfill({path: path.join(root, 'img/heart.png')});
    if (url.pathname.startsWith('/api/')) {
      const data = {
        '/api/me': {me: {uid: '12', name: 'Пользователь'}, stats: {}},
        '/api/library': {items: tracks, total: tracks.length, hasMore: false},
        '/api/playlists': {items: [playlist], hasMore: false},
        '/api/playlist': {items: tracks, total: tracks.length, hasMore: false},
        '/api/album': {album: {id: '88', title: 'Альбом', cover: '/img/heart.png'}, items: tracks}
      };
      return route.fulfill({json: {ok: true, ...(data[url.pathname] || {items: [], ids: [], blocks: []})}});
    }
    const filename = path.join(root, url.pathname === '/' ? 'app.html' : url.pathname);
    return route.fulfill(fs.existsSync(filename) ? {path: filename} : {status: 404});
  });
  await page.goto('https://ymm.test/');
  await page.waitForSelector('.home-quicks');
  return page;
}

async function layout(page, heroSelector) {
  return page.evaluate(selector => {
    const main = document.querySelector('#main'), scroller = document.querySelector('#content');
    const top = document.querySelector('#top'), hero = document.querySelector(selector);
    const rect = el => ({left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right,
      top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom});
    return {main: rect(main), scroll: rect(scroller), top: rect(top), hero: rect(hero),
      viewportRight: scroller.getBoundingClientRect().left + scroller.clientWidth,
      topPosition: getComputedStyle(top).position, topBackground: getComputedStyle(top).backgroundImage,
      topEvents: getComputedStyle(top).pointerEvents, background: getComputedStyle(scroller).backgroundImage,
      scrolling: scroller.scrollHeight > scroller.clientHeight, horizontalOverflow: scroller.scrollWidth - scroller.clientWidth};
  }, heroSelector);
}

// Read pixels either side of the native scrollbar track. Geometry alone
// cannot detect a visible seam between a hero and the gutter behind it.
async function checkGutter(page, y) {
  const box = await page.locator('#content').evaluate(el => {
    const rect = el.getBoundingClientRect();
    return {start: Math.round(rect.left + el.clientWidth), end: Math.floor(rect.right), y: Math.round(rect.top)};
  });
  if (box.end - box.start < 3) return; // Overlay scrollbars have no permanent gutter.
  const bytes = await page.screenshot({clip: {x: box.start - 2, y: box.y + y, width: box.end - box.start, height: 1}});
  const difference = await page.evaluate(async data => {
    const img = new Image(); img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = 1;
    const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, img.width, 1).data, end = pixels.length - 4;
    return Math.max(...[0, 1, 2].map(i => Math.abs(pixels[i] - pixels[end + i])));
  }, bytes.toString('base64'));
  assert(difference <= 3, 'classic scrollbar track must blend into the artwork, delta=' + difference);
}

async function checkDesktop(browser, width) {
  const page = await fixture(browser, width, 0);
  try {
    const wave = await layout(page, '.home-stage');
    assert(Math.abs(wave.hero.right - wave.viewportRight) <= 1, 'no dead padding next to the native scrollbar');
    assert(Math.abs(wave.hero.left - wave.scroll.left) <= 1 && wave.horizontalOverflow <= 1);
    await checkGutter(page, 105);
    await page.locator('#side .side-liked').click();
    await page.waitForSelector('.liked-cover');
    const liked = await layout(page, '.liked-hero');
    assert(Math.abs(liked.hero.top - liked.top.top) <= 1 && liked.top.bottom < liked.hero.bottom, 'navigation overlays, rather than precedes, hero');
    assert.equal(liked.topBackground, 'none');
    assert(liked.background.includes('linear-gradient'), 'scroll surface itself paints the gradient');
    assert(Math.abs(liked.viewportRight - liked.hero.right) <= 1 && liked.horizontalOverflow <= 1);
    assert(await page.locator('.liked-cover').evaluate(el => el.getBoundingClientRect().top >= document.getElementById('top').getBoundingClientRect().bottom));
    assert(liked.scrolling);
    await checkGutter(page, 105);
    await page.locator('#content').evaluate(el => {el.scrollTop = 500;});
    await page.waitForSelector('#content.detail-scrolled');
    assert((await layout(page, '.liked-hero')).topBackground.includes('linear-gradient'), 'navigation stays readable above scrolled rows');
    await page.locator('#content').evaluate(el => {el.scrollTop = 0;});
    await page.waitForFunction(() => !document.getElementById('content').classList.contains('detail-scrolled'));
    for (const [go, hero] of [['album', '.album-hero'], ['playlist', '.lhead']]) {
      await page.evaluate(type => type === 'album' ? openAlbum('88') : openPlaylist('12:4'), go);
      await page.waitForSelector(hero);
      const detail = await layout(page, hero);
      assert(Math.abs(detail.hero.top - detail.top.top) <= 1 && Math.abs(detail.hero.right - detail.viewportRight) <= 1, go + ' is full bleed');
      assert(detail.horizontalOverflow <= 1);
    }
    await page.locator('#side [data-v="settings"]').click();
    assert.equal(await page.locator('#top').evaluate(el => getComputedStyle(el).position), 'relative', 'unrelated views retain normal toolbar');
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch({executablePath: process.env.YMM_CHROMIUM, ignoreDefaultArgs: ['--hide-scrollbars']});
  try {
    for (const width of [960, 1440]) await checkDesktop(browser, width);
    const glass = await fixture(browser, 1280, 1);
    await glass.locator('#side .side-liked').click();
    await glass.waitForSelector('.liked-cover');
    assert.equal((await layout(glass, '.liked-hero')).topPosition, 'absolute', 'acrylic hero extends beneath navigation');
    await glass.close();
    const mobile = await fixture(browser, 390, 0);
    await mobile.evaluate(() => go('liked'));
    await mobile.waitForSelector('.liked-toolbar');
    assert.equal(await mobile.locator('#top').evaluate(el => getComputedStyle(el).display), 'none');
    await mobile.close();
    await require('./desktop-acrylic-nav.browser.cjs').run(browser);
    console.log('Desktop dark surface layout passed, including album, playlist, scroll, acrylic and mobile controls.');
  } finally { await browser.close(); }
})().catch(err => {console.error(err); process.exitCode = 1;});
