'use strict';
// The production artist/settings pages; only the network catalog is a fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.YMM_PLAYWRIGHT || 'playwright');
const origin = 'https://ymm.test', root = path.join(__dirname, '../public');
const artist = {id:'51',name:'Fixture Artist'};
const albums = Array.from({length:16}, (_, n) => ({id:String(100+n), title:'Album '+n, artist:artist.name, artistId:artist.id, artistList:[artist], type:'album', year:2020+n%5}));
const similar = Array.from({length:16}, (_, n) => ({id:String(n+60),name:'Artist '+n}));
function api(pathname) {
  if(pathname==='/api/me') return {me:{uid:'fixture'}, stats:{}};
  if(pathname==='/api/artist') return {info:{artist, albums, alsoAlbums:albums, similar, popularTracks:[]}};
  if(pathname==='/api/artist/albums') return {items:albums, hasMore:false};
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
async function expectPageWheel(page, row){
  await over(row);const x=await left(row),y=await parentTop(page);
  await page.mouse.wheel(0,200);
  await page.waitForFunction(y=>document.getElementById('content').scrollTop>y+8,y);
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
    const desktop=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce'});await fixtures(desktop);
    const p=await desktop.newPage();p.setDefaultTimeout(10000);const errors=[];p.on('pageerror',e=>errors.push(String(e)));
    await p.goto(origin+'/',{waitUntil:'domcontentloaded'});await ready(p);
    let toggle=await settings(p);assert(await toggle.isChecked(),'default must preserve wheel navigation');
    await enterArtist(p);const row=p.locator('#alb');await over(row);let y=await parentTop(p);
    await p.mouse.wheel(0,150);await p.waitForFunction(()=>document.getElementById('alb').scrollLeft>12);assert.equal(await parentTop(p),y);
    toggle=await settings(p);await toggle.uncheck();assert.equal(await p.evaluate(()=>localStorage.getItem('ymm.setting.albumWheelScroll')),'0');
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
    await (await settings(p)).check();await enterArtist(p);await over(row);await p.mouse.wheel(0,150);await p.waitForFunction(()=>document.getElementById('alb').scrollLeft>15);
    // Touch input is dispatched natively by Chromium against the real mobile artist route.
    const phone=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,storageState:offState,reducedMotion:'reduce'});await fixtures(phone);
    const m=await phone.newPage();m.setDefaultTimeout(10000);m.on('pageerror',e=>errors.push(String(e)));await m.goto(origin+'/',{waitUntil:'domcontentloaded'});await ready(m);await enterArtist(m);
    await m.locator('#alb').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
    const rect=await m.locator('#alb').boundingBox(), sy=Math.round(rect.y+rect.height*.5),start=Math.round(rect.x+rect.width*.8);
    const session=await phone.newCDPSession(m);await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y:sy}]});
    for(let i=1;i<=9;i++)await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start-i*18,y:sy}]});
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await m.waitForFunction(()=>document.getElementById('alb').scrollLeft>15);
    assert.deepEqual(errors,[]);console.log('PASS: default on, persisted off, real vertical page scroll, both arrows, horizontal trackpad, album search shelf, other shelves untouched, re-enable, mobile finger swipe.');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
