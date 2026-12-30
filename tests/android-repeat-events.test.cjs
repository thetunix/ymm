const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const bridge=fs.readFileSync('android/web/android-bridge.js','utf8');
const binding=fs.readFileSync('android/web/android-player.js','utf8');
const shared=fs.readFileSync('public/js/app.js','utf8');
const refresh=shared.slice(shared.indexOf('function refreshRepeatButtons(){'),shared.indexOf('function refreshPlaybackModeButtons(){'));
const toggle=refresh+shared.match(/^function toggleRepeat\(\).*$/m)[0];

function setup(){
 const calls=[];
 class AudioFixture extends EventTarget{setAttribute(){} getAttribute(){return null;} removeAttribute(){}}
 const w={document:{querySelectorAll:()=>[],createElement:()=>new AudioFixture(),documentElement:{classList:{add(){}}}},
  console,Event,Date,Map,Promise,setTimeout,clearTimeout,repeat:0,queue:[{id:'100'}],qi:0,playbackWanted:false,
  toast(){},requestAudioPlay(){calls.push({command:'requestAudioPlay'});},addEventListener(){},
  ymmNativeAndroid:{postMessage(raw){const msg=JSON.parse(raw);calls.push(msg);w.ymmAndroid.resolve(msg.id,{ok:true});}}};
 w.window=w;vm.createContext(w);vm.runInContext(toggle,w);vm.runInContext(bridge,w);vm.runInContext(binding,w);
 return {w,calls};
}
test('Android repeat toggle updates the paused native session without restarting or rebuilding playback',()=>{
 const {w,calls}=setup();
 for (const [mode,wanted] of [[1,false],[2,false],[0,true]]){
  w.playbackWanted=wanted;w.toggleRepeat();assert.equal(w.repeat,mode);
  assert.deepEqual(calls.map(x=>[x.command,x.data?.repeat]),[['player:repeat',mode]]);calls.length=0;
 }
});
test('Android native transport distinguishes requested play from actual playback after buffering or focus loss',async()=>{
 const {w,calls}=setup();const audio=w.ymmAndroid.createAudio(),observed=[];
 for(const event of ['play','playing','pause'])audio.addEventListener(event,()=>observed.push(event));
 audio.src='ymm://track/100';await audio.play();
 const {key,generation}=calls.find(x=>x.command==='player:play').data;
 const state=(wanted,playing,ready=true)=>w.ymmAndroid.event('player-state',{key,generation,id:'100',index:0,position:0,duration:1,ready,wanted,playing},'');
 state(true,false,false);state(true,false);state(true,true);state(true,true);
 state(true,false);state(true,true);state(false,false);
 assert.deepEqual(observed,['play','playing','playing','pause']);
});
