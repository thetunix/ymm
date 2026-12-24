'use strict';
// Actual Uploader and client DOM; every HTTP(S) request is intercepted. Only
// in-memory fixture refs can change. No account, production catalog or media.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const dir=path.join(__dirname,'../public'),upDir=path.join(__dirname,'../tools/track-uploader/3.2'),captures=process.env.YMM_AVATAR_CAPTURES;
const artist={id:'424242',name:'Heroinwater'},portrait='/img/mock-artist-portrait.svg',title='Проверка обложки';
const seed={tracks:{},uploads:{},covers:{},renames:{},albums:{},trackMetadata:{1001:{artists:[artist]}}};
const fork={sources:[]},status=(s)=>s.repeat(40),errorList=[],media=[];
const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'*'};
function protect(r){const u=new URL(r.request().url());if(r.request().resourceType()==='media'||u.pathname.includes('/tracks/')||u.pathname==='/api/stream'){media.push(u.pathname);return true;}return false;}
async function makeAlbum(browser){
 const page=await browser.newPage({serviceWorkers:'block'});page.on('pageerror',e=>errorList.push(String(e)));page.on('dialog',d=>d.accept());
 let catalog=structuredClone(seed),next=null,tree=null,committed=false;
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,method=r.request().method();if(protect(r))return r.abort();
  if(u.hostname==='uploader.test'){
   const file=path.join(upDir,p==='/'?'YMM_Track_Uploader.html':p);return r.fulfill(fs.existsSync(file)&&fs.statSync(file).isFile()?{path:file}:{status:404});
  }
  if(u.hostname!=='api.github.com'||!p.startsWith('/repos/thetunix/FkCensorDataYMM/'))return r.abort();
  if(method==='OPTIONS')return r.fulfill({status:204,headers:cors});
  const route=p.slice('/repos/thetunix/FkCensorDataYMM'.length);let out=null;
  if(method==='GET'){
   if(route==='/git/ref/heads/main')out={object:{sha:status('1')}};
   if(route==='/git/commits/'+status('1'))out={tree:{sha:status('2')}};
   if(route==='/contents/custom_tracks.json')out={encoding:'base64',content:Buffer.from(JSON.stringify(catalog)).toString('base64')};
   if(route==='/git/trees/'+status('2'))out={tree:[{type:'blob',path:'list_v2.json',sha:status('3')}]};
   if(route==='/git/blobs/'+status('3'))out={encoding:'base64',content:Buffer.from(JSON.stringify(fork)).toString('base64')};
  }else if(method==='POST'||method==='PATCH'){
   const body=r.request().postDataJSON();
   if(route==='/git/blobs'){if(body.encoding==='utf-8')next=JSON.parse(body.content);out={sha:status(body.encoding==='utf-8'?'5':'4')};}
   if(route==='/git/trees'){tree=body.tree;out={sha:status('6')};}
   if(route==='/git/commits')out={sha:status('7')};
   if(route==='/git/refs/heads/main'&&method==='PATCH'){assert.equal(body.force,false);catalog=next;committed=true;out={object:{sha:status('7')}};}
  }
  if(!out)throw Error('Unexpected mocked uploader request: '+method+' '+route);
  return r.fulfill({headers:cors,json:out});
 });
 try{
  await page.goto('https://uploader.test/');await page.locator('#token').fill('offline-fixture');await page.getByRole('button',{name:'Создать альбом исполнителя'}).click();
  await page.locator('#aaArtist').fill(artist.name);await page.locator('#aaArtistHits [data-artist="'+artist.id+'"]').click();
  await page.locator('#aaTitle').fill(title);await page.locator('#aaDate').fill('2026-01-02');
  await page.locator('#aaCover').setInputFiles(path.join(dir,'img/heart.png'));await page.locator('#aaRights').check();await page.locator('#aaSave').click();
  await page.waitForFunction(()=>document.querySelector('#aaStatus').textContent.startsWith('Альбом создан.'));
  assert(committed);const [id]=Object.keys(catalog.albums);assert.match(id,/^a\d+$/);assert.equal(catalog.albums[id].title,title);assert.equal(catalog.albums[id].cover,'.png');assert.deepEqual(catalog.albums[id].artists,[artist]);
  assert.deepEqual(tree.map(x=>x.path).sort(),['covers/albums/'+id+'.png','custom_tracks.json']);assert.deepEqual({...catalog,albums:{}},seed);
  console.log('Uploader 3.2: real Create artist album form published only an album jacket and the same artist ID to the in-memory recorder.');return {catalog,id};
 }finally{await page.close();}
}
async function check(browser,width,{catalog,id}){
 const page=await browser.newPage({viewport:{width,height:840},reducedMotion:'reduce',serviceWorkers:'block'});page.on('pageerror',e=>errorList.push(String(e)));let reads=0;
 let profileDelay=0,searchMode='sparse';
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname;if(protect(r))return r.abort();
  if(u.hostname==='raw.githubusercontent.com'){
   if(p.endsWith('custom_tracks.json'))return r.fulfill({headers:cors,json:catalog});
   if(p.endsWith('list_v2.json'))return r.fulfill({headers:cors,json:fork});
   if(p.endsWith('/covers/albums/'+id+'.png'))return r.fulfill({path:path.join(dir,'img/heart.png'),headers:cors});
   return r.abort();
  }
  if(u.hostname!=='ymm.test')return r.abort();
  if(p===portrait)return r.fulfill({path:path.join(__dirname,'fixtures/artist-portrait.svg')});
  if(p==='/api/img')return r.fulfill({path:path.join(dir,'img/heart.png')});
  if(p==='/api/vibe-shader')return r.fulfill({path:path.join(dir,'js/vibe-shader.json')});
  if(p.startsWith('/api/')){
   if(p==='/api/artist'){
    const key=u.searchParams.get('id');if(key!==artist.id)return r.fulfill({status:404,json:{ok:false}});
    reads++;if(profileDelay)await new Promise(ok=>setTimeout(ok,profileDelay));
    return r.fulfill({json:{ok:true,info:{artist:{...artist,cover:portrait,photos:[portrait]},popularTracks:[],albums:[]}}});
   }
   const info={'/api/me':{me:{uid:'101',name:'QA'},stats:{}},'/api/collection/artists':{items:[{...artist,position:1,listenTimeSeconds:420}]},'/api/library/entities':{artists:[artist.id],albums:[]},
    '/api/searchall':{artists:searchMode==='official'?[{...artist,cover:portrait}]:[],tracks:[],albums:[]},'/api/artist/familiar':{collection:[],wave:[]}}[p]||{ids:[],items:[],blocks:[]};return r.fulfill({json:{ok:true,...info}});
  }
  const file=path.join(dir,p==='/'?'app.html':p);return r.fulfill(fs.existsSync(file)&&fs.statSync(file).isFile()?{path:file}:{status:404});
 });
 const nav=(width<900?'#nav':'#side'),card=page.locator('#content .rndc').filter({hasText:artist.name});
 async function waitImage(selector,src){await page.waitForFunction(({selector,src})=>{const el=document.querySelector(selector);return el?.getAttribute('src')===src&&el.complete&&el.naturalWidth>0;},{selector,src});}
 async function shot(label){if(captures){fs.mkdirSync(captures,{recursive:true});await page.screenshot({path:path.join(captures,width+'-'+label+'.png')});}}
 try{
  await page.goto('https://ymm.test/');await page.locator('.home-quicks').waitFor();await page.locator(nav+' [data-v="search"]').click();
  profileDelay=650;await page.locator('#q').fill(artist.name);await card.waitFor();assert.equal(await card.locator('img[src*="covers/albums"]').count(),0);
  const result=page.locator('#content [data-album="'+id+'"]');await result.first().waitFor();assert.match(await result.first().locator('img').first().getAttribute('src'),new RegExp('covers/albums/'+id+'\\.png'));
  await waitImage('#content .rndc img',portrait);await shot('search');assert.equal(reads,1);await card.click();
  const selector=width<900?'#artistMobileGallery .artist-mobile-slide img':'#artistDesktopCard img.artava';await waitImage(selector,portrait);await shot('profile');
  const release=page.locator('[data-album="'+id+'"]').first();await release.waitFor();await release.click();await page.waitForSelector('.album-title');assert.equal(await page.locator('.album-title').innerText(),title);
  const releaseImage=page.locator('.album-cover-wrap img').first();assert.match(await releaseImage.getAttribute('src'),new RegExp(id+'\\.png'));
  await page.locator(width<900?'#nav [data-v="library"]':'#side [data-v="collection"]').first().click();await waitImage('.dc-artist img',portrait);await shot('collection');
  const before=reads;searchMode='official';await page.locator(nav+' [data-v="search"]').click();await page.locator('#q').fill(artist.name+' ');await waitImage('#content .rndc img',portrait);assert.equal(reads,before);
  console.log(width+'px: created album → sparse search result → opened artist → album → collection → upstream search: portrait matches on both artist screens; album retains its uploaded cover.');
 }finally{await page.close();}
}
(async()=>{const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{const album=await makeAlbum(browser);for(const width of [1440,390])await check(browser,width,album);assert.deepEqual(errorList,[]);assert.deepEqual(media,[]);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
