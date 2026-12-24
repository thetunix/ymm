'use strict';
// Actual standalone Uploader 3.3 and YMM client, all network routes in memory.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const root=path.join(__dirname,'../public'),up=path.join(__dirname,'../tools/track-uploader/3.3'),captures=process.env.YMM_UPLOADER_CAPTURES;
const artist={id:'21',name:'Тестовый артист'},artists=[artist],real={id:'42',title:'Настоящий альбом',artists,year:2026,releaseDate:'2026-01-03T00:00:00Z',coverUri:'avatars.yandex.net/get-music-content/42/fixture/%%',volumes:[[{id:'901'},{id:'902'}],[{id:'903'}]]};
const upload=(id,albumId,disc,at)=>({title:'Трек '+id,artists,artistName:artist.name,...(albumId?{albumId,album:'Старый'}:{}),...(disc?{discNumber:disc}:{}),...(at?{trackNumber:at}:{})});
const uploads={u1:upload('u1','a1',1,1),u2:upload('u2','42',1,2),u3:upload('u3',null),u4:upload('u4','55',1,1),u5:upload('u5','55',1,2)};
const initial={uploads,tracks:Object.fromEntries(Object.entries(uploads).map(([id,t])=>[id,{title:t.title,durationMs:1000,enabled:true}])),albums:{a1:{title:'Старый альбом',artists,trackIds:['u1']},a2:{title:'Другие ссылки',artists,trackIds:['u1']}},covers:{u1:'.png'},renames:{u1:'Переименованный'},trackCoverVersions:{u1:10}};
const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'*'};
const sha=n=>Number(n).toString(16).padStart(40,'0');
async function test(browser){
 let catalog=structuredClone(initial),head=1,approve=false,commits=0,draft,tree,requestIds=[],badWrites=[],errors=[],audio=[],stale=false;
 const page=await browser.newPage({viewport:{width:1250,height:900},serviceWorkers:'block'});page.on('pageerror',e=>errors.push(String(e)));page.on('dialog',d=>approve?d.accept():d.dismiss());
 const repo='/repos/thetunix/FkCensorDataYMM';
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
  if(r.request().resourceType()==='media'||p.includes('/tracks/')||p==='/api/stream'){audio.push(p);return r.abort();}
  if(u.hostname==='127.0.0.1'){
   if(p==='/api/ym-search'){assert.equal(m,'POST');const body=r.request().postDataJSON();assert.equal(body.kind,'album');requestIds.push(body.id);return r.fulfill({json:{items:body.id?(body.id==='42'?[real]:[]):[real]}});}
   if(['/api/catalog-cache','/api/library-index'].includes(p))return r.fulfill(m==='GET'?{status:404,json:{error:'No cache'}}:{json:{ok:true}});
   const f=path.join(up,p==='/'?'YMM_Track_Uploader.html':p);return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
  }
  if(u.hostname==='avatars.yandex.net'||(u.hostname==='raw.githubusercontent.com'&&p.includes('/covers/')))return r.fulfill({path:path.join(root,'img/heart.png')});
  if(u.hostname!=='api.github.com'||!p.startsWith(repo)){badWrites.push(m+' '+p);return r.abort();}
  if(m==='OPTIONS')return r.fulfill({status:204,headers:cors});
  const route=p.slice(repo.length);let out=null;
  if(m==='GET'){
   if(route==='/git/ref/heads/main')out={object:{sha:sha(stale?999:head)}};
   if(route.startsWith('/git/commits/'))out={tree:{sha:sha(head+100)}};
   if(route==='/contents/custom_tracks.json')out={encoding:'base64',content:Buffer.from(JSON.stringify(catalog)).toString('base64')};
  }else if(m==='POST'||m==='PATCH'){
   const b=r.request().postDataJSON();
   if(route==='/git/blobs'&&b.encoding==='utf-8'){draft=JSON.parse(b.content);out={sha:sha(200)};}
   if(route==='/git/trees'){tree=b.tree;assert.deepEqual(tree.map(x=>x.path),['custom_tracks.json']);out={sha:sha(head+101)};}
   if(route==='/git/commits'){assert.equal(b.parents[0],sha(head));out={sha:sha(head+1)};}
   if(route==='/git/refs/heads/main'&&m==='PATCH'){assert.equal(b.force,false);catalog=draft;head++;commits++;out={object:{sha:sha(head)}};}
  }
  if(out)return r.fulfill({headers:cors,json:out});
  badWrites.push(m+' '+route);return r.fulfill({status:404,headers:cors,json:{error:'unexpected route'}});
 });
 async function manage(){await page.goto('http://127.0.0.1:19813/');await page.locator('#token').fill('fixture-only');await page.locator('#modeManage').click();await page.locator('#manageList .manage-row').first().waitFor();}
 async function editor(id){await page.locator('#manageQuery').fill(id);await page.locator('#manageList .record-open').first().click();await page.locator('#recordDialog[open]').waitFor();await page.locator('#recordLinkDetails summary').click();await page.locator('#recordLinkToken').fill('fixture-token');}
 async function choose(byName=false){await page.locator('#recordLinkQuery').fill(byName?real.title:'https://music.yandex.ru/album/42');await page.locator('#recordLinkFind').click();if(byName)await page.locator('#recordLinkResults [data-album="42"]').click();await page.locator('#recordLinkSelected').waitFor();assert.equal(await page.locator('#recordLinkTitle').textContent(),real.title);assert.match(await page.locator('#recordLinkSubtitle').innerText(),/ID 42/);}
 async function save(disc,position){await page.locator('#recordLinkDisc').fill(String(disc));await page.locator('#recordLinkPosition').fill(position==null?'':String(position));await page.locator('#recordLinkSave').click();}
 try{
  await manage();await editor('u1');await choose(true);await page.locator('#recordLinkPosition').fill('2');
  if(captures){fs.mkdirSync(captures,{recursive:true});await page.locator('#recordLinkSelected').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(captures,'uploader-3.3-relink.png')});}
  await save(1,2);await page.waitForFunction(()=>document.querySelector('#recordLinkMessage').textContent==='Сохранение отменено.');assert.equal(commits,0);assert.deepEqual(catalog,initial);
  approve=true;await save(1,2);await page.locator('#recordDialog[open]').waitFor({state:'hidden'});assert.equal(commits,1);assert.equal(catalog.uploads.u1.albumId,'42');assert.equal(catalog.uploads.u2.trackNumber,3);assert.deepEqual(catalog.albums.a1.trackIds,[]);assert.deepEqual(catalog.albums.a2,initial.albums.a2);
  await page.reload();await page.locator('#token').fill('fixture-only');await page.locator('#modeManage').click();await page.locator('#manageList .manage-row').first().waitFor();await editor('u1');assert.match(await page.locator('#recordLinkCurrent').textContent(),/Настоящий альбом.*42/);await page.locator('#recordCancel').click();
  await editor('u3');await choose();await save(2,null);await page.locator('#recordDialog[open]').waitFor({state:'hidden'});assert.equal(commits,2);assert.equal(catalog.uploads.u3.albumId,'42');assert.equal(catalog.uploads.u3.discNumber,2);
  await editor('u4');await choose();stale=true;await save(1,1);await page.waitForFunction(()=>document.querySelector('#recordLinkMessage').textContent.includes('Библиотека изменилась'));assert.equal(commits,2);assert.equal(catalog.uploads.u4.albumId,'55');stale=false;
  await save(1,1);await page.locator('#recordDialog[open]').waitFor({state:'hidden'});assert.equal(commits,3);assert.equal(catalog.uploads.u4.albumId,'42');assert.equal(catalog.uploads.u5.trackNumber,1);
  for(const field of ['tracks','covers','renames','trackCoverVersions'])assert.deepEqual(catalog[field],initial[field]);assert.deepEqual(requestIds,['','42','42','42']);assert.deepEqual(badWrites,[]);assert.deepEqual(audio,[]);assert.deepEqual(errors,[]);
  console.log('Uploader: name search+verified ID, cancel, save/reload, custom→official, unattached→official disc 2, old official→new, stale version blocked; metadata-only 3 commits.');
  return catalog;
 }finally{await page.close();}
}
async function renderer(browser,catalog,width){
 const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});const errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname;
  if(r.request().resourceType()==='media'||p.includes('/tracks/')||p==='/api/stream'){requests.push(p);return r.abort();}
  if(u.hostname==='raw.githubusercontent.com'){
   if(p.endsWith('custom_tracks.json'))return r.fulfill({headers:cors,json:catalog});if(p.endsWith('list_v2.json'))return r.fulfill({headers:cors,json:{sources:[]}});
   if(p.includes('/covers/'))return r.fulfill({path:path.join(root,'img/heart.png')});return r.abort();
  }
  if(u.hostname!=='ymm.test')return r.abort();
  if(p==='/api/img')return r.fulfill({path:path.join(root,'img/heart.png')});if(p==='/api/vibe-shader')return r.fulfill({path:path.join(root,'js/vibe-shader.json')});
  if(p.startsWith('/api/')){
   const officialTrack=(id,disc,at)=>({id,title:'Оригинал '+id,artists:[artist.name],artist:artist.name,artistList:artists,artistId:artist.id,albumId:'42',album:real.title,discNumber:disc,trackNumber:at,durationMs:1000,available:true});
   const data={'/api/me':{me:{uid:'101',name:'QA'},stats:{}},'/api/album':{album:{id:'42',title:real.title,artist:artist.name,artistList:artists,cover:'/img/heart.png',trackCount:3},items:[officialTrack('901',1,1),officialTrack('902',1,2),officialTrack('903',2,1)]}}[p]||{ids:[],items:[],blocks:[]};return r.fulfill({json:{ok:true,...data}});
  }
  const f=path.join(root,p==='/'?'app.html':p);return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
 });
 try{
  await page.goto('https://ymm.test/');await page.locator('.home-quicks').waitFor();
  await page.locator((width<900?'#nav':'#side')+' [data-v="mytracks"]').click();await page.locator('#uploadedList .tr[data-id="u1"]').waitFor();
  await page.evaluate(async()=>{const t=(await jget('/api/uploaded')).items.find(t=>t.id==='u1');openTrackInfo(t);});
  await page.waitForFunction(()=>sheetTrack?.albumId==='42');await page.evaluate(()=>trackInfoAlbum());await page.waitForSelector('.album-title');assert.equal(await page.locator('.album-title').innerText(),real.title);
  await page.locator('#lst .tr[data-id="u1"]').waitFor();const ids=await page.locator('#lst .tr').evaluateAll(rows=>rows.map(r=>r.dataset.id));assert.deepEqual(ids,['u4','901','u1','u2','902','903','u3']);
  if(captures)await page.screenshot({path:path.join(captures,width+'-attached-track.png')});assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);console.log(width+'px: existing uploaded track opens its new real album from song information and appears at the selected position, original relative order unchanged.');
 }finally{await page.close();}
}
(async()=>{const b=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{const catalog=await test(b);for(const width of [1440,390])await renderer(b,catalog,width);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
