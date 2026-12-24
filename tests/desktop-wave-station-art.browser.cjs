'use strict';
// Run the shipping desktop/mobile entry. Metadata fixtures exercise privacy/errors offline.
// If YMM_ACTUAL_WHEEL_ART is set, screenshots ONLY use CDN bytes previously
// retrieved from the exact published metadata URLs (the directory is not shipped).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright'),{setup}=require('./mobile-home-stage.browser.cjs');
const {publicWheelRows}=require('../src/yandex/official-wave-wheel');
const dir=process.env.YMM_ACTUAL_WHEEL_ART,manifest=dir&&JSON.parse(fs.readFileSync(path.join(dir,'art.json'),'utf8'));
const standard=publicWheelRows(),originals=standard.map(i=>({...i,wheelSource:'official'}));
const sample='https://avatars.mds.yandex.net/get-music-misc/70850/fixture.artist/200x200';
const broken='https://avatars.mds.yandex.net/get-music-misc/70850/fixture.broken/200x200';
const portrait={id:'artist:91',name:'Тестовый артист',type:'artist',wheelSource:'official',wheelArt:[{kind:'portrait',url:sample}]};
const missing={id:'genre:missing',name:'Станция без иллюстрации',type:'genre',wheelSource:'official',image:sample,wheelArt:[]};
const invalid={id:'genre:unavailable',name:'Повреждённая иллюстрация',type:'genre',wheelSource:'official',image:sample,wheelArt:[{kind:'agent',url:broken}]};
const fake='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#75389f"/></svg>'; // An opaque official shape must NOT be rejected.
(async()=>{
 const engine=process.env.YMM_TEST_ENGINE||'chromium',executable=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;
 const browser=await pw[engine].launch(executable?{executablePath:executable}:{});
 try{for(const kind of ['desktop','android','iphone']){
  const desktop=kind==='desktop',h=await setup(browser,kind),{ctx,pg}=h;
  try{
   h.empty=true;const asked=[],assets=[];
   if(desktop)await pg.setViewportSize({width:1400,height:950});
   await pg.addInitScript(d=>{localStorage.setItem(d?'ymm.desktop-wave.v1.12':'ymm.mobile-home.v1.12','1');localStorage.setItem('ymm.setting.desktopMaterial','0');},desktop);
   await pg.emulateMedia({colorScheme:'dark'});
   await pg.route('**/api/stations*',async r=>{const u=new URL(r.request().url());if(!u.searchParams.get('view'))return r.fallback();asked.push(u);return r.fulfill({json:{ok:true,items:[...originals,portrait,missing,invalid]}});});
   await pg.route('**/api/img?*',async r=>{
    const u=new URL(r.request().url()).searchParams.get('u');
    if(u===broken)return r.fulfill({status:404});
    if(!u?.includes('get-music-misc/'))return r.fallback();
    assets.push(u);
    if(u===sample)return r.fulfill({contentType:'image/svg+xml',body:fake});
    if(manifest){const n=manifest[u]||manifest[u.replace(/100x100$/,'200x200')],file=n&&path.join(dir,n);if(!file||!fs.existsSync(file))return r.fulfill({status:404});const bytes=fs.readFileSync(file),width=bytes.readUInt32BE(16);return u.endsWith('/'+width+'x'+width)?r.fulfill({body:bytes,contentType:'image/png'}):r.fulfill({status:404});}
    return r.fulfill({contentType:'image/svg+xml',body:fake});
   });
   await pg.goto('https://ymm.test/');const stage=pg.locator(desktop?'.desktop-wave-stage':'.wave-stage');await stage.waitFor();
   const row=id=>pg.locator((desktop?'.dws-station':'.ws-station')+'[data-id="'+id+'"]'),art=id=>row(id).locator(desktop?'.dws-station-art':'.ws-station-art');
   await row('activity:wake-up').waitFor();
   const idOrder=await stage.locator(desktop?'.dws-station[data-id]':'.ws-station[data-id]').evaluateAll(es=>es.map(e=>e.dataset.id).filter(k=>k&&!k.startsWith('.')&&k!=='user:onyourwave'));
   assert.deepEqual(idOrder,[...originals,portrait,missing,invalid].map(x=>x.id),'real recommendation order, no interleaved catalog/track artists');
   for(const s of originals){
    await row(s.id).scrollIntoViewIfNeeded();
    await pg.waitForFunction(([selector,urls])=>{const im=document.querySelector(selector);return im?.complete&&im.naturalWidth>0&&urls.includes(new URL(im.src).searchParams.get('u'));},
      [(desktop?'.dws-station':'.ws-station')+'[data-id="'+s.id+'"] '+(desktop?'.dws-station-art':'.ws-station-art')+' img',s.wheelArt.map(a=>a.url)],{timeout:8000});
    assert.equal(await row(s.id).locator('strong,b').last().textContent(),s.name);
   }
   for(const id of [missing.id,invalid.id]){await row(id).scrollIntoViewIfNeeded();await pg.waitForFunction(selector=>{const el=document.querySelector(selector);return el&&!el.querySelector('img,svg');},(desktop?'.dws-station':'.ws-station')+'[data-id="'+id+'"] '+(desktop?'.dws-station-art':'.ws-station-art'));}
   assert.equal(await art(portrait.id).locator('img').count(),1);assert.equal(asked[0].searchParams.get('view'),desktop?'desktop-wheel':'wave-wheel');assert.equal(asked[0].searchParams.get('station'),'user:onyourwave');assert.equal(await pg.evaluate(()=>Boolean(cur_track())),false,'no autoplay');
   if(process.env.YMM_STATION_CAPTURE&&manifest){
    // Position around the public standard suggestions; no mock imagery is included in this capture.
    if(desktop){
     await row('activity:workout').evaluate(e=>{const w=e.closest('.dws-wheel');w.scrollTo({top:e.offsetTop+e.offsetHeight/2-w.clientHeight/2,behavior:'instant'});});
     await pg.waitForTimeout(140);await pg.locator('.dws-left').screenshot({path:process.env.YMM_STATION_CAPTURE});
     // Rotate across the seam with genuine CDN art; retain the result in a
     // screenshot taken from this app rather than an invented illustration.
     const p=await pg.locator('.dws-wheel').evaluate(e=>{const rs=[...e.querySelectorAll('[data-id]')],r=rs[0],step=rs[1].offsetTop-r.offsetTop;return {p:rs.length*step,d:step,x:Math.round(e.getBoundingClientRect().left+e.clientWidth/2),y:Math.round(e.getBoundingClientRect().top+e.clientHeight/2)};});
     await pg.mouse.move(p.x,p.y);await pg.mouse.wheel(0,p.p*2-p.d*3);await pg.waitForTimeout(200);await pg.locator('.dws-left').screenshot({path:process.env.YMM_STATION_CAPTURE.replace('.png','-rotated.png')});
    }else if(kind==='android'){const e=row('activity:wake-up');await e.evaluate(e=>{const w=e.closest('.ws-rail')||e.parentElement;w.scrollTo({left:e._mid-w.clientWidth/2,behavior:'instant'});});await pg.waitForTimeout(220);await pg.locator('.ws-station-wheel,.ws-wheel,.ws-rail').first().screenshot({path:process.env.YMM_STATION_CAPTURE.replace('.png','-mobile.png')});}
   }
   assert.deepEqual(h.errors,[]);console.log('PASS '+kind+': genuine source URLs for 8 ordered WAVE seeds; artist and missing/broken art; no guessed genre or audio.');
  }finally{await ctx.close();}
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
