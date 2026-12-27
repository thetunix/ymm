// Exercise the real track-row entry point with isolated storage and inert fixtures.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),fss=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const root=path.join(__dirname,'../public');
const iconData=Object.fromEntries(JSON.parse(fss.readFileSync(path.join(root,'../icons.json'),'utf8')).filter(x=>x?.id&&x.svg&&!/_clip\d/.test(x.id)).map(x=>[x.id,{v:x.viewBox,p:x.svg.replace(/^<svg[^>]*>/,'').replace(/<\/svg>$/,'')}]));
const cover='<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#292439"/><stop offset="1" stop-color="#bf6656"/></linearGradient></defs><rect width="160" height="160" rx="8" fill="url(#a)"/><g fill="none" stroke="#f6dbbf" transform="rotate(-24 80 80)"><ellipse cx="80" cy="99" rx="79" ry="35" stroke-width="12"/><ellipse cx="80" cy="99" rx="64" ry="24" stroke-width="2"/><ellipse cx="80" cy="99" rx="48" ry="13" stroke-width="2"/></g><circle cx="105" cy="43" r="13" fill="#ffe8b5"/></svg>';
const track={id:'12345678901234567',title:'Демо-трек',artist:'Демо-исполнитель',artistId:'91',albumId:'88',cover:'/img/density-demo.svg',durationMs:1000,available:true,catalogAvailable:true,sharedReplacement:true,sharedReplacementEnabled:true,sourceUrl:'https://music.yandex.ru/track/12345678901234567'};
const required=['act_unlike()','act_wave_track()','act_download()','act_share()','act_playnext()','act_addqueue()','act_playlist()','act_album()','act_artist()','act_lyrics()','act_info()','act_share_yandex()','act_dislike()','act_toggle_replace()','act_toggle_uncensored_track()','act_local_export()','act_edit_track()'];
async function fixture(browser,viewport,touch=false){
 const page=await browser.newPage({viewport,deviceScaleFactor:1,hasTouch:touch});
 const errors=[],media=[],writes=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());if(r.request().resourceType()==='media'||/\/api\/(?:stream|download)/.test(u.pathname)){media.push(u.pathname);return r.abort();}
  if(u.hostname==='raw.githubusercontent.com'&&u.pathname.endsWith('/custom_tracks.json'))return r.fulfill({json:{tracks:{},uploads:{},albums:{}},headers:{'access-control-allow-origin':'*'}});
  if(u.hostname!=='ymm.test')return r.abort();
  if(u.pathname==='/js/original-icons.js')return r.fulfill({contentType:'text/javascript',body:'window.YM_ORIGINAL_ICONS='+JSON.stringify(iconData)+';'});
  if(u.pathname==='/img/density-demo.svg')return r.fulfill({contentType:'image/svg+xml',body:cover});
  if(u.pathname.startsWith('/api/')){
    if(r.request().method()!=='GET'&&u.pathname!=='/api/np')writes.push(r.request().method()+' '+u.pathname);
    if(u.pathname==='/api/me')return r.fulfill({json:{ok:true,me:{uid:'123',name:'Fixture',admin:true}}});
    if(u.pathname==='/api/track')return r.fulfill({json:{ok:true,track}});
    if(u.pathname==='/api/uncensored/available')return r.fulfill({json:{ok:true,available:true}});
    return r.fulfill({json:{ok:true,items:[],ids:[],blocks:[]}});
  }
  const file=path.join(root,u.pathname==='/'?'app.html':u.pathname);try{await fs.access(file);return r.fulfill({path:file});}catch{return r.fulfill({status:404});}
 });
 await page.goto('https://ymm.test/',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.ymmTrackMenu&&typeof me!=='undefined'&&me?.uid==='123');
 await page.waitForTimeout(800);
 await page.evaluate(async track=>{
  localStorage.setItem('ymm.setting.desktopMaterial','0');localStorage.setItem('ymm.setting.desktopFullTranslucent','0');applySettings();
  await window.ymmLocalAudio.init('123');await window.ymmLocalAudio.put(track.id,new File(['fixture, not music'],'fixture.wav',{type:'audio/wav'}));
  localStorage.setItem('ymm.setting.uncensoredTracks','1');const shared=window.ymmSharedLibrary;if(shared?.cachedChanges){const orig=shared.cachedChanges.bind(shared);shared.cachedChanges=id=>String(id)===track.id?{audio:true}:orig(id);}
  const c=document.getElementById('content');c.innerHTML='<div style="padding-top:90px" id="densityRow"></div>';_likes.add(track.id);renderTracks(document.getElementById('densityRow'),[track]);
 },track);
 return {page,errors,media,writes};
}
async function open(page){
 await page.evaluate(()=>{closeSheet();document.querySelector('#densityRow .tr .mbtn').click();});
 await page.waitForSelector('#sheet.track-menu-v.on');await page.waitForSelector('#sheet [data-uncensored-track]:not([hidden])');
 await page.waitForTimeout(500);
 await page.evaluate(()=>{const s=document.getElementById('sheet');s.querySelector('.tm-scroll').scrollTop=0;document.activeElement?.blur();if(sheetAnchor&&s.classList.contains('track-popover'))positionTrackPopover(s,sheetAnchor);});
}
async function sizes(page){return page.evaluate(()=>{
 const s=document.getElementById('sheet'),sc=s.querySelector('.tm-scroll'),r=s.getBoundingClientRect(),scroll=sc.getBoundingClientRect();
 const buttons=[...s.querySelectorAll('button.sit-toggle')],rows=[...s.querySelectorAll('button.sit:not(.tm-tile)')];
 return {w:Math.round(r.width),h:Math.round(r.height),scroll:sc.scrollHeight-sc.clientHeight,toggles:buttons.map(b=>{const x=b.getBoundingClientRect();return x.top>=scroll.top-1&&x.bottom<=scroll.bottom+1}),actions:[...s.querySelectorAll('button[onclick]')].map(b=>b.getAttribute('onclick')).sort(),horizontal:sc.scrollWidth-sc.clientWidth,footer:s.querySelector('.tm-footer').getBoundingClientRect().bottom<=r.bottom+1,bounds:r.top>=-1&&r.bottom<=innerHeight+1&&r.left>=-1&&r.right<=innerWidth+1,minRow:Math.min(...rows.map(b=>b.getBoundingClientRect().height)),cssMinRow:Math.min(...rows.map(b=>parseFloat(getComputedStyle(b).minHeight))),fine:matchMedia('(hover:hover) and (pointer:fine)').matches};
 });}
