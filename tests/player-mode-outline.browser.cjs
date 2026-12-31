'use strict';
// Real player buttons, offline API fixture and synthetic covers; no external music.
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {setup}=require('./mobile-home-stage.browser.cjs');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright'),engine=process.env.YMM_TEST_ENGINE||'chromium';
const captures=process.env.YMM_MODE_CAPTURES;
const tracks=['101','102','103'].map((id,i)=>({id,title:'Тестовый трек '+id,artist:'Тест',cover:'/img/mode-art-'+['dark','light','colour'][i]+'.svg',durationMs:180000,available:true}));
const shuffleIds=['#bshuf','#fshuf','#fmshuf'],repeatIds=['#brep','#frep','#fmrep'];
const opaque=c=>c!=='transparent'&&!/^rgba\([^)]*,\s*0(?:\.0+)?\)$/.test(c);
async function visual(pg,selector,kind,on){
 // Native styling may animate a hover/border/box-shadow for one frame.
 // Desktop bar and cover overlay have no selected ring; mobile keeps its own.
 await pg.waitForFunction(({selector,kind,on})=>{
  const e=document.querySelector(selector);if(!e)return false;
  const s=getComputedStyle(e),p=getComputedStyle(e,'::after'),c=kind==='bar'?p.borderTopColor:s.borderTopColor;
  const painted=c!=='transparent'&&!/^rgba\([^)]*,\s*0(?:\.0+)?\)$/.test(c);
  const visible=kind==='overlay'?s.boxShadow.includes('inset'):kind==='bar'?(p.borderTopStyle!=='none'&&p.borderTopWidth!=='0px'&&painted):painted;
  if(kind==='overlay'){
   const probe=document.createElement('span');probe.style.color='var(--acc)';e.append(probe);
   const accent=getComputedStyle(probe).color;probe.remove();
   const fg=getComputedStyle(document.querySelector('#full .f-ov .r2 .ovb:not(.big):not(#fshuf):not(#frep)')).color;
   const expected=on?(document.querySelector('#full').classList.contains('light-player')?fg:accent):'rgba(255, 255, 255, 0.72)';
   return !visible&&s.color===expected&&getComputedStyle(e.querySelector('.ic')).color===expected;
  }
  return kind==='bar'?!visible:visible===on;
 },{selector,kind,on});
 const v=await pg.locator(selector).evaluate((e,kind)=>{
  const s=getComputedStyle(e),p=getComputedStyle(e,'::after'),r=e.getBoundingClientRect();
  const probe=document.createElement('span');probe.style.color='var(--acc)';e.append(probe);
  const accent=getComputedStyle(probe).color;probe.remove();
  const fg=getComputedStyle(document.querySelector('#full .f-ov .r2 .ovb:not(.big):not(#fshuf):not(#frep)')).color;
  return {paint:kind==='bar'?p.borderTopColor:s.borderTopColor,width:kind==='bar'?p.borderTopWidth:s.borderTopWidth,shadow:s.boxShadow,overflow:s.overflow,w:r.width,h:r.height,color:s.color,accent,fg,light:document.querySelector('#full').classList.contains('light-player'),icon:getComputedStyle(e.querySelector('.ic')).color};
 },kind);
 if(kind==='overlay'){
  a.equal(v.shadow.includes('inset'),false,selector+' must have no selected outline');
  a.equal(v.width,'0px',selector+' must have no persistent border');
  a.equal(v.color,on?(v.light?v.fg:v.accent):'rgba(255, 255, 255, 0.72)',selector+' active icon follows the shared contextual foreground/accent; inactive icon is muted');
  a.equal(v.icon,v.color,selector+' icon inherits button color');
 }
 else if(kind==='bar')a.ok(v.width==='0px'||!opaque(v.paint),selector+' must have no selected ring in the bar');
 else {a.equal(v.width,'2px',selector+' consistent 2px outline');a.equal(opaque(v.paint),on,selector+' persistent ring');}
 return v;
}
async function modes(pg,shuffled,repeat){
 a.deepEqual(await pg.evaluate(({shuffleIds,repeatIds})=>({shuffle,repeat,
  sh:shuffleIds.map(id=>{const b=document.querySelector(id);return [b.classList.contains('on'),b.getAttribute('aria-pressed'),b.getAttribute('aria-label')]}),
  rp:repeatIds.map(id=>{const b=document.querySelector(id);return [b.classList.contains('on'),b.getAttribute('aria-pressed'),b.getAttribute('aria-label'),b.querySelector('.ic').dataset.i]})}),{shuffleIds,repeatIds}),
  {shuffle:shuffled,repeat,sh:shuffleIds.map(()=>[shuffled,String(shuffled),'Перемешать']),
   rp:repeatIds.map(()=>[repeat>0,String(repeat>0),['Повтор выключен','Повтор всех треков','Повтор одного трека'][repeat],repeat===2?'repeat1':'repeat'])});
}
async function click(pg,selector){await pg.locator(selector).click();await pg.mouse.move(8,8);}
async function snap(pg,profile,stage,selector){
 if(captures){fs.mkdirSync(captures,{recursive:true});await pg.locator(selector).screenshot({path:path.join(captures,profile+'-'+stage+'.png')});}
}
async function run(browser,profile){
 const {ctx,pg,errors}=await setup(browser,profile);
 try{
  const desktop=profile==='desktop';
  if(desktop)await pg.addInitScript(()=>{window.ymmDesktop={setWindowMaterial:async()=>({ok:true})};localStorage.setItem('ymm.setting.desktopBarStyle','1');});
  await pg.route('**/img/mode-art-*.svg',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="'+(r.request().url().includes('light')?'#ffffff':r.request().url().includes('colour')?'#436aaf':'#263346')+'"/></svg>'}));
  await pg.goto('https://ymm.test/');await pg.waitForFunction(()=>me?.uid==='12');await pg.waitForSelector('.startup-splash',{state:'detached'});
  await pg.evaluate(tracks=>{queue=tracks;queueNatural=queue.slice();qi=0;updateNow();if(innerWidth<900)openFull(false);},tracks);
  const sh=desktop?'#bshuf':'#fmshuf',rp=desktop?'#brep':'#fmrep',kind=desktop?'bar':'mobile',region=desktop?'#bar':'#full .f-secondary';
  await pg.locator(sh).waitFor();await modes(pg,false,0);
  const old=await visual(pg,sh,kind,false);await visual(pg,rp,kind,false);await snap(pg,profile,'off',region);
  await click(pg,sh);await modes(pg,true,0);
  const selected=await visual(pg,sh,kind,true);a.equal(selected.w,old.w);a.equal(selected.h,old.h);
  a.equal(await pg.evaluate(()=>cur_track().id),'101','mode button must not skip the current song');
  if(desktop){
   await pg.keyboard.press('Tab');await pg.locator(sh).focus();
   await pg.waitForFunction(()=>{const e=document.querySelector('#bshuf'),s=getComputedStyle(e);return e===document.activeElement&&s.outlineStyle==='solid'&&s.outlineOffset==='3px';});
   await visual(pg,sh,kind,true); // keyboard focus remains distinct from selection
  }
  await click(pg,rp);await modes(pg,true,1);await visual(pg,rp,kind,true);
  await snap(pg,profile,'shuffle-repeat-on',region);
  await click(pg,rp);await modes(pg,true,2);await visual(pg,rp,kind,true);
  await pg.evaluate(()=>{qi=queue.findIndex(t=>t.id==='102');updateNow();});
  if(desktop)await pg.waitForFunction(()=>document.querySelector('#bar').classList.contains('light-desktop-bar'));
  else await pg.waitForFunction(()=>document.querySelector('#full').classList.contains('light-mobile-player'));
  await modes(pg,true,2);
  if(desktop){
   // The bar remains ring-free; selected overlay icons use its light foreground.
   await visual(pg,sh,kind,true);await visual(pg,rp,kind,true);
   const v=await visual(pg,'#fshuf','overlay',true);a.equal(v.color,'rgb(255, 255, 255)');
   await visual(pg,'#frep','overlay',true);
  }else{
   await pg.waitForFunction(({sh,kind,expected})=>{
    const e=document.querySelector(sh);return getComputedStyle(e,kind==='bar'?'::after':null).borderTopColor===expected;
   },{sh,kind,expected:'rgb(18, 21, 26)'});
   const light=await visual(pg,sh,kind,true);await visual(pg,rp,kind,true);
   a.equal(light.paint,'rgb(18, 21, 26)','light artwork requires a dark ring');
  }
  await snap(pg,profile,'light-on',region);
  if(desktop){
   await pg.evaluate(()=>setSetting('desktopBarStyle',0));await pg.setViewportSize({width:1024,height:768});
   await modes(pg,true,2);await visual(pg,sh,kind,true);
   // Exercise the real cover's fullscreen entry point with both modes set.
   const order=await pg.evaluate(()=>({queue:queue.map(t=>t.id),natural:queueNatural.map(t=>t.id),current:cur_track().id}));
   async function openDesktopFull(){
    await pg.locator('#bar .bcover').hover();await pg.locator('#bar .bcover .bfs').click();
    await pg.locator('#full.on').waitFor();
   }
   async function hoverCover(show){
    if(show)await pg.locator('#fcover').hover();
    else{const r=await pg.locator('#fcover').boundingBox();a.ok(r&&(8<r.x||8<r.y||8>r.x+r.width||8>r.y+r.height));await pg.mouse.move(8,8);}
    await pg.waitForFunction(show=>{const opacity=Number(getComputedStyle(document.querySelector('#fcover .f-ov')).opacity);return show?opacity>=.99:opacity<=.01},show);
    await modes(pg,true,2);
    // Hover may hide the overlay, but does not clear either selected state.
    await visual(pg,'#fshuf','overlay',true);await visual(pg,'#frep','overlay',true);
   }
   await openDesktopFull();await hoverCover(true);
   await snap(pg,profile,'fullscreen-light-white','#fcover');
   await hoverCover(false);
   await pg.keyboard.press('Tab');await pg.locator('#fshuf').focus();
   await pg.waitForFunction(()=>{const e=document.querySelector('#fshuf'),s=getComputedStyle(e),o=getComputedStyle(document.querySelector('#fcover .f-ov'));return e===document.activeElement&&s.outlineStyle==='solid'&&s.outlineWidth==='2px'&&Number(o.opacity)>=.99;});
   await visual(pg,'#fshuf','overlay',true);
   await pg.locator('#fshuf').evaluate(e=>e.blur());
   await hoverCover(false);await hoverCover(true);
   // Test both repeat glyphs in the actual fullscreen overlay with light artwork.
   await pg.locator('#frep').click();await modes(pg,true,0);await visual(pg,'#frep','overlay',false);
   await pg.locator('#frep').click();await modes(pg,true,1);await visual(pg,'#frep','overlay',true);
   await pg.locator('#frep').click();await modes(pg,true,2);await visual(pg,'#frep','overlay',true);
   // The same contextual color must remain correct when the real track's cover changes.
   await pg.evaluate(()=>{qi=queue.findIndex(t=>t.id==='101');updateNow();});
   await pg.waitForFunction(()=>!document.querySelector('#full').classList.contains('light-player'));
   await hoverCover(true);await snap(pg,profile,'fullscreen-dark-gold','#fcover');
   await pg.evaluate(()=>document.documentElement.style.setProperty('--acc','#fff'));
   await hoverCover(true);await snap(pg,profile,'fullscreen-dark-white-accent','#fcover');
   const darkCover=await pg.locator('#full').evaluate(e=>e.style.getPropertyValue('--cover-color'));
   await pg.evaluate(()=>{qi=queue.findIndex(t=>t.id==='103');updateNow();document.documentElement.style.setProperty('--acc','#78c7ff');});
   await pg.waitForFunction(darkCover=>{const c=document.querySelector('#full').style.getPropertyValue('--cover-color');return c&&c!==darkCover&&String(cur_track().id)==='103'},darkCover);
   await hoverCover(true);await snap(pg,profile,'fullscreen-custom-accent','#fcover');
   await pg.evaluate(()=>{qi=queue.findIndex(t=>t.id==='102');updateNow();document.documentElement.style.removeProperty('--acc');});
   await pg.waitForFunction(()=>document.querySelector('#full').classList.contains('light-player'));
   await hoverCover(true);
   await pg.locator('#full .f-close').click();await pg.locator('#full.on').waitFor({state:'hidden'});
   await modes(pg,true,2);await visual(pg,sh,kind,true);await visual(pg,rp,kind,true);
   await openDesktopFull();await hoverCover(true);
   if(captures)await pg.locator('#toast').waitFor({state:'hidden'});
   await snap(pg,profile,'fullscreen-reopened-both-on','#full');
   // The cover-only and lyrics layouts must use the identical selected modes.
   await pg.locator('#flytoggle').click();await hoverCover(true);await hoverCover(false);await hoverCover(true);
   await snap(pg,profile,'fullscreen-cover-only-both-on','#full');
   await snap(pg,profile,'overlay-on','#fcover');
   a.deepEqual(await pg.evaluate(()=>({queue:queue.map(t=>t.id),natural:queueNatural.map(t=>t.id),current:cur_track().id})),order,'opening, hovering, closing and changing fullscreen layout must not alter queue or modes');
   await pg.locator('#fshuf').click();await modes(pg,false,2);await visual(pg,'#fshuf','overlay',false);
   await pg.locator('#frep').click();await modes(pg,false,0);await visual(pg,'#frep','overlay',false);
   await pg.locator('#full .f-close').click();await pg.locator('#full.on').waitFor({state:'hidden'});
   await visual(pg,sh,kind,false);await visual(pg,rp,kind,false);
  }else{
   await pg.locator('#full .f-close').click();await pg.locator('#full.on').waitFor({state:'hidden'});
   await pg.evaluate(()=>openFull(false));await pg.locator(sh).waitFor();await modes(pg,true,2);await visual(pg,sh,kind,true);
   await click(pg,sh);await modes(pg,false,2);await visual(pg,sh,kind,false);
   await click(pg,rp);await modes(pg,false,0);await visual(pg,rp,kind,false);
  }
  a.equal(await pg.evaluate(()=>cur_track().id),'102');
  a.deepEqual(await pg.evaluate(()=>queue.map(t=>t.id)),tracks.map(t=>t.id),'shuffle round trip restores natural order');
  a.deepEqual(errors,[]);
  console.log(profile,'ring-free desktop controls, shared contextual fullscreen color, initial/active/off ARIA, light art, refresh and queue roundtrip PASS');
 }finally{await ctx.close();}
}
(async()=>{const executable=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;const b=await pw[engine].launch(executable?{executablePath:executable}:{});try{for(const profile of ['desktop','iphone','android'])await run(b,profile);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
