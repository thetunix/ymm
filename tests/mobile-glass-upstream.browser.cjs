'use strict';
// Actual upstream WebGL2 pixels, trusted touch/DOM activation and lifecycle in
// the existing YMM settings page; offline synthetic account, no fetched music.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright'),{setup}=require('./mobile-home-stage.browser.cjs');
const engine=process.env.YMM_TEST_ENGINE||'chromium',capture=process.env.YMM_SWITCH_CAPTURES;
async function profile(browser,{desktop=false,blocked=false}={}){
 const {ctx,pg,errors}=await setup(browser,desktop?'desktop':'iphone',{deviceScaleFactor:1});
 const cdp=engine==='chromium'&&!desktop?await ctx.newCDPSession(pg):null;
 const requests=[];pg.on('request',r=>{if(r.url().includes('ymm-liquid-glass-switch.js'))requests.push(r.url())});
 await pg.addInitScript(({blocked,desktop})=>{
  if(desktop)window.ymmDesktop={setWindowMaterial:async()=>{},getDataDirectory:async()=>({path:'C:\\Example\\Music',sessions:1})};
  localStorage.setItem('ymm.setting.waveCoverColor','0');localStorage.setItem('ymm.setting.waveMotion','1');
  const mark=()=>new Error().stack?.includes('ymm-liquid-glass-switch.js');const original=HTMLCanvasElement.prototype.getContext,raf=window.requestAnimationFrame;
  window._upstreamProbe={contexts:[],draws:0,frames:0,attempts:0};
  HTMLCanvasElement.prototype.getContext=function(type,...args){const ours=type==='webgl2'&&mark();if(ours){_upstreamProbe.attempts++;if(blocked)return null;}const result=original.call(this,type,...args);if(ours&&result&&!_upstreamProbe.contexts.includes(result)){_upstreamProbe.contexts.push(result);for(const n of ['drawArrays','drawElements']){const fn=result[n];if(fn)result[n]=function(...p){_upstreamProbe.draws++;return fn.apply(result,p);};}}return result;};
  window.requestAnimationFrame=function(fn){if(mark())_upstreamProbe.frames++;return raf.call(window,fn);};
 },{blocked,desktop});
 const probe=()=>pg.evaluate(()=>({contexts:_upstreamProbe.contexts.length,draws:_upstreamProbe.draws,frames:_upstreamProbe.frames,attempts:_upstreamProbe.attempts}));
 try{
  await pg.setViewportSize(desktop?{width:1280,height:800}:{width:393,height:852});
  await pg.goto('https://ymm.test/');await pg.locator('.home-quicks').waitFor();await pg.evaluate(()=>document.fonts.ready);
  assert.equal(requests.length,0,'no library on home');await pg.evaluate(()=>showSettings());await pg.locator('#settingsPage').waitFor();
  const row=pg.locator('[data-setting-key=waveCoverColor]'),input=row.locator('input');await input.scrollIntoViewIfNeeded();
  if(desktop){await pg.waitForTimeout(500);assert.equal(requests.length,0);assert.equal((await probe()).contexts,0);assert.equal(await input.evaluate(e=>parseFloat(getComputedStyle(e).width)),42);console.log('PASS',engine,'desktop untouched');return;}
  await pg.waitForFunction(()=>window._upstreamProbe.attempts>0);assert.equal(requests.length,1,'lazy local module exactly once');
  if(blocked){await pg.waitForTimeout(250);assert.equal((await probe()).contexts,0);assert.equal(await input.evaluate(e=>e.classList.contains('ymm-upstream-ready')),false);assert.equal(await row.locator('.ymm-upstream-switch-canvas').count(),0);await input.tap();assert.equal(await input.isChecked(),true);console.log('PASS',engine,'WebGL2 unavailable, original plain native-backed fallback');return;}
  await pg.waitForFunction(()=>document.querySelector('[data-setting-key=waveCoverColor] input')?.classList.contains('ymm-upstream-ready'),null,{timeout:15000});
  const canvas=row.locator('canvas.ymm-upstream-switch-canvas');await canvas.waitFor();
  const pixels=()=>canvas.evaluate(c=>{const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let nonzero=0,bright=0,sum=0;for(let i=0;i<a.length;i+=4){if(a[i+3])nonzero++;if(a[i]>220&&a[i+1]>220&&a[i+2]>220&&a[i+3]>200)bright++;sum+=a[i]+a[i+1]+a[i+2]+a[i+3];}return {w:c.width,h:c.height,nonzero,bright,sum,visibility:getComputedStyle(c).visibility};});
  const off=await pixels();assert.ok(off.nonzero>1300&&off.nonzero<2300&&off.bright>300&&off.visibility==='visible',JSON.stringify(off));
  assert.equal((await probe()).contexts,1,'one shared WebGL2 renderer for all controls');
  await input.evaluate(e=>{window._proofChanges=0;e.addEventListener('change',()=>_proofChanges++);});
  const changes=()=>pg.evaluate(()=>_proofChanges),read=()=>pg.evaluate(()=>localStorage.getItem('ymm.setting.waveCoverColor'));
  const shot=async n=>{if(capture){fs.mkdirSync(capture,{recursive:true});await row.screenshot({path:path.join(capture,engine+'-'+n+'.png')});}};
  await pg.emulateMedia({reducedMotion:'no-preference'});await pg.waitForTimeout(200);await shot('off');
  const r=await input.boundingBox(),x=r.x+21,y=r.y+r.height/2;
  if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});else{await pg.mouse.move(x,y);await pg.mouse.down();}
  await pg.waitForTimeout(500);const held=await pixels();assert.ok(held.nonzero>off.nonzero*1.6&&held.sum!==off.sum,JSON.stringify({off,held}));assert.equal(await read(),'0');assert.equal(await changes(),0);await shot('held');
  const move=async dx=>cdp?cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx,y,id:1}]}):pg.mouse.move(x+dx,y);
  await move(11);await pg.waitForTimeout(260);const mid=await pixels();assert.notEqual(mid.sum,held.sum);assert.equal(await changes(),0);await shot('mid');
  await move(22);await pg.waitForTimeout(260);const full=await pixels();assert.notEqual(full.sum,mid.sum);assert.ok(full.nonzero>off.nonzero*1.6);assert.equal(await changes(),0);assert.equal(await read(),'0');await shot('full');
  if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});else await pg.mouse.up();
  assert.equal(await input.isChecked(),true);assert.equal(await changes(),1);assert.equal(await read(),'1');await pg.waitForTimeout(1700);const on=await pixels();assert.ok(on.nonzero<full.nonzero*.75&&on.bright>300);await shot('on');
  const before=await probe();await pg.waitForTimeout(500);const after=await probe();assert.equal(after.contexts,1);assert.equal(after.draws,before.draws,'idle shader draws stopped');assert.equal(after.frames,before.frames,'idle renderer RAF stopped');
  console.log('PASS',engine,'actual original optical pixels',JSON.stringify({off,held,mid,full,on,contexts:after.contexts,draws:after.draws,frames:after.frames}));
  // Source state is still native; app label and keyboard toggle once.
  await row.locator('.setting-copy').tap();assert.equal(await input.isChecked(),false);assert.equal(await changes(),2);
  await input.focus();await pg.keyboard.press('Space');assert.equal(await input.isChecked(),true);assert.equal(await changes(),3);
  // The actual WebGL context may disappear. The upstream runtime must switch
  // to the native-backed plain CSS look and recover after context restoration.
  const lose=await pg.evaluate(()=>{const g=_upstreamProbe.contexts[0],ext=g?.getExtension('WEBGL_lose_context');if(!ext)return false;window._proofLoss=ext;ext.loseContext();return true;});
  if(lose){await pg.waitForFunction(()=>!document.querySelector('[data-setting-key=waveCoverColor] input')?.classList.contains('ymm-upstream-ready'),null,{timeout:5000});assert.equal(await input.isChecked(),true);await pg.evaluate(()=>_proofLoss.restoreContext());await pg.waitForFunction(()=>document.querySelector('[data-setting-key=waveCoverColor] input')?.classList.contains('ymm-upstream-ready'),null,{timeout:10000});console.log('PASS',engine,'context loss fallback and restoration');}else console.log('LIMIT',engine,'WEBGL_lose_context extension unavailable');
  // Changing settings sections disposes old off-screen canvases, but retains
  // a single shared context and original controls when the route is restored.
  await pg.locator('[data-settings-filter=audio]').click();await canvas.waitFor({state:'detached',timeout:3000});
  await pg.locator('.eq-open').click();await pg.getByRole('dialog',{name:'Эквалайзер'}).waitFor();
  await pg.waitForFunction(()=>document.querySelector('#eqEnabled+i')?.classList.contains('ymm-upstream-ready'));
  await pg.locator('#eqEnabled').tap();assert.equal(await pg.evaluate(()=>!!ymmEqualizer.profile().enabled),await pg.locator('#eqEnabled').isChecked());
  await pg.keyboard.press('Escape');await pg.locator('#sheet.eq-sheet.on').waitFor({state:'hidden'});
  await pg.locator('[data-settings-filter=appearance]').click();await input.scrollIntoViewIfNeeded();await pg.waitForFunction(()=>document.querySelector('[data-setting-key=waveCoverColor] input')?.classList.contains('ymm-upstream-ready'));
  assert.equal((await probe()).contexts,1);await pg.evaluate(()=>go('home'));await pg.locator('.home-quicks').waitFor();await pg.waitForFunction(()=>!document.querySelector('.ymm-upstream-switch-canvas'));assert.deepEqual(errors,[]);
  console.log('PASS',engine,'off-screen disposal, EQ native state, route cleanup');
 }finally{if(cdp)await cdp.detach();await ctx.close();}
}
(async()=>{const runner=pw[engine],exe=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;const b=await runner.launch({headless:true,...(exe?{executablePath:exe}:{}),...(engine==='chromium'?{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});try{await profile(b);await profile(b,{blocked:true});await profile(b,{desktop:true});}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
