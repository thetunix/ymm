'use strict';
// Exercise the real cover decoder, player, CSS and (where supported) the actual
// shipped WebGL program. Only the queue, artwork and silent streams are fixtures.
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {setup}=require('./mobile-home-stage.browser.cjs');
const shader=require('../public/js/vibe-shader.json');
const defs={
  red:['Киноварь','#d04242'],blue:['Кобальт','#335bd7'],green:['Малахит','#239865'],
  gray:['Серебро','#eeeeee'],slow:['Запоздалый кадр','#e99b26'],failed:['Без обложки',null],
  repaired:['Запасная обложка','#335bd7'],placeholder:['Нет изображения',null],
  yellow:['Лимон','#ffe600'],lightGray:['Бетон','#c8c8c8'],white:['Мел','#ffffff']
};
const tracks=Object.entries(defs).map(([k,[title]],i)=>({
  id:String(8000+i),title,artist:'Контрольный микс',artistList:[{id:'91',name:'Контрольный микс'}],
  cover:k==='placeholder'?'/img/track-fallback.png':'/img/track-palette-'+k,
  cutoutCover:'/img/test-stage-face',durationMs:157000
}));
const cap=process.env.YMM_WAVE_PALETTE_CAPTURES;
function image(k){
  // Predominantly the authored colour, not an inline style or mocked sampler.
  const col=defs[k][1];
  return '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="'+col+'"/><path d="M-30 260L180 50 310 180" fill="none" stroke="#fff" opacity=".34" stroke-width="24"/><circle cx="220" cy="155" r="44" fill="none" stroke="#fff" opacity=".64" stroke-width="11"/></svg>';
}
async function shot(pg,label){if(cap){fs.mkdirSync(cap,{recursive:true});await pg.screenshot({path:path.join(cap,label+'.png')});}}
function rgb(hex){return hex.match(/[0-9a-f]{2}/gi).map(n=>parseInt(n,16));}
async function run(b){
  const {ctx,pg,errors}=await setup(b,'desktop');
  let slowRoutes=[],slowHeld=true,notifySlow;const slowRequested=new Promise(resolve=>{notifySlow=resolve;});
  const capture=pg.locator('.desktop-wave-stage');
  const expect=async(source,color)=>{await pg.waitForFunction(([s,c])=>{
    const el=document.querySelector('.desktop-wave-stage');return el?.dataset.pigmentSource===s&&el.style.getPropertyValue('--dws-pigment')==='rgb('+c.join(',')+')';
  },[source,color],{timeout:8000});};
  const go=async(i)=>{await pg.evaluate(i=>{qi=i;updateNow();},i);};
  try{
    await pg.addInitScript(()=>{localStorage.setItem('ymm.desktop-wave.v1.12','1');localStorage.setItem('ymm.desktop-wave.v1.12.visual','cover');localStorage.setItem('ymm.setting.desktopMaterial','0');});
    // WebKit's GStreamer backend makes independent range requests. A dummy
    // 200 full file on every seek can spuriously skip/unpause the test track.
    const mp3=fs.readFileSync(path.join(__dirname,'../public/silence.mp3'));
    await pg.route('**/api/stream/**',r=>{
      const match=/^bytes=(\d+)-(\d*)$/.exec(r.request().headers().range||'');
      const lo=match?Number(match[1]):0,hi=match?.[2]?Math.min(+match[2],mp3.length-1):mp3.length-1;
      if(lo>hi)return r.fulfill({status:416,headers:{'Content-Range':'bytes */'+mp3.length}});
      const headers={'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Length':String(hi-lo+1)};
      if(match)headers['Content-Range']='bytes '+lo+'-'+hi+'/'+mp3.length;
      return r.fulfill({status:match?206:200,headers,body:mp3.subarray(lo,hi+1)});
    });
    await pg.route('**/api/vibe-shader',r=>r.fulfill({json:shader}));
    await pg.route('**/api/wave?**',r=>r.fulfill({json:{ok:true,station:'user:onyourwave',batchId:'fixed-yellow-station',items:tracks}}));
    await pg.route('**/img/track-palette-*',r=>{
      const k=new URL(r.request().url()).pathname.split('track-palette-')[1];
      if(k==='slow'&&slowHeld){slowRoutes.push(r);notifySlow();return;}
      if(!defs[k]?.[1])return r.fulfill({status:404});
      return r.fulfill({contentType:'image/svg+xml',body:image(k)});
    });
    // When the HD artwork is unavailable, the same track's smaller real cover is valid.
    tracks[6]={...tracks[6],cover:'https://test.invalid/small-repaired',coverHd:'https://test.invalid/hd-missing'};
    await pg.route('**/api/img?u=*',async r=>{
      const u=new URL(r.request().url()).searchParams.get('u');
      if(!u?.startsWith('https://test.invalid/'))return r.fallback();
      if(u.endsWith('/hd-missing'))return r.fulfill({status:404});
      return r.fulfill({contentType:'image/svg+xml',body:image('repaired')});
    });
    await pg.emulateMedia({colorScheme:'dark'});await pg.goto('https://ymm.test/');await expect('artwork',rgb(defs.red[1]));
    a.equal(await pg.evaluate(()=>cur_track()),null,'preview does not start audio');
    a.equal(await pg.evaluate(()=>currentWaveChoice().color),'#ffe600','same genuinely yellow station for every test');
    await capture.locator('.dws-play').click();await pg.waitForFunction(()=>cur_track()?.id==='8000');
    // Real transport buttons switch tracks within the same recommendation queue.
    for(const [i,k] of ['red','blue','green'].entries()){
      if(i)await capture.locator('.dws-next').click();
      await pg.waitForFunction(id=>cur_track()?.id===id,tracks[i].id);await expect('artwork',rgb(defs[k][1]));
      await pg.evaluate(()=>document.fonts.ready);await shot(pg,'same-station-'+(i+1)+'-'+k);
    }
    await pg.waitForFunction(()=>!audio.paused&&audio.currentTime>.25&&audio.readyState>=2);
    await capture.locator('.dws-play[aria-label="Пауза"]').click();await pg.waitForFunction(()=>audio.paused);
    // Identical track colours for all compositions and Windows material CSS modes.
    for(const mode of ['portrait','none','cover']){
      await pg.evaluate(mode=>{window.ymmDesktopWave.setVisual(me.uid,mode);showHome();},mode);
      await pg.locator('.desktop-wave-stage[data-visual="'+mode+'"]').waitFor();await expect('artwork',rgb(defs.green[1]));
      for(const material of [0,1,2]){
        await pg.evaluate(m=>{document.documentElement.classList.add('ymm-electron');setSetting('desktopMaterial',m);},material);
        await expect('artwork',rgb(defs.green[1]));
        const layer=await pg.locator('.dws-wash').evaluate(e=>getComputedStyle(e).backgroundImage);
        a.ok(layer.includes('gradient')&&!layer.includes('255, 230, 0'),layer);
      }
    }
    await go(3);await expect('artwork',[179,179,179]);a.equal(await capture.getAttribute('data-bright-pigment'),'true');
    a.equal(await capture.getAttribute('data-white-pigment'),'true','near-white real cover');
    await shot(pg,'same-station-4-monochrome');
    // White and light gray clamp to exactly the same shader RGB. Typography
    // must use the original decoded tone, never the capped pigment or its luminance alone.
    for(const [i,tone,bright,white] of [[8,rgb('#ffe600'),'true','false'],[9,[179,179,179],'true','false'],[10,[179,179,179],'true','true'],[3,[179,179,179],'true','true']]){
      await go(i);await expect('artwork',tone);a.equal(await capture.getAttribute('data-bright-pigment'),bright);a.equal(await capture.getAttribute('data-white-pigment'),white,tracks[i].title);
    }
    // Hold all image responses for old A, switch to B, then release A after B has painted.
    await go(4);await expect('neutral',[103,103,103]);await slowRequested;
    await pg.waitForFunction(()=>document.querySelector('.dws-cover img')?.src.includes('track-palette-slow'));
    await go(1);await expect('artwork',rgb(defs.blue[1]));
    a.ok(slowRoutes.length,'late cover actually requested');
    slowHeld=false;await Promise.all(slowRoutes.splice(0).map(r=>r.fulfill({contentType:'image/svg+xml',body:image('slow')})));
    // Ensure the old response has decoded and its onload has had a chance to run.
    await pg.evaluate(async()=>{const im=new Image();im.src='/img/track-palette-slow';await im.decode();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    await expect('artwork',rgb(defs.blue[1]));
    const failed=pg.waitForResponse(r=>r.url().endsWith('track-palette-failed')&&r.status()===404);await go(5);await failed;await expect('neutral',[103,103,103]);
    await go(6);await expect('artwork',rgb(defs.repaired[1]));await pg.waitForFunction(()=>{const im=document.querySelector('.dws-cover img');return im?.naturalWidth&&im.currentSrc.includes('small-repaired');});
    await go(7);await expect('neutral',[103,103,103]);a.equal(await capture.getAttribute('data-white-pigment'),'false');
    await go(0);await expect('artwork',rgb(defs.red[1]));
    await pg.evaluate(()=>{setSetting('waveCoverColor',0);});
    await expect('station',rgb('#ffe600'));a.equal(await capture.getAttribute('data-white-pigment'),'false');
    await pg.evaluate(()=>{setSetting('waveCoverColor',1);});await expect('artwork',rgb(defs.red[1]));
    // Active shader must not revert to classic yellow/pink at pause. Confirm
    // actual GPU uniforms, not only CSS variables. Reduced motion is tested above.
    await pg.evaluate(()=>setSetting('desktopMaterial',0));await pg.emulateMedia({colorScheme:'dark',reducedMotion:'no-preference'});
    const webgl=await pg.evaluate(()=>!!document.createElement('canvas').getContext('webgl'));
    if(webgl){
      await pg.waitForFunction(()=>document.querySelector('.desktop-wave-stage')?.classList.contains('dws-live-shader'));
      const glColour=(key)=>pg.waitForFunction(key=>{
        const cv=document.querySelector('#homeShader'),gl=cv.getContext('webgl2')||cv.getContext('webgl'),p=gl.getParameter(gl.CURRENT_PROGRAM);
        if(!p)return false;const cols=gl.getUniform(p,gl.getUniformLocation(p,'vColor[0]'));
        if(!cols)return false;
        // Uniform[0] may represent a single vec3 on WebGL2; bottom uses the track pigment.
        const table=[];for(let i=0;i<6;i++)table.push(Array.from(gl.getUniform(p,gl.getUniformLocation(p,'vColor['+i+']'))).slice(0,3));
        const axis={red:0,green:1,blue:2}[key];
        return table.every(c=>key==='gray'?Math.max(...c)-Math.min(...c)<.045:
          c[axis]>Math.max(...c.filter((_,i)=>i!==axis))+.115);
      },key,{timeout:12000});
      await glColour('red');await go(1);await expect('artwork',rgb(defs.blue[1]));await glColour('blue');await shot(pg,'webgl-paused-blue');
      await go(3);await expect('artwork',[179,179,179]);await glColour('gray');
      await go(0);await capture.locator('.dws-play').click();await pg.waitForFunction(()=>!audio.paused);
      for(const [i,k] of ['red','blue','green'].entries()){
        if(i)await capture.locator('.dws-next').click();await pg.waitForFunction(id=>cur_track()?.id===id,tracks[i].id);await expect('artwork',rgb(defs[k][1]));await glColour(k);await shot(pg,'webgl-playing-'+(i+1)+'-'+k);
      }
      console.log('PASS actual WebGL uniforms: paused red -> blue -> achromatic, active red -> blue -> green');
    }else console.log('No WebGL context on this engine; CSS composition verified');
    a.deepEqual(errors,[]);
    console.log('PASS desktop adaptive wave: three contrasting colours on one yellow station, 3 visual x 3 material modes, neutral covers, slow old response, HD fallback, missing cover, manual opt-out');
  }finally{slowHeld=false;await Promise.allSettled(slowRoutes.splice(0).map(r=>r.abort()));await ctx.close();}
}
module.exports={run};
if(require.main===module){
  const pw=require(process.env.YMM_PLAYWRIGHT||'playwright'),engine=process.env.YMM_TEST_ENGINE||'chromium';
  (async()=>{const executablePath=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;const b=await pw[engine].launch({...(executablePath?{executablePath}:{}),...(engine==='chromium'?{args:['--enable-unsafe-swiftshader']}: {})});try{await run(b);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
}
