const assert=require('node:assert/strict');
const fs=require('node:fs/promises');const path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const root=path.join(__dirname,'../public');
const official={id:'12345678901234567',title:'Fixture song',artist:'Fixture artist',albumId:'88',durationMs:1000,available:true,catalogAvailable:true,sourceUrl:'https://music.yandex.ru/track/12345678901234567',cover:'https://avatars.yandex.net/get-music-content/1/fixture/400x400'};
const customId='u1799999999999911',privateId='u666',base='https://thetunix.github.io/ymm/t/',canonical=id=>base+id+'/';
const slowId='91340238',slowTrack={...official,id:slowId,sourceUrl:'https://music.yandex.ru/track/'+slowId};
const owned={tracks:{'456':{title:'Fixture replacement',artist:'Fixture',enabled:true},[customId]:{enabled:true}},uploads:{[customId]:{title:'Fixture custom',artistName:'Fixture artist',durationMs:1000}},covers:{'91340238':'.png'},albumCovers:{'13554341':'.png'},renames:{'76711323':'Library renamed title'},trackMetadata:{'76711318':{artists:[{id:'42',name:'Library artist'}]}}};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 const errors=[],media=[],indexCalls=[],forbidden=[];let slowOffline=false;page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.hostname==='evil.example'||u.hostname==='ymm-share.vercel.app'){forbidden.push(u.href);return r.abort();}

  if(r.request().resourceType()==='media'||/\/api\/(?:stream|download)/.test(u.pathname)){media.push(u.pathname);return r.abort();}
  if(u.hostname==='raw.githubusercontent.com'&&u.pathname.endsWith('/custom_tracks.json'))return r.fulfill({json:owned,headers:{'access-control-allow-origin':'*'}});
  if(u.hostname==='raw.githubusercontent.com'&&u.pathname.endsWith('/list_v2.json'))return r.fulfill({json:{sources:[]},headers:{'access-control-allow-origin':'*'}});
  if(u.hostname==='thetunix.github.io'&&u.pathname==='/ymm/t/known.json'){
   indexCalls.push({url:u.href,method:r.request().method(),body:r.request().postData()});
   if(slowOffline){await new Promise(r=>setTimeout(r,1600));try{return await r.abort();}catch(_){return;}}
   const ids=[official.id,customId,'91340238','76711318','76711323','456'];
   return r.fulfill({json:{schema:2,catalogSha:'a'.repeat(40),ids,withCover:ids.filter(x=>x!=='456'),incomplete:{'456':['cover']}},headers:{'access-control-allow-origin':'*'}});
  }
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
 assert.deepEqual(await page.evaluate(async()=>{await window.ymmSharedLibrary.load();return [window.ymmSharedLibrary.cachedShareOverrides({id:'91340238'}),window.ymmSharedLibrary.cachedShareOverrides({id:'76711318',albumId:'13554341'}),window.ymmSharedLibrary.cachedShareOverrides({id:'76711323',albumId:'13554341'}),window.ymmSharedLibrary.cachedShareOverrides({id:'666',originalAlbumId:'13554341'}),window.ymmSharedLibrary.cachedShareOverrides({id:'777'})];}),[true,true,true,true,false]);
 await page.evaluate(async({official,customId,privateId})=>{const c=await window.ymmSharedLibrary.load();renderTracks(document.getElementById('content'),[official,c.uploads.get(customId),{id:privateId,title:'Private fixture',durationMs:1000,uploaded:true}]);},{official,customId,privateId});
 await page.locator(`.tr[data-id="${official.id}"] .mbtn`).click({force:true});
 await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();
 await page.waitForFunction(()=>window.shareCopies.length===1);let url=new URL(await page.evaluate(()=>window.shareCopies.at(-1)));assert.equal(url.href,canonical(official.id));
 await page.evaluate(()=>localStorage.setItem('ymm.setting.shareLinkService','1'));
 await page.locator(`.tr[data-id="${official.id}"] .mbtn`).click({force:true});await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();await page.waitForFunction(()=>window.shareCopies.length===2);url=new URL(await page.evaluate(()=>window.shareCopies.at(-1)));assert.equal(url.pathname,'/ymm/t/'+official.id+'/');assert.equal(url.search,'');assert.deepEqual(forbidden,[]);
 await page.locator(`.tr[data-id="${official.id}"] .mbtn`).click({force:true});await page.locator('#sheet .sit').filter({hasText:'Поделиться через Яндекс Музыку'}).click();assert.equal(await page.evaluate(()=>window.shareCopies.at(-1)),'https://music.yandex.ru/album/88/track/'+official.id);
 await page.evaluate(()=>localStorage.setItem('ymm.setting.shareLinkService','0'));await page.locator(`.tr[data-id="${customId}"] .mbtn`).click({force:true});assert.equal(await page.locator('#sheet .sit').filter({hasText:'Поделиться через Яндекс Музыку'}).count(),0);await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();await page.waitForFunction(()=>window.shareCopies.length===4);assert.equal(await page.evaluate(()=>window.shareCopies.at(-1)),canonical(customId));
 await page.locator(`.tr[data-id="${privateId}"] .mbtn`).click({force:true});assert.equal(await page.locator('#sheet .sit').filter({hasText:'Поделиться через Яндекс Музыку'}).count(),0);await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();assert.equal(await page.evaluate(()=>window.shareCopies.length),4);
 // The owner public direct cover, shared album cover, modified title and
 // artist, and local art all use the same ID-only URL; no image POST.
 for(const [id,albumId,cover,customCover] of [
   ['91340238','88','https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/91340238.png',true],
   ['76711318','13554341','https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/albums/13554341.png?v=123',false],
   ['76711323','13554341','https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/albums/13554341.png?v=123',false],
   ['789','88','blob:private',true]]){
   const before=await page.evaluate(()=>window.shareCopies.length);
   const track={...official,id,sourceUrl:'https://music.yandex.ru/track/'+id,title:'Library renamed title',artist:'Library artist',albumId,cover,coverHd:cover,customCover,renamed:true};
   await page.evaluate(track=>renderTracks(document.getElementById('content'),[track]),track);
   await page.locator(`.tr[data-id="${id}"] .mbtn`).click({force:true});
   await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();
   await page.waitForFunction(before=>window.shareCopies.length===before+1,before);
   assert.equal(await page.evaluate(()=>window.shareCopies.at(-1)),id==='789'?base+'?id='+id:canonical(id));
 }
 const placeholder={id:'456',title:'Fixture replacement',artist:'Fixture',durationMs:1000,sharedReplacement:true,catalogMetadataMissing:true};
 await page.evaluate(track=>renderTracks(document.getElementById('content'),[track]),placeholder);
 await page.locator('.tr[data-id="456"] .mbtn').click({force:true});
 assert.equal(await page.locator('#sheet .sit').filter({hasText:'Поделиться через Яндекс Музыку'}).count(),0);
 await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();
 await page.waitForFunction(()=>window.shareCopies.at(-1)==='https://thetunix.github.io/ymm/t/456/');
 assert.deepEqual(forbidden,[]);
 assert.deepEqual(indexCalls,[{url:base+'known.json',method:'GET',body:null}]);
 slowOffline=true;
 // Background-copy regression: slow cold index; even after focus loss,
 // the native clipboard must receive the verified static route without
 // waiting for an unavailable manifest.
 await page.evaluate(({slowTrack,official})=>{
   window.nativeCopies=[];window.webClipboardCalls=0;window.systemShareCalls=0;window.testUnfocused=false;window.copyWasUnfocused=false;
   navigator.clipboard.writeText=async text=>{window.webClipboardCalls++;if(window.testUnfocused)throw Error('Document is not focused');window.shareCopies.push(text);};
   Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{window.systemShareCalls++;throw Error('System share must not open');}});
   // The native operation may be queued while switching windows. Release the
   // synthetic native acknowledgment only after the actual focus switch.
   let releaseFocus;const focusReady=new Promise(r=>releaseFocus=r);
   window.releaseFocus=releaseFocus;
   window.ymmDesktop.copyShareLink=async url=>{await focusReady;window.copyWasUnfocused=window.testUnfocused;window.nativeCopies.push(url);return {ok:true};};
   localStorage.removeItem(shareIndexStorageKey);shareKnownIds=loadGithubShareIndex();shareIndexPending=null;
   rememberPublicShareMetadata({items:[slowTrack,official]});renderTracks(document.getElementById('content'),[slowTrack,official]);
 },{slowTrack,official});
 const background=await browser.newPage();await page.bringToFront();
 await page.locator(`.tr[data-id="${slowId}"] .mbtn`).click({force:true});
 const started=Date.now();await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();
 await page.waitForFunction(()=>window.nativeCopies.length===0);
 await background.bringToFront();
 await page.evaluate(()=>{window.testUnfocused=true;window.releaseFocus();});
 await page.waitForFunction(()=>window.nativeCopies.length===1,null,{polling:100,timeout:5000});
 const elapsed=Date.now()-started;assert(elapsed<3500,'No old 6.5s dynamic lookup delay');console.log('Cold Pages seed + background native copy:',elapsed,'ms');
 assert.equal(await page.evaluate(()=>window.copyWasUnfocused),true);
 assert.deepEqual(await page.evaluate(()=>window.nativeCopies),[canonical(slowId)]);
 assert.equal(await page.evaluate(()=>window.webClipboardCalls),0);assert.equal(await page.evaluate(()=>window.systemShareCalls),0);
 assert.equal(await page.locator('dialog[aria-label="Поделиться ссылкой"]').count(),0);
 await background.close();await page.bringToFront();await page.evaluate(()=>window.testUnfocused=false);
 // All five actual track menu layouts: reachable ID-only link copies to native
 // clipboard directly, and official Yandex link copies with no network probe.
 slowOffline=false;await page.evaluate(()=>{shareKnownIds={ids:new Set(),complete:new Set(),until:0};shareIndexPending=null;});
 for(let style=1;style<=5;style++){
   await page.evaluate(style=>localStorage.setItem('ymm.setting.trackMenuStyle',String(style)),style);
   for(const yandex of [false,true]){
     const before=await page.evaluate(()=>window.nativeCopies.length),requests=indexCalls.length;
     await page.locator(`.tr[data-id="${official.id}"] .mbtn`).click({force:true});
     assert.equal(await page.locator('#sheet').getAttribute('data-track-menu-style'),String(style));
     if(style===5)await page.locator('[data-tm-category="2"]').click();
     await page.locator('#sheet .sit').filter({hasText:yandex?/^Поделиться через Яндекс Музыку$/:/^Поделиться$/}).click();
     await page.waitForFunction(before=>window.nativeCopies.length===before+1,before);
     assert.equal(await page.evaluate(()=>window.nativeCopies.at(-1)),yandex?'https://music.yandex.ru/album/88/track/'+official.id:canonical(official.id));
     if(yandex)assert.equal(indexCalls.length,requests);
   }
 }
 assert.equal(await page.evaluate(()=>window.systemShareCalls),0);assert.equal(await page.evaluate(()=>window.webClipboardCalls),0);
 // Every default row-menu action copies the YMM fallback for an ordinary
 // unindexed track, with no guessed/edited album or per-track probe.
 const ordinary={...official,id:'18669569',sourceUrl:'https://music.yandex.ru/track/18669569',albumId:'2077427'};
 const missingAlbum={...official,id:'187',sourceUrl:'https://music.yandex.ru/track/187',albumId:''};
 await page.evaluate(({ordinary,missingAlbum})=>{
   rememberPublicShareMetadata({items:[ordinary,missingAlbum]});
   localStorage.setItem('ymm.setting.trackMenuStyle','2');
   renderTracks(document.getElementById('content'),[ordinary,missingAlbum,{...missingAlbum,id:'188',sourceUrl:'https://music.yandex.ru/track/188',albumId:'999'}]);
 },{ordinary,missingAlbum});
 for(let style=1;style<=5;style++){
   await page.evaluate(style=>localStorage.setItem('ymm.setting.trackMenuStyle',String(style)),style);
   for(const id of [ordinary.id,missingAlbum.id,'188']){
     let n=await page.evaluate(()=>window.nativeCopies.length);
     await page.locator(`.tr[data-id="${id}"] .mbtn`).click({force:true});
     assert.equal(await page.locator('#sheet').getAttribute('data-track-menu-style'),String(style));
     if(style===5)await page.locator('[data-tm-category="2"]').click();
     await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();
     await page.waitForFunction(n=>window.nativeCopies.length===n+1,n);
     assert.equal(await page.evaluate(()=>window.nativeCopies.at(-1)),base+'?id='+id);
   }
 }
 await page.evaluate(official=>renderTracks(document.getElementById('content'),[official]),official);
 // Browser-only (no native bridge): assert deferred ClipboardItem begins in
 // the click task before any async route promise fulfills.
 await page.evaluate(()=>{
   delete window.ymmDesktop.copyShareLink;window.gestureCopies=[];window.gestureStarts=0;
   Object.defineProperty(window,'ClipboardItem',{configurable:true,value:class {constructor(entries){this.entries=entries;}}});
   navigator.clipboard.write=async items=>{window.gestureStarts++;const blob=await items[0].entries['text/plain'];window.gestureCopies.push(await blob.text());};
   navigator.clipboard.writeText=async()=>{throw Error('Gesture writeText unavailable');};
   localStorage.setItem('ymm.setting.trackMenuStyle','2');
 });
 await page.locator(`.tr[data-id="${official.id}"] .mbtn`).click({force:true});
 await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();
 await page.waitForFunction(()=>window.gestureCopies.length===1);
 assert.equal(await page.evaluate(()=>window.gestureStarts),1);assert.equal(await page.evaluate(()=>window.gestureCopies.at(-1)),canonical(official.id));
 // If native and both browser methods genuinely fail, provide selectable URL,
 // not a false success toast or the system share UI.
 await page.evaluate(()=>{window.ymmDesktop.copyShareLink=async()=>({ok:false});navigator.clipboard.writeText=async()=>{throw Error('Permission denied');};document.execCommand=()=>false;});
 await page.locator(`.tr[data-id="${official.id}"] .mbtn`).click({force:true});
 await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();
 await page.waitForSelector('dialog[aria-label="Поделиться ссылкой"][open]');
 assert.equal(await page.locator('dialog[aria-label="Поделиться ссылкой"] input').inputValue(),canonical(official.id));
 await page.locator('dialog[aria-label="Поделиться ссылкой"] .confirm-cancel').click();
 await page.evaluate(id=>window.testDeepLink({trackId:id}),customId);await page.waitForSelector('.track-card-main h2',{timeout:12000});assert.equal(await page.locator('.track-card-main h2').textContent(),'Fixture custom');assert.equal(await page.evaluate(()=>audio.paused),true);
 assert.deepEqual(forbidden,[]);assert.deepEqual(media,[]);assert.deepEqual(errors,[]);
 console.log('Browser real row-menu clicks, both share options, cold/warm native links and no media requests: passed');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
