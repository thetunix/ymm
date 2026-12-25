const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {launchChromium}=require('./helpers/browser.cjs');
const useWebKit=process.env.YMM_TEST_ENGINE==='webkit';
const root=path.resolve(__dirname,'../public'),errors=[],requests=[];
const wav=Buffer.alloc(44+48000*2*20);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(48000,24);wav.writeUInt32LE(96000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40); // All-zero PCM; no external media.
async function setFixtureOffline(page,context,offline){
  if(!useWebKit){await context.setOffline(offline);return;}
  // WPE's protocol-level offline emulation also denies blob: reads. A phone
  // without a network can still open its own blobs. Deny every HTTP request
  // and expose the offline state without disabling the local blob transport.
  if(offline){await page.route(/^https?:/,r=>r.abort('internetdisconnected'));}
  else{await page.unroute(/^https?:/);}
  await page.evaluate(down=>{
    if(down)Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
    else delete navigator.onLine;
    window.dispatchEvent(new Event(down?'offline':'online'));
  },offline);
}
async function checkHealthyForeground(page,label){
  const pos=await page.evaluate(()=>{
    window.savedOutput=audio;window.savedGraph=playerFxContext;window.savedSource=audio.src;window.observedTransport=[];
    window.transportHandler=e=>observedTransport.push(e.type);
    for(const ev of ['pause','emptied','loadstart','seeking'])savedOutput.addEventListener(ev,transportHandler);
    for(let i=0;i<3;i++){
      window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'foreground',fromBackground:true}}));
      document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('pageshow'));
    }
    return audio.currentTime;
  });
  // Cover both the old unconditional 180 ms timer and normal media advancement.
  await page.waitForFunction(t=>audio.currentTime>t+.45,pos,{timeout:3500});
  const result=await page.evaluate(()=>{
    for(const ev of ['pause','emptied','loadstart','seeking'])savedOutput.removeEventListener(ev,transportHandler);
    return {element:audio===savedOutput,graph:playerFxContext===savedGraph,source:audio.src===savedSource,playing:!audio.paused,events:observedTransport};
  });
  assert.deepEqual(result,{element:true,graph:true,source:true,playing:true,events:[]},label);
}
(async()=>{let browser;const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');requests.push(u.pathname);
 if(u.pathname.startsWith('/api/stream/')){res.setHeader('Content-Type','audio/wav');res.end(wav);return;}
 if(u.pathname.startsWith('/api/')){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(u.pathname==='/api/me'?{ok:true,me:{uid:'test'},stats:{}}:u.pathname==='/api/wave'?{ok:true,station:'user:onyourwave',batchId:'test',items:[1,2,3,4,5].map(id=>({id:String(id),title:'Test '+id,artist:'Fixture',durationMs:20000}))}:{ok:true,items:[],ids:[],blocks:[]}));return;}
 const file=path.resolve(root,'.'+(u.pathname==='/'?'/app.html':u.pathname));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.statusCode=404;res.end();return;}res.setHeader('Content-Type',{'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{browser=useWebKit?await require(process.env.YMM_PLAYWRIGHT||'playwright').webkit.launch({headless:true}):await launchChromium();const context=await browser.newContext({viewport:{width:375,height:812},hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 Version/27.0 Mobile/15E148 Safari/604.1'});
 // This regression must never load artwork/audio or contact a real account.
 await context.route(/^https?:/,route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.fulfill({status:204,body:''}));
 await context.addInitScript(()=>{window.ymmIOS={nativeGlass:false,audioRoutes:true,haptic(){},audioRoute(){setTimeout(()=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'route',id:'jbl',name:'JBL TUNE215TWS',kind:'BluetoothA2DPOutput'}})),0)},activateAudio(id){setTimeout(()=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'activated',id,ok:true}})),0)},routePicker(){}};});
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForFunction(()=>typeof me!=='undefined'&&me&&window.ymmEqualizer);
 await page.evaluate(()=>{ymmEqualizer.profile().enabled=true;ymmEqualizer.profile().bands=[5,3,0,-1,0,1];const b=document.createElement('button');b.id='testStart';b.textContent='Wave';b.style='position:fixed;top:350px;z-index:999999';b.onclick=()=>startHomeWave(true);document.body.appendChild(b);});await page.locator('#testStart').click();await page.waitForFunction(()=>audio.currentTime>.3&&playerFxContext.state==='running');
 assert.equal(await page.evaluate(()=>queue.length),5,'full app starts wave');
 // Toggle the actual equalizer while a track is playing: preserve position and
 // restore native output when bypassed instead of leaving a suspended graph.
 const eqPosition=await page.evaluate(()=>audio.currentTime);
 await page.evaluate(()=>openEqualizer());await page.locator('#eqEnabled').uncheck();
 await page.waitForFunction(pos=>playerFxContext===null&&!audio.paused&&audio.currentTime>=pos,eqPosition);
 await page.locator('#eqEnabled').check();await page.waitForFunction(()=>playerFxContext&&playerFxContext.state==='running'&&!audio.paused);
 await page.evaluate(()=>closeSheet());
 const contextPosition=await page.evaluate(async()=>{const pos=audio.currentTime;await playerFxContext.suspend();return pos;});
 await page.waitForFunction(pos=>playerFxContext.state==='running'&&!audio.paused&&audio.currentTime>pos+.2,contextPosition);
 // Background JS acknowledgements may never arrive. Playback must start in the
 // original user gesture rather than waiting for the 1.8-second bridge timeout.
 await page.evaluate(()=>{window.oldActivation=ymmIOS.activateAudio;ymmIOS.activateAudio=()=>{};document.getElementById('testStart').onclick=()=>playAtNow(1);});
 await page.locator('#testStart').click();await page.waitForFunction(()=>cur_track().id==='2'&&!audio.paused&&audio.currentTime>.1,null,{timeout:1500});
 await page.evaluate(()=>{ymmIOS.activateAudio=oldActivation;});

 // Screenshot configuration: hearing the same playing track with EQ disabled,
 // but the 800 ms transition enabled, still uses a running Web Audio graph.
 await page.evaluate(()=>{
   ymmIOS.audioSessionOwner='webkit';window.sendSession=detail=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail}));
   localStorage.setItem('ymm.setting.audioFade','1');localStorage.setItem('ymm.setting.audioFadeMs','800');openEqualizer();
 });
 await page.locator('#eqEnabled').uncheck();await page.evaluate(()=>closeSheet());
 await checkHealthyForeground(page,'stream, EQ off, 800 ms fade enabled');
 await page.evaluate(()=>{openEqualizer();});await page.locator('#eqEnabled').check();await page.evaluate(()=>{closeSheet();});
 await checkHealthyForeground(page,'stream, EQ on');
 await page.evaluate(()=>{delete ymmIOS.audioSessionOwner;});
 const before=await page.evaluate(()=>audio.currentTime);await page.evaluate(()=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:true}})));await page.waitForTimeout(2000);assert(await page.evaluate(()=>audio.paused&&playbackWanted&&audioInterrupted));
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:false,shouldResume:true}})));await page.waitForFunction(pos=>!audio.paused&&audio.currentTime>pos+.2,before);
 await page.evaluate(()=>{pausePlayback();window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:true}}));window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:false,shouldResume:true}}));});await page.waitForTimeout(200);assert(await page.evaluate(()=>audio.paused&&!playbackWanted));
 // Device-local cached source must survive interruption with the network absent.
 await page.evaluate(async()=>{window.testBlob=URL.createObjectURL(await(await fetch('/api/stream/1')).blob());window.ymmLocalAudio=Object.assign({},window.ymmLocalAudio,{has:()=>true,cached:()=>testBlob,releaseExcept(){}});document.getElementById('testStart').onclick=()=>playQueue([{id:'local-test',title:'Local'}],0);});await setFixtureOffline(page,context,true);await page.locator('#testStart').click();await page.waitForFunction(()=>audio.currentTime>.2&&audio.src.startsWith('blob:'));
 const localPosition=await page.evaluate(()=>audio.currentTime);await page.evaluate(()=>{window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:true}}));window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:false,shouldResume:true}}));});await page.waitForFunction(pos=>audio.currentTime>pos+.2,localPosition);
 const beforeClosedGraph=await page.evaluate(async()=>{const t=audio.currentTime;await playerFxContext.close();requestAudioPlay();return t;});
 // The deliberately closed graph causes a legitimate, asynchronous metadata seek.
 // Finish that recovery before observing unrelated foreground transport events.
 await page.waitForFunction(t=>playerFxContext?.state==='running'&&!audio.paused&&!audio.seeking&&audio.readyState>=3&&audio.currentTime>t+.3,beforeClosedGraph);assert(await page.evaluate(()=>audio.src.startsWith('blob:')),'context rebuild preserves local source');
 // The native host observes its own session; an ordinary app return or lock/unlock
 // does not imply the media output was lost. Keep the playing element and graph.
 await page.evaluate(()=>{
   ymmIOS.audioSessionOwner='webkit';
   window.sendSession=detail=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail}));
   sendSession({type:'session-observed',began:true});sendSession({type:'session-observed',began:false});
 });
 await checkHealthyForeground(page,'cached local blob, offline');
 await page.evaluate(()=>{window.oldAudio=audio;openEqualizer();});
 await page.locator('#iosRestoreAudio').tap({timeout:3000});
 await page.waitForFunction(()=>audio!==oldAudio&&audio.src===testBlob&&!audio.paused&&audio.currentTime>.1,null,{timeout:4000});
 await page.evaluate(()=>{
   window.oldAudio=audio;
   sendSession({type:'session-observed',began:true});
   sendSession({type:'foreground',fromBackground:true});pausePlayback();sendSession({type:'foreground',fromBackground:true});
 });
 await page.waitForTimeout(300);
 assert(await page.evaluate(()=>audio===oldAudio&&audio.paused&&!playbackWanted));
 // The real processed-audio configuration must not abandon an active
 // local blob or autoplay after disabling its final effect while paused.
 await page.evaluate(()=>{ymmIOS.processedAudio=true;document.getElementById('testStart').onclick=()=>requestAudioPlay();playbackWanted=true;});
 await page.locator('#testStart').click();
 await page.waitForFunction(()=>!audio.paused&&playerFxContext?.state==='running');
 const dryPosition=await page.evaluate(()=>{
   window.dryElement=audio;window.dryContext=playerFxContext;
   setSetting('audioFade',0);openEqualizer();return audio.currentTime;
 });
 await page.locator('#eqEnabled').uncheck();await page.evaluate(()=>closeSheet());
 await page.waitForFunction(t=>audio===dryElement&&playerFxContext===dryContext&&!audio.paused&&audio.currentTime>t+.2,dryPosition);
 const pausedAt=await page.evaluate(()=>{const t=audio.currentTime;pausePlayback();return t;});
 await page.waitForFunction(t=>audio!==dryElement&&audio.readyState>=1&&audio.paused&&!playbackWanted&&playerFxContext===null&&Math.abs(audio.currentTime-t)<.3,pausedAt);
 await page.evaluate(()=>{document.getElementById('testStart').onclick=()=>{playbackWanted=true;requestAudioPlay();};});
 await page.locator('#testStart').click();
 await page.waitForFunction(t=>audio.currentTime>t+.2&&!audio.paused&&playerFxContext===null,pausedAt);
 await page.evaluate(()=>{pausePlayback();delete ymmIOS.processedAudio;});
 await setFixtureOffline(page,context,false);
 await page.evaluate(()=>{document.getElementById('testStart').remove();go('home');});
 await page.locator('.home-search').tap({timeout:4000});
 assert(await page.evaluate(()=>location.hash==='#search'&&document.activeElement===document.querySelector('#q')));
 // The settings workspace must remain usable on a phone-sized viewport.
 await page.evaluate(()=>go('settings'));
 await page.waitForSelector('.settings-page');
 assert.equal(await page.locator('[data-settings-filter]').count(),6,'all settings categories are available');
 await page.locator('[data-settings-filter="audio"]').click();
 assert.equal(await page.locator('.settings-section[data-settings-category="audio"]:visible').count(),1,'category filter shows only audio settings');
 await page.locator('#settingsSearch').fill('эквалайзер');
 assert.equal(await page.locator('.eq-open:visible').count(),1,'search narrows settings to the matching control');
 assert(await page.locator('#settingsEqCurve').evaluate(c=>c.width>0&&c.height>0),'EQ response visualizer is rendered');
 await page.locator('#settingsSearch').fill('definitely-not-a-setting');
 assert(await page.locator('#settingsEmpty').isVisible(),'empty search state is clear');
 await page.locator('#settingsSearch').press('Escape');
 assert(await page.locator('#settingsEmpty').isHidden(),'Escape clears the settings search');
 assert.deepEqual(errors,[]);console.log('PASS: playback integration and mobile settings navigation/search/visualizers ('+(useWebKit?'WebKit':'Chromium')+' fixture, not physical iPhone).');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});

