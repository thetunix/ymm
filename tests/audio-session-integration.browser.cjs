const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.YMM_PLAYWRIGHT || 'playwright');
const root=path.resolve(__dirname,'../public'),errors=[],requests=[];
const wav=Buffer.alloc(44+48000*2*20);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(48000,24);wav.writeUInt32LE(96000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);for(let i=0;i<48000*20;i++)wav.writeInt16LE(Math.sin(i*2*Math.PI*220/48000)*12000,44+i*2);
(async()=>{let browser;const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');requests.push(u.pathname);
 if(u.pathname.startsWith('/api/stream/')){res.setHeader('Content-Type','audio/wav');res.end(wav);return;}
 if(u.pathname.startsWith('/api/')){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(u.pathname==='/api/me'?{ok:true,me:{uid:'test'},stats:{}}:u.pathname==='/api/wave'?{ok:true,station:'user:onyourwave',batchId:'test',items:[1,2,3,4,5].map(id=>({id:String(id),title:'Test '+id,artist:'Fixture',durationMs:20000}))}:{ok:true,items:[],ids:[],blocks:[]}));return;}
 const file=path.resolve(root,'.'+(u.pathname==='/'?'/app.html':u.pathname));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.statusCode=404;res.end();return;}res.setHeader('Content-Type',{'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:375,height:812},hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 Version/27.0 Mobile/15E148 Safari/604.1'});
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

 const before=await page.evaluate(()=>audio.currentTime);await page.evaluate(()=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:true}})));await page.waitForTimeout(2000);assert(await page.evaluate(()=>audio.paused&&playbackWanted&&audioInterrupted));
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:false,shouldResume:true}})));await page.waitForFunction(pos=>!audio.paused&&audio.currentTime>pos+.2,before);
 await page.evaluate(()=>{pausePlayback();window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:true}}));window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:false,shouldResume:true}}));});await page.waitForTimeout(200);assert(await page.evaluate(()=>audio.paused&&!playbackWanted));
 // Device-local cached source must survive interruption with the network absent.
 await page.evaluate(async()=>{window.testBlob=URL.createObjectURL(await(await fetch('/api/stream/1')).blob());window.ymmLocalAudio=Object.assign({},window.ymmLocalAudio,{has:()=>true,cached:()=>testBlob,releaseExcept(){}});document.getElementById('testStart').onclick=()=>playQueue([{id:'local-test',title:'Local'}],0);});await context.setOffline(true);await page.locator('#testStart').click();await page.waitForFunction(()=>audio.currentTime>.2&&audio.src.startsWith('blob:'));
 const localPosition=await page.evaluate(()=>audio.currentTime);await page.evaluate(()=>{window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:true}}));window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began:false,shouldResume:true}}));});await page.waitForFunction(pos=>audio.currentTime>pos+.2,localPosition);
 await page.evaluate(async()=>{await playerFxContext.close();requestAudioPlay();});await page.waitForFunction(()=>playerFxContext&&playerFxContext.state==='running'&&!audio.paused);assert(await page.evaluate(()=>audio.src.startsWith('blob:')),'context rebuild preserves local source');
 // iPhone: a voice message took the output, but the media clock still runs.
 await page.evaluate(()=>{
   ymmIOS.audioSessionOwner='webkit';
   window.sendSession=detail=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail}));
   window.oldAudio=audio;
   sendSession({type:'session-observed',began:true});
 });
 const pos=await page.evaluate(()=>audio.currentTime);
 await page.waitForFunction(t=>audio.currentTime>t+.1,pos);
 await page.evaluate(()=>{sendSession({type:'foreground'});sendSession({type:'foreground'});});
 await page.waitForFunction(t=>audio!==oldAudio&&!audio.paused&&audio.currentTime>t&&playerFxContext?.state==='running',pos,{timeout:4000});
 assert(await page.evaluate(()=>audio.src===testBlob&&cur_track().id==='local-test'));
 // No pause, no interruption event, and WebKit reports active on return.
 for(const state of ['active','interrupted']){
   const position=await page.evaluate(state=>{
     Object.defineProperty(navigator,'audioSession',{configurable:true,value:{state,type:'playback'}});
     window.oldAudio=audio;
     sendSession({type:'foreground',fromBackground:true});
     return audio.currentTime;
   },state);
   await page.waitForFunction(t=>audio!==oldAudio&&audio.src===testBlob&&!audio.paused&&audio.currentTime>t,position,{timeout:4000});
 }
 await page.evaluate(()=>{delete navigator.audioSession;window.oldAudio=audio;openEqualizer();});
 await page.locator('#iosRestoreAudio').tap({timeout:3000});
 await page.waitForFunction(()=>audio!==oldAudio&&audio.src===testBlob&&!audio.paused&&audio.currentTime>.1,null,{timeout:4000});
 await page.evaluate(()=>{
   window.oldAudio=audio;
   sendSession({type:'session-observed',began:true});
   sendSession({type:'foreground',fromBackground:true});pausePlayback();sendSession({type:'foreground',fromBackground:true});
 });
 await page.waitForTimeout(300);
 assert(await page.evaluate(()=>audio===oldAudio&&audio.paused&&!playbackWanted));
 await context.setOffline(false);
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
 assert.deepEqual(errors,[]);console.log('PASS: playback integration and mobile settings navigation/search/visualizers (Chrome fixture, not physical iPhone).');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});

