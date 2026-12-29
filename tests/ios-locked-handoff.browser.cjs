'use strict';
// Real WebKit media playback, iPhone UI/owner and a hidden-document lifecycle fixture.
// All HTTP requests stay on loopback; a generated silent PCM file is the only media.
// This is not a physical iOS lock or a native remote-control test.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {webkit}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'../public');
function wav(seconds){
 const data=Buffer.alloc(44+16000*2*seconds);
 data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);
 data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(16000,24);data.writeUInt32LE(32000,28);
 data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(data.length-44,40);return data;
}
(async()=>{
 const httpd=http.createServer((req,res)=>{
   const pathname=new URL(req.url,'http://localhost').pathname;
   if(pathname==='/fixture/bad'){res.writeHead(200,{'content-type':'application/octet-stream'});res.end('deliberately not a media resource');return;}
   if(pathname.startsWith('/fixture/')){
     const bytes=wav(pathname==='/fixture/1' ? 2 : 8),range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
     res.setHeader('content-type','audio/wav');res.setHeader('accept-ranges','bytes');
     if(range){const lo=+range[1],hi=Math.min(bytes.length-1,range[2]?+range[2]:bytes.length-1);
       if(lo>hi){res.writeHead(416);res.end();return;}res.writeHead(206,{'content-range':`bytes ${lo}-${hi}/${bytes.length}`,'content-length':hi-lo+1});res.end(bytes.subarray(lo,hi+1));return;}
     res.setHeader('content-length',bytes.length);res.end(bytes);return;
   }
   if(pathname.startsWith('/api/')){res.setHeader('content-type','application/json');res.end(JSON.stringify(pathname==='/api/me'?{ok:true,me:{uid:'fixture'},stats:{}}:{ok:true,items:[],ids:[],blocks:[],albums:[],artists:[],playlists:[]}));return;}
   const file=path.resolve(root,'.'+(pathname==='/'?'/app.html':pathname));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
   res.setHeader('content-type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
 });
 await new Promise(resolve=>httpd.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
   browser=await webkit.launch();
   for(const action of ['ended','nexttrack','two skips','pause pending','aborted start','unsettled start','local pending','shared replacement','unsupported replacement then stalled clock','headphone pause']){
     const ctx=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844},userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'});
     await ctx.route(/^https?:/,r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
     await ctx.addInitScript(()=>{
       window.ymmIOS={audioSessionOwner:'webkit',audioRoutes:true,haptic(){},chrome(){},notify(){},audioRoute(){},routePicker(){}};
       localStorage.setItem('ymm.setting.audioFade','0');localStorage.setItem('ymm.setting.restorePlayback','0');
       window.testHandlers={};Object.defineProperty(navigator,'mediaSession',{configurable:true,value:{setActionHandler:(k,fn)=>testHandlers[k]=fn,setPositionState(){}}});
     });
     const page=await ctx.newPage();
     try{
       await page.goto('http://127.0.0.1:'+httpd.address().port);
       await page.waitForFunction(()=>typeof playQueue==='function'&&me&&typeof ensureDirectStream==='function',null,{timeout:10000});
       await page.evaluate(async action=>{
         window.ymmDirect={};window.testRelease={};window.testLog=[];window.output=audio;
         const cached=new Map(),reads=new Map(),local=action==='local pending',blob=local?URL.createObjectURL(await(await fetch('/fixture/2')).blob()):'';
         function delayed(id){
           if(!reads.has(id))reads.set(id,new Promise(resolve=>{testRelease[id]=()=>{const url=local&&id==='2'?blob:location.origin+'/fixture/'+id;cached.set(id,url);resolve(url);};}));
           return reads.get(id);
         }
         if(local)window.ymmLocalAudio={has:id=>String(id)==='2',cached:id=>cached.get(String(id)),resolve:id=>delayed(String(id)),releaseExcept(){}};
         window.ymmDirectStream=id=>String(id)==='1'?Promise.resolve(location.origin+'/fixture/1'):delayed(String(id));
         const shared=action==='shared replacement'||action==='unsupported replacement then stalled clock';
         if(shared){
           // Current mobile defaults disable both replacement indexes. Enable the
           // setting explicitly, and isolate the optional secondary catalogue.
           localStorage.setItem('ymm.setting.uncensoredTracks','1');
           window.ymmUncensored={...window.ymmUncensored,findTrack:async()=>null,allowedAudioUrl:()=>false};
           window.ymmSharedLibrary={...window.ymmSharedLibrary,audio:async id=>String(id)==='2'?'/test-library-entry':''};
           window.ymmDirect.alternativeStream=async()=>({ok:true,url:(await delayed('2'),location.origin+'/fixture/'+(action==='shared replacement'?'library2':'bad'))});
           const originalDirect=window.ymmDirectStream;
           window.ymmDirectStream=id=>String(id)==='2'?Promise.resolve(location.origin+'/fixture/2'):originalDirect(id);
         }
         if(action==='unsupported replacement then stalled clock'){
           // Model the device trace after acceptable fallback: WebKit says playing
           // and ready, but reports the same head position until a transport cycle.
           const native=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');
           Object.defineProperty(audio,'currentTime',{configurable:true,get(){
             if(audio.src.endsWith('/fixture/2')&&!testLog.some(([k,u])=>k==='pause'&&u.endsWith('/fixture/2')))return 0;
             return native.get.call(this);
           },set(v){native.set.call(this,v);}});
         }
         window.testBlob=blob;
         const play=audio.play.bind(audio),load=audio.load.bind(audio),pause=audio.pause.bind(audio),rem=audio.removeAttribute.bind(audio);
         let failed=false;
         audio.play=function(){testLog.push(['play',audio.src]);
           if(audio.src.endsWith('/fixture/2')&&!failed&&(action==='aborted start'||action==='unsettled start')){
             failed=true;audio.autoplay=false;return action==='aborted start'?Promise.reject(new DOMException('fixture','AbortError')):new Promise(()=>{});
           }
           return play();};
         if(action==='headphone pause'){
           audio.addEventListener('playing',()=>{if(audio.src.endsWith('/fixture/2')){pause();window.testHardwarePaused=true;}});
         }
         audio.load=function(){testLog.push(['load',audio.src]);return load();};
         audio.pause=function(){testLog.push(['pause',audio.src]);return pause();};
         audio.removeAttribute=function(k){if(k==='src')testLog.push(['clear',audio.src]);return rem(k);};
         const start=document.createElement('button');start.id='testgo';start.style='position:fixed;inset:30px auto auto 10px;z-index:999999';start.textContent='Start fixture';
         start.onclick=()=>playQueue([1,2,3,4].map(id=>({id:String(id),title:'Fixture '+id,artist:'Test',durationMs:id===1?2000:8000})),0);document.body.appendChild(start);
       },action);
       await page.locator('#testgo').click();await page.waitForFunction(()=>audio.currentTime>.13&&!audio.paused,null,{timeout:8000});
       await page.evaluate(()=>{
         testLog.length=0;Object.defineProperty(document,'hidden',{configurable:true,value:true});
         Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));
         localStorage.setItem('ymm.setting.audioFade','1');
       });
       if(action!=='ended')await page.evaluate(()=>testHandlers.nexttrack());
       await page.waitForFunction(()=>qi===1&&testRelease['2'],null,{timeout:6500});
       const hold=await page.evaluate(()=>({src:audio.src,log:testLog.slice(),ended:audio.ended,elem:audio===output}));
       assert(hold.elem&&hold.src.endsWith('/fixture/1'),action+': retain the activated element/resource until ready: '+JSON.stringify(hold));
       assert(!hold.log.some(([k])=>['pause','clear','load','play'].includes(k)),action+': no detach/old play during lookup');
       if(action==='two skips'){
         await page.evaluate(()=>testHandlers.nexttrack());await page.waitForFunction(()=>qi===2&&!!testRelease['3']);
         await page.evaluate(()=>{testRelease['3']();testRelease['2']();});
       }else{
         if(action==='pause pending')await page.evaluate(()=>testHandlers.pause());
         await page.evaluate(()=>testRelease['2']());
       }
       if(action==='headphone pause'){
         await page.waitForFunction(()=>window.testHardwarePaused&&audio.paused);
         await page.evaluate(()=>{delete document.hidden;delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));});
         await page.waitForTimeout(2250);
         assert.deepEqual(await page.evaluate(()=>[audio.paused,testLog.filter(([k])=>k==='play').length]),[true,1]);
       }else if(action==='pause pending'){
         await page.waitForFunction(()=>audio.src.endsWith('/fixture/2'));await page.waitForTimeout(300);
         assert.deepEqual(await page.evaluate(()=>[audio.paused,playbackWanted,testLog.filter(([k])=>k==='play').length]),[true,false,0]);
       }else{
         const id=action==='two skips'?'3':'2';
         await page.waitForFunction(({id,local,sourceId})=>audio===output&&qi===+id-1&&(local?audio.src===testBlob:audio.src.endsWith('/fixture/'+sourceId))&&!audio.paused&&audio.currentTime>.22,{id,local:action==='local pending',sourceId:action==='shared replacement'?'library2':id},{timeout:11000});
         const log=await page.evaluate(()=>testLog);assert(!log.some(([k,u])=>k==='play'&&u.endsWith('/fixture/1')));
         if(action==='unsupported replacement then stalled clock'){
           const events=await page.evaluate(()=>window.ymmPlaybackDiagnostics().events);
           assert(events.some(e=>e.trackId==='2'&&e.error===4&&e.source==='library-relay'));
           assert(events.some(e=>e.trackId==='2'&&e.event==='handoff-clock-stalled'));
           assert.equal(log.filter(([k,u])=>k==='pause'&&u.endsWith('/fixture/2')).length,1);
         }
         if(action==='two skips')assert(!log.some(([k,u])=>k==='play'&&u.endsWith('/fixture/2')));
         if(action==='aborted start'||action==='unsettled start')assert.equal(log.filter(([k,u])=>k==='play'&&u.endsWith('/fixture/2')).length,2);
       }
       console.log('PASS WebKit '+action);
     }catch(e){console.error(action,await page.evaluate(()=>({id:cur_track()?.id,pos:audio.currentTime,paused:audio.paused,src:audio.src,wanted:playbackWanted,log:window.testLog,diagnostics:window.ymmPlaybackDiagnostics?.().events.slice(-12)})).catch(()=>null));throw e;}finally{await ctx.close();}
   }
 }finally{if(browser)await browser.close();await new Promise(r=>httpd.close(r));}
})().catch(err=>{console.error(err);process.exitCode=1;});
