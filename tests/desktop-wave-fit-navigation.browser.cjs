'use strict';
// Actual renderer and scoped CSS; the account, images and silent audio are
// deterministic fixtures. No live library, login or music stream is used.
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright'),{setup}=require('./mobile-home-stage.browser.cjs');
const cap=process.env.YMM_WAVE_FIT_CAPTURES,base=process.env.YMM_BASELINE==='1';
const artists=[{id:'811',name:'Александр Оченьдлинный'},{id:'812',name:'The Long Artist Name'},{id:'813',name:'fleur somewhere far away'},{id:'814',name:'Роман Многословный'}];
const album={id:'91',title:'Тестовый альбом',artist:artists[0].name,artistId:'811',artistList:artists,cover:'/img/fit-yellow.svg'};
const song={id:'8111',title:'Очень длинное русское название — The Extended English Version',artist:artists.map(x=>x.name).join(', '),artists:artists.map(x=>x.name),artistId:'811',artistList:artists,albumId:'91',album:album.title,cover:album.cover,cutoutCover:'/img/fit-portrait.svg',explicit:true,durationMs:600000};
const next={...song,id:'8112',title:'Second extremely-long track title without restarting the current queue',cutoutCover:''};
const widths=[[1008,722],[1241,764],[1267,765],[900,560],[2048,990]];
async function shot(pg,label){if(cap){fs.mkdirSync(cap,{recursive:true});await pg.mouse.move(1,1);await pg.screenshot({path:path.join(cap,label+'.png')});}}
async function setupWave(b){
 const h=await setup(b,'desktop'),{pg}=h; await pg.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
 await pg.addInitScript(()=>{localStorage.setItem('ymm.setting.desktopMaterial','1');localStorage.setItem('ymm.setting.desktopFullTranslucent','1');localStorage.setItem('ymm.desktop-wave.v1.12','1');localStorage.setItem('ymm.desktop-wave.v1.12.visual','cover');window.ymmDesktop={setWindowMaterial:async()=>({ok:true})};});
 await pg.route('**/api/wave?**',r=>r.fulfill({json:{ok:true,station:'user:onyourwave',batchId:'fit',items:[song,next]}}));
 await pg.route('**/api/artist?**',r=>{const id=new URL(r.request().url()).searchParams.get('id');return r.fulfill({json:{ok:true,info:{artist:{...(artists.find(x=>x.id===id)||artists[0]),cover:album.cover},albums:[album],popularTracks:[song,next]}}});});
 await pg.route('**/api/album?**',r=>r.fulfill({json:{ok:true,album,items:[next,song]}}));
 await pg.route('**/api/track?**',r=>r.fulfill({json:{ok:true,track:song}}));
 await pg.route('**/img/fit-yellow.svg',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#f3d731"/><circle cx="150" cy="145" r="95" fill="#191821"/><path d="m75 225 66-125 52 125m18-61 25-64 25 64" stroke="#fff4cc" stroke-width="8" fill="none"/></svg>'}));
 await pg.route('**/img/fit-portrait.svg',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="440" height="550"><ellipse cx="220" cy="110" rx="74" ry="92" fill="#bdad9c"/><path d="M92 154C38 243 10 384 26 550H414C424 365 389 240 348 154Z" fill="#33343a"/><path d="M192 153H248L290 235 220 306 150 235Z" fill="#9d8c7c"/></svg>'}));
 // Keep real media seeks working for the local silent fixture, including
 // browser byte-range requests after navigation.
 const sample=fs.readFileSync(path.join(__dirname,'../public/silence.mp3'));
 await pg.route(/\/api\/stream(?:\/|\?)/,r=>{
   const m=(r.request().headers().range||'').match(/^bytes=(\d+)-(\d*)$/);
   const start=m?Number(m[1]):0,end=m&&m[2]?Math.min(Number(m[2]),sample.length-1):sample.length-1;
   if(start>end)return r.fulfill({status:416,headers:{'Content-Range':'bytes */'+sample.length}});
   const headers={'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Length':String(end-start+1)};
   if(m)headers['Content-Range']='bytes '+start+'-'+end+'/'+sample.length;
   return r.fulfill({status:m?206:200,headers,body:sample.subarray(start,end+1)});
 });
 await pg.route('**/api/vibe-shader',r=>r.fulfill({path:path.join(__dirname,'../public/js/vibe-shader.json'),contentType:'application/json'}));
 await pg.goto('https://ymm.test/');await pg.locator('.desktop-wave-stage').waitFor();
 await pg.locator('.dws-cover img').evaluate(i=>i.decode());await pg.evaluate(()=>document.fonts.ready);
 return h;
}
async function inspect(pg,mode){
 return pg.evaluate((mode)=>{
  const q=s=>document.querySelector(s),box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom};};
  const stage=box(q('.desktop-wave-stage')),right=box(q('.dws-right')),main=box(q('#main')),side=box(q('#side')),
   boxes=Object.fromEntries(['.dws-stage-name','.dws-visual','.dws-cover','.dws-artist-credit','.dws-line','.dws-time','.dws-volume','.dws-dislike','.dws-like','.dws-menu','.dws-play'].map(s=>[s,q(s)&&box(q(s))]).filter(x=>x[1])),
   hits=['.dws-volume','.dws-dislike','.dws-like','.dws-menu','.dws-play','.dws-scrub'].map(s=>{const e=q(s),r=box(e),x=r.x+(s==='.dws-scrub'?r.w*.08:r.w/2),y=r.y+r.h/2,t=document.elementFromPoint(x,y);return [s,!!t&&(e===t||e.contains(t))];}),
   credit=q('.dws-artist-credit');
  return {stage,right,main,side,boxes,hits,credit:credit&&{sw:credit.scrollWidth,cw:credit.clientWidth,client:credit.clientHeight,scroll:credit.scrollHeight},bar:q('#bar').getBoundingClientRect().height,mode,viewport:[innerWidth,innerHeight]};
 },mode);
}
async function main(b){
 const {ctx,pg,errors}=await setupWave(b);try{
 const nav=k=>pg.locator('#side [data-v='+k+']').click(),mode=async m=>{await nav('settings');await pg.locator('#setDesktopWaveVisual').selectOption(m);await nav('home');await pg.locator('.desktop-wave-stage[data-visual='+m+']').waitFor();};
 const restore=async()=>{await pg.goBack();await pg.locator('.desktop-wave-stage').waitFor();a.equal(await pg.evaluate(()=>cur_track()?.id),'8111','back retains current song');};
 const noRestart=()=>pg.evaluate(()=>({id:cur_track()?.id,items:queue.map(t=>t.id),paused:audio.paused,wave:waveMode}));
 if(!base){
   // A selected recommendation's text or cover must never autoplay merely
   // because the user wants information about it.
   await pg.locator('.dws-stage-name .dws-track-link').click();
   await pg.locator('.album-page[data-album-id="91"] .album-track-target[data-id="8111"]').waitFor();
   a.equal(await pg.evaluate(()=>!!cur_track()),false);await pg.goBack();await pg.locator('.desktop-wave-stage').waitFor();
 }
 for(const m of ['cover','portrait','none']){
   if(m!=='cover')await mode(m);if(!await pg.evaluate(()=>!!cur_track())){await pg.locator('.dws-play').click();await pg.waitForFunction(()=>!!cur_track()&&!audio.paused&&audio.readyState>=1);await pg.locator('.dws-play').click();await pg.waitForFunction(()=>audio.paused);}
   if(m==='portrait')await pg.locator('.has-portrait .dws-portrait').waitFor();
   for(const [w,h] of widths){
     await pg.setViewportSize({width:w,height:h});if(w===1008||w===1241)await shot(pg,m+'-'+w);
     const z=await inspect(pg,m);console.log(JSON.stringify({mode:m,viewport:z.viewport,stageWidth:z.stage.w,rightW:z.right.w,r:z.boxes['.dws-menu'].right,stageRight:z.stage.right,credit:z.credit,hits:z.hits}));
     if(base)continue;
     const tol=1.5;
     a.ok(z.stage.right<=w+tol&&z.main.right<=w+tol&&z.stage.w>0,'stage wider than viewport '+JSON.stringify(z));
     for(const sel of ['.dws-stage-name','.dws-visual','.dws-cover','.dws-line','.dws-time','.dws-menu','.dws-like','.dws-dislike','.dws-volume','.dws-play']){
       const r=z.boxes[sel];a.ok(r.x>=z.right.x-tol&&r.right<=z.right.right-tol/2&&r.y>=z.stage.y-tol&&r.bottom<=z.stage.bottom+tol,sel+' outside its panel '+JSON.stringify(z));
     }
     a.ok(z.hits.every(x=>x[1]),'controls obscured '+JSON.stringify(z));
     a.equal(z.bar,0);
     if(m==='cover'){
       const t=z.boxes['.dws-stage-name'],pic=z.boxes['.dws-cover'],cr=z.boxes['.dws-artist-credit'],tim=z.boxes['.dws-time'];
       a.ok(pic.w>=90&&Math.abs(pic.w-pic.h)<2,'cover should be square and visible');
       a.ok(t.bottom<=pic.y+tol&&pic.bottom<=cr.y+tol&&cr.bottom<tim.y,JSON.stringify(z));
       a.ok(z.credit.sw<=z.credit.cw+1,'artist credit overflows horizontally');
     }
   }
   if(base)continue;
   await pg.setViewportSize({width:1008,height:722});
   // Verify that navigation preserves running playback, not merely a
   // paused queue. The player's silent local fixture is the only sound source.
   await pg.locator('.dws-play').click();await pg.waitForFunction(()=>!audio.paused);
   const before=await noRestart(),beforeTime=await pg.evaluate(()=>audio.currentTime);
   if(m==='cover'){
     await pg.locator('.dws-stage-name .dws-track-link').click();
   }else{
     await pg.locator('.dws-label').focus();await pg.keyboard.press('Enter');
   }
   await pg.locator('.album-page[data-album-id="91"] .album-track-target[data-id="8111"]').waitFor();a.deepEqual(await noRestart(),before);a.ok(await pg.evaluate(t=>audio.currentTime>=t-.3,beforeTime),'track did not restart from beginning');a.ok(await pg.locator('#bar').isVisible());await restore();
   if(m==='portrait'){
     await pg.locator('.dws-portrait-link').click();await pg.locator('.artist-desktop-card').waitFor();a.equal(await pg.evaluate(()=>location.hash),'#artist/811');a.deepEqual(await noRestart(),before);await restore();
   }
   const credit=m==='cover'?pg.locator('.dws-artist-credit'):pg.locator('.dws-stage-name');
   a.deepEqual(await credit.locator('a').allTextContents(),artists.map(x=>x.name));
   await credit.getByRole('link',{name:artists[3].name}).focus();await pg.keyboard.press('Enter');await pg.locator('.artist-desktop-card').waitFor();a.equal(await pg.evaluate(()=>location.hash),'#artist/814');a.deepEqual(await noRestart(),before);await restore();
   if(m==='cover'){
     await pg.locator('.dws-cover').click();await pg.locator('.album-page[data-album-id="91"] .album-track-target[data-id="8111"]').waitFor();a.deepEqual(await noRestart(),before);await restore();
   }else{
     await pg.locator('.dws-cover').click();await pg.locator('#full.on').waitFor();await pg.evaluate(()=>closeFull());a.deepEqual(await noRestart(),before);
   }
   await pg.locator('.dws-play').click();await pg.waitForFunction(()=>audio.paused);
   const seekFrom=await pg.evaluate(()=>audio.currentTime);
   await pg.locator('.dws-scrub').focus();await pg.keyboard.press('ArrowRight');await pg.waitForFunction(t=>audio.currentTime>=t+3,seekFrom).catch(async e=>{throw Error('Seek state: '+JSON.stringify(await pg.evaluate(()=>({time:audio.currentTime,paused:audio.paused,duration:audio.duration,ready:audio.readyState,error:audio.error?.code,focus:document.activeElement?.className})))+' '+e.message);});a.equal(await pg.evaluate(()=>cur_track().id),'8111');
   await pg.locator('#side [data-v="search"]').click();await pg.locator('.search-page').waitFor();a.ok(await pg.locator('#bar').isVisible());await nav('home');
 }
 a.deepEqual(errors,[]);
 }finally{await ctx.close();}
}
(async()=>{const b=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{await main(b);console.log(base?'Captured baseline':'PASS desktop wave fit/navigation: 5 viewports, 3 modes, long titles, all controls, artist/album links, keyboard, Back, seek and queue preserved.');}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1;});
