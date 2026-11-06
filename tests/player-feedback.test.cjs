const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../public/js/app.js'),'utf8');
const settings={audioFade:0,audioFadeMs:800,playerHaptics:1};
let timers=new Map(),nextTimer=0,vibrations=[],ramps=[],bindings=0,mobile=true;
const param={value:1,cancelAndHoldAtTime(){},setValueAtTime(v){this.value=v;ramps.push(['set',v]);},linearRampToValueAtTime(v,t){ramps.push(['ramp',v,t]);}};
class AudioContext{
  constructor(){this.state='running';this.currentTime=10;}
  createGain(){return {gain:param,connect(){}};}
  createMediaElementSource(){bindings++;return {connect(){}};}
}
const audio={paused:false,ended:false,duration:120,currentTime:10};
const context={window:{AudioContext},audio,audioInterrupted:false,playbackWanted:true,repeat:0,navigator:{vibrate:n=>vibrations.push(n)},
  document:{addEventListener(){}},matchMedia:()=>({matches:mobile}),getSetting:k=>settings[k],
  setTimeout:fn=>{timers.set(++nextTimer,fn);return nextTimer;},clearTimeout:id=>timers.delete(id)};
vm.createContext(context);
const endLine="document.addEventListener('click',function(event){playerHapticClick(event);if(event.isTrusted)ensurePlayerAudioFx();},true);";
vm.runInContext(source.slice(source.indexOf('/* Player feedback:'),source.indexOf(endLine)+endLine.length),context);
let started=[];
context.transitionPlayerTrack(()=>started.push('off'));
assert.deepEqual(started,['off']);assert.equal(bindings,0,'disabled does not reroute audio');
settings.audioFade=1;
context.transitionPlayerTrack(()=>started.push('old'));
assert.equal(started.length,1);assert.equal(bindings,1);
context.transitionPlayerTrack(()=>started.push('latest'));
assert.equal(timers.size,1,'rapid switching cancels old callback');
const finish=()=>{const callbacks=[...timers.values()];timers.clear();callbacks.forEach(fn=>fn());};
finish();assert.deepEqual(started,['off','latest']);assert.equal(param.value,0);
context.playerAudioStarted();assert.deepEqual(ramps.at(-1),['ramp',1,10.4]);
context.transitionPlayerTrack(()=>started.push('cancelled'));context.cancelPlayerFade();finish();
assert.ok(!started.includes('cancelled'));assert.equal(param.value,1);
context.transitionPlayerTrack(()=>started.push('disabled-mid-fade'));settings.audioFade=0;context.syncPlayerAudioFx();finish();
assert.equal(started.at(-1),'disabled-mid-fade');assert.equal(param.value,1);
settings.audioFade=1;audio.currentTime=119.8;context.playerAudioTick();assert.equal(ramps.at(-1)[1],0);
context.cancelPlayerFade();context.repeat=2;context.playerAudioTick();assert.equal(param.value,1,'repeat-one does not fade out');
audio.ended=true;context.transitionPlayerTrack(()=>started.push('ended'));assert.equal(started.at(-1),'ended');
settings.audioFadeMs=999999;assert.equal(context.playerFadeDuration(),5);
settings.audioFadeMs=-4;assert.equal(context.playerFadeDuration(),.1);
const button={disabled:false,getAttribute:()=>null,closest:()=>({})};
const event={isTrusted:true,target:{closest:()=>button}};
context.playerHapticClick(event);assert.deepEqual(vibrations,[10]);
mobile=false;context.playerHapticClick(event);assert.equal(vibrations.length,1);
mobile=true;settings.playerHaptics=0;context.playerHapticClick(event);assert.equal(vibrations.length,1);
settings.playerHaptics=1;button.disabled=true;context.playerHapticClick(event);assert.equal(vibrations.length,1);
button.disabled=false;context.playerHapticClick({...event,isTrusted:false});assert.equal(vibrations.length,1);
context.navigator={};assert.doesNotThrow(()=>context.playerHapticClick(event));
let nativeHaptics=0;context.window.ymmIOS={haptic:()=>nativeHaptics++};
context.playerHapticClick(event);assert.equal(nativeHaptics,1,'iPhone uses native haptic even without Vibration API');
settings.playerHaptics=0;context.playerHapticClick(event);assert.equal(nativeHaptics,1,'native haptics respect the setting');
assert.ok(source.includes('Плашки ЗАМЕНА, ИМЯ и ОБЛ'));
console.log('Player feedback: fade on/off/cancel/rapid-switch/end/repeat, haptic scope/support PASS');
