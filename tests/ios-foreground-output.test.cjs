'use strict';
// Exercise the shipped WKWebView handlers, not a second model of the policy.
// No network or audio input: Date, the media clock and native events are controlled.
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'../public/js/app.js'),'utf8');
const range=(start,end)=>{const a=app.indexOf(start),b=app.indexOf(end,a);assert(a>=0&&b>a);return app.slice(a,b);};
function fixture({src='blob:test',fx=false}={}){
  const events=[],win=new Map(),doc=new Map(),jobs=new Map();let seq=0,now=1e6;
  const on=(map)=>(name,fn)=>{if(!map.has(name))map.set(name,[]);map.get(name).push(fn);};
  const media={src,currentTime:8,playbackRate:1.25,volume:.63,readyState:4,paused:false,seeking:false,ended:false,error:null,
    pause(){events.push('pause');this.paused=true;}};
  let sessionListener;
  const session={state:'active',type:'playback',addEventListener(_,fn){sessionListener=fn;}};
  const c={window:{ymmIOS:{audioRoutes:true,audioSessionOwner:'webkit'},addEventListener:on(win)},
    document:{hidden:false,visibilityState:'visible',addEventListener:on(doc)},navigator:{audioSession:session},
    Date:{now:()=>now},audio:media,IS_IOS:true,playbackWanted:true,audioInterrupted:false,audioPlayEpoch:4,sourceAssignment:7,
    playerFxContext:fx?{state:'running'}:null,playerFxRecoveryUsed:false,playerFadePending:null,
    lastAudioProgressAt:now,lastAudioProgress:8,audioWaitTimer:0,audioRecoverTimer:0,audioRecoverCount:0,
    cur_track:()=>({id:'123'}),recordAudioEvent(){},requestAudioPlay(){events.push('play');c.audio.paused=false;},
    ensurePlayerAudioFx(){events.push('fx');},cancelPlayerFade(){events.push('cancelFade');},recoverAudioStream(){events.push('reload');},
    rebuildPlayerAudio(){events.push('replace');c.audio={...c.audio};},next(){events.push('next');},
    setTimeout(fn,ms){jobs.set(++seq,{at:now+ms,fn});return seq;},clearTimeout(id){jobs.delete(id);}};
  vm.createContext(c);vm.runInContext(range('let iosOutputTicket=','function setupMS(){'),c);
  vm.runInContext(range('function keepStop(){}',"window.addEventListener('online',"),c);
  vm.runInContext(range("window.addEventListener('pageshow',function(){ensureIOSAudioSession", '/* ============ FULLSCREEN'),c);
  c.ensureIOSAudioSession();
  const fire=(map,key,e)=>{for(const fn of map.get(key)||[])fn(e||{});};
  return {c,events,media,session,jobs,
    native(detail){fire(win,'ymm-audio-session',{detail});},shown(){fire(win,'pageshow');},
    visible(yes){c.document.hidden=!yes;c.document.visibilityState=yes?'visible':'hidden';fire(doc,'visibilitychange');},
    webState(state){session.state=state;sessionListener();},
    step(ms,advance=true){const target=now+ms;function forward(t){if(advance&&!c.audio.paused&&!c.audio.seeking)c.audio.currentTime+=(t-now)/1000*c.audio.playbackRate;now=t;}
      for(let n=0;n<100;n++){const pair=[...jobs.entries()].sort((a,b)=>a[1].at-b[1].at)[0];if(!pair||pair[1].at>target)break;
        jobs.delete(pair[0]);forward(pair[1].at);pair[1].fn();}forward(target);}};
}
for(const src of ['blob:test','https://fixture.invalid/track'])for(const fx of [false,true]){
 test('ordinary unlock and rapid foreground preserve output: '+src+' FX='+fx,()=>{
   const f=fixture({src,fx}),graph=f.c.playerFxContext;
   f.visible(false);f.step(25000);
   // WebContent can see a stale time sample just after visibility resumes.
   f.c.lastAudioProgress=f.c.audio.currentTime;f.visible(true);
   for(let i=0;i<4;i++){f.native({type:'foreground',fromBackground:true});f.shown();f.visible(false);f.visible(true);f.step(30);}
   f.step(2800);
   assert.equal(f.c.audio,f.media);assert.equal(f.c.playerFxContext,graph);
   assert.deepEqual(f.events.filter(k=>k!=='fx'),[],'no transport, source reload, fade cancellation or new stream');
   assert(f.c.audio.currentTime>35);assert.equal(f.c.audio.volume,.63);assert.equal(f.c.audio.playbackRate,1.25);
 });}
