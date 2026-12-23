'use strict';
// Exercise the ordinary search → artist card and Listen/row paths. Set both
// manifest paths to run against production *metadata*. No audio leaves the mock.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const shared=require('../public/js/shared-library'),publicDir=path.join(__dirname,'../public');
const artists=[
  ['453589','Валентин Стрыкало'],['67437','System of A Down'],
  ['3879764','kizaru'],['13992820','madk1d']
].map(([id,name])=>({id,name}));
function fixtures(){
  const source={tracks:{},albums:{},tracksStorages:[{urlTemplate:'https://raw.githubusercontent.com/fcensor-data/FkCensorData_01/main/tracks/%%',trackIds:[]}]};
  const owned={tracks:{},albums:{},uploads:{}};
  artists.slice(0,3).forEach((a,idx)=>{
    for(let i=0;i<8;i++){
      const n=String(600000001100000+100*idx+i),alId=String(2000000000+10*idx+(i%3));
      source.tracks[n]={title:'Тест '+i,artists:[a]};source.tracksStorages[0].trackIds.push({id:n,durationMs:60000+i});
      const al=source.albums[alId]||={title:'Релиз '+alId,artists:[a],volumes:[[]]};al.volumes[0].push({id:n});
    }
  });
  for(let i=0;i<2;i++){const id='u81'+i;owned.tracks[id]={title:'Своя запись '+i,durationMs:90000};owned.uploads[id]={artists:[artists[3]]};}
  owned.albums.a811={title:'Проверка ссылок',artists:[artists[3]],trackIds:['901','902','u810','u811']};
  return {fork:{sources:[source]},owned};
}
const full=!!(process.env.YMM_FORK_MANIFEST&&process.env.YMM_OWNER_MANIFEST);
const {fork,owned}=full?
  {fork:JSON.parse(fs.readFileSync(process.env.YMM_FORK_MANIFEST)),owned:JSON.parse(fs.readFileSync(process.env.YMM_OWNER_MANIFEST))}:fixtures();
const catalog=shared.parse(owned,fork),hit={id:'910000001',title:'Решено (Remix)',available:true,durationMs:150000,
  artist:'DJKATANA, Валентин Стрыкало',artistId:'313',artistList:[{id:'313',name:'DJKATANA'},artists[0]],albumId:'919999'};
