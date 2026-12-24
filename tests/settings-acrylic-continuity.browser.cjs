'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launchChromium } = require('./helpers/browser.cjs');

const root = path.join(__dirname, '../public');
const origin = 'http://127.0.0.1:18770';

async function measure(page) {
  return page.evaluate(() => {
    const main = document.querySelector('#main'), cs = getComputedStyle(main), r = main.getBoundingClientRect();
    const height = Number.parseFloat(cs.backgroundSize.split(' ')[1]);
    return { top: r.top + main.clientTop, x: r.left + main.clientLeft + 10, y: r.top + main.clientTop + height, height, paint: cs.backgroundImage };
  });
}
async function pixels(page, x, y, w, h) {
  const png = await page.screenshot({clip: {x: Math.round(x), y: Math.round(y), width: w, height: h}});
  return page.evaluate(async data => {
    const img = new Image(); img.src = 'data:image/png;base64,' + data; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    return Array.from(g.getImageData(0, 0, c.width, c.height).data);
  }, png.toString('base64'));
}
async function noTintSeam(page, name) {
  const { top, x, y, height, paint } = await measure(page);
  assert.match(paint, /gradient/);
  assert(height >= 240 && height <= 390, name + ': bounded artwork tint');
  // Sample an empty part of the main panel, on both sides of the actual
  // finite-height background's bottom edge, away from row borders.
  const rgb = await pixels(page, x, y - 4, 1, 8);
  const maxJump = Math.max(...[0,1,2].map(c=>Math.abs(rgb[c] - rgb[28+c])));
  assert(maxJump <= 3, name + ': abrupt tint cutoff near sidebar = ' + maxJump + ' RGB levels');
  const begin = await pixels(page, x, top + 20, 1, 1);
  const end = rgb.slice(28,32);
  assert(Math.max(...[0,1,2].map(c=>Math.abs(begin[c]-end[c]))) > 8, name + ': keep the playing-cover tint, not a flat replacement');
  console.log(name + ' seam: ' + maxJump);
}
async function neutralSettings(page, name) {
  const { top, x, paint } = await measure(page);
  assert.equal(paint,'none',name+': no inherited playing-cover tint in settings');
  const before=await pixels(page,x,top+20,1,1);
  await page.evaluate(()=>document.documentElement.style.setProperty('--ymm-playing-tone','#3868ff'));
  const after=await pixels(page,x,top+20,1,1);
  const delta=Math.max(...[0,1,2].map(c=>Math.abs(before[c]-after[c])));
  assert.ok(delta<=2,name+': heading colour was changed by current cover');
  await page.evaluate(()=>document.documentElement.style.setProperty('--ymm-playing-tone','#ffbd53'));
  console.log(name+' neutral surface: '+delta);
}
async function assertActive(page, category) {
  const status = await page.evaluate(category => {
    const tabs = Array.from(document.querySelectorAll('#settingsPage [data-settings-filter]'));
    const active = tabs.filter(t => t.matches('.active[aria-pressed=true]'));
    const tab = tabs.find(t => t.dataset.settingsFilter === category);
    const r = tab.getBoundingClientRect(), c = document.querySelector('#content').getBoundingClientRect(), p = getComputedStyle(tab,'::before');
    const text = document.createRange(); text.selectNodeContents(tab);
    const textRect = text.getBoundingClientRect(), markerCenter = r.top + (parseFloat(p.top) + r.height - parseFloat(p.bottom))/2;
    return { active:active.map(t=>t.dataset.settingsFilter), marker: p.content, markerCenter, textCenter: textRect.top+textRect.height/2,
      center:r.top+r.height/2, inView:r.top>=c.top-1 && r.bottom<=c.bottom+1,
      hit:document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('[data-settings-filter]')===tab };
  },category);
  assert.deepEqual(status.active,[category]);
  assert.notEqual(status.marker,'none');
  assert(Math.abs(status.markerCenter-status.center)<=1 && Math.abs(status.textCenter-status.center)<=2,
    'label and selected indicator stay centered: '+JSON.stringify(status));
  assert(status.inView && status.hit, 'sticky tabs stay visible and interactive: '+JSON.stringify(status));
}
async function check(browser, mode) {
  const pg = await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const errors = [];
  pg.on('pageerror', e => errors.push(e.message));
  try {
    await pg.route('**/*', route => {
      const url = new URL(route.request().url()), p = url.pathname;
      if(url.origin!==origin || route.request().resourceType()==='media' || p==='/api/stream') return route.abort();
      if(p==='/api/vibe-shader') return route.fulfill({json:{ok:true,source:''}});
      if(p.startsWith('/api/')) return route.fulfill({json:{ok:true,...(p==='/api/me'?{me:{uid:'42',name:'Fixture'},stats:{}}:{items:[],ids:[],blocks:[]})}});
      const file = path.join(root,p==='/'?'app.html':p);
      return route.fulfill(fs.existsSync(file)&&fs.statSync(file).isFile()?{path:file}:{status:404});
    });
    const bridge = fs.readFileSync(path.join(__dirname,'../src-tauri/desktop-bridge.js'),'utf8');
    await pg.addInitScript({content:
      "window.__TAURI__={core:{Channel:class {},invoke:async()=>({})}};localStorage.setItem('ymm.setting.desktopMaterial','1');localStorage.setItem('ymm.setting.desktopFullTranslucent','"+mode+"');\n"+bridge});
    await pg.goto(origin,{waitUntil:'domcontentloaded'});
    await pg.locator('.home-quicks').first().waitFor();
    assert.equal(await pg.evaluate(()=>window.ymmDesktop?.isTauri),true);
    // Stand-in for native wallpaper; actual renderer and route transitions.
    await pg.addStyleTag({content:'body::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:#384450}'});
    // A deliberately bright synthetic playing-cover colour so the hard edge
    // would be visible regardless of the native wallpaper or real music.
    await pg.evaluate(()=>document.documentElement.style.setProperty('--ymm-playing-tone','#ffbd53'));
    await pg.locator('#side [data-v=settings]').click();
    await pg.locator('#settingsSearch').waitFor();
    assert(await pg.evaluate(()=>document.documentElement.classList.contains('ymm-acrylic-mode')));
    for(const size of [{width:1440,height:900},{width:960,height:720},{width:2560,height:1440}]){
      await pg.setViewportSize(size);
      await pg.locator('[data-settings-filter=all]').click();
      await pg.mouse.move(2,2);
      await assertActive(pg,'all');
      await neutralSettings(pg,mode+' acrylic settings '+size.width);
      await pg.locator('#content').evaluate(e=>e.scrollTop=370);
      await assertActive(pg,'all');
      await neutralSettings(pg,mode+' acrylic settings scrolled '+size.width);
      await pg.locator('[data-settings-filter=audio]').click();
      await assertActive(pg,'audio');
      await pg.locator('[data-settings-filter=all]').click();
    }
    await pg.locator('#side [data-v=search]').click();
    await pg.locator('.search-page').waitFor();
    await pg.mouse.move(2,2);
    for(const size of [{width:1440,height:900},{width:960,height:720},{width:2560,height:1440}]){
      await pg.setViewportSize(size);
      await noTintSeam(pg,mode+' acrylic search '+size.width);
    }
    await pg.locator('#side [data-v=settings]').click();
    await pg.locator('#settingsSearch').waitFor();
    await neutralSettings(pg,mode+' acrylic return from search');
    assert.deepEqual(errors,[]);
  } finally {await pg.close();}
}

(async()=>{const browser=await launchChromium();try{for(const full of [0,1])await check(browser,full);}
finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
