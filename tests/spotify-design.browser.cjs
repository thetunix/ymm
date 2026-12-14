'use strict';
// Run from the repository root with Playwright and Chromium installed.
const {chromium} = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');

async function check(browser, width) {
  const page = await browser.newPage({viewport:{width,height:820}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const {pathname,origin} = new URL(route.request().url());
    if (origin !== 'http://localhost') return route.abort();
    if (pathname.startsWith('/api/')) {
      const items = Array.from({length:8},(_,i) => ({
        id:String(i+1), title:'Название трека '+i, artist:'Исполнитель', cover:'/img/heart.png', count:22
      }));
      return route.fulfill({json:{me:{name:'Demo'},items,total:items.length}});
    }
    const path = 'public'+pathname;
    if (!pathname.endsWith('startup-glass.js') && fs.existsSync(path) && fs.statSync(path).isFile()) {
      return route.fulfill({path});
    }
    return route.fulfill({body:''});
  });
  await page.goto('http://localhost/app.html#settings');
  const select = page.locator('[data-setting-key="spotifyDesign"] select');
  await page.locator('[data-settings-filter="appearance"]').click();
  assert.equal(await select.inputValue(),'0');
  await select.selectOption('1');
  await page.evaluate(() => go('home'));
  await page.locator('.sp-card').first().waitFor();
  await page.reload();
  await page.locator('html.spotify .sp-card').first().waitFor();
  assert.equal(await page.locator('#homeShader').count(),0);
  for (const selector of ['#content','.sp-grid','.sp-filters','#bar']) {
    assert.ok(await page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth+1),selector+' overflow at '+width);
  }
  if (width>=900) {
    const play = await page.locator('#bplay').boundingBox();
    assert.equal(play.width,play.height);
    assert.ok((await page.locator('#bar').boundingBox()).width >= width-20);
  }
  await page.locator('.sp-tune').click();
  await page.locator('#waveSettings.on').waitFor();
  await page.evaluate(() => { closeWaveSettings(); go('settings'); });
  await select.selectOption('0');
  await page.evaluate(() => go('home'));
  await page.locator('#homeStage').waitFor();
  assert.equal(await page.locator('html.spotify').count(),0);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS Spotify design',width);
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
  try {
    for (const width of [1366,390,320,900]) await check(browser,width);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode=1; });
