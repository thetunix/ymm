'use strict';
// Early injection only in the CI-staged simulator bundle.
(()=>{
 const mode=window.ymmProbeMode, post=(event,extra={})=>window.webkit.messageHandlers.ymmProbe.postMessage({event,mode,hidden:document.hidden,...extra});
 post('bootstrap'); // Distinguish WK startup from an audio playback failure.
 const original=fetch.bind(window);
 window.fetch=async (input,opts)=>{
   const u=new URL(input.url||input,location.href);if(u.origin!==location.origin)throw Error('network outside fixture');
   if(!u.pathname.startsWith('/api/'))return original(input,opts);
   return new Response(JSON.stringify(u.pathname==='/api/me'?{ok:true,me:{uid:'sim-fixture'},stats:{}}:{ok:true,items:[],ids:[],blocks:[],albums:[],artists:[],playlists:[]}),{headers:{'Content-Type':'application/json'}});
 };
 window.ymmDirect={};localStorage.setItem('ymm.setting.audioFade','0');localStorage.setItem('ymm.setting.restorePlayback','0');
 window.addEventListener('error',e=>post('js-error',{detail:String(e.message||'')}));
 const actions={},session=navigator.mediaSession,set=session?.setActionHandler?.bind(session);
 if(set)session.setActionHandler=(name,cb)=>{actions[name]=cb;return set(name,cb);};
 const blobs={};let heardEOF=false,hiddenAt=0;
 let release,done=false,launched=false,sawHidden=false,skipped=false,first=false,releaseWanted=false;
 function deliver(){releaseWanted=true;if(release)release();}
 window.ymmDirectStream=id=>(String(id)!=='2'||mode==='replacement')?Promise.resolve(blobs[id]):new Promise(resolve=>{
   release=()=>{release=null;original(blobs['2']).then(r=>{if(!r.ok)throw Error('fixture missing');resolve(blobs['2']);}).catch(e=>post('error',{message:String(e)}));};if(releaseWanted)release();
 });
 window.addEventListener('load',()=>{
   const launch=async()=>{
     if(launched)return;
     if(typeof me==='undefined'||!me){setTimeout(launch,100);return;}
     launched=true;const element=audio;
     for(const id of ['1','2','3']){
       const data=await original('/probe'+id+'.wav').then(r=>r.arrayBuffer());
       blobs[id]=URL.createObjectURL(new Blob([data],{type:'audio/wav'}));
     }
     if(mode==='replacement'){
       const invalid=URL.createObjectURL(new Blob(['deliberately unsupported local fixture'],{type:'application/octet-stream'}));
       window.ymmSharedLibrary={...window.ymmSharedLibrary,audio:async id=>String(id)==='2'?'/test-library-entry':''};
       window.ymmDirect.alternativeStream=()=>new Promise(resolve=>{
         release=()=>{release=null;resolve({ok:true,url:invalid});};if(releaseWanted)release();
       });
     }
     document.addEventListener('visibilitychange',()=>{
       sawHidden ||= document.hidden;post('visibility');
       if(!document.hidden||String(cur_track()?.id)!=='1')return;
       hiddenAt=performance.now();
       // The first Settings launch can take longer than a short media fixture.
       // Advance the long, already-playing FIRST file near EOF only after
       // WebKit really reports hidden. Its ensuing 'ended' must still be a
       // real playback event with a matching backgrounded UIApplication.
       if(mode!=='skip'&&Number.isFinite(element.duration)&&element.duration>8){
         element.currentTime=element.duration-4;post('armed-eof',{pos:element.currentTime});
       }
       if(mode==='skip')setTimeout(probe,900);
     });
     const probe=()=>{
       if(done)return;
       const t=cur_track(),id=String(t?.id||'');if(id==='1'&&!first&&element.currentTime>=.2){
         first=true;post('started',{id,pos:element.currentTime});
       }
       if(mode==='skip'&&document.hidden&&id==='1'&&!skipped&&hiddenAt>0&&performance.now()-hiddenAt>500){
         skipped=true;post('remote-handler');if(typeof actions.nexttrack!=='function'){post('error',{message:'Missing real MediaSession handler'});return;}
         actions.nexttrack();deliver();
       }
       if(id==='2'&&audio===element&&!element.paused&&element.currentTime>.3&&element.currentSrc===blobs['2']&&sawHidden&&document.hidden){
         done=true;post('pass',{id,pos:element.currentTime,sameElement:audio===element,actualEOF:heardEOF});return;
       }
     };
     element.addEventListener('ended',()=>{if(mode!=='skip'&&element.currentSrc===blobs['1']){heardEOF=true;post('ended');deliver();}});
     element.addEventListener('error',()=>post('media-error',{code:element.error?.code||0}));
     element.addEventListener('playing',probe);element.addEventListener('timeupdate',probe);
     playQueue([1,2,3].map(id=>({id:String(id),title:'Probe '+id,artist:'Local fixture',durationMs:id===1?90000:12000})),0);
   };launch();
 });
})();
