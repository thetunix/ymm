'use strict';
// Run from the repository root with Playwright and Chromium installed.
const {chromium} = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');

async function check(browser, width) {
  const page = await browser.newPage({viewport:{width,height:width === 1274 ? 787 : 820}});
  const errors = [];
  page.on('pageerror', error => { console.error(error); errors.push(error.message); });
  await page.route('**/*', route => {
    const {pathname,origin} = new URL(route.request().url());
    if (origin !== 'http://localhost') return route.abort();
    if (pathname.startsWith('/api/')) {
      const items = Array.from({length:8},(_,i) => ({
        id:String(i+1), title:'Название трека '+i, artist:'Исполнитель', cover:'/img/heart.png', count:22
      }));
      const album = {id:'123',title:'Длинное название альбома для проверки переноса',artist:'Группа',year:2017,cover:'/img/heart.png'};
      const credits = [{title:'Автор музыки',value:'Композитор'}];
      const lyrics = {source:'test',synced:[{t:0,text:'Первая строка'},{t:2,text:'Вторая строка'},{t:7,text:'Последняя строка'}]};
      return route.fulfill({json:{ok:true,me:{name:'Demo'},items,total:items.length,album,credits,lyrics}});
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
  await page.evaluate(() => closeWaveSettings());
  if (width>=900) {
    await page.locator('#spListRows .sp-list').first().waitFor();
    assert.equal(await page.locator('#side .navi:visible').count(),0);
    await page.locator('#spHeader #sidefoot').click();
    await page.locator('#spProfileLinks [data-route="mytracks"]').waitFor();
    await page.locator('#spHeader #sidefoot').click();
    await page.evaluate(() => openAlbum('123'));
    const circle = page.locator('.album-action.album-play .album-action-circle');
    await circle.waitFor();
    assert.equal(await circle.evaluate(el => getComputedStyle(el).backgroundColor),'rgb(30, 215, 96)');
    assert.equal(await circle.evaluate(el => getComputedStyle(el.parentElement).backgroundColor),'rgba(0, 0, 0, 0)');
    await page.evaluate(() => {
      queue = window._alb.slice();
      qi = 0;
      queue[0].albumId = '123';
      updateNow();
    });
    await page.locator('#bar .bt').click();
    await page.locator('#spNow:not([hidden])').waitFor();
    await page.locator('#spCredits').getByText('Композитор',{exact:true}).first().waitFor();
    await page.locator('#spLines').filter({hasText:'Первая строка'}).waitFor();
    assert.match(await page.locator('#spNext').innerText(),/Название трека 1/);
    const geometry = await page.evaluate(() => {
      const rect = id => document.getElementById(id).getBoundingClientRect();
      return {main:rect('main').right,side:rect('spNow').left,bar:rect('bar').y,
        panelBottom:rect('spNow').bottom,top:rect('spHeader').bottom,content:rect('main').top};
    });
    assert.ok(geometry.main <= geometry.side && geometry.panelBottom <= geometry.bar && geometry.top <= geometry.content, JSON.stringify(geometry));
    await page.locator('#spPreview').click();
    await page.locator('#full.sp-lyrics.on .ly-line').first().waitFor();
    assert.ok(await page.evaluate(() => document.getElementById('full').getBoundingClientRect().bottom <= document.getElementById('bar').getBoundingClientRect().top));
    await page.locator('#barLyrics').click();
    await page.locator('#full').waitFor({state:'hidden'});
    await page.evaluate(() => { qi=1; updateNow(); });
    assert.match(await page.locator('#spTitle').textContent(),/Название трека 1/);
    await page.locator('#spClose').click();
    assert.equal(await page.locator('#spNow').isVisible(),false);
    await page.locator('#spRail').click();
    await page.locator('#spNow:not([hidden])').waitFor();
    await page.locator('#spHideNow').click();
    await page.locator('#spCollapse').click();
    assert.equal((await page.locator('#side').boundingBox()).width,72);
    assert.ok(await page.locator('#spListRows .sp-list').first().isVisible());
    await page.locator('#spCollapse').click();
    await page.locator('#spRail').click();
    for (const [handleId,panelId,delta] of [['spLeftHandle','side',35],['spRightHandle','spNow',-32]]) {
      const box = await page.locator('#'+handleId).boundingBox();
      const before = (await page.locator('#'+panelId).boundingBox()).width;
      await page.mouse.move(box.x+4,box.y+60);
      await page.mouse.down();
      await page.mouse.move(box.x+4+delta,box.y+60,{steps:4});
      await page.mouse.up();
      assert.ok((await page.locator('#'+panelId).boundingBox()).width > before,handleId);
    }
    const icon = page.locator('#spCollapse svg rect');
    assert.equal(await icon.evaluate(el => getComputedStyle(el).fill),'none');
    const side = page.locator('#side');
    const before = (await side.boundingBox()).width;
    const divider = page.locator('#spLeftHandle');
    let bounds = await divider.boundingBox();
    await page.mouse.move(bounds.x+3,bounds.y+75);
    await page.mouse.down();
    await page.mouse.move(bounds.x-37,bounds.y+75,{steps:5});
    await page.mouse.up();
    assert.equal((await side.boundingBox()).width,before-40);
    bounds = await divider.boundingBox();
    await page.mouse.move(bounds.x+3,bounds.y+75);
    await page.mouse.down();
    await page.mouse.move(bounds.x+3-((await side.boundingBox()).width-110),bounds.y+75,{steps:5});
    await page.mouse.up();
    assert.equal((await side.boundingBox()).width,72);
    await page.locator('#spSettings').click();
    await page.locator('[data-setting-key="desktopMaterial"] select').selectOption('3');
    await page.reload();
    await page.locator('html.ymm-window-glass .sp-compact #spCollapse').waitFor();
    assert.equal(await page.locator('[data-setting-key="desktopMaterial"] select').inputValue(),'3');
    await page.locator('#spCollapse').click();
    await page.evaluate(() => {
      queue = [{id:'42',title:'Тестовый трек',artist:'Группа',cover:'/img/heart.png'}];
      qi = 0;
      updateNow();
    });
    await page.locator('#spRail').click();
    await page.locator('#spNow:not([hidden])').waitFor();
    for (const [handleId,panelId,delta] of [['spLeftHandle','side',-18],['spRightHandle','spNow',-20]]) {
      const separator = page.locator('#'+handleId);
      const box = await separator.boundingBox();
      const before = (await page.locator('#'+panelId).boundingBox()).width;
      const x = box.x+box.width/2, y = box.y+60;
      assert.equal(await page.evaluate(({x,y}) => document.elementFromPoint(x,y)?.id,{x,y}),handleId);
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+delta,y,{steps:5});
      await page.mouse.up();
      const after = (await page.locator('#'+panelId).boundingBox()).width;
      assert.ok(panelId === 'side' ? after < before : after > before,'Liquid Glass '+handleId);
    }
    await page.locator('[data-setting-key="desktopMaterial"] select').selectOption('1');
  } else {
    await page.evaluate(() => go('settings'));
  }
  await select.selectOption('0');
  assert.equal(await page.locator('#side #profileWrap').count(),1);
  assert.equal(await page.locator('#main #top').count(),1);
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
    for (const width of [1274,2048,900,390,320]) await check(browser,width);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode=1; });
