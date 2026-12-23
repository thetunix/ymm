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
 await pg.locator('.dws-station[data-kind=return]').click();await pg.waitForFunction(()=>waveStation==='user:onyourwave');
 for(const [w,ht] of [[1000,620],[1440,900],[2560,1351]]){await pg.setViewportSize({width:w,height:ht});const m=await measure();a.ok(m.play<m.edge&&m.overflow<2,JSON.stringify(m));}
 await pg.setViewportSize({width:800,height:720});await pg.locator('.home-quicks').waitFor();a.equal(await pg.locator('.desktop-wave-stage').count(),0);await pg.setViewportSize({width:1440,height:900});await pg.locator('.desktop-wave-stage').waitFor();await pg.reload();await pg.locator('.desktop-wave-stage').waitFor();
 await pg.emulateMedia({colorScheme:'light'});await pg.waitForFunction(()=>getComputedStyle(document.querySelector('.desktop-wave-stage')).backgroundColor==='rgb(245, 243, 240)');await shot(pg,'wave-light');await pg.emulateMedia({colorScheme:'dark'});
 await pg.evaluate(()=>document.documentElement.classList.add('ymm-electron','ymm-acrylic-mode','ymm-full-translucent'));await pg.waitForFunction(()=>getComputedStyle(document.querySelector('.desktop-wave-stage')).backgroundColor==='rgba(0, 0, 0, 0)');await shot(pg,'wave-acrylic');
 await setOpt(pg,false);await pg.locator('.home-quicks').waitFor();await pg.reload();await pg.locator('.home-quicks').waitFor();a.equal(await pg.locator('.desktop-wave-stage').count(),0);a.deepEqual(h.errors,[]);
 }finally{await ctx.close();}
}
async function edge(b){
 const h=await setup(b,'desktop'),{pg,ctx}=h;try{h.offline=true;await pg.addInitScript(()=>localStorage.setItem('ymm.desktop-wave.v1.12','1'));await pg.goto('https://ymm.test/');await pg.locator('.dws-retry').waitFor();a.match(await pg.locator('.dws-status').innerText(),/Не удалось/);h.offline=false;await pg.locator('.dws-retry').click();await pg.locator('.dws-label:has-text("Берег")').waitFor();
 await pg.locator('#side [data-v=search]').click();await pg.locator('.search-page').waitFor();a.equal(await pg.locator('html').evaluate(x=>x.classList.contains('ymm-desktop-wave')),false);
 h.account=84;await pg.goto('https://ymm.test/');await pg.locator('.home-quicks').waitFor();a.equal(await pg.locator('.desktop-wave-stage').count(),0);a.deepEqual(h.errors,[]);
 }finally{await ctx.close();}
 const m=await setup(b,'iphone');try{await m.pg.addInitScript(()=>localStorage.setItem('ymm.desktop-wave.v1.12','1'));await m.pg.goto('https://ymm.test/');await m.pg.locator('.home-quicks').waitFor();a.equal(await m.pg.locator('.desktop-wave-stage').count(),0);await m.pg.locator('#nav [data-v=settings]').click();a.equal(await m.pg.locator('#setDesktopWaveStage').count(),0);}finally{await m.ctx.close();}
}
(async()=>{const engine=process.env.YMM_TEST_ENGINE||'chromium',executablePath=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;const b=await pw[engine].launch(executablePath?{executablePath}:{});try{await basic(b);await edge(b);console.log('PASS desktop wave: opt-in + persistence + mobile guard, actual station/queue/transport, SVG, seek, volume, art, reduced motion, offline/retry, resize, light/dark/acrylic');}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
