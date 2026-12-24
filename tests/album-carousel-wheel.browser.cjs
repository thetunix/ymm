'use strict';
// The production artist/settings pages; only the network catalog is a fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.YMM_PLAYWRIGHT || 'playwright');
const origin = 'https://ymm.test', root = path.join(__dirname, '../public');
const artist = {id:'51',name:'Fixture Artist'};
const albums = Array.from({length:16}, (_, n) => ({id:String(100+n), title:'Album '+n, artist:artist.name, artistId:artist.id, artistList:[artist], type:'album', year:2020+n%5}));
const pending=albums.map((a,i)=>({...a,id:String(800+i),title:'Запланированный '+i,upcoming:true,available:false,presaved:true,releaseDate:'2099-12-25'}));
const tracks=Array.from({length:28},(_,i)=>({id:String(1000+i),title:'Тест '+i,artist:'Исполнитель',durationMs:120000}));
const similar = Array.from({length:16}, (_, n) => ({id:String(n+60),name:'Artist '+n}));
function api(pathname) {
  if(pathname==='/api/me') return {me:{uid:'42'}, stats:{}};
  if(pathname==='/api/artist') return {info:{artist, albums, alsoAlbums:albums, similar, popularTracks:[]}};
  if(pathname==='/api/artist/albums') return {items:albums, hasMore:false};
  if(pathname==='/api/searchall')return {artists:[],albums:pending,tracks};
  if(pathname==='/api/collection/albums')return {items:albums};
  if(pathname==='/api/library')return {items:tracks.slice(0,8),total:28};
  if(pathname==='/api/presaves')return {account:'42',upcoming:[],released:[]};
  if(pathname==='/api/search/landing') return {blocks:[{type:'more-new',title:'Новые альбомы',items:albums.map(a=>({...a,entityType:'album'}))},{type:'personal-playlists',title:'Плейлисты',items:albums.map(a=>({...a,entityType:'playlist'}))},{type:'other',title:'Ещё',items:albums.map(a=>({...a,entityType:'playlist'}))}]};
  return {items:[],ids:[],blocks:[]};
}
async function fixtures(context){
  await context.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
    if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:true,...api(u.pathname)}});
    const file=path.join(root,u.pathname==='/'?'app.html':u.pathname);
    try{await fs.access(file);}catch{return r.fulfill({status:404});}
    return r.fulfill({path:file});
  });
}
async function ready(page){
  await page.waitForFunction(()=>typeof me!=='undefined'&&me);
  await page.locator('.startup-splash').waitFor({state:'detached',timeout:15000});
}
async function enterArtist(page){
  await page.evaluate(id=>openArtist(id),artist.id);
  await page.locator('#alb > .album-card').first().waitFor();
}
const parentTop=page=>page.locator('#content').evaluate(e=>e.scrollTop);
const left=row=>row.evaluate(el=>el.scrollLeft);
async function over(row){
  await row.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await row.hover();
}
// Listen after the application. Receiving an uncancelled trusted event AND observing
// #content move proves native wheel pass-through, not JS imitating a page scroll.
async function expectPageWheel(page, row,delta=200){
  await over(row);const x=await left(row),y=await parentTop(page);
  await page.evaluate(()=>{window.albumTestWheel=null;document.addEventListener('wheel',e=>{
    window.albumTestWheel={prevented:e.defaultPrevented,trusted:e.isTrusted};
  },{once:true,passive:true});});
  await page.mouse.wheel(0,delta);
  await page.waitForFunction(()=>window.albumTestWheel);
  assert.deepEqual(await page.evaluate(()=>window.albumTestWheel),{prevented:false,trusted:true},'vertical wheel on an opted-out album rail must not be captured');
  await page.waitForFunction(([y,dir])=>(document.getElementById('content').scrollTop-y)*dir>8,[y,Math.sign(delta)]);
  assert.equal(await left(row),x,'vertical wheel must not move this album row');
}
async function settings(page){
  await page.locator('#side [data-v="settings"]').click();
  await page.getByRole('button',{name:'Приложение',exact:true}).click();
  return page.getByRole('checkbox',{name:/Прокрутка альбомов колёсиком мыши/});
}
async function run(){
  const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});
  try{
    const motion=process.env.YMM_TEST_MOTION||'no-preference';
    const desktop=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:motion});await fixtures(desktop);
    const p=await desktop.newPage();p.setDefaultTimeout(10000);const errors=[];p.on('pageerror',e=>errors.push(String(e)));
    await p.goto(origin+'/',{waitUntil:'domcontentloaded'});await ready(p);
    let toggle=await settings(p);assert(await toggle.isChecked(),'default must preserve wheel navigation');
    await enterArtist(p);const row=p.locator('#alb');await over(row);let y=await parentTop(p);
    await p.mouse.wheel(0,150);await p.waitForFunction(()=>document.getElementById('alb').scrollLeft>12);assert.equal(await parentTop(p),y);
    toggle=await settings(p);await toggle.uncheck();assert.equal(await p.evaluate(()=>localStorage.getItem('ymm.setting.albumWheelScroll')),'0');
    await enterArtist(p);await expectPageWheel(p,row); // Newly changed UI preference, no reload.
    await p.reload({waitUntil:'domcontentloaded'});await ready(p);assert(!await (await settings(p)).isChecked(),'persists through a reload');
    await enterArtist(p);await expectPageWheel(p,row);
    const nav=p.locator('h2').filter({hasText:'Популярные альбомы'});
    await nav.getByRole('button',{name:'Листать вперёд',exact:true}).click();await p.waitForFunction(()=>document.getElementById('alb').scrollLeft>100);
    await nav.getByRole('button',{name:'Листать назад',exact:true}).click();await p.waitForFunction(()=>document.getElementById('alb').scrollLeft<3);
    await over(row);await p.mouse.wheel(320,0);await p.waitForFunction(()=>document.getElementById('alb').scrollLeft>25);
    const offState=await desktop.storageState();
    // The preference applies to albums only; another type of shelf still has its existing behavior.
    const nonAlbums=p.locator('#sim');await over(nonAlbums);y=await parentTop(p);
    await p.mouse.wheel(0,150);await p.waitForFunction(()=>document.getElementById('sim').scrollLeft>10);assert.equal(await parentTop(p),y);
    await p.locator('#side [data-v="search"]').click();
    const searchAlbums=p.locator('.search-section-more-new [data-album-rail]');await searchAlbums.waitFor();await expectPageWheel(p,searchAlbums);
    // A row entirely composed of locked releases has no ordinary .album-card.
    // Previously it captured the mouse at its horizontal boundary and froze the page.
    await p.locator('#q').fill('ожидаемые');
    const pendingRow=p.locator('#content .row').filter({has:p.locator('[data-presave-card]')});
    await pendingRow.waitFor();await pendingRow.evaluate(e=>{e.scrollLeft=e.scrollWidth;});
    await expectPageWheel(p,pendingRow);
    // The favorite albums route nests its rail inside a tab panel, separate from the heading.
    await p.locator('#side [data-v="collection"]').click();
    const favorites=p.locator('.desktop-collection section').filter({has:p.getByRole('heading',{name:/Любимые альбомы/})});
    const favoriteRow=favorites.locator('.row');await favoriteRow.locator('.album-card').first().waitFor();
    await expectPageWheel(p,favoriteRow,-180);
    const next=favorites.getByRole('button',{name:'Листать вперёд',exact:true});await next.click();
    await p.waitForFunction(()=>document.querySelector('.desktop-collection .album-card').parentElement.scrollLeft>100);
    await favorites.getByRole('button',{name:'Листать назад',exact:true}).click();
    await p.waitForFunction(()=>document.querySelector('.desktop-collection .album-card').parentElement.scrollLeft<3);
    await (await settings(p)).check();await enterArtist(p);await over(row);await p.mouse.wheel(0,150);await p.waitForFunction(()=>document.getElementById('alb').scrollLeft>15);
    if(motion!=='reduce'){
      // Flip the preference on the same live row during a real wheel burst. Its old RAF
      // must not keep pulling the shelf horizontally after the user turns it off.
      await p.waitForFunction(()=>!document.getElementById('alb')._wheelFrame);
      await row.evaluate(e=>{e.scrollLeft=0;});
      await over(row);
      await p.evaluate(()=>document.addEventListener('wheel',()=>setSetting('albumWheelScroll',0),{once:true,passive:true}));
      await p.mouse.wheel(0,300);await p.waitForFunction(()=>getSetting('albumWheelScroll')===0);
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
      assert.equal(await left(row),0,'an opt-out cancels any in-flight conversion to horizontal movement');
      await expectPageWheel(p,row);
    }
    // Touch input is dispatched natively by Chromium against the real mobile artist route.
    const phone=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,storageState:offState,reducedMotion:'reduce'});await fixtures(phone);
    const m=await phone.newPage();m.setDefaultTimeout(10000);m.on('pageerror',e=>errors.push(String(e)));await m.goto(origin+'/',{waitUntil:'domcontentloaded'});await ready(m);await enterArtist(m);
    await m.locator('#alb').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
    const rect=await m.locator('#alb').boundingBox(), sy=Math.round(rect.y+rect.height*.5),start=Math.round(rect.x+rect.width*.8);
    const session=await phone.newCDPSession(m);await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y:sy}]});
    for(let i=1;i<=9;i++)await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start-i*18,y:sy}]});
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await m.waitForFunction(()=>document.getElementById('alb').scrollLeft>15);
    assert.deepEqual(errors,[]);console.log('PASS ('+motion+'): default on, persisted off, uncancelled trusted wheel and native page scroll on artist, favorite and all-presave search shelves, nested collection arrows, horizontal trackpad, other shelves untouched, re-enable, mobile finger swipe.');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
