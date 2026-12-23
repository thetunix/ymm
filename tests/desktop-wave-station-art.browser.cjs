'use strict';
// Exercise the *real* app entry/UI. Fixture artists and station responses are
// synthetic, not a live account. Bundled art is not cropped from the QA screenshot.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright'),{setup}=require('./mobile-home-stage.browser.cjs');
const rows=[
 {id:'genre:rap',type:'genre',name:'Йо, рэп'},
 {id:'genre:test_deep',type:'genre',name:'Погрузиться в дип-хаус'},
 {id:'genre:hyperpopgenre',type:'genre',name:'Это очень гиперпоп'},
 {id:'genre:electronics',type:'genre',name:'Хочется электроники',wheelArt:[{kind:'compact',url:'/img/test-radio-circle'}]},
 {id:'genre:fixture',type:'genre',name:'Станция с иллюстрацией',wheelArt:[{kind:'agent',url:'/img/test-station-fail'},{kind:'compact',url:'/img/wave-stations/station-17.png'}]},
 {id:'artist:91',type:'artist',name:'Тестовый артист',image:'/img/test-stage-face'},
 {id:'mood:fixture',type:'mood',name:'Станция без иллюстрации',wheelArt:[{kind:'context',url:'/img/test-radio-square'}]}
];
(async()=>{
 const browser=await pw.chromium.launch(process.env.YMM_CHROMIUM?{executablePath:process.env.YMM_CHROMIUM}:{});
 const h=await setup(browser,'desktop'),{ctx,pg}=h;
 try{
  await pg.setViewportSize({width:1400,height:940});
  await pg.addInitScript(()=>{localStorage.setItem('ymm.desktop-wave.v1.12','1');localStorage.setItem('ymm.setting.desktopMaterial','0');});
  await pg.emulateMedia({colorScheme:'dark'});
  await pg.route('**/api/stations*',r=>r.fulfill({json:{ok:true,items:rows.map(s=>({...s,image:s.image||'/img/test-radio-circle'}))}}));
  await pg.route('**/img/test-station-fail',r=>r.fulfill({status:404}));
  await pg.route('**/img/test-radio-*',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">'+(r.request().url().endsWith('circle')?'<circle cx="50" cy="50" r="48" fill="#7857bd"/>':'<rect width="100" height="100" fill="#7857bd"/>')+'</svg>'}));
  await pg.goto('https://ymm.test/');const wheel=pg.locator('.dws-wheel');
  await wheel.waitFor();await pg.evaluate(()=>document.fonts.ready);
  const el=id=>pg.locator('.dws-station[data-id="'+id+'"]'),art=id=>el(id).locator('.dws-station-art');
  async function check(id,kind){
   await el(id).scrollIntoViewIfNeeded();
   await pg.waitForFunction(([id,k])=>{const e=document.querySelector('.dws-station[data-id="'+id+'"] .dws-station-art');if(e?.dataset.art!==k)return false;const i=e.querySelector('img');return !i||i.complete&&i.naturalWidth>0;},[id,kind]);}
  await check('genre:rap','bundled');assert.match(await art('genre:rap').locator('img').getAttribute('src'),/station-8\.png$/);
  await check('genre:test_deep','bundled');assert.equal(await art('genre:test_deep').getAttribute('data-tint'),'deep-house');
  await check('genre:hyperpopgenre','bundled');assert.match(await art('genre:hyperpopgenre').locator('img').getAttribute('src'),/station-3\.png$/);
  await check('genre:electronics','unavailable');await check('mood:fixture','unavailable');
  for(const id of ['genre:electronics','mood:fixture'])assert.equal(await art(id).locator('img,svg').count(),0,'no invented art for an unrelated station');
  await check('genre:fixture','compact');assert.match(await art('genre:fixture').locator('img').getAttribute('src'),/station-17\.png$/);
  await check('artist:91','portrait');assert.equal(await art('artist:91').evaluate(e=>getComputedStyle(e).borderRadius),'50%');assert.equal(await art('genre:fixture').evaluate(e=>getComputedStyle(e).overflow),'visible');
  await check('.shake','bundled');assert.match(await art('.shake').locator('img').getAttribute('src'),/station-20\.png$/);
  const cap=process.env.YMM_STATION_CAPTURE;
  if(cap){fs.mkdirSync(path.dirname(cap),{recursive:true});await el('genre:hyperpopgenre').evaluate(e=>{const w=e.closest('.dws-wheel');w.scrollTo({top:e.offsetTop+e.offsetHeight/2-w.clientHeight/2+45,behavior:'instant'});});await pg.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await pg.locator('.dws-left').screenshot({path:cap});}
  const before=h.stationIds.length;await el('genre:rap').focus();await pg.keyboard.press('ArrowDown');assert.equal(await pg.evaluate(()=>document.activeElement?.dataset.id),'genre:test_deep');
  await pg.keyboard.press('Enter');await pg.waitForFunction(()=>!!cur_track());assert.ok(h.stationIds.slice(before).includes('genre:test_deep'));
  assert.equal(await pg.locator('.dws-station[data-kind=return] svg').count(),1);assert.deepEqual(h.errors,[]);
  console.log('PASS desktop wheel: editorial cutout, two exact assets, deep-house variant, missing/opaque/circular/broken images, artist portrait, keyboard and same-ID playback');
 } finally {await ctx.close();await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