async function check(browser,width){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),errors=[],audio=[];
  page.on('pageerror',e=>errors.push(String(e)));
  try{
    await page.route('**/*',async r=>{
      const u=new URL(r.request().url()),p=u.pathname;
      if(u.hostname==='raw.githubusercontent.com'&&p.endsWith('.json'))return r.fulfill({json:p.endsWith('/list_v2.json')?fork:owned,headers:{'access-control-allow-origin':'*'}});
      if(r.request().resourceType()==='media'||p.includes('/tracks/')||p==='/api/stream'){audio.push(p);return r.abort();}
      if(r.request().resourceType()==='image'&&u.hostname!=='ymm.test')return r.fulfill({path:path.join(publicDir,'img/heart.png')});
      if(u.hostname!=='ymm.test')return r.abort();
      if(p==='/api/img')return r.fulfill({path:path.join(publicDir,'img/heart.png')});
      if(p==='/api/vibe-shader')return r.fulfill({path:path.join(publicDir,'js/vibe-shader.json')});
      if(p.startsWith('/api/')){
        if(!full&&p==='/api/tracks'&&u.searchParams.get('ids')==='901,902')return r.fulfill({json:{ok:true,items:[
          {id:'901',title:'Связанный трек',artistId:artists[3].id,artistList:[artists[3]],available:true,durationMs:75000},
          {id:'902',title:'Чужой трек на сборнике',artistId:artists[0].id,artistList:[artists[0]],available:true,durationMs:80000}]}});
        if(p==='/api/artist'&&u.searchParams.get('id')===artists[0].id)return r.fulfill({json:{ok:true,info:{artist:{...artists[0],listeners:19871},popularTracks:[hit]}}});
        if(['/api/artist','/api/artist/tracks','/api/artist/albums'].includes(p))return r.fulfill({status:404,json:{ok:false,error:'not found'}});
        const data={'/api/me':{me:{uid:'4242',name:'UI'},stats:{}},'/api/artist/familiar':{collection:[],wave:[]},'/api/searchall':{tracks:[],artists:[],albums:[]}}[p]||{items:[],ids:[],blocks:[]};
        return r.fulfill({json:{ok:true,...data}});
      }
      const filename=path.join(publicDir,p==='/'?'app.html':p);
      return r.fulfill(fs.existsSync(filename)&&fs.statSync(filename).isFile()?{path:filename}:{status:404});
    });
    await page.goto('https://ymm.test/');await page.waitForSelector('.home-quicks');
    await page.evaluate(()=>{playQueue=(tracks,index)=>{window.picksQueue={ids:tracks.map(t=>t.id),artist:tracks._queueArtistId,playing:tracks[index]?.id};};});
    for(const [index,artist] of artists.entries()){
      await page.locator((width<900?'#nav':'#side')+' [data-v="search"]').click();
      await page.locator('#q').fill(artist.name);
      const card=page.locator('#content .rndc').filter({has:page.getByText(artist.name,{exact:true})}).first();
      await card.click();await page.waitForSelector(width<900?'.artist-mobile-page':'.artist-desktop-card');
      const top=page.locator(width<900?'.artist-mobile-pop .artist-mob-track':'.art-pop-col #lst .tr');
      const ids=await top.evaluateAll(rows=>rows.map(r=>r.dataset.id||_artistMobTracks[Number(r.dataset.mi)].id));
      const available=[...catalog.uploads.values()].filter(t=>t.artistList?.some(x=>x.id===artist.id));
      const linked=(!full&&index===3)?['901']:[];
      assert.equal(ids.length,Math.min(5,available.length+(index===0?1:0)+linked.length));assert.equal(new Set(ids).size,ids.length);
      const picks=index===0?ids.slice(1):ids,credit=new Set(available.map(t=>t.id).concat(linked));assert(picks.every(id=>credit.has(id)));
      if(index===0){
        assert.equal(ids[0],hit.id);
        const albums=new Set(picks.map(id=>catalog.uploads.get(id).albumId));
        assert.equal(albums.size,3,'Strykalo should include songs from all three releases');
        assert.match((await page.locator('#content').innerText()).replace(/\s/g,' '),/19 871 слушатель в месяц/);
      }
      assert.match(await page.locator('.artist-chart-source').innerText(),/библиотек/);
      const last=top.nth(ids.length-1);await last.click();
      assert.deepEqual(await page.evaluate(()=>picksQueue),{artist:artist.id,ids,playing:ids.at(-1)});
      const more=await page.evaluate(async({id,ids})=>(await artistQueuePager(id,ids.map(id=>({id})))()).map(t=>t.id),{id:artist.id,ids});
      assert(!more.some(id=>ids.includes(id)));assert(more.every(id=>credit.has(id)));
      await page.locator(width<900?'.artist-mobile-actions':'.artist-desktop-card .artctl').getByRole('button',{name:'Слушать',exact:true}).click();
      await page.waitForFunction(first=>picksQueue?.playing===first,ids[0]);
      const queue=await page.evaluate(()=>picksQueue);assert.equal(queue.artist,artist.id);
      assert.deepEqual(queue.ids.slice(0,ids.length),ids);assert.equal(new Set(queue.ids).size,queue.ids.length);
      console.log(width+'px: '+artist.name+' → '+ids.length+' visible, '+available.length+' eligible uploads, same row/Listen queue');
    }
    assert.deepEqual(errors,[]);assert.deepEqual(audio,[]);
  }finally{await page.close();}
}
module.exports=check;
if(require.main===module)(async()=>{const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{for(const width of [1440,390])await check(browser,width);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
