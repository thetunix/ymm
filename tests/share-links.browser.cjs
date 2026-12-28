const assert=require('node:assert/strict');
const fs=require('node:fs/promises');const path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const root=path.join(__dirname,'../public');
const official={id:'12345678901234567',title:'Fixture song',artist:'Fixture artist',albumId:'88',durationMs:1000,available:true,catalogAvailable:true,sourceUrl:'https://music.yandex.ru/track/12345678901234567',cover:'https://avatars.yandex.net/get-music-content/1/fixture/400x400'};
const customId='u1799999999999911',privateId='u666';
const slowId='91340238',slowTrack={...official,id:slowId,sourceUrl:'https://music.yandex.ru/track/'+slowId};
const owned={tracks:{[customId]:{enabled:true}},uploads:{[customId]:{title:'Fixture custom',artistName:'Fixture artist',durationMs:1000}}};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 const errors=[],media=[],registered=[],forbidden=[];let coverFixtures={};page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.hostname==='evil.example'){forbidden.push(u.href);return r.abort();}
  if(coverFixtures[u.href])return r.fulfill({body:coverFixtures[u.href],contentType:'image/png',headers:{'access-control-allow-origin':'*'}});
  if(r.request().resourceType()==='media'||/\/api\/(?:stream|download)/.test(u.pathname)){media.push(u.pathname);return r.abort();}
  if(u.hostname==='raw.githubusercontent.com'&&u.pathname.endsWith('/custom_tracks.json'))return r.fulfill({json:owned,headers:{'access-control-allow-origin':'*'}});
  if(u.hostname==='raw.githubusercontent.com'&&u.pathname.endsWith('/list_v2.json'))return r.fulfill({json:{sources:[]},headers:{'access-control-allow-origin':'*'}});
  if(u.hostname==='thetunix.github.io'&&u.pathname==='/ymm/t/known.json')return r.fulfill({json:{ids:[official.id,customId]},headers:{'access-control-allow-origin':'*'}});
  if(u.hostname==='ymm-share.vercel.app'&&u.pathname==='/api/lookup'&&!u.searchParams.has('id'))return r.fulfill({status:400,json:{error:'Missing id'},headers:{'access-control-allow-origin':'*'}});
  if(u.hostname==='ymm-share.vercel.app'&&u.pathname==='/api/register'){
   if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'content-type'}});
   const card=r.request().postDataJSON();registered.push(card);if(card.id===slowId){await new Promise(r=>setTimeout(r,7400));try{return await r.abort();}catch(_){return;}}const key=card.replacement?require('node:crypto').createHash('sha256').update(card.coverImage).digest('hex').slice(0,12):'A1b2C3d4E5_f';return r.fulfill({json:{url:'https://ymm-share.vercel.app/t/'+card.id+'/'+key,replacement:!!card.replacement},headers:{'access-control-allow-origin':'*'}});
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
 // Test the actual bytes prepared by the track menu, using synthetic art.
 const fixtures=await page.evaluate(async()=>{
   const out={};
   for(const [name,color] of [['red','#f00000'],['green','#00e000'],['blue','#0000f0']]){
     const canvas=document.createElement('canvas');canvas.width=canvas.height=512;
     const c=canvas.getContext('2d');c.fillStyle=color;c.fillRect(0,0,512,512);
     out[name]=canvas.toDataURL('image/png').split(',')[1];
   }return out;
 });
 const localUrl='https://ymm.test/api/cover/'+official.id+'?v=123',sharedUrl='https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/'+official.id+'.png?v=123';
 coverFixtures[localUrl]=Buffer.from(fixtures.green,'base64');coverFixtures[sharedUrl]=Buffer.from(fixtures.blue,'base64');
 const shareCover=async(cover,custom=false)=>{
   const count=await page.evaluate(()=>window.shareCopies.length);
   await page.evaluate(async({cover,official,customId,custom})=>{
     let src=cover;
     if(cover.startsWith('data:'))src=URL.createObjectURL(await (await fetch(cover)).blob());
     const track=custom?(await window.ymmSharedLibrary.load()).uploads.get(customId):official;
     renderTracks(document.getElementById('content'),[{...track,title:'PRIVATE RENAME',renamed:true,cover:src,coverHd:src,customCover:true}]);
   },{cover,official,customId,custom});
   const id=custom?customId:official.id;
   await page.locator(`.tr[data-id="${id}"] .mbtn`).click({force:true});
   await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();
   await page.waitForFunction(count=>window.shareCopies.length===count+1,count);
   return page.evaluate(()=>window.shareCopies.at(-1));
 };
 const variant1=await shareCover('data:image/png;base64,'+fixtures.red),red=registered.at(-1);
 assert.equal(red.id,official.id);assert.equal(red.title,official.title);assert.equal(red.replacement,true);
 assert.match(red.coverImage,/^data:image\/jpeg;base64,/);assert(Buffer.from(red.coverImage.split(',')[1],'base64').length<=48*1024);
 assert(!JSON.stringify(red).includes('PRIVATE RENAME'));assert(!JSON.stringify(red).includes('blob:'));
 const variant2=await shareCover(localUrl),green=registered.at(-1);
 const variant3=await shareCover(sharedUrl),blue=registered.at(-1);
 assert.equal(new Set([variant1,variant2,variant3]).size,3);
 const validator=process.env.YMM_SHARE_VALIDATOR?(await import(process.env.YMM_SHARE_VALIDATOR)).parseCoverImage:null;
 for(const [body,index] of [[red,0],[green,1],[blue,2]]){
   const bytes=Buffer.from(body.coverImage.split(',')[1],'base64');
   assert(!bytes.includes(Buffer.from('ICC_PROFILE'))&&!bytes.includes(Buffer.from('Exif')));
   if(validator){const parsed=validator(body.coverImage);assert(parsed,'Real browser JPEG failed server validation');assert.deepEqual(parsed.bytes,bytes);assert(parsed.width<=512&&parsed.height<=512);}

   const pixel=await page.evaluate(async(data)=>{
     const img=new Image();img.src=data;await img.decode();
     const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
     const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,1,1);
     return Array.from(ctx.getImageData(0,0,1,1).data);
   },body.coverImage);
   assert(pixel[index]>200&&pixel[(index+1)%3]<20&&pixel[(index+2)%3]<20);
 }
 const customVariant=await shareCover('data:image/png;base64,'+fixtures.red,true);
 assert.match(customVariant,new RegExp('/t/'+customId+'/[a-z0-9]{12}$'));
 assert.equal(registered.at(-1).title,undefined);
 const count=registered.length;await page.evaluate(official=>shareTrack({...official,customCover:true,cover:'https://evil.example/cover.png'}),official);
 assert.equal(registered.length,count);assert.deepEqual(forbidden,[]);
 // Background-copy regression: emulate the actual Tauri native ack while
 // the foreground-only Web Clipboard API rejects. Let real timeout resolve a
 // generic Pages fallback (>7s) after the window loses focus.
 await page.evaluate(({slowTrack,official})=>{
   window.nativeCopies=[];window.webClipboardCalls=0;window.systemShareCalls=0;window.testUnfocused=false;
   navigator.clipboard.writeText=async text=>{window.webClipboardCalls++;if(window.testUnfocused)throw Error('Document is not focused');window.shareCopies.push(text);};
   Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{window.systemShareCalls++;throw Error('System share must not open');}});
   window.ymmDesktop.copyShareLink=async url=>{window.nativeCopies.push(url);return {ok:true};};
   shareHostStatus=null;shareKnownIds={ids:new Set([official.id]),until:Date.now()+600000};
   rememberPublicShareMetadata({items:[slowTrack,official]});renderTracks(document.getElementById('content'),[slowTrack,official]);
 },{slowTrack,official});
 await page.locator(`.tr[data-id="${slowId}"] .mbtn`).click({force:true});
 const started=Date.now();await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();
 await page.waitForFunction(()=>window.nativeCopies.length===0);
 const background=await browser.newPage();await background.bringToFront();
 await page.evaluate(()=>window.testUnfocused=true);
 await page.waitForFunction(()=>window.nativeCopies.length===1,null,{polling:100,timeout:14000});
 assert(Date.now()-started>=6900,'Route timeout must exercise prolonged focus loss');
 assert.deepEqual(await page.evaluate(()=>window.nativeCopies),['https://thetunix.github.io/ymm/t/?id='+slowId]);
 assert.equal(await page.evaluate(()=>window.webClipboardCalls),0);assert.equal(await page.evaluate(()=>window.systemShareCalls),0);
 assert.equal(await page.locator('dialog[aria-label="Поделиться ссылкой"]').count(),0);
 await background.close();await page.bringToFront();await page.evaluate(()=>window.testUnfocused=false);
 // All five actual track menu layouts: known static link copies to native
 // clipboard directly, and official Yandex link copies with no network probe.
 for(let style=1;style<=5;style++){
   await page.evaluate(style=>localStorage.setItem('ymm.setting.trackMenuStyle',String(style)),style);
   for(const yandex of [false,true]){
     const before=await page.evaluate(()=>window.nativeCopies.length),requests=registered.length;
     await page.locator(`.tr[data-id="${official.id}"] .mbtn`).click({force:true});
     assert.equal(await page.locator('#sheet').getAttribute('data-track-menu-style'),String(style));
     if(style===5)await page.locator('[data-tm-category="2"]').click();
     await page.locator('#sheet .sit').filter({hasText:yandex?/^Поделиться через Яндекс Музыку$/:/^Поделиться$/}).click();
     await page.waitForFunction(before=>window.nativeCopies.length===before+1,before);
     assert.equal(await page.evaluate(()=>window.nativeCopies.at(-1)),yandex?'https://music.yandex.ru/album/88/track/'+official.id:'https://thetunix.github.io/ymm/t/'+official.id+'/');
     assert.equal(registered.length,requests);
   }
 }
 assert.equal(await page.evaluate(()=>window.systemShareCalls),0);assert.equal(await page.evaluate(()=>window.webClipboardCalls),0);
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
 assert.equal(await page.evaluate(()=>window.gestureStarts),1);assert.equal(await page.evaluate(()=>window.gestureCopies.at(-1)),'https://thetunix.github.io/ymm/t/'+official.id+'/');
 // If native and both browser methods genuinely fail, provide selectable URL,
 // not a false success toast or the system share UI.
 await page.evaluate(()=>{window.ymmDesktop.copyShareLink=async()=>({ok:false});navigator.clipboard.writeText=async()=>{throw Error('Permission denied');};document.execCommand=()=>false;});
 await page.locator(`.tr[data-id="${official.id}"] .mbtn`).click({force:true});
 await page.locator('#sheet .sit').filter({hasText:/^Поделиться$/}).click();
 await page.waitForSelector('dialog[aria-label="Поделиться ссылкой"][open]');
 assert.equal(await page.locator('dialog[aria-label="Поделиться ссылкой"] input').inputValue(),'https://thetunix.github.io/ymm/t/'+official.id+'/');
 await page.locator('dialog[aria-label="Поделиться ссылкой"] .confirm-cancel').click();
 await page.evaluate(id=>window.testDeepLink({trackId:id}),customId);await page.waitForSelector('.track-card-main h2',{timeout:12000});assert.equal(await page.locator('.track-card-main h2').textContent(),'Fixture custom');assert.equal(await page.evaluate(()=>audio.paused),true);
 assert.deepEqual(media,[]);assert.deepEqual(errors,[]);
 console.log('Browser real row-menu clicks, both share options, cold/warm native links and no media requests: passed');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
