const assert=require('node:assert/strict');
const fs=require('node:fs/promises');const path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const root=path.join(__dirname,'../public');
const official={id:'12345678901234567',title:'Fixture song',artist:'Fixture artist',albumId:'88',durationMs:1000,available:true,catalogAvailable:true,sourceUrl:'https://music.yandex.ru/track/12345678901234567',cover:'https://avatars.yandex.net/get-music-content/1/fixture/400x400'};
const customId='u1799999999999911',privateId='u666';
const owned={tracks:{[customId]:{enabled:true}},uploads:{[customId]:{title:'Fixture custom',artistName:'Fixture artist',durationMs:1000}}};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 const errors=[],media=[],registered=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(r.request().resourceType()==='media'||/\/api\/(?:stream|download)/.test(u.pathname)){media.push(u.pathname);return r.abort();}
  if(u.hostname==='raw.githubusercontent.com'&&u.pathname.endsWith('/custom_tracks.json'))return r.fulfill({json:owned,headers:{'access-control-allow-origin':'*'}});
  if(u.hostname==='raw.githubusercontent.com'&&u.pathname.endsWith('/list_v2.json'))return r.fulfill({json:{sources:[]},headers:{'access-control-allow-origin':'*'}});
  if(u.hostname==='thetunix.github.io'&&u.pathname==='/ymm/t/known.json')return r.fulfill({json:{ids:[official.id,customId]},headers:{'access-control-allow-origin':'*'}});
  if(u.hostname==='ymm-share.vercel.app'&&u.pathname==='/api/lookup'&&!u.searchParams.has('id'))return r.fulfill({status:400,json:{error:'Missing id'},headers:{'access-control-allow-origin':'*'}});
  if(u.hostname==='ymm-share.vercel.app'&&u.pathname==='/api/register'){
   if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'content-type'}});
   const card=r.request().postDataJSON();registered.push(card);return r.fulfill({json:{url:'https://ymm-share.vercel.app/t/'+card.id+'/A1b2C3d4E5_f'},headers:{'access-control-allow-origin':'*'}});
  }
  if(u.hostname==='ymm-share.vercel.app'&&u.pathname==='/api/lookup')return r.fulfill({json:{id:u.searchParams.get('id'),complete:u.searchParams.get('id')===customId},headers:{'access-control-allow-origin':'*'}});
  if(u.hostname!=='ymm.test')return r.abort();
  if(u.pathname.startsWith('/api/')){
   if(u.pathname==='/api/me')return r.fulfill({json:{ok:true,me:{uid:'fixture',name:'Fixture'}}});
   if(u.pathname==='/api/track')return r.fulfill({json:{ok:true,track:u.searchParams.get('id')===official.id?official:undefined}});
   return r.fulfill({json:{ok:true,items:[],ids:[],blocks:[]}});
  }
  const file=path.join(root,u.pathname==='/'?'app.html':u.pathname);try{await fs.access(file);return r.fulfill({path:file});}catch{return r.fulfill({status:404});}
 });
 await page.addInitScript(officialId=>{window.shareCopies=[];window.linkAcks=[];Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.shareCopies.push(text)}});window.ymmDesktop={onDeepLink:callback=>{window.testDeepLink=callback;callback({trackId:officialId,albumId:'88'});},deepLinkConsumed:id=>window.linkAcks.push(id)};},official.id);
 await page.goto('https://ymm.test/',{waitUntil:'domcontentloaded'});
 await page.waitForSelector('.track-card-main h2',{timeout:20000});assert.equal(await page.locator('.track-card-main h2').textContent(),official.title);
 assert.equal(await page.evaluate(()=>audio.paused),true);assert.deepEqual(await page.evaluate(()=>window.linkAcks),[official.id]);
 await page.locator('.track-card-head button').click();
 await page.evaluate(async({official,customId,privateId})=>{const c=await window.ymmSharedLibrary.load();renderTracks(document.getElementById('content'),[official,c.uploads.get(customId),{id:privateId,title:'Private fixture',durationMs:1000,uploaded:true}]);},{official,customId,privateId});
 await page.locator(`.tr[data-id="${official.id}"] .mbtn`).click({force:true});
 await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();
 await page.waitForFunction(()=>window.shareCopies.length===1);let url=new URL(await page.evaluate(()=>window.shareCopies.at(-1)));assert.equal(url.href,'https://ymm-share.vercel.app/t/'+official.id+'/A1b2C3d4E5_f');
 await page.evaluate(()=>localStorage.setItem('ymm.setting.shareLinkService','1'));
 await page.locator(`.tr[data-id="${official.id}"] .mbtn`).click({force:true});await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();await page.waitForFunction(()=>window.shareCopies.length===2);url=new URL(await page.evaluate(()=>window.shareCopies.at(-1)));assert.equal(url.pathname,'/t/'+official.id+'/A1b2C3d4E5_f');assert.equal(url.search,'');assert.equal(registered.length,2);assert.equal(registered[0].title,official.title);
 await page.locator(`.tr[data-id="${official.id}"] .mbtn`).click({force:true});await page.locator('#sheet .sit').filter({hasText:'Поделиться через Яндекс Музыку'}).click();assert.equal(await page.evaluate(()=>window.shareCopies.at(-1)),'https://music.yandex.ru/album/88/track/'+official.id);
 await page.evaluate(()=>localStorage.setItem('ymm.setting.shareLinkService','0'));await page.locator(`.tr[data-id="${customId}"] .mbtn`).click({force:true});assert.equal(await page.locator('#sheet .sit').filter({hasText:'Поделиться через Яндекс Музыку'}).count(),0);await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();await page.waitForFunction(()=>window.shareCopies.length===4);assert.equal(await page.evaluate(()=>window.shareCopies.at(-1)),'https://ymm-share.vercel.app/t/'+customId);
 await page.locator(`.tr[data-id="${privateId}"] .mbtn`).click({force:true});assert.equal(await page.locator('#sheet .sit').filter({hasText:'Поделиться через Яндекс Музыку'}).count(),0);await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();assert.equal(await page.evaluate(()=>window.shareCopies.length),4);
 await page.evaluate(id=>window.testDeepLink({trackId:id}),customId);await page.waitForSelector('.track-card-main h2',{timeout:12000});assert.equal(await page.locator('.track-card-main h2').textContent(),'Fixture custom');assert.equal(await page.evaluate(()=>audio.paused),true);
 assert.deepEqual(media,[]);assert.deepEqual(errors,[]);
 console.log('Browser real row-menu clicks, both share options, cold/warm native links and no media requests: passed');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