test('host notifications alone do not control a playing WebKit session',()=>{
 const f=fixture();f.native({type:'session-observed',began:true});f.native({type:'session-observed',began:false,shouldResume:false});
 f.native({type:'foreground',fromBackground:true});f.step(3000);assert.deepEqual(f.events,[]);
});
test('real interruption waits indefinitely, resumes the same output exactly once',()=>{
 const f=fixture();f.webState('interrupted');f.visible(false);f.step(20000);f.visible(true);f.native({type:'foreground',fromBackground:true});f.shown();f.step(5000);
 assert(f.c.audio.paused);assert(!f.events.includes('play'));assert(!f.events.includes('replace'));f.webState('active');f.step(3000);
 assert.equal(f.events.filter(e=>e==='play').length,1);assert.equal(f.media,f.c.audio);assert(!f.c.audio.paused);
});
test('manual/remote pause and in-progress seek survive lifecycle messages',()=>{
 const f=fixture();f.c.playbackWanted=false;f.c.audio.paused=true;f.visible(false);f.native({type:'foreground',fromBackground:true});f.visible(true);f.shown();f.step(2500);assert.deepEqual(f.events,[]);
 f.c.playbackWanted=true;f.c.audio.paused=false;f.c.audio.currentTime=63;f.c.audio.seeking=true;f.native({type:'foreground',fromBackground:true});f.visible(true);f.step(2000);
 assert.equal(f.c.audio,f.media);assert.equal(f.c.audio.currentTime,63);
});
test('only an actual reset AND a freshly confirmed stuck, buffered output rebuild once',()=>{
 const f=fixture();f.native({type:'session-observed',reset:true});f.step(2500);assert.equal(f.media,f.c.audio);
 f.native({type:'session-observed',reset:true});f.native({type:'session-observed',reset:true});
 f.native({type:'foreground',fromBackground:true});f.step(2100,false);
 assert.equal(f.events.filter(k=>k==='replace').length,1);f.step(10000);assert.equal(f.events.filter(k=>k==='replace').length,1);
});
test('buffering, seek, track change or a user pause cancels stale reset recovery',()=>{
 for(const mutate of [f=>{f.c.audio.readyState=2;},f=>{f.c.audio.seeking=true;},f=>{f.c.sourceAssignment++;},f=>{f.c.playbackWanted=false;}]){
   const f=fixture();f.native({type:'session-observed',reset:true});mutate(f);f.step(2500,false);assert.equal(f.c.audio,f.media);
 }
});
test('return does not replay a paused lock-screen output without a WebKit interruption',()=>{
 const f=fixture();f.c.audio.paused=true;f.visible(false);f.step(15000);f.visible(true);f.native({type:'foreground',fromBackground:true});f.shown();f.step(3000);assert(f.c.audio.paused);assert.deepEqual(f.events,[]);
});
test('return during 800 ms fade neither cancels nor duplicates the transition',()=>{
 const f=fixture({fx:true}),ramps=[];let changes=0;
 Object.assign(f.c,{getSetting:k=>k==='audioFadeMs'?800:1,ensurePlayerAudioFx:()=>true,playerGainTo:(value,t)=>ramps.push([value,t]),
   playerFadeTimer:0,playerFadePending:null,playerEndFade:false,playerFadeIn:false});
 vm.runInContext(range('function playerFadeDuration(){','function ensurePlayerAudioFx(){')+range('function transitionPlayerTrack(start){','function playerAudioTick(){'),f.c);
 f.c.transitionPlayerTrack(()=>{changes++;f.c.playerAudioStarted();});
 f.step(220);f.native({type:'foreground',fromBackground:true});f.visible(true);f.step(180);
 assert.equal(changes,1);assert.deepEqual(ramps,[[0,.4],[0,0],[1,.4]]);f.step(1300);assert.equal(changes,1);assert.equal(f.c.audio,f.media);
});

test('ended WebKit interruption while hidden reconciles on return only if playback is wanted',()=>{
 for(const wanted of [true,false]){
   const f=fixture();f.webState('interrupted');f.visible(false);f.webState('inactive');f.c.playbackWanted=wanted;
   assert(f.c.audioInterrupted);assert(f.c.audio.paused);assert(!f.events.includes('play'));
   f.visible(true);f.visible(true);assert.equal(f.c.audioInterrupted,false);assert.equal(f.events.filter(k=>k==='play').length,wanted?1:0);
 }
});
