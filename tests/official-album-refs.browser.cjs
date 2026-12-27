'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');const root=path.join(__dirname,'../public'),shots=process.env.YMM_REF_CAPTURES;
const artist={id:'91',name:'Оригинальный артист'},album={id:'42',title:'Альбом из каталога',artist:'Артист альбома',artistList:[{id:'92',name:'Артист альбома'}],cover:'/img/heart.png',trackCount:3};
const mk=(id,aid,disc,title,available=true)=>({id:String(id),title,artist:artist.name,artistId:artist.id,artistList:[artist],albumId:aid,album:aid==='42'?album.title:'Исходный релиз',cover:'/img/track-fallback.png',discNumber:disc,trackNumber:1,durationMs:1000,available,catalogAvailable:available});
const manifest={albumTrackRefs:{42:[{trackId:'900',discNumber:1,trackNumber:2},{trackId:'901',discNumber:2,trackNumber:null},{trackId:'902',discNumber:1},{trackId:'10',discNumber:1}]},tracks:{u1:{title:'Своя загрузка'}},uploads:{u1:{title:'Своя загрузка',artists:[artist],albumId:'42',discNumber:1,trackNumber:2}}};
async function check(browser,width){
 const page=await browser.newPage({viewport:{width,height:840},reducedMotion:'reduce'}),audio=[],errors=[],metadata=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',async r=>{const u=new URL(r.request().url()),p=u.pathname;
  if(r.request().resourceType()==='media'||p.includes('/tracks/')||p==='/api/stream'||p.startsWith('/api/download')){audio.push(p);return r.abort();}
  if(u.hostname==='raw.githubusercontent.com'&&p.endsWith('.json'))return r.fulfill({headers:{'access-control-allow-origin':'*'},json:p.endsWith('custom_tracks.json')?manifest:{sources:[]}});
  if(u.hostname!=='ymm.test')return r.abort();if(p==='/api/img')return r.fulfill({path:path.join(root,'img/heart.png')});if(p==='/api/vibe-shader')return r.fulfill({path:path.join(root,'js/vibe-shader.json')});
  if(p.startsWith('/api/')){
   if(p==='/api/tracks'&&u.searchParams.get('canonical')==='1'){metadata.push(u.searchParams.get('ids'));return r.fulfill({json:{ok:true,items:[mk('900','99',3,'Добавленный оригинал'),mk('901','98',1,'Добавление на диск 2'),mk('902','99',1,'Недоступная запись',false)]}});}
   const d={'/api/me':{me:{uid:'101',name:'QA'},stats:{}},'/api/album':{album,items:[mk('10','42',1,'Оригинал 1'),mk('11','42',1,'Оригинал 2'),mk('12','42',2,'Оригинал 3')]},'/api/searchall':{albums:[album],tracks:[],artists:[]}}[p]||{ids:[],items:[],blocks:[]};return r.fulfill({json:{ok:true,...d}});
  }const f=path.join(root,p==='/'?'app.html':p);return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});});
 try{await page.goto('https://ymm.test/');await page.locator('.home-quicks').waitFor();await page.locator((width<900?'#nav':'#side')+' [data-v="search"]').click();await page.locator('#q').fill(album.title);await page.locator('#content [data-album="42"]').first().click();await page.locator('#lst .tr[data-id="900"]').waitFor();
  assert.deepEqual(await page.locator('#lst .tr').evaluateAll(rows=>rows.map(r=>r.dataset.id)),['10','900','u1','11','12','901']);assert.equal(await page.locator('#lst .album-reference-badge').count(),0);assert.equal(await page.locator('#lst .tr[data-id="u1"] .badge').count(),1);assert.equal(await page.locator('#lst [data-id="902"]').count(),0);assert.match(await page.locator('.album-reference-summary').innerText(),/Добавлено в YMM: 2.*Недоступные ссылки: 1/);
  const row=await page.evaluate(()=>window._alb.find(t=>t.id==='900'));assert.equal(row.albumId,'99');assert.equal(row.album,'Исходный релиз');assert.equal(row.discNumber,3);assert.equal(row.ymmReferenceDisc,1);assert.equal(row.artist,artist.name);assert.equal(row.cover,'/img/track-fallback.png');assert.equal(row.uploaded,undefined);assert.equal(row.replaced,undefined);assert.equal(row.ymmReferenceAlbumId,'42');
  const customRef=await page.evaluate(()=>trackRow({...window._alb.find(t=>t.id==='900'),ymmReferenceAlbumId:'a123'},0,''));assert.match(customRef,/album-reference-badge/);
  if(width>=900)await page.locator('#lst [data-id="900"] .mbtn').click();else await page.evaluate(()=>openSheet(TRK('900')));assert.equal(await page.locator('#sheet .sit').filter({hasText:'Скачать'}).count(),0);await page.evaluate(()=>closeSheet());
  assert.equal(await page.evaluate(()=>!!cur_track()),false);assert.equal(await page.evaluate(()=>audio.paused),true);assert.deepEqual(metadata,['900,901,902']);assert.deepEqual(audio,[]);assert.deepEqual(errors,[]);
  if(shots){fs.mkdirSync(shots,{recursive:true});await page.screenshot({path:path.join(shots,width+'-official-overlay.png')});}
  console.log(width+'px: genuine album opened from search, correct mixed disk order, distinct references, no unavailable track/no download/autoplay; original metadata preserved.');
 }finally{await page.close();}}
(async()=>{const b=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{for(const width of [1440,390])await check(b,width);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
