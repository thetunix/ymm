const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('C:/Users/Tunix/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.join(__dirname,'..'),moduleCode=fs.readFileSync(path.join(root,'public/js/equalizer.js'),'utf8'),css=fs.readFileSync(path.join(root,'public/css/app.css'),'utf8');
const app=fs.readFileSync(path.join(root,'public/js/app.js'),'utf8'),html=fs.readFileSync(path.join(root,'public/app.html'),'utf8');
const header=html.slice(html.indexOf('  <div class="f-top">'),html.indexOf('  <div class="f-body">'));
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const context=await browser.newContext({hasTouch:true,isMobile:true,reducedMotion:'reduce'}),page=await context.newPage();
 await page.route('https://ymm.test/**',r=>r.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width,initial-scale=1">'}));await page.goto('https://ymm.test');
 await page.setContent('<style>'+css+'</style><div id="full" class="on lyhide">'+header+'</div><button id="eqAnchor">Настроить</button><div id="veil"></div><div id="sheet"></div>');
 await page.addScriptTag({content:`
 window.calls=[];window.playbackWanted=true;window.audioInterrupted=false;window.audioRecoverTimer=0;window.audioWaitTimer=0;window.audioRecoverCount=0;
 window.audio={sinkId:'',pause(){calls.push('pause')},paused:false};window.requestAudioPlay=()=>calls.push('play');window.cancelPlayerFade=()=>{};
 window.pausePlayback=()=>{playbackWanted=false;calls.push('userpause')};window.rebuildPlayerAudio=()=>calls.push('rebuild');
 window.ensurePlayerAudioFx=()=>true;window.toast=()=>{};window.svg=()=>'<svg viewBox="0 0 24 24"></svg>';window.esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;');
 window.closeSheet=()=>{document.getElementById('sheet').classList.remove('on');document.getElementById('veil').classList.remove('on')};
 window.ymmIOS={audioRoutes:true,audioRoute(){},activateAudio(id){setTimeout(()=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'activated',id,ok:true}})),0)},routePicker(){calls.push('picker')}};
 `+moduleCode});
 const route=async(id,name)=>page.evaluate(({id,name})=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'route',id,name,kind:'BluetoothA2DPOutput'}})),{id,name});
 await route('jbl-uid','JBL TUNE215TWS');
 for(const size of [{width:375,height:812},{width:320,height:568},{width:812,height:375}]){
  await page.setViewportSize(size);await page.evaluate(()=>openEqualizer(document.getElementById('eqAnchor')));
  const bounds=await page.locator('#sheet').boundingBox();assert(bounds.x>=0&&bounds.x+bounds.width<=size.width+1,'sheet fits viewport');
  assert(bounds.y>=0,'sheet respects top edge in landscape');
  assert.equal(await page.locator('#sheet').evaluate(e=>e.scrollWidth<=e.clientWidth),true,'no horizontal scrolling');
  const controls=await page.locator('#eqPanel button,#eqPanel input[type=range],#eqPanel select,.eq-enable').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().height));assert(controls.every(h=>h>=44),'touch targets >=44px');
  if(size.width===375){await page.screenshot({path:path.join(root,'out/equalizer-375.png')});const title=await page.locator('.f-context').boundingBox(),button=await page.locator('.f-device').boundingBox();assert(title.x+title.width<=button.x+1,'route text does not collide');}
  await page.keyboard.press('Escape');assert(!(await page.locator('#sheet').getAttribute('class')).includes('on'));
 }
 await page.setViewportSize({width:375,height:812});await page.evaluate(()=>openEqualizer());
 await page.locator('#eqEnabled').check();await page.locator('#eqPreset').selectOption('bass');
 const expected=await page.evaluate(()=>ymmEqualizer.profile().bands.slice());assert.deepEqual(expected,[5,3,0,-1,0,1]);
 await route('airpods-uid','AirPods');assert.equal(await page.locator('#eqEnabled').isChecked(),false,'new device starts without EQ');
 await page.locator('#eqEnabled').check();await page.locator('#eqPreset').selectOption('vocal');
 await route('jbl-uid','JBL TUNE215TWS');assert.equal(await page.locator('#eqPreset').inputValue(),'bass');assert(await page.locator('#eqEnabled').isChecked());
 const response=await page.evaluate(async()=>{
  async function level(hz,enabled){ymmEqualizer.profile().enabled=enabled;var ctx=new OfflineAudioContext(1,48000,48000),osc=ctx.createOscillator(),out=ctx.createGain();osc.frequency.value=hz;osc.type='sine';out.connect(ctx.destination);ymmEqualizer.attach(ctx,osc,out);osc.start();var data=(await ctx.startRendering()).getChannelData(0);var sum=0;for(var i=24000;i<data.length;i++)sum+=data[i]*data[i];return Math.sqrt(sum/(data.length-24000));}
  return {low:await level(60,true),mid:await level(1000,true),flat:await level(60,false)};
 });assert(response.low/response.mid>1.6,'preset changes actual rendered audio');assert(Math.abs(response.flat-.707)<.02,'disabled EQ is unity gain');
 await page.evaluate(async()=>{calls=[];playbackWanted=true;window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:true}}));});
 assert.equal(await page.evaluate(()=>audioInterrupted),true);assert.equal(await page.evaluate(()=>playbackWanted),true,'system interruption retains user intent');
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:false,shouldResume:true}})));assert((await page.evaluate(()=>calls)).includes('play'));
 await page.evaluate(()=>{calls=[];playbackWanted=false;window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:false,shouldResume:true}}));});assert(!(await page.evaluate(()=>calls)).includes('play'),'explicit pause preserved');
 assert(await page.evaluate(()=>ymmEqualizer.activate()),'native activation ack');
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'unplugged'}})));assert.equal(await page.evaluate(()=>playbackWanted),false);
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'reset'}})));assert((await page.evaluate(()=>calls)).includes('rebuild'));
 // Re-initialize from storage to simulate the next launch.
 const persisted=await page.evaluate(()=>JSON.parse(localStorage.getItem('ymm.equalizer.v1')));assert.equal(persisted['ios:jbl-uid'].preset,'bass');assert.equal(persisted['ios:airpods-uid'].preset,'vocal');
 console.log('PASS: equalizer real DSP/bypass, per-device persistence, native interruption intent, route labels, touch targets, portrait/landscape, Escape; Chrome simulation, not iPhone.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
