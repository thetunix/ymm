'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(require('node:path').join(__dirname,'../public/js/app.js'),'utf8');
function between(a,b){const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i);return source.slice(i,j);}
class FakeAudio extends EventTarget{
  constructor(){super();this.currentTime=0;this.paused=true;this.ended=false;this.src='https://cdn.yandex.net/track.mp3';this.readyState=4;this.networkState=1;this.error=null;this.calls=0;this._dom=1;}
  getAttribute(){return this.src;} play(){this.calls++;this.paused=false;return this.reject?Promise.reject(this.reject):Promise.resolve();} pause(){this.paused=true;} load(){}
}
async function flush(){for(let i=0;i<8;i++)await Promise.resolve();}
(async()=>{
  let activationResolve,activations=0,recoveries=0,nextTimer=0;const timers=new Map(),audio=new FakeAudio();
  const ctx={window:{ymmDirect:{},ymmIOS:{audioRoutes:true,activateAudio(){}},ymmEqualizer:{activate(){activations++;return new Promise(r=>activationResolve=r);}}},audio,Promise,Map,Date,Number,String,JSON,Event,EventTarget,Blob,
    playbackWanted:true,audioInterrupted:false,playbackEvent:null,beginPlaybackEvent(){},samplePlayback(){},startDesktopProgress(){},playerFxContext:null,audioPlayEpoch:0,sourceAssignment:1,audioRecoverCount:0,AUDIO_RECOVERY_LIMIT:2,audioRecoverTimer:0,audioWaitTimer:0,lastAudioProgress:0,lastAudioProgressAt:0,audioSkipPendingId:'',preloadFailedTrackIds:new Set(),failedTrackIds:new Set(),waveMode:false,homeShaderGL:null,navigator:{onLine:true},IS_IOS:true,
    cur_track:()=>({id:'1'}),cancelPlayerFade(){},toast(){},ensurePlayerAudioFx(){},keepAlive(){},keepStop(){},setPP(){},playerAudioStarted(){},setupMS(){},refreshPlaybackProgress(){},updatePos(){},playerAudioTick(){},refreshUpcomingDirectStream(){},syncLyrics(){},getSetting:()=>false,
    setTimeout(fn){const id=++nextTimer;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);},recoverAudioStream(){recoveries++;},abandonUnavailableTrack(){throw Error('must stop explicitly');}};
  vm.createContext(ctx);
  vm.runInContext(between('var audioPlayPending=null','function rememberFailedTrack'),ctx);
  vm.runInContext('const failedMobileAlternatives=new Set();',ctx);
  vm.runInContext(between('function rejectMobileAlternative','function sourceWithRevision'),ctx);
  vm.runInContext(between('function scheduleAudioRecovery','var recoveryRestore='),ctx);
  vm.runInContext(between('function attachAudio(a){','/* setPositionState'),ctx);
  const p1=ctx.requestAudioPlay(),p2=ctx.requestAudioPlay();assert.equal(p1,p2);await flush();assert.equal(activations,1);
  activationResolve(true);await p1;assert.equal(audio.calls,1,'parallel play calls must coalesce');
  const p3=ctx.requestAudioPlay();assert.equal(audio.calls,2,'play starts in the original user gesture without waiting for native acknowledgement');await flush();ctx.pausePlayback();activationResolve(true);await p3;assert.equal(audio.calls,2,'late activation cannot restart after a user pause');assert.equal(audio.paused,true);
  ctx.playbackWanted=true;audio.reject=Object.assign(Error('source changed'),{name:'AbortError'});const p4=ctx.requestAudioPlay();await flush();activationResolve(true);await p4;assert.equal(timers.size,0,'AbortError is not a broken stream');delete audio.reject;
  ctx.attachAudio(audio);ctx.audioRecoverCount=0;
  for(let i=0;i<2;i++){
    audio.currentTime=0;audio.dispatchEvent(new Event('playing'));audio.currentTime=.3;audio.dispatchEvent(new Event('timeupdate'));
    audio.error={code:2};audio.dispatchEvent(new Event('error'));
    const entries=[...timers.entries()];for(const [id,fn] of entries){timers.delete(id);fn();}
  }
  audio.dispatchEvent(new Event('playing'));audio.currentTime=.6;audio.dispatchEvent(new Event('timeupdate'));audio.dispatchEvent(new Event('error'));
  assert.equal(recoveries,2,'a short playing event must not reset retry budget');assert.equal(ctx.playbackWanted,false,'repeated short failures must stop');assert.equal(audio.paused,true);
  const alternate='https://raw.githubusercontent.com/Hazzz895/FckCensorData/main/tracks/1';
  ctx.window.ymmMobileUncensored={allowedAudioUrl:url=>url===alternate};
  ctx.playbackWanted=true;audio.src=alternate;
  audio.dispatchEvent(new Event('error'));
  assert.equal(recoveries,3,'a failed alternative immediately restarts with the original source');
  assert(vm.runInContext("failedMobileAlternatives.has('1')",ctx));
  let browserSessionTouched=false;ctx.navigator.audioSession={set type(v){browserSessionTouched=true;}};
  vm.runInContext(between('function ensureIOSAudioSession(){','function setupMS(){'),ctx);ctx.ensureIOSAudioSession();assert.equal(browserSessionTouched,false,'IPA has one native session owner');
  const diagnostic=ctx.window.ymmPlaybackDiagnostics();assert(diagnostic.events.some(e=>e.event==='play-rejected'));assert(!JSON.stringify(diagnostic).includes('https://'),'do not export signed audio URLs');
  console.log('PASS: iOS play coalescing, pause cancellation, normal aborts, bounded short-start recovery and single session owner');
})().catch(e=>{console.error(e);process.exitCode=1;});

