'use strict';
// Regression at the real app entry point: both SVG styles, track vs artist
// cutouts, late responses, native row navigation on an older WebView fallback.
const assert=require('node:assert/strict'),pw=require(process.env.YMM_PLAYWRIGHT||'playwright');
const {setup,swipe}=require('./mobile-home-stage.browser.cjs');
async function check(browser){const h=await setup(browser,'iphone'),{ctx,pg}=h;let release,started;const delayed=new Promise(r=>{release=r;}),pending=new Promise(r=>{started=r;});try{
  await pg.addInitScript(()=>{localStorage.setItem('ymm.mobile-home.v1.12','1');localStorage.setItem('ymm.setting.explicitStyle','0');localStorage.setItem('explicitStyle','0');const original=CSS.supports.bind(CSS);CSS.supports=(...args)=>String(args[0]).includes('animation-timeline')?false:original(...args);});
  const mk=(i,trackCutout,artistCutout)=>({id:String(600+i),title:'Трек '+i,artist:'Исполнитель '+i,artistId:String(7750+i),artists:['Исполнитель '+i],artistList:[{id:String(7750+i),name:'Исполнитель '+i,cover:'/img/test-stage-b',cutoutCover:artistCutout}],artistCover:'/img/test-stage-b',cutoutCover:trackCutout,cover:'/img/test-stage-a',explicit:i<3,durationMs:120000});
  const items=[mk(1,'/img/test-stage-face','/img/test-stage-b'),mk(2,'/img/broken-wave','/img/test-stage-face'),mk(3),mk(4),mk(5),mk(6)];
  await pg.route('**/api/wave?**',r=>r.fulfill({json:{ok:true,station:'user:onyourwave',batchId:'qa',items}}));
  await pg.route('**/img/broken-wave',r=>r.fulfill({status:404,body:''}));
  await pg.route('**/api/artist?**',async r=>{const id=new URL(r.request().url()).searchParams.get('id');if(id==='7753'){started();await delayed;}
    return r.fulfill({json:{ok:true,info:{artist:{id,cover:'/img/test-stage-b',cutoutCover:id==='7753'?'/img/test-stage-face':null},popularTracks:[],albums:[]}}});});
  await pg.goto('https://ymm.test/');const stage=pg.locator('.wave-stage'),pic=pg.locator('.ws-portrait');await pg.locator('.wave-stage.is-portrait').waitFor();
  assert.match(await pic.getAttribute('src'),/test-stage-face$/,'track-specific cutout beats artist-level cutout');
  const badge=pg.getByRole('img',{name:'Ненормативная лексика'});assert.equal(await badge.locator('svg').count(),1);assert.match(await badge.locator('path').first().getAttribute('d'),/^M4.6/,'Explicit badge respects E style');
  await pg.locator('.ws-play').click();await pg.waitForFunction(()=>!!cur_track());await swipe(pg,'.ws-hall',-100,0);await pg.waitForFunction(()=>cur_track()?.id==='602');await pg.locator('.wave-stage.is-portrait').waitFor();assert.match(await pic.getAttribute('src'),/test-stage-face$/,'broken supplied image falls back to actual artist cutout');
  await swipe(pg,'.ws-hall',-100,0);await pg.waitForFunction(()=>cur_track()?.id==='603');await pending;await swipe(pg,'.ws-hall',-100,0);await pg.waitForFunction(()=>cur_track()?.id==='604');
  const response=pg.waitForResponse(r=>r.url().includes('/api/artist?id=7753'));release();await response;await pg.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));assert.equal(await pic.isVisible(),false);assert.equal(await badge.count(),0,'clean track gets no badge');
  const rail=pg.locator('.ws-rail');await pg.emulateMedia({reducedMotion:'no-preference'});await rail.evaluate(r=>{r.scrollLeft+=110;});await pg.waitForFunction(()=>[...document.querySelectorAll('.ws-station-face')].some(c=>c.style.transform.startsWith('translate3d')));assert.equal(await pg.evaluate(()=>cur_track().id),'604');
  await pg.emulateMedia({reducedMotion:'reduce'});await pg.waitForFunction(()=>[...document.querySelectorAll('.ws-station-face')].every(c=>!c.style.transform));assert.equal(await stage.isVisible(),true);assert.deepEqual(h.errors,[]);
}finally{release();await ctx.close();}}
async function deniedMotion(browser){const h=await setup(browser,'iphone',{},'denied');try{const pg=h.pg;
  await pg.goto('https://ymm.test/');await pg.locator('.home-quicks').waitFor();await pg.locator('#nav [data-v=settings]').click();await pg.locator('[data-settings-filter=mobile]').click();await pg.locator('#setMobileHomeStage').setChecked(true);const m=pg.locator('#setMobileHomeMotion');await m.click();await pg.waitForFunction(()=>!document.querySelector('#setMobileHomeMotion').checked);assert.equal(await pg.evaluate(()=>localStorage.getItem('ymm.mobile-home.motion.v1.12')),null);
}finally{await h.ctx.close();}}
const kind=process.env.YMM_TEST_ENGINE||'chromium',executablePath=(kind==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM)||undefined;(async()=>{const browser=await pw[kind].launch({executablePath});try{await check(browser);await deniedMotion(browser);console.log('PASS '+kind+' | E SVG, cutout priority/broken/late/absent, reduced motion and old WebView native scroll');}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
