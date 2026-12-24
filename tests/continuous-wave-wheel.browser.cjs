'use strict';
// Verified against the original wheel: finite ordered recommendations, cyclic
// presentation only. Test scroll and navigation without ever starting a track.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright'),{setup}=require('./mobile-home-stage.browser.cjs');
const {publicWheelRows,officialWheelRows}=require('../src/yandex/official-wave-wheel');
const uri='https://avatars.mds.yandex.net/get-music-misc/70850/fixture.art/%%';
const sample=(seed,name,description='')=>({type:'WAVE',data:{wave:{name,seeds:[seed],description},agent:{cover:{uri,color:'#F53700'}}}});
const compound=sample('genre:combo','Тестовая составная волна');compound.data.wave.seeds.push('mood:other');
const standard=publicWheelRows();
const items=[...standard,...officialWheelRows({items:[
  sample('artist:91','Тестовый артист в стиле','Моя волна по артисту'),
  sample('artistOnly:92','Тестовый артист','Моя волна — треки исполнителя'),
  sample('user:onyourwave','Назад к привычному'),sample('user:onyourwave','Встряхнуть Мою волну'),
  {type:'SETTING',id:'s',data:{title:'Настройки волны',cover:{uri}}},
  {type:'ALBUM',id:'a',data:{album:{id:42,title:'Тестовый альбом',coverUri:uri}}},compound,
  {type:'PROMO_LINK',id:'p',data:{title:'Тестовая внешняя рекомендация',action:{weblink:'https://example.invalid/'},cover:{uri}}}
]})];
const unavailable=items.find(r=>r.id.startsWith('combo:')).id;
const image='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><path d="M5 5h90v90H5z" fill="#6c45af"/></svg>';
(async()=>{
 const engine=process.env.YMM_TEST_ENGINE||'chromium',executable=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;
 const browser=await pw[engine].launch(executable?{executablePath:executable}:{});
 try{for(const kind of ['desktop','android','iphone']){
  const desktop=kind==='desktop',h=await setup(browser,kind),{ctx,pg}=h;
  try{
   h.empty=true;let fetches=0;
   await pg.addInitScript(d=>localStorage.setItem(d?'ymm.desktop-wave.v1.12':'ymm.mobile-home.v1.12','1'),desktop);
   await pg.route('**/api/stations*',r=>{if(!new URL(r.request().url()).searchParams.get('view'))return r.fallback();fetches++;return r.fulfill({json:{ok:true,items}});});
   await pg.route('**/api/img?*',r=>r.fulfill({contentType:'image/svg+xml',body:image}));
   await pg.goto('https://ymm.test/');const wheel=pg.locator(desktop?'.dws-wheel':'.ws-rail'),logical=wheel.locator('[data-id]'),row=id=>logical.filter({hasText:items.find(x=>x.id===id)?.name||''});
   await logical.nth(items.length-1).waitFor({state:'attached'});
   const wanted=items.map(x=>x.id);
   assert.deepEqual(await logical.evaluateAll(e=>e.map(x=>x.dataset.id)),wanted,'all semantic rows once, in source order');
   assert.equal(await wheel.locator('[aria-hidden=true][data-id]').count(),0);
   const ghosts=desktop?'.dws-station[aria-hidden=true]':'.ws-station[aria-hidden=true]';
   assert.equal(await wheel.locator(ghosts).count(),items.length*2,'two bounded visual copies, not new recommendations');
   assert.equal(await wheel.locator(ghosts+'[tabindex="-1"]').count(),items.length*2);
   assert.equal(await pg.evaluate(()=>Boolean(cur_track())),false);
   const axis=desktop?'Y':'X',before=await wheel.evaluate((e,axis)=>{
     const rows=[...e.querySelectorAll('[data-id]')],r=rows[0],last=rows[1],vertical=axis==='Y';
     const at=vertical?r.offsetTop+r.offsetHeight/2-e.clientHeight/2:r.offsetLeft+r.offsetWidth/2-e.clientWidth/2;
     const step=vertical?last.offsetTop-r.offsetTop:last.offsetLeft-r.offsetLeft;
     if(vertical)e.scrollTop=at;else e.scrollLeft=at;
     return {at,step,period:rows.length*step,x:Math.round(e.getBoundingClientRect().left+e.clientWidth/2),y:Math.round(e.getBoundingClientRect().top+e.clientHeight/2)};
   },axis);
   let count=h.waves;
   if(desktop){
    await pg.mouse.move(before.x,before.y);
    // Complete more than two full revolutions in each direction and maintain
    // the exact fractional position on an ordinary wheel notch.
    for(const delta of [before.period*3+before.step,before.period*2+before.step*2,-before.period*4-before.step*2,-before.period-before.step]){
      await pg.mouse.wheel(0,delta);await pg.waitForTimeout(100);
      assert.equal(await logical.count(),items.length);
    }
    await pg.waitForFunction(a=>Math.abs(document.querySelector('.dws-wheel').scrollTop-a)<3,before.at);
   }else{
    // Native mobile horizontal scroll -> recycled position after scrollend,
    // including the opposite ghost copy.
    for(const offset of [before.period,-before.period]){
      await wheel.evaluate((e,[at,offset])=>{e.scrollTo({left:at+offset,behavior:'instant'});},[before.at,offset]);await pg.waitForFunction(a=>Math.abs(document.querySelector('.ws-rail').scrollLeft-a)<4,before.at,{timeout:3500});
    }
   }
   assert.equal(fetches,1,'scroll never reloads recommendations');assert.equal(h.waves,count,'scroll never loads another track');
   await logical.first().focus();
   await pg.keyboard.press(desktop?'ArrowUp':'ArrowLeft');assert.equal(await pg.evaluate(()=>document.activeElement?.dataset.id),wanted.at(-1));
   await pg.keyboard.press(desktop?'ArrowDown':'ArrowRight');assert.equal(await pg.evaluate(()=>document.activeElement?.dataset.id),wanted[0]);
   const combo=logical.filter({hasText:'Тестовая составная волна'});
   assert.equal(await combo.getAttribute('aria-disabled'),'true');await combo.focus();await pg.keyboard.press('Enter');assert.equal(h.waves,count,'multi-seed card must never play a false replacement station');
   assert.equal(await logical.filter({hasText:'Тестовая внешняя рекомендация'}).getAttribute('aria-disabled'),'true');
   // The setting has a safe existing destination, not a radio ID.
   await logical.filter({hasText:'Настройки волны'}).click();await pg.locator('#settingsPage').waitFor();
   assert.equal(h.waves,count);assert.equal(await pg.evaluate(()=>Boolean(cur_track())),false);
   assert.deepEqual(h.errors,[]);
   console.log(kind+' '+engine+': source cards/order, all unique aria rows, wrap both directions, no scroll fetch, focus wrap, no wrong playback PASS');
  }finally{await ctx.close();}
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
