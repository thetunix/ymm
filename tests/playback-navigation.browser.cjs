const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.YMM_PLAYWRIGHT || 'playwright');

const root = path.join(__dirname, '../public');
const dates = ['2025-12-10', '2025-12-09', '2025-12-08'];
const track = id => ({ id: String(id), title: 'Track ' + id, durationMs: 180000 });
const album = {
  id: '44', title: 'Fixture album', cover: '/img/missing.png',
  artist: 'First, Second', artistId: '51',
  artistList: [{ id: '51', name: 'First' }, { id: '52', name: 'Second' }]
};
const items = Array.from({ length: 42 }, (_, i) => track(i + 100));
const requests = [];
const artistRequests = [];

function api(url) {
  switch (url.pathname) {
    case '/api/me': return { me: { uid: 'fixture' }, stats: {} };
    case '/api/album': return { album, items };
    case '/api/track': return { track: { ...track(140), albumId: album.id } };
    case '/api/artist': return { info: {
      artist: { id: '51', name: 'First' }, albums: [album], similar: [], popularTracks: items.slice(0, 5)
    } };
    case '/api/artist/tracks': {
      const page = Number(url.searchParams.get('page'));
      artistRequests.push(page);
      const start = page * 20;
      return { items: items.slice(start, start + 20), nextOffset: start + 20, hasMore: page < 2 };
    }
    case '/api/history': {
      const date = url.searchParams.get('date') || dates[0];
      const offset = Number(url.searchParams.get('offset')) || 0;
      const limit = Number(url.searchParams.get('limit')) || 20;
      const count = date === dates[0] ? 21 : 1;
      requests.push([date, offset, limit]);
      return {
        date, dates: dates.map(d => ({ date: d, count: d === dates[0] ? 21 : 1 })),
        items: Array.from({ length: Math.min(count - offset, limit) }, (_, i) => ({
          ...track(offset + i), historyGroup: date + ':0'
        })),
        nextOffset: Math.min(count, offset + limit), hasMore: offset + limit < count
      };
    }
    default: return { items: [], blocks: [], ids: [] };
  }
}

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.YMM_CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('https://ymm.test/**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { ok: true, ...api(url) } });
      const file = path.join(root, url.pathname === '/' ? 'app.html' : url.pathname);
      try {
        await fs.access(file);
      } catch {
        return route.fulfill({ status: 404 });
      }
      return route.fulfill({ path: file });
    });
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        const canvas = document.querySelector('.startup-splash.with-shader canvas');
        if (canvas?.width >= 200) {
          window.startupShaderRendered = true;
          observer.disconnect();
        }
      });
      observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    });
    await page.goto('https://ymm.test/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.startupShaderRendered);
    await page.waitForSelector('.startup-splash', { state: 'detached', timeout: 12000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.startupShaderRendered);
    await page.waitForSelector('.startup-splash', { state: 'detached', timeout: 12000 });
    await page.waitForFunction(() => typeof me !== 'undefined' && !!me);

    await page.evaluate(() => openHomeHistory());
    await page.waitForSelector('.history-day .tr');
    assert.equal(await page.locator('.history-day').count(), 1);
    await page.locator('#historyMore').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelectorAll('.history-day').length === 3);
    await page.waitForFunction(() => document.getElementById('historyMore').hidden);
    assert.deepEqual(requests.filter(([, , limit]) => limit === 20), [
      [dates[0], 0, 20], [dates[0], 20, 20], [dates[1], 0, 20], [dates[2], 0, 20]
    ]);
    assert.equal(await page.locator('.history-day').first().locator('.history-group').count(), 1);
    assert.equal(await page.locator('.history-day').first().locator('.tr').count(), 21);
    await page.waitForFunction(() => document.querySelector('.history-day .tc').naturalWidth > 0);
    assert.match(await page.locator('.history-day .tc').first().getAttribute('src'), /track-fallback/);

    await page.evaluate(({ album, items }) => {
      const content = document.getElementById('content');
      content.innerHTML = '<h2>Albums</h2><div id="wheelAlbums" class="row">'+
        items.slice(0, 12).map((_, i) => albumCard({ ...album, id: i + 1 })).join('')+
        '</div><div id="wheelNoHeading" class="row">'+
        items.slice(0, 12).map(() => '<div class="card feed-style-track" style="height:100px"></div>').join('')+
        '</div><section class="search-section-music-selections"><h2>Selections</h2>'+
        '<div id="wheelSelections" class="search-card-grid">'+
        items.slice(0, 12).map(() => '<div class="search-card" style="height:150px"></div>').join('')+
        '</div></section><div style="height:1600px"></div>';
      content.scrollTop = 0;
      paintIcons(content);
    }, { album, items });
    await page.locator('#wheelAlbums').hover();
    await page.mouse.wheel(0, 100);
    await page.waitForFunction(() => document.getElementById('wheelAlbums').scrollLeft > 15);
    await page.waitForFunction(() => !document.getElementById('wheelAlbums')._wheelFrame);
    const albumScroll = await page.locator('#wheelAlbums').evaluate(row => row.scrollLeft);
    assert(albumScroll >= 45 && albumScroll <= 65);
    assert.equal(await page.locator('#content').evaluate(el => el.scrollTop), 0);
    await page.mouse.wheel(0, -180);
    await page.waitForFunction(() => document.getElementById('wheelAlbums').scrollLeft === 0);
    await page.mouse.wheel(0, -180);
    assert.equal(await page.locator('#content').evaluate(el => el.scrollTop), 0);

    await page.locator('#wheelNoHeading').hover();
    await page.mouse.wheel(0, 100);
    await page.waitForFunction(() => document.getElementById('wheelNoHeading').scrollLeft > 15);
    assert.equal(await page.locator('#content').evaluate(el => el.scrollTop), 0);

    await page.locator('#wheelSelections').hover();
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(() => document.getElementById('content').scrollTop > 0);
    assert(await page.locator('#wheelSelections').evaluate(el => el.scrollLeft <= 1));
    await page.locator('.search-section-music-selections .rnav.next').click();
    await page.waitForFunction(() => document.getElementById('wheelSelections').scrollLeft > 10);
    assert.equal(await page.locator('.album-scroll-preview').count(), 0);

    await page.evaluate(() => {
      document.documentElement.classList.add('ymm-full-translucent');
      setSearchShell(true);
    });
    assert(await page.evaluate(() => {
      const top = document.getElementById('top');
      const field = document.getElementById('searchbox');
      return getComputedStyle(top).backdropFilter === 'none' &&
        getComputedStyle(top).backgroundColor === 'rgba(0, 0, 0, 0)' &&
        getComputedStyle(field).backdropFilter.includes('blur') &&
        top.getBoundingClientRect().bottom <= document.getElementById('content').getBoundingClientRect().top + 1;
    }));

    await page.evaluate(() => renderTracks(document.getElementById('content'), [{ id: '140', title: 'Track 140' }]));
    const activated = await page.evaluate(() => {
      const original = rowActivate;
      let id;
      rowActivate = (list, i) => { id = list[i].id; };
      document.querySelector('.tr .track-title-copy').click();
      rowActivate = original;
      return id;
    });
    assert.equal(activated, '140');
    await page.evaluate(() => openAlbumTrack('44', '140', false));
    await page.waitForSelector('.album-track-target[data-id="140"]');
    assert.equal(new URL(page.url()).hash, '#album/44');
    assert(await page.evaluate(() => audio.paused));
    await page.waitForFunction(() => document.querySelector('.album-cover').src.endsWith('album-fallback.png'));
    const artist = page.locator('.album-artist a').nth(1);
    assert.equal(await artist.getAttribute('href'), '#artist/52');
    await artist.click();
    assert.equal(new URL(page.url()).hash, '#artist/52');
    await page.waitForSelector('.art-pop-col .tr');
    assert.equal(await page.locator('.art-pop-col .tr').count(), 5);
    const fetchCatalog = page.waitForRequest(url => new URL(url.url()).pathname === '/api/artist/tracks');
    await page.evaluate(() => {
      playAt = index => { qi = index; if (queuePager && queue.length - index <= 8) prefetchQueuePage(); };
      window.waveContinuations = 0;
      startWaveContinuation = () => window.waveContinuations++;
      shuffle = false;
      repeat = 0;
    });
    await page.locator('.art-pop-col .tr').last().locator('.tcbox').click();
    await fetchCatalog;
    await page.evaluate(() => next(true));
    await page.waitForFunction(() => cur_track()?.id === '105');
    await page.evaluate(async () => {
      await prefetchQueuePage();
      await prefetchQueuePage();
      await prefetchQueuePage();
      qi = queue.length - 1;
      next(true);
      await new Promise(resolve => setTimeout(resolve, 30));
    });
    assert.deepEqual(artistRequests, [0, 1, 2]);
    assert.equal(await page.evaluate(() => queue.length), 42);
    assert(await page.evaluate(() => !waveMode && cur_track()?.id === '141'));
    assert.equal(await page.evaluate(() => window.waveContinuations), 0);
    assert.deepEqual(errors, []);
    console.log('PASS: history pagination, carousel wheel and arrows, top bar, album navigation, artwork fallbacks, startup shader and artist queue');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
