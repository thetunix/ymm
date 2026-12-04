'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const messages=[];let nativeState={};
const w={ymmIOS:{nativePlayer:true},ymmDirect:{player:async(action,payload)=>{messages.push({action,payload});if(action==='state')return {ok:true,state:nativeState};return {ok:true};}},addEventListener(){}};
const events=[];
class FakeAudio extends EventTarget{getAttribute(){return null;}removeAttribute(){}dispatchEvent(e){events.push(e.type);return super.dispatchEvent(e);}}
const c={window:w,document:{visibilityState:'visible',createElement:()=>new FakeAudio(),addEventListener(){}},Event,queue:[{id:'1',title:'One'},{id:'2',title:'Two'}],qi:0,repeat:0,waveMode:false,waveStation:'',waveBatchId:'',playbackWanted:true,audioInterrupted:false,getSetting:()=>false,cur_track(){return c.queue[c.qi];},updateNow(){},fillFullMobile(){},markPlaying(){},applyLySourceForTrack(){},finishPlaybackEvent(){},saveLast(){}};
vm.createContext(c);vm.runInContext(fs.readFileSync('public/js/ios-native-player.js','utf8'),c);
(async()=>{
  const audio=w.ymmNativePlayer.createAudio();
  assert.equal(await w.ymmNativePlayer.restore(),false);
  audio.src='ymm-native:track/1';await audio.play();
  const play=messages.find(x=>x.action==='play');
  assert.equal(play.payload.tracks.length,2);
  assert.equal(play.payload.index,0);
  w.ymmNativePlayer.receive({id:'2',index:1,generation:play.payload.generation,position:1,duration:180,wanted:true,playing:true,ready:true,tracks:play.payload.tracks});
  assert.equal(c.qi,1);assert.equal(audio.currentTime,1);assert.equal(audio.paused,false);
  audio.pause();assert(messages.some(x=>x.action==='pause'));
  nativeState={id:'2',index:1,generation:play.payload.generation,position:50,duration:180,wanted:false,playing:false,ready:true,tracks:play.payload.tracks};
  await w.ymmNativePlayer.restore();assert.equal(audio.currentTime,50);assert.equal(audio.paused,true);
  const swift=fs.readFileSync('ios/Sources/BackgroundPlayer.swift','utf8');
  assert.match(swift,/AVQueuePlayer\(\)/);assert.match(swift,/\.now\(\) \+ 180/);
  assert.match(swift,/setActive\(false/);assert.match(swift,/refillWave\(\)/);
  assert(!swift.includes('exit(0)'));
  assert.match(fs.readFileSync('ios/Sources/DirectAPI.swift','utf8'),/kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly/);
  console.log('PASS: native queue handoff, paused state, WebView reload restoration and native resource lifecycle');
})().catch(e=>{console.error(e);process.exit(1);});