const selector=fn=>'#sheet button[onclick="'+fn+'"]';
async function reachable(page,fn){const b=page.locator(selector(fn));await b.focus();await page.waitForTimeout(70);assert(await b.evaluate(e=>{const r=e.getBoundingClientRect(),sc=e.closest('.tm-scroll');return !sc||r.bottom<=sc.getBoundingClientRect().bottom+1&&r.top>=sc.getBoundingClientRect().top-1}),fn+' is hidden or obscured');}
(async()=>{
 const engine=process.env.YMM_BROWSER==='webkit'?webkit:chromium;
 const browser=await engine.launch({executablePath:engine===chromium?process.env.YMM_CHROMIUM:undefined,args:engine===chromium?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]});
 try{
  const {page,errors,media,writes}=await fixture(browser,{width:1280,height:720});
  for(const height of [720,600,480]){
   await page.setViewportSize({width:1280,height});await open(page);const m=await sizes(page);
   assert.equal(await page.locator('#sheet').getAttribute('data-track-menu-style'),'2');assert.deepEqual(m.actions,required.slice().sort());
   assert(m.fine&&Math.abs(m.w-302)<=2&&m.horizontal<=1&&m.footer&&m.bounds&&m.minRow>=24,JSON.stringify({height,m}));assert.equal(m.toggles.length,2);
   if(height>=600){assert(m.h<=500&&m.toggles.every(Boolean),JSON.stringify({height,m}));if(height===720&&process.env.YMM_MENU_SCREENSHOT)await page.locator('#sheet').screenshot({path:process.env.YMM_MENU_SCREENSHOT,animations:'disabled'});}
   for(const fn of required)await reachable(page,fn);
   await page.keyboard.press('Escape');assert.equal(await page.locator('#sheet.on').count(),0);
   console.log(engine.name(),height,JSON.stringify({w:m.w,h:m.h,scroll:m.scroll,toggles:m.toggles}));
  }
  // Exercise both genuine switches at the smallest desktop viewport. Never play audio.
  for(const [fn,enabled] of [['act_toggle_uncensored_track()',true],['act_toggle_replace()',true],['act_toggle_uncensored_track()',false],['act_toggle_replace()',false]]){
   await open(page);const b=page.locator(selector(fn));assert.equal(await b.getAttribute('aria-pressed'),String(enabled));await reachable(page,fn);await b.click();await page.waitForSelector('#sheet.on',{state:'hidden'});
   await page.waitForFunction(({fn,id,enabled})=>fn==='act_toggle_replace()'?window.ymmLocalAudio.has(id)!==enabled:libraryOverridesAllowed(id)!==enabled,{fn,id:track.id,enabled});
  }
  // Other style choices are still the original full-density layouts.
  await page.setViewportSize({width:1280,height:720});
  for(const [style,width] of [[1,360],[3,380],[4,348],[5,548]]){
   await page.evaluate(v=>setSetting('trackMenuStyle',v),style);await open(page);const m=await sizes(page);
   assert.equal(await page.locator('#sheet').getAttribute('data-track-menu-style'),String(style));assert(Math.abs(m.w-width)<=2&&m.minRow>=34&&m.bounds&&m.footer&&m.horizontal<=1,JSON.stringify({style,m}));
  }
  // Change actual Settings select (not only a direct storage write), then reopen the real menu.
  await page.evaluate(()=>{closeSheet();setSetting('trackMenuStyle',2);showSettings();});
  const sizeControl=page.locator('[data-setting-key="trackMenuSize"] select');
  assert.equal(await sizeControl.inputValue(),'1');assert.equal(await sizeControl.locator('option').count(),3);
  await sizeControl.selectOption('3');assert.equal(await page.locator('#trackMenuPreview').getAttribute('data-size'),'3');
  assert.equal(await page.evaluate(()=>localStorage.getItem('ymm.setting.trackMenuSize')),'3');
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.ymmTrackMenu&&me?.uid==='123');
  await page.waitForTimeout(1200);assert.equal(await page.evaluate(()=>getSetting('trackMenuSize')),3);await page.evaluate(()=>showSettings());assert.equal(await sizeControl.inputValue(),'3');
  await page.evaluate(async track=>{await window.ymmLocalAudio.init('123');const shared=window.ymmSharedLibrary;if(shared?.cachedChanges){const orig=shared.cachedChanges.bind(shared);shared.cachedChanges=id=>String(id)===track.id?{audio:true}:orig(id);}const c=document.getElementById('content');c.innerHTML='<div style="padding-top:90px" id="densityRow"></div>';_likes.add(track.id);renderTracks(c.querySelector('#densityRow'),[track]);},track);
  await page.setViewportSize({width:1280,height:720});
  for(const style of [1,2,3,4,5]){
   let previous=null, actions=null;
   for(const size of [1,2,3]){
    await page.evaluate(([style,size])=>{setSetting('trackMenuStyle',style);setSetting('trackMenuSize',size);},[style,size]);await open(page);const m=await sizes(page);
    assert.equal(await page.locator('#sheet').getAttribute('data-track-menu-size'),String(size));
    assert(m.bounds&&m.footer&&m.horizontal<=1&&m.toggles.length===2,JSON.stringify({style,size,m}));
    if(previous){assert(m.w>previous.w&&m.minRow>previous.minRow,JSON.stringify({style,size,m,previous}));assert.deepEqual(m.actions,actions);}
    else actions=m.actions;
    await reachable(page,'act_toggle_replace()');await reachable(page,'act_toggle_uncensored_track()');
    if(style===2&&size===3&&process.env.YMM_MENU_LARGE_SCREENSHOT){await page.evaluate(()=>{document.activeElement?.blur();document.querySelector('#sheet .tm-scroll').scrollTop=0;});await page.locator('#sheet').screenshot({path:process.env.YMM_MENU_LARGE_SCREENSHOT,animations:'disabled'});}
    await page.keyboard.press('Escape');assert.equal(await page.locator('#sheet.on').count(),0);previous=m;
   }
  }
  await page.evaluate(()=>{setSetting('trackMenuStyle',2);setSetting('trackMenuSize',3);});await page.setViewportSize({width:960,height:480});await open(page);const big=await sizes(page);assert(big.bounds&&big.footer&&big.scroll>0&&big.horizontal<=1);for(const fn of required)await reachable(page,fn);await page.keyboard.press('Escape');
  await page.evaluate(()=>{localStorage.setItem('ymm.setting.trackMenuSize','99');});assert.equal(await page.evaluate(()=>getSetting('trackMenuSize')),1);
  assert.deepEqual(errors,[]);assert.deepEqual(media,[]);assert.deepEqual(writes,[]);await page.close();
  // Touch layouts must not shrink as a consequence of the desktop density change.
  for(const viewport of [{width:390,height:844},{width:1024,height:720}]){
   const mobile=await fixture(browser,viewport,true);await open(mobile.page);const m=await sizes(mobile.page);
   assert(!m.fine&&m.cssMinRow>=38&&m.minRow>=37&&m.w>302&&m.bounds&&m.footer&&m.horizontal<=1,JSON.stringify({viewport,m}));
   if(viewport.width===390)assert(m.cssMinRow>=44&&m.minRow>=43);
   for(const fn of ['act_toggle_replace()','act_toggle_uncensored_track()'])await reachable(mobile.page,fn);
   for(const size of [2,3]){await mobile.page.evaluate(v=>setSetting('trackMenuSize',v),size);await open(mobile.page);const grown=await sizes(mobile.page);assert(grown.cssMinRow>=48&&grown.minRow>=47&&grown.bounds&&grown.footer&&grown.horizontal<=1,JSON.stringify({viewport,size,grown}));for(const fn of ['act_toggle_replace()','act_toggle_uncensored_track()'])await reachable(mobile.page,fn);await mobile.page.keyboard.press('Escape');}
   assert.deepEqual(mobile.errors,[]);assert.deepEqual(mobile.media,[]);assert.deepEqual(mobile.writes,[]);await mobile.page.close();
  }
  console.log(engine.name(),'desktop Mini density, switches, 4 unchanged styles, mobile/touch PASS');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
