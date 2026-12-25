'use strict';
// The production settings page and Web Audio API, but NO playback or generated
// waveform. Probes inspect filter transfer functions with a source-less element.
const assert=require('node:assert/strict'),{launchChromium}=require('./helpers/browser.cjs'),{setup}=require('./mobile-home-stage.browser.cjs');
async function series(b,rate){
 const h=await setup(b,'desktop'),page=h.pg;let streams=0;
 try{
  // Reject even the fixture's silence file. No stream or protected source may be used.
  await page.route('**/*',r=>/stream|silence\.(wav|mp3)/.test(new URL(r.request().url()).pathname)||r.request().resourceType()==='media'?(streams++,r.abort()):r.fallback());
  await page.addInitScript(rate=>{
   const Orig=AudioContext;window.eqAudit={ctx:null,filters:[],pre:null,inputs:[],disconnected:new WeakSet()};
   const disconnect=AudioNode.prototype.disconnect;AudioNode.prototype.disconnect=function(...args){if(this instanceof BiquadFilterNode&&!args.length)eqAudit.disconnected.add(this);return disconnect.apply(this,args);};
   const connect=AudioNode.prototype.connect;AudioNode.prototype.connect=function(node,...args){
    if(node instanceof BiquadFilterNode&&this instanceof GainNode)eqAudit.pre=this;
    return connect.call(this,node,...args);
   };
   window.AudioContext=class extends Orig{
    constructor(){super({sampleRate:rate,sinkId:{type:'none'}});eqAudit.ctx=this;eqAudit.filters=[];}
    createBiquadFilter(){let n=super.createBiquadFilter();eqAudit.filters.push(n);return n;}
    createMediaElementSource(el){eqAudit.inputs.push(el.getAttribute('src'));return super.createMediaElementSource(el);}
   };
  },rate);
  await page.goto('https://ymm.test/');await page.locator('.home-quicks').waitFor();
  await page.locator('#side [data-v=settings]').click();await page.locator('[data-settings-filter=audio]').click();await page.locator('.eq-open').click();
  const enabled=page.locator('#eqEnabled'),preset=page.locator('#eqPreset'),limiter=page.locator('#eqLimiter');
  assert.ok(await limiter.isChecked(),'limiter defaults on');
  await enabled.check();assert.equal(await page.evaluate(()=>playerFxContext),null,'flat truly bypasses even when enabled');
  assert.match(await page.locator('#settingsEqState').innerText(),/0 дБ/);
  const logs=[];
  async function measure(label,compensated=true,expectedCount=6){await page.waitForTimeout(100);
   const m=await page.evaluate(()=>{
    let a=eqAudit,fr=Float32Array.from({length:4096},(_,i)=>20*Math.pow(1000,i/4095)),v=new Float32Array(fr.length),q=new Float32Array(fr.length),filters=a.filters.filter(n=>!a.disconnected.has(n)),pre=filters.length?a.pre.gain.value:1,out=new Float64Array(fr.length).fill(pre),expected=ymmEqualizer.response();
    for(let n of filters){n.getFrequencyResponse(fr,v,q);for(let i=0;i<out.length;i++)out[i]*=v[i];}
    let err=0,max=-100;for(let i=0;i<out.length;i++){let db=20*Math.log10(out[i]);err=Math.max(err,Math.abs(db-expected.at(fr[i])));max=Math.max(max,db);}
    return {filters:filters.length,sampleRate:a.ctx.sampleRate,peak:max,error:err,preDb:20*Math.log10(pre)};
   });
   assert.equal(m.sampleRate,rate);assert.equal(m.filters,expectedCount,'one cascade when active, zero when bypassed');assert.ok(m.error<.001,label+' graph disagrees with active native biquads: '+m.error);if(compensated)assert.ok(m.peak<=.001,label+' unintentional boost in compensated mode: '+m.peak);logs.push([label,m.preDb.toFixed(3),m.peak.toFixed(3)]);return m;
  }
  for(const s of ['bass','vocal','rock','electronic','soft','bass']){await preset.selectOption(s);await measure(s);}
  const bass1=logs[0],bass2=logs.at(-1);assert.deepEqual(bass1,bass2,'independent of previously selected preset');
  for(const val of ['12','-12']){for(let i=0;i<6;i++)await page.locator('#eqBand'+i).fill(val);await measure('all '+val);}
  assert.equal(Number(logs.at(-1)[1]),0,'cuts alone have zero broad attenuation');
  await preset.selectOption('flat');assert.equal(await page.evaluate(()=>!!playerFxContext),false,'return to flat leaves native output');
  // The actual user scenario: raising only 60 Hz with automatic headroom on
  // reduces the untouched spectrum. Off gives the requested boost directly.
  await page.locator('#eqBand0').fill('6');const auto=await measure('60Hz +6 auto');
  assert.ok(Math.abs(auto.preDb+6)<.0001);
  await page.evaluate(()=>{window.beforeLimiter={ctx:playerFxContext,audio,volume:audio.volume,src:audio.getAttribute('src'),queue,qi,paused:audio.paused,wanted:playbackWanted};});
  await limiter.uncheck();const manual=await measure('60Hz +6 manual',false);
  assert.equal(manual.preDb,0);assert.ok(Math.abs(manual.peak-6)<.001);
  assert.equal(await page.evaluate(()=>{let b=window.beforeLimiter;return b.ctx===playerFxContext&&b.audio===audio&&b.volume===audio.volume&&b.src===audio.getAttribute('src')&&b.qi===qi&&b.queue===queue&&b.paused===audio.paused&&b.wanted===playbackWanted;}),true,'limiter is gain-only, no autoplay, source, queue, volume or graph replacement');
  assert.match(await page.locator('#eqStatus').innerText(),/Ограничитель выключен/);
  assert.match(await page.locator('#eqLimiterHint').innerText(),/возможны искажения/);
  await limiter.check();const restored=await measure('60Hz +6 restored');
  assert.equal(restored.preDb,auto.preDb);assert.deepEqual(await page.evaluate(()=>ymmEqualizer.profile().bands),[6,0,0,0,0,0]);
  await limiter.uncheck();
  await preset.selectOption('flat');assert.equal(await page.evaluate(()=>!!playerFxContext),false,'flat+limiter off also bypasses');
  const persisted=await page.evaluate(()=>JSON.parse(localStorage.getItem('ymm.equalizer.v1'))['browser:default']);
  assert.equal(persisted.limiter,false);
  await page.reload();await page.locator('#settingsPage').waitFor();
  await page.locator('[data-settings-filter=audio]').click();await page.locator('.eq-open').click();
  assert.equal(await limiter.isChecked(),false,'saved preference survives restart');assert.equal(await page.evaluate(()=>!!playerFxContext),false);
  await page.evaluate(()=>ymmEqualizer.setRoute({id:'browser:another',name:'Another output'}));
  assert.equal(await limiter.isChecked(),true,'new output starts safe');await page.evaluate(()=>ymmEqualizer.setRoute({id:'browser:default',name:'Default'}));assert.equal(await limiter.isChecked(),false);
  await limiter.check();
  // When fade independently owns a graph, flat EQ is numerically transparent.
  await page.evaluate(()=>localStorage.setItem('ymm.setting.audioFade','1'));await enabled.uncheck();await enabled.check();await measure('fade+flat',true,0);
  assert.equal(await page.evaluate(()=>eqAudit.filters.length),0,'never allocate neutral biquads for fade-only');
  assert.equal(Number(logs.at(-1)[1]),0);assert.equal(Number(logs.at(-1)[2]),0);
  await preset.selectOption('bass');await measure('fade+bass');await enabled.uncheck();await measure('fade+off',true,0);
  assert.equal(Number(logs.at(-1)[1]),0);assert.equal(Number(logs.at(-1)[2]),0);
  // Device intent survives a single unprocessable stream. No media loading occurs.
  await enabled.check();const provenance=await page.evaluate(()=>{
   localStorage.setItem('ymm.setting.audioFade','0');queue=[{id:'100'},{id:'200'}];qi=0;
   let before=streamUrl('100'),initial=JSON.stringify(ymmEqualizer.profile());
   playerFxUnavailable='100';ymmEqualizer.disableForStream();let one=ymmEqualizer.response();let untouched=JSON.stringify(ymmEqualizer.profile())===initial;
   qi=1;let other=ymmEqualizer.response(),again=streamUrl('100');
   window.ymmIOS={processedAudio:true};let forwarded=useIOSAudioRelay();ymmEqualizer.profile().preset='flat';ymmEqualizer.profile().bands=[0,0,0,0,0,0];let neutralRelay=useIOSAudioRelay(false);
   return {one:one.blocked,at:one.at(60),other:other.blocked,restored:other.peakDb>5,untouched,sourceSame:before===again,forwarded,neutralRelay,inputs:eqAudit.inputs};
  });
  assert.deepEqual({...provenance,inputs:null},{one:true,at:0,other:false,restored:true,untouched:true,sourceSame:true,forwarded:true,neutralRelay:false,inputs:null});
  assert.ok(provenance.inputs.every(s=>s===null),'all source elements are empty');
  // The Android bridge reports device center frequencies and native readbacks,
  // not a fabricated six-biquad graph. Reflect status changes in both views.
  const native=await page.evaluate(()=>{
    let eq=window.ymmEqualizer;Object.assign(eq.profile(),{enabled:true,bands:[5,3,0,-1,0,1]});
    window.ymmAndroid={equalizerStatus:{state:'limited',bandsHz:[60,1000,8000],bandLevelsDb:[-1,-3,-9]}};
    dispatchEvent(new Event('ymm-android-equalizer-status'));let r=eq.response();
    let result={a:r.at(60),b:r.at(1000),c:r.at(8000),caption:document.querySelector('.settings-audio-caption b').textContent,label:document.getElementById('eqStatus').textContent};
    window.ymmAndroid.equalizerStatus={state:'unavailable'};dispatchEvent(new Event('ymm-android-equalizer-status'));
    return {...result,unavailable:document.getElementById('settingsEqState').textContent,out:eq.response().at(1000)};
  });
  assert.equal(native.a,-1);assert.equal(native.b,-3);assert.equal(native.c,-9);assert.equal(native.out,0);
  assert.match(native.caption,/оценка/);assert.match(native.label,/ограничен/);assert.match(native.unavailable,/недоступен/);
  assert.equal(streams,0,'no media requests');assert.deepEqual(h.errors,[]);
  console.log(rate+' Hz:',logs.map(l=>l.join(':')).join(', '),'(profile:preamp dB:output peak dB)');
 }finally{await h.ctx.close();}
}
(async()=>{let b=await launchChromium();try{for(const r of [44100,48000,96000])await series(b,r);console.log('PASS production Settings → Sound → EQ; neutral, boosts, cuts, repeat, fade, source identity, scoped fallback, offline no-media mode. Chromium '+b.version());}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
