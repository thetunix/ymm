'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const publicDir=path.join(__dirname,'../public'),up=path.join(__dirname,'../tools/track-uploader/3.4'),captures=process.env.YMM_WORKSPACE_CAPTURES;
const artist={id:'91',name:'Тестовый артист'},real={id:'42',title:'Настоящий альбом',artists:[artist],releaseDate:'2026-01-03T00:00:00Z',coverUri:'avatars.yandex.net/get-music-content/91/fixture/%%',volumes:[[{id:'901'},{id:'902'}]]};
const seed={tracks:{u1:{title:'Готовая запись',durationMs:1000,enabled:true},u2:{title:'Второй трек',durationMs:2000,enabled:true}},uploads:{u1:{title:'Готовая запись',artists:[artist],albumId:'a1',album:'Старый альбом',trackNumber:1},u2:{title:'Второй трек',artists:[artist],albumId:'42',trackNumber:2}},covers:{u1:'.png'},renames:{u1:'Готовая запись'},albums:{a1:{title:'Старый альбом',artists:[artist],trackIds:['u1']}}};
const sha=n=>Number(n).toString(16).padStart(40,'0'),cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'*'};
async function check(browser,width){
 let head=1,catalog=structuredClone(seed),draft,approve=false,commits=0,requests=[],badWrites=[],media=[],errors=[],stale=false;
 const page=await browser.newPage({viewport:{width,height:width<600?844:900},serviceWorkers:'block'});page.on('pageerror',e=>errors.push(String(e)));page.on('dialog',d=>approve?d.accept():d.dismiss());
 const repo='/repos/thetunix/FkCensorDataYMM';
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
  if(r.request().resourceType()==='media'||p.includes('/tracks/')||p==='/api/stream'){media.push(p);return r.abort();}
  if(u.hostname==='127.0.0.1'){
   if(p==='/api/ym-search'){assert.equal(m,'POST');const body=r.request().postDataJSON();requests.push(body.id);return r.fulfill({json:{items:body.id?(body.id==='42'?[real]:[]):[real]}});}
   if(['/api/catalog-cache','/api/library-index'].includes(p))return r.fulfill(m==='GET'?{status:404,json:{error:'No cache'}}:{json:{ok:true}});
   const f=path.join(up,p==='/'?'YMM_Track_Uploader.html':p);return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
  }
  if(u.hostname==='avatars.yandex.net'||(u.hostname==='raw.githubusercontent.com'&&p.includes('/covers/')))return r.fulfill({path:path.join(publicDir,'img/heart.png')});
  if(u.hostname!=='api.github.com'||!p.startsWith(repo)){badWrites.push(m+' '+p);return r.abort();}
  if(m==='OPTIONS')return r.fulfill({status:204,headers:cors});
  const route=p.slice(repo.length);let out=null;
  if(m==='GET'){
   if(route==='/git/ref/heads/main')out={object:{sha:sha(stale?999:head)}};
   if(route.startsWith('/git/commits/'))out={tree:{sha:sha(head+100)}};
   if(route==='/contents/custom_tracks.json')out={encoding:'base64',content:Buffer.from(JSON.stringify(catalog)).toString('base64')};
   if(route.startsWith('/git/trees/'))out={tree:[{type:'blob',path:'list_v2.json',sha:sha(300)}]};
   if(route==='/git/blobs/'+sha(300))out={encoding:'base64',content:Buffer.from(JSON.stringify({sources:[]})).toString('base64')};
  }else if(m==='POST'||m==='PATCH'){
   const b=r.request().postDataJSON();
   if(route==='/git/blobs'&&b.encoding==='utf-8'){draft=JSON.parse(b.content);out={sha:sha(200)};}
   if(route==='/git/trees'){assert.deepEqual(b.tree.map(x=>x.path),['custom_tracks.json']);out={sha:sha(head+101)};}
   if(route==='/git/commits'){assert.equal(b.parents[0],sha(head));out={sha:sha(head+1)};}
   if(route==='/git/refs/heads/main'&&m==='PATCH'){assert.equal(b.force,false);catalog=draft;head++;commits++;out={object:{sha:sha(head)}};}
  }
  if(out)return r.fulfill({headers:cors,json:out});badWrites.push(m+' '+route);return r.fulfill({status:404,headers:cors,json:{error:'unexpected route'}});
 });
 const go=task=>page.locator('#taskHome [data-task-go="'+task+'"]').click(),back=()=>page.locator('#taskBack').click();
 const show=sel=>page.locator(sel).waitFor(),hidden=sel=>page.locator(sel).waitFor({state:'hidden'});
 async function shot(name){if(captures){fs.mkdirSync(captures,{recursive:true});await page.screenshot({path:path.join(captures,width+'-'+name+'.png'),fullPage:true});}}
 async function noOverflow(){assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'document is horizontally clipped');}
 try{
  await page.goto('http://127.0.0.1:19813/');await show('#taskHome');assert.equal(await page.locator('#taskHome [data-task-go]').count(),9);await hidden('#workLayout');await hidden('.mode-tabs');await noOverflow();await shot('home');
  // User's actual intention starts on the primary tile and never requires the old record dialog.
  await go('link');await show('[data-w-panel="1"]');await page.locator('#wizardLoad').click();await show('#token');assert.match(await page.locator('#wizardStatus').innerText(),/Введи токен GitHub/);await page.locator('#token').fill('offline-test-token');await page.locator('#wizardLoad').click();
  await show('#wizardTrackPicker');await page.locator('#wizardTrackQuery').fill('Готовая запись');assert.equal(await page.locator('#wizardTrackList .wizard-result').count(),1);await shot('step1');await page.locator('#wizardTrackList [data-track="u1"]').click();
  await show('[data-w-panel="2"]');await page.locator('#wizardOAuth').fill('fixture-oauth');await page.locator('#wizardAlbumQuery').fill('Настоящий альбом');await page.locator('#wizardFind').click();await show('#wizardAlbumList [data-album="42"]');await shot('step2');await page.locator('#wizardAlbumList [data-album="42"]').click();
  await show('[data-w-panel="3"]');assert.match(await page.locator('#wizardReviewTrack').innerText(),/Готовая запись/);assert.match(await page.locator('#wizardReviewAlbum').innerText(),/Настоящий альбом/);await page.locator('#wizardPosition').fill('2');await noOverflow();await shot('step3');await hidden('#recordDialog');
  await page.locator('#wizardCommit').click();await page.waitForFunction(()=>document.querySelector('#wizardStatus').textContent.includes('отменено'));assert.equal(commits,0);assert.deepEqual(catalog,seed);
  approve=true;stale=true;await page.locator('#wizardCommit').click();await page.waitForFunction(()=>document.querySelector('#wizardStatus').textContent.includes('Библиотека изменилась'));assert.equal(commits,0);stale=false;
  // Using the Back step leaves the previous selection available and keeps the safe commit check.
  await page.locator('[data-w-back="2"]').click();await page.locator('#wizardAlbumQuery').fill('https://music.yandex.ru/album/42');await page.locator('#wizardFind').click();await show('[data-w-panel="3"]');await page.locator('#wizardPosition').fill('2');
  await page.locator('#wizardCommit').click();await show('[data-w-panel="4"]');assert.equal(commits,1);assert.equal(catalog.uploads.u1.albumId,'42');assert.equal(catalog.uploads.u2.trackNumber,3);assert.deepEqual(catalog.albums.a1.trackIds,[]);assert.deepEqual(catalog.tracks,seed.tracks);assert.deepEqual(catalog.covers,seed.covers);assert.equal(await page.locator('#wizardOAuth').inputValue(),'');await shot('done');
  await page.locator('#wizardAgain').click();await show('#wizardTrackList [data-track="u1"]');assert.match(await page.locator('#wizardTrackList [data-track="u1"]').innerText(),/Настоящий альбом/);await back();
  // Other visible tasks must still land in the relevant working panel.
  await go('upload');await show('#uploadSection');await show('#newMetadata');await show('#uploadPublishPanel');await show('#rights');await hidden('#searchPanel');await back();
  await go('replace');await show('#searchPanel');await show('#changeOptions');assert.equal(await page.locator('#changeAudio').isChecked(),true);await back();
  await go('rename');await show('#searchPanel');assert.equal(await page.locator('#changeTitle').isChecked(),true);assert.equal(await page.locator('#changeAudio').isChecked(),false);await back();
  await go('manage');await show('#taskManagePanel');await hidden('#taskReferencePanel');await hidden('#taskMetadataPanel');await page.locator('#manageList .record-open').first().waitFor();await back();
  await go('metadata');await show('#taskMetadataPanel');await hidden('#taskManagePanel');await hidden('#taskReferencePanel');await back();
  await go('order');await show('#taskReferencePanel');await hidden('#taskReferenceControls');await page.locator('#refLoad').click();await page.locator('#refAlbum').selectOption('a1');await page.locator('#openOrderRef').click();await show('#orderDialog[open]');await page.locator('#orderClose').click();await back();
  await go('custom');await show('#taskReferenceControls');await show('#refAdd');await hidden('#openOrderRef');await back();
  await go('album');await show('#artistAlbumDialog[open]');await show('#aaCover');await show('#aaAudio');await page.locator('#aaClose').click();await back();
  await noOverflow();assert.deepEqual(errors,[]);assert.deepEqual(media,[]);assert.deepEqual(badWrites,[]);assert.deepEqual(requests,['','42','42']);console.log(width+'px: action dashboard, direct three-step link including cancellation / conflict / one metadata commit, next record, all 8 other task routes and original editors PASS.');
 }finally{await page.close();}
}
(async()=>{const b=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{for(const width of [1440,390])await check(b,width);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
