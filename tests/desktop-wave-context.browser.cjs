'use strict';
// Use real desktop Wave/For You nav entry points with an isolated account and
// silent audio. Context is always station metadata, never the current album.
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright'),{setup}=require('./mobile-home-stage.browser.cjs');
const cap=process.env.YMM_WAVE_CONTEXT_CAPTURES,base=process.env.YMM_BASELINE==='1',artDir=process.env.YMM_ACTUAL_WHEEL_ART;
const {publicWheelRows}=require('../src/yandex/official-wave-wheel');
const official=publicWheelRows();
const manifest=artDir&&JSON.parse(fs.readFileSync(path.join(artDir,'art.json'),'utf8'));
const long='Александр и его независимый проект с очень длинным названием The Extended Collective';
const stations=[{id:'mood:night',type:'mood',name:'Ночной пульс'},{id:'genre:neo',type:'genre',name:'Электроника'},{id:'artist:899',type:'artist',name:long},{id:'activity:drive',type:'activity',name:'В дороге'},{id:'recommendation:mix',type:'recommendation',name:'Точная подборка'}];
const album='Песня совсем другого альбома';
const track=(id,n)=>({id:String(id),title:'Рекомендованный трек '+n,artist:'Другой артист',artists:['Другой артист'],artistId:'51',artistList:[{id:'51',name:'Другой артист'}],albumId:'91',album,cover:'/img/test-stage-a',durationMs:600000});
async function shot(pg,label){if(cap){fs.mkdirSync(cap,{recursive:true});await pg.mouse.move(1,1);await pg.screenshot({path:path.join(cap,label+'.png')});}}
async function check(b,material){
 const h=await setup(b,'desktop'),{ctx,pg,errors}=h;let counter=0;const asked=[];
 try{
  await pg.emulateMedia({reducedMotion:'reduce',colorScheme:'dark'});
  const bridge=fs.readFileSync(path.join(__dirname,'../src-tauri/desktop-bridge.js'),'utf8');
  await pg.addInitScript({content:"window.__TAURI__={core:{Channel:class {},invoke:async()=>({})}};localStorage.setItem('ymm.setting.desktopMaterial','"+
    material+"');localStorage.setItem('ymm.setting.desktopFullTranslucent','1');localStorage.setItem('ymm.desktop-wave.v1.12','1');localStorage.setItem('ymm.desktop-wave.v1.12.visual','cover');\n"+bridge});
  // The actual Tauri bridge only attaches on its native loopback origin.
  // Intercept this origin entirely in Playwright: no real localhost service
  // is contacted, and nothing reads the user's profile.
  const origin='http://127.0.0.1:18770',pub=path.join(__dirname,'../public');
  await pg.route(origin+'/**',r=>{
    const p=new URL(r.request().url()).pathname;
    if(p.startsWith('/img/test-stage-'))return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#227e79"/><circle cx="185" cy="106" r="73" fill="#deecc8"/><path d="M0 282 130 102l170 180V300H0" fill="#103b43"/></svg>'});
    if(p==='/api/vibe-shader')return r.fulfill({json:{ok:true,source:''}});
    if(p.startsWith('/api/stream')||r.request().resourceType()==='media')return r.fulfill({path:path.join(pub,'silence.mp3')});
    if(p.startsWith('/api/'))return r.fulfill({json:{ok:true,...(p==='/api/me'?{me:{uid:'12',name:'Тестовый слушатель'},stats:{}}:{items:[],ids:[],blocks:[]})}});
    const file=path.join(pub,p==='/'?'app.html':p);
    return r.fulfill(fs.existsSync(file)&&fs.statSync(file).isFile()?{path:file}:{status:404});
  });
  await pg.route('**/api/img?*',r=>{
    const u=new URL(r.request().url()).searchParams.get('u');
    if(!u?.includes('get-music-misc/'))return r.fallback();
    if(!manifest)return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="44" fill="#537892"/></svg>'});
    const n=manifest[u]||manifest[u.replace(/100x100$/,'200x200')],file=n&&path.join(artDir,n);
    if(!file||!fs.existsSync(file))return r.fulfill({status:404});
    const bytes=fs.readFileSync(file),width=bytes.readUInt32BE(16);
    return u.endsWith('/'+width+'x'+width)?r.fulfill({body:bytes,contentType:'image/png'}):r.fulfill({status:404});
  });
  await pg.route('**/api/stations?**',r=>{
    const u=new URL(r.request().url()),seed=u.searchParams.get('station');
    a.equal(u.searchParams.get('view'),'desktop-wheel');asked.push(seed);
    const rows=seed==='user:onyourwave'?official:[...official].reverse();
    return r.fulfill({json:{ok:true,items:[...rows,...stations.map(st=>({...st,wheelSource:'official',wheelArt:[]}))]}});
  });
  await pg.route('**/api/wave?**',r=>{const id=new URL(r.request().url()).searchParams.get('station');const n=++counter;return r.fulfill({json:{ok:true,station:id,batchId:'context-'+n,items:Array.from({length:6},(_,i)=>track(n*100+i,i))}});});
  await pg.goto(origin+'/');await pg.locator('.desktop-wave-stage').waitFor();
  a.equal(await pg.evaluate(()=>window.ymmDesktop?.isTauri),true,'shipped desktop bridge loaded');
  await pg.addStyleTag({content:'body::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:#383440}'});
  const pick=async (id,caption)=>{
    await pg.locator('.dws-station[data-id="'+id+'"]').click();await pg.waitForFunction(s=>waveMode&&cur_track()?._waveStation===s&&!document.querySelector('.dws-next').disabled,id);
    if(!base)await pg.waitForFunction(c=>document.querySelector('.dws-stage-context').textContent===c,caption);
    a.equal(await pg.locator('.dws-stage-name strong').innerText(),'Рекомендованный трек 0');
    a.ok(asked.includes(id),'wheel requested for the exact selected seed '+id);
    await pg.waitForFunction(s=>Array.from(document.querySelectorAll('.dws-station[data-id]')).find(e=>e.dataset.id.startsWith('activity:'))?.dataset.id===s,id==='user:onyourwave'?'activity:wake-up':'activity:fall-asleep');
  };
  await pg.locator('.dws-play').click();await pg.waitForFunction(()=>waveMode&&!!cur_track());
  await pg.waitForFunction(()=>document.querySelector('.dws-cover img')?.naturalWidth>0);
  const title=pg.locator('.dws-stage-context');
  console.log('default context:',await title.innerText());
  if(!base)a.equal(await title.innerText(),'Моя волна');
  a.equal(asked[0],'user:onyourwave');
  await pg.setViewportSize({width:1008,height:722});
  const wake=pg.locator('.dws-station[data-id="activity:workout"]');
  await wake.evaluate(e=>{const w=e.closest('.dws-wheel');w.scrollTo({top:e.offsetTop+e.offsetHeight/2-w.clientHeight/2,behavior:'instant'});});
  await pg.waitForFunction(()=>document.querySelector('.dws-station[data-id="activity:workout"] img')?.naturalWidth>0);
  await shot(pg,'default-'+material);
  if(base)return;
  await pick('artist:899','Волна по артисту · '+long);
  a.equal(await title.getAttribute('title'),'Волна по артисту · '+long);
  // A track change cannot substitute its title or album for the actual wave.
  const id=await pg.evaluate(()=>cur_track().id);await pg.locator('.dws-next').click();await pg.waitForFunction(x=>cur_track().id!==x,id);
  a.equal(await title.textContent(),'Волна по артисту · '+long);
  if(manifest){await wake.evaluate(e=>{const w=e.closest('.dws-wheel');w.scrollTo({top:e.offsetTop+e.offsetHeight/2-w.clientHeight/2,behavior:'instant'});});await pg.waitForTimeout(120);}
  await shot(pg,'artist-'+material);
  for(const [w,ht] of [[900,560],[1008,722],[1241,764],[1267,765],[2048,990]]){
    await pg.setViewportSize({width:w,height:ht});await pg.evaluate(()=>document.fonts.ready);
    const geo=await pg.evaluate(()=>{
      const q=s=>document.querySelector(s),box=e=>e.getBoundingClientRect(),pill=box(q('.dws-stage-tag')),hero=box(q('.dws-stage-name')),reset=q('.dws-reset'),rb=box(reset),right=box(q('.dws-right')),nav=q('#side .navi[data-v="foryou"]'),label=nav.querySelector('.side-nav-label'),range=document.createRange(),b=box(nav);
      range.selectNodeContents(label);const fragments=Array.from(range.getClientRects()).map(r=>({left:r.left,right:r.right,top:r.top,bottom:r.bottom}));
      const ib=box(nav.querySelector('.ic')),sb=box(q('#side')),test=document.elementFromPoint(rb.x+rb.width/2,rb.y+rb.height/2);
      const c=q('.dws-stage-context');return {fit:pill.left>=right.left&&pill.right<=right.right&&pill.bottom<=hero.top+1,fullText:c.scrollHeight<=c.clientHeight+1,hit:test===reset||reset.contains(test),navFit:fragments.every(r=>r.left>=ib.right-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1&&r.right<=sb.right),fragments,icon:ib.width,sidebar:sb.width,navWidth:b.width,pillWidth:pill.width,pillEnd:pill.bottom,headingStart:hero.top};
    });
    a.ok(geo.fit&&geo.fullText&&geo.hit&&geo.navFit&&geo.icon>=23,JSON.stringify({w,ht,...geo}));
  }
  await pick('genre:neo','Волна по жанру · Электроника');
  await pick('mood:night','Волна под настроение · Ночной пульс');
  await pick('activity:drive','Волна под занятие · В дороге');
  await pick('recommendation:mix','Рекомендации · Точная подборка');
  const nextId=await pg.evaluate(()=>cur_track().id);await pg.locator('.dws-reset').focus();await pg.keyboard.press('Enter');
  await pg.waitForFunction(x=>cur_track().id!==x&&cur_track()._waveStation==='user:onyourwave',nextId);
  a.equal(await title.innerText(),'Моя волна');a.equal(await pg.locator('.dws-reset').isVisible(),false);
  // Playback started outside the scene remembers the actual source name even
  // if the selected recommendation and every returned artist have other names.
  await pg.locator('#side [data-v="foryou"]').click();await pg.locator('.feed-page').waitFor();
  await pg.evaluate(n=>playArtistWave('912',n),'Артист из другой страницы');
  await pg.locator('#side [data-v=home]').click();await pg.waitForFunction(()=>document.querySelector('.dws-stage-context')?.textContent==='Волна по артисту · Артист из другой страницы');
  await pg.locator('#side [data-v=settings]').click();await pg.locator('#settingsPage').waitFor();
  await pg.locator('#side [data-v=home]').click();await pg.waitForFunction(()=>document.querySelector('.dws-stage-context')?.textContent==='Волна по артисту · Артист из другой страницы');
  await pg.locator('.dws-reset').click();await pg.waitForFunction(()=>cur_track()?._waveStation==='user:onyourwave'&&document.querySelector('.dws-stage-context')?.textContent==='Моя волна');
  // Normal desktop panes use the same sidebar label; verify it at the three
  // sizes from the report even after the stage-specific body grid is removed.
  for(const [w,ht] of [[1008,722],[1241,764],[1267,765]]){
    await pg.setViewportSize({width:w,height:ht});
    await pg.locator('#side [data-v="foryou"]').click();await pg.locator('.feed-page').waitFor();
    a.ok(await pg.locator('#side .navi[data-v="foryou"] .side-nav-label').evaluate(e=>{
      const r=e.closest('.navi').getBoundingClientRect(),s=e.closest('#side').getBoundingClientRect(),rr=document.createRange();rr.selectNodeContents(e);
      return e.textContent==='Для вас и Тренды'&&Array.from(rr.getClientRects()).every(x=>x.right<=Math.min(r.right,s.right)+.5&&x.bottom<=r.bottom+.5);
    }),'full For You nav text in ordinary view '+w);
    if(w===1241)await shot(pg,'ordinary-sidebar-'+material);
  }
  a.deepEqual(errors,[]);
  console.log('PASS Wave context + sidebar material='+material+': default, artist/genre/mood/activity, changing tracks, reset, external start, return, long label and 5 window sizes');
 }finally{await ctx.close();}
}
(async()=>{const b=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{for(const m of [1,0])await check(b,m);}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1;});
