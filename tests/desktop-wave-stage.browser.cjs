'use strict';
// Browser entry point, isolated synthetic account, silence instead of streamed music.
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright'),{setup}=require('./mobile-home-stage.browser.cjs');
const cap=process.env.YMM_DESKTOP_WAVE_CAPTURES;
async function shot(pg,label){if(cap){fs.mkdirSync(cap,{recursive:true});await pg.screenshot({path:path.join(cap,label+'.png')});}}
async function setOpt(pg,on){await pg.locator('#side [data-v=settings]').click();await pg.locator('#setDesktopWaveStage').setChecked(on);await pg.locator('#side [data-v=home]').click();}
async function basic(b){
 const h=await setup(b,'desktop'),{ctx,pg}=h;try{
 await pg.addInitScript(()=>localStorage.setItem('ymm.setting.desktopMaterial','0'));await pg.emulateMedia({colorScheme:'dark'});await pg.goto('https://ymm.test/');await pg.locator('.home-quicks').waitFor();
 a.equal(await pg.locator('.desktop-wave-stage').count(),0);await shot(pg,'classic');
 await setOpt(pg,true);await pg.locator('.dws-label:has-text("Берег")').waitFor();await pg.locator('.dws-station[data-id="mood:night"]').waitFor();await pg.evaluate(()=>document.fonts.ready);
 a.equal(await pg.evaluate(()=>!!cur_track()),false,'opening a skin must not start audio');await shot(pg,'wave-idle');
 const measure=()=>pg.evaluate(()=>{const l=document.querySelector('.dws-left').getBoundingClientRect(),r=document.querySelector('.dws-right').getBoundingClientRect(),c=document.querySelector('.desktop-wave-stage').getBoundingClientRect(),last=document.querySelector('.dws-play').getBoundingClientRect();return {ratio:l.width/c.width,h:c.height,gap:r.left-l.right,overflow:c.right-document.querySelector('#content').getBoundingClientRect().right,play:last.bottom,edge:c.bottom};});
 const geom=await measure();a.ok(Math.abs(geom.ratio-.4)<.015&&geom.h>550&&Math.abs(geom.gap)<1&&geom.overflow<2&&geom.play<geom.edge,JSON.stringify(geom));
 await pg.locator('.dws-wheel').focus();const before=await pg.locator('.dws-wheel').evaluate(e=>e.scrollTop);await pg.keyboard.press('ArrowDown');await pg.waitForFunction(y=>Math.abs(document.querySelector('.dws-wheel').scrollTop-y)>25,before);
 a.equal(await pg.evaluate(()=>!!cur_track()),false,'browsing stations does not play or skip a track');
 await pg.locator('.dws-play').click();await pg.waitForFunction(()=>!!cur_track());await pg.locator('.desktop-wave-stage.has-portrait .dws-portrait').waitFor();await pg.waitForFunction(()=>document.querySelector('.dws-portrait')?.naturalWidth>0);await shot(pg,'wave-portrait');
 a.equal(await pg.locator('.dws-explicit svg').count(),1);await pg.locator('.dws-like').click();await pg.waitForFunction(()=>document.querySelector('.dws-like')?.getAttribute('aria-pressed')==='true');a.equal(h.likes.size,1);
 await pg.locator('.dws-like').click();await pg.waitForFunction(()=>document.querySelector('.dws-like')?.getAttribute('aria-pressed')==='false');
 await pg.locator('.dws-volume').click();await pg.waitForFunction(()=>audio.muted||!audio.volume);await pg.locator('.dws-volume').click();
 await pg.locator('.dws-gain-pop input').focus();await pg.keyboard.press('End');a.equal(await pg.evaluate(()=>audio.volume),1);
 await pg.locator('.dws-scrub').focus();await pg.keyboard.press('ArrowRight');await pg.waitForFunction(()=>+document.querySelector('.dws-scrub').value>0,null,{timeout:3500}).catch(async e=>{throw new Error('Seek state: '+JSON.stringify(await pg.evaluate(()=>({disabled:document.querySelector('.dws-scrub').disabled, value:document.querySelector('.dws-scrub').value, focused:document.activeElement?.className, ct:audio.currentTime, duration:audio.duration, ready:audio.readyState, paused:audio.paused, error:audio.error?.message, src:audio.currentSrc, track:cur_track()?.id}))));});
 await pg.locator('.dws-menu').click();await pg.locator('#sheet').waitFor();await pg.evaluate(()=>closeSheet());
 await pg.locator('.dws-cover').click();await pg.locator('#full.on').waitFor();await pg.evaluate(()=>closeFull());await pg.locator('#full.on').waitFor({state:'hidden'});
 await pg.locator('.dws-next').click();await pg.locator('.dws-label:has-text("Орбита")').waitFor();a.equal(await pg.locator('.dws-portrait').isVisible(),false,'ordinary artist avatar is never a stage cutout');
 await pg.locator('.dws-prev').click();await pg.locator('.dws-label:has-text("Берег")').waitFor();
 await pg.locator('.dws-station[data-id="mood:night"]').click();await pg.waitForFunction(()=>waveStation==='mood:night');await pg.locator('.dws-stage-context:has-text("Ночной пульс")').waitFor();
 const n=h.waves;await pg.locator('.dws-station[data-id=".shake"]').click();await pg.waitForFunction(()=>!document.querySelector('.dws-next').disabled);a.ok(h.waves>n,'shake requests real station batch');
 await pg.locator('.dws-station[data-kind=return][data-id]').click();await pg.waitForFunction(()=>waveStation==='user:onyourwave');
 for(const [w,ht] of [[1000,620],[1440,900],[2560,1351]]){await pg.setViewportSize({width:w,height:ht});const m=await measure();a.ok(m.play<m.edge&&m.overflow<2,JSON.stringify(m));}
 await pg.setViewportSize({width:800,height:720});await pg.locator('.home-quicks').waitFor();a.equal(await pg.locator('.desktop-wave-stage').count(),0);await pg.setViewportSize({width:1440,height:900});await pg.locator('.desktop-wave-stage').waitFor();await pg.reload();await pg.locator('.desktop-wave-stage').waitFor();
 await pg.emulateMedia({colorScheme:'light'});await pg.waitForFunction(()=>getComputedStyle(document.querySelector('.desktop-wave-stage')).backgroundColor==='rgb(245, 243, 240)');await shot(pg,'wave-light');await pg.emulateMedia({colorScheme:'dark'});
 await pg.evaluate(()=>document.documentElement.classList.add('ymm-electron','ymm-acrylic-mode','ymm-full-translucent'));await pg.waitForFunction(()=>getComputedStyle(document.querySelector('.desktop-wave-stage')).backgroundColor==='rgba(0, 0, 0, 0)');await shot(pg,'wave-acrylic');
 await setOpt(pg,false);await pg.locator('.home-quicks').waitFor();await pg.reload();await pg.locator('.home-quicks').waitFor();a.equal(await pg.locator('.desktop-wave-stage').count(),0);a.deepEqual(h.errors,[]);
 }finally{await ctx.close();}
}
// A hidden #bar alone is not enough: the old grid row can still reserve 78 px.
async function visualModes(b){
 const {ctx,pg,errors}=await setup(b,'desktop');try{
   // WebKit requests independent byte ranges. Preserve their offsets and lengths;
   // a 200 full-file response to every seek can make GStreamer recover/advance.
   const sample=fs.readFileSync(path.join(__dirname,'../public/silence.mp3'));
   await pg.route('**/api/stream/**',async r=>{
     const range=r.request().headers().range,m=range&&range.match(/^bytes=(\d+)-(\d*)$/);
     let start=m?Number(m[1]):0,end=m&&m[2]?Math.min(Number(m[2]),sample.length-1):sample.length-1;
     if(start>end)return r.fulfill({status:416,headers:{'Content-Range':'bytes */'+sample.length}});
     const headers={'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Length':String(end-start+1)};
     if(m)headers['Content-Range']='bytes '+start+'-'+end+'/'+sample.length;
     return r.fulfill({status:m?206:200,headers,body:sample.subarray(start,end+1)});
   });
   await pg.goto('https://ymm.test/');const bar=pg.locator('#bar'),home=pg.locator('#side [data-v=home]'),settings=pg.locator('#side [data-v=settings]');
   await pg.locator('.home-quicks').waitFor();a.ok(await bar.isVisible());
   await settings.click();const toggle=pg.locator('#setDesktopWaveStage'),select=pg.locator('#setDesktopWaveVisual');
   a.equal(await select.inputValue(),'portrait');a.ok(await select.isDisabled());
   await toggle.check();await home.click();await pg.locator('.dws-play').click();await pg.locator('.has-portrait .dws-portrait').waitFor();
   await pg.waitForFunction(()=>!audio.paused && audio.currentTime>.25);
   await pg.locator('.dws-play[aria-label="Пауза"]').click();await pg.waitForFunction(()=>audio.paused);
   const id=await pg.evaluate(()=>cur_track().id);
   for(const v of ['none','cover','portrait']){
     await settings.click();await pg.locator('#settingsPage').waitFor();a.ok(await bar.isVisible(),'mini-player was not restored on Settings');
     await select.selectOption(v);await home.click();await pg.locator('.desktop-wave-stage[data-visual="'+v+'"]').waitFor();await pg.locator('.dws-line').waitFor();
     a.equal(await pg.evaluate(()=>cur_track().id),id);a.ok(!await bar.isVisible(),'duplicate bar must be absent');
     const geom=await pg.evaluate(()=>{const q=s=>document.querySelector(s),box=s=>q(s).getBoundingClientRect(),main=box('#main'),side=box('#side'),stage=box('.desktop-wave-stage'),right=box('.dws-right'),title=box('.dws-stage-name'),cover=box('.dws-cover'),tag=box('.dws-stage-tag'),line=box('.dws-line'),transport=box('.dws-transport');return{gap:Math.abs(main.bottom-side.bottom),stageGap:Math.abs(main.bottom-stage.bottom),width:right.width,stageHeight:stage.height,heroOrder:title.top>=tag.bottom-2&&title.bottom<line.top,playInside:transport.bottom<stage.bottom-2,coverPx:cover.height,lineTop:line.top,artBottom:cover.bottom};});
     a.ok(geom.gap<2&&geom.stageGap<3&&geom.heroOrder&&geom.playInside,JSON.stringify(geom));
     a.equal(await pg.locator('.desktop-wave-stage canvas').count(),1,'one existing wave canvas; the right hand glow is not a GPU effect');
     a.match(await pg.locator('.dws-wash').evaluate(el=>getComputedStyle(el).backgroundImage),/^radial-gradient/);
     a.equal(await pg.locator('.dws-cover:visible').count(),1);
     const metadata=await pg.evaluate(()=>({artist:cur_track().artist,title:cur_track().title}));
     a.equal(await pg.locator('.dws-stage-name strong').innerText(),v==='cover'?metadata.title:metadata.artist);
     a.equal(await pg.locator('.dws-artist-credit:visible').count(),v==='cover'?1:0);
     if(v==='portrait'){await pg.locator('.has-portrait .dws-portrait').waitFor();a.ok(geom.coverPx<geom.stageHeight*.14);}
     else {a.ok(!(await pg.locator('.dws-portrait').isVisible()));a.equal(await pg.locator('.dws-portrait').getAttribute('src'),null);}
     if(v==='cover'){
       a.ok(geom.coverPx>geom.stageHeight*.29&&geom.artBottom<geom.lineTop,JSON.stringify(geom));a.equal(await pg.locator('.dws-thumb-slot img').count(),0);
       await pg.route('**/api/album?**',async r=>{const t=await pg.evaluate(()=>cur_track());await r.fulfill({json:{ok:true,album:{id:t.albumId,title:'Тестовый альбом',artist:t.artist,artistId:t.artistId,cover:t.cover},items:[t]}});});
       await pg.locator('.dws-cover').click();await pg.locator('.album-tracklist .album-track-target').waitFor();
       a.equal(await pg.evaluate(()=>cur_track().id),id);a.ok(await bar.isVisible());await home.click();await pg.locator('.desktop-wave-stage[data-visual=cover]').waitFor();
     }
     await pg.locator('#side [data-v=search]').click();await pg.locator('.search-page').waitFor();a.ok(await bar.isVisible(),'mini-player was not restored on Search');
     await home.click();await pg.locator('.desktop-wave-stage[data-visual="'+v+'"]').waitFor();
   }
   await pg.reload();await pg.locator('.desktop-wave-stage[data-visual=portrait]').waitFor();await settings.click();await select.selectOption('cover');await home.click();await pg.reload();await pg.locator('.desktop-wave-stage[data-visual=cover]').waitFor();
   // If the desktop width guard flips, never leak the class or hide the legacy footer.
   await pg.setViewportSize({width:830,height:680});await pg.locator('.home-quicks').waitFor();a.ok(await bar.isVisible());
   await pg.setViewportSize({width:1400,height:900});await pg.locator('.desktop-wave-stage[data-visual=cover]').waitFor();
   await settings.click();await toggle.uncheck();await home.click();await pg.locator('.home-quicks').waitFor();a.ok(await bar.isVisible());
   a.deepEqual(errors,[]);
 }finally{await ctx.close();}
}
// A cover preview and the actual queue may have different songs, including guests.
async function coverCredits(b){
 const {ctx,pg,errors}=await setup(b,'desktop');try{
   const first='Тестовый трек',long='Название песни с очень длинным подзаголовком: '+('ещё восемь слов '.repeat(7)).trim();
   const artists=[{id:'811',name:'Первый'},{id:'812',name:'Вторая'}],items=[first,long].map((title,i)=>({
     id:String(600+i),title,artist:i?'Первый, Вторая':'Первый',artistList:artists.slice(0,i+1),cover:'/img/test-stage-a',durationMs:170000
   }));
   await pg.route('**/api/wave?**',r=>r.fulfill({json:{ok:true,station:'user:onyourwave',batchId:'credit',items}}));
   await pg.goto('https://ymm.test/');const nav=k=>pg.locator('#side [data-v='+k+']').click();
   await pg.locator('.home-quicks').waitFor();await nav('settings');await pg.locator('#setDesktopWaveStage').check();
   await pg.locator('#setDesktopWaveVisual').selectOption('cover');await nav('home');
   const title=pg.locator('.dws-stage-name strong'),by=pg.locator('.dws-artist-credit');
   await pg.waitForFunction(s=>document.querySelector('.dws-stage-name strong')?.textContent===s,first);
   a.equal(await by.innerText(),'Первый');a.equal(await pg.locator('.dws-label:visible').count(),0);
   // Artist metadata uses the same dedicated music headline face as the reference,
   // not the generic UI text font or a synthesized bold system fallback.
   const font=await by.locator('a').evaluate(async e=>{await document.fonts.ready;const s=getComputedStyle(e);return {family:s.fontFamily,weight:s.fontWeight,color:s.color,size:parseFloat(s.fontSize),loaded:Array.from(document.fonts).some(f=>f.family.replace(/["']/g,'')==='YSMusic-HeadlineBold'&&f.status==='loaded')};});
   a.match(font.family,/^["']?YSMusic-HeadlineBold/);a.equal(font.weight,'700');a.equal(font.loaded,true);a.equal(font.color,'rgb(208, 206, 214)');a.ok(font.size>=26&&font.size<=28,'larger artist credit');
   await pg.locator('.dws-play').click();await pg.waitForFunction(()=>!!cur_track());await pg.locator('.dws-next').click();
   await pg.waitForFunction(s=>document.querySelector('.dws-stage-name strong')?.textContent===s,long);
   a.equal(await title.getAttribute('title'),long);a.deepEqual(await by.locator('a').allTextContents(),['Первый','Вторая']);
   for(const [width,height] of [[2048,990],[1000,620]]){
     await pg.setViewportSize({width,height});await pg.evaluate(()=>document.fonts.ready);
     const [t,c,a1,s]=await Promise.all([title,pg.locator('.dws-cover'),by,pg.locator('.dws-time')].map(e=>e.boundingBox()));
     a.ok(t.y+t.height<=c.y+1&&c.y+c.height<=a1.y+1&&a1.y+a1.height<s.y&&c.height>height*.24,JSON.stringify([t,c,a1,s]));
     a.ok(t.x>=0&&t.x+t.width<=width&&a1.x+a1.width<=width);
     a.ok(await pg.locator('.dws-clock').isVisible());a.ok(!await pg.locator('#bar').isVisible());
   }
   const artistRequest=pg.waitForRequest(r=>new URL(r.url()).pathname==='/api/artist'&&new URL(r.url()).searchParams.get('id')==='812');
   await by.getByRole('link',{name:'Вторая'}).click();await artistRequest;await pg.locator('#bar').waitFor();
   await nav('home');await pg.waitForFunction(s=>document.querySelector('.dws-stage-name strong')?.textContent===s,long);
   a.deepEqual(errors,[]);
 }finally{await ctx.close();}
}
async function edge(b){
 const h=await setup(b,'desktop'),{pg,ctx}=h;try{h.offline=true;await pg.addInitScript(()=>localStorage.setItem('ymm.desktop-wave.v1.12','1'));await pg.goto('https://ymm.test/');await pg.locator('.dws-retry').waitFor();a.match(await pg.locator('.dws-status').innerText(),/Не удалось/);h.offline=false;await pg.locator('.dws-retry').click();await pg.locator('.dws-label:has-text("Берег")').waitFor();
 await pg.locator('#side [data-v=search]').click();await pg.locator('.search-page').waitFor();a.equal(await pg.locator('html').evaluate(x=>x.classList.contains('ymm-desktop-wave')),false);
 h.account=84;await pg.goto('https://ymm.test/');await pg.locator('.home-quicks').waitFor();a.equal(await pg.locator('.desktop-wave-stage').count(),0);a.deepEqual(h.errors,[]);
 }finally{await ctx.close();}
 const m=await setup(b,'iphone');try{await m.pg.addInitScript(()=>localStorage.setItem('ymm.desktop-wave.v1.12','1'));await m.pg.goto('https://ymm.test/');await m.pg.locator('.home-quicks').waitFor();a.equal(await m.pg.locator('.desktop-wave-stage').count(),0);await m.pg.locator('#nav [data-v=settings]').click();a.equal(await m.pg.locator('#setDesktopWaveStage').count(),0);}finally{await m.ctx.close();}
}
(async()=>{const engine=process.env.YMM_TEST_ENGINE||'chromium',executablePath=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;const b=await pw[engine].launch(executablePath?{executablePath}:{});try{await basic(b);await visualModes(b);await coverCredits(b);await edge(b);await require('./desktop-wave-palette.browser.cjs').run(b);console.log('PASS desktop wave: opt-in + persistence + mobile guard, actual station/queue/transport, SVG, seek, volume, art, reduced motion, offline/retry, resize, light/dark/acrylic');}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
