const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
class Node extends EventTarget{constructor(){super();this.attrs=new Map();}setAttribute(k,v){this.attrs.set(k,v);}getAttribute(k){return this.attrs.get(k)||null;}removeAttribute(k){this.attrs.delete(k);}}
(async()=>{
 const messages=[],events=[];
 let revision=1;
 class FileReader{readAsDataURL(){this.result='data:audio/mpeg;base64,YQ==';this.onload();}}
 const c={console,Event,Map,Promise,String,Number,Math,Error,JSON,FileReader,fetch:async()=>({blob:async()=>({size:1})}),setTimeout,clearTimeout,queue:[{id:'1',title:'First',artist:'Fixture'},{id:'2',title:'Next',artist:'Fixture'}],qi:0,queuePlaylistId:'42:3',queueHistoryGroup:'17967283910001234-1796728391',repeat:0,playbackWanted:true,navigator:{},document:{createElement:()=>new Node()},window:{ymmNativeAndroid:{postMessage(raw){const p=JSON.parse(raw);messages.push(p);c.window.ymmAndroid.resolve(p.id,{ok:true,token:'',uri:'file:///'+p.data.trackId});}}}};
 vm.createContext(c);vm.runInContext(fs.readFileSync('android/web/android-bridge.js','utf8'),c);
 const audio=c.window.ymmAndroid.createAudio();audio.src='ymm://track/1';audio.addEventListener('playing',()=>events.push('playing'));audio.addEventListener('timeupdate',()=>events.push('time'));
 await audio.play();const start=messages.find(m=>m.command==='player:play');assert.equal(start.data.tracks.length,2);assert.equal(start.data.index,0);assert.equal(start.data.playlistId,'42:3');assert.equal(start.data.historyGroup,'17967283910001234-1796728391');
 c.window.ymmAndroid.event('player-state',{generation:start.data.generation,key:start.data.key,id:'2',index:1,position:2.4,duration:20,ready:true,playing:true,wanted:true},'');
 assert.equal(c.qi,1,'native background transition updates the shared queue');assert.equal(audio.currentTime,2.4);assert.equal(audio.paused,false);assert(events.includes('playing'));
 const count=messages.filter(m=>m.command==='player:play').length;const pending=audio.play();audio.pause();await pending;assert.equal(messages.filter(m=>m.command==='player:play').length,count,'pause cancels a queue submission still being prepared');
 c.window.ymmAndroid.event('player-state',{generation:0,key:'stale',id:'1',index:0,position:99},'');assert.equal(audio.currentTime,2.4,'stale native state cannot overwrite position');
 audio.currentTime=4;assert.equal(messages.at(-1).command,'player:seek');assert.equal(messages.at(-1).data.position,4000);
 c.mobileAlternativeUrl=async id=>'https://raw.githubusercontent.com/Hazzz895/FckCensorData/main/tracks/'+id;
 c.window.ymmLocalAudio={has:id=>id==='2',revision:()=>revision,cached:()=> 'blob:stub'};
 await audio.play();
 const firstOverride=messages.at(-1).data;
 assert(firstOverride.tracks[0].alternativeUrl.endsWith('/tracks/1'));
 assert.equal(firstOverride.tracks[1].alternativeUrl,'');
 revision++;
 audio.setNativeStartPosition(4);
 await audio.play();
 const secondOverride=messages.at(-1).data;
 assert.notEqual(firstOverride.tracks[1].localUri,secondOverride.tracks[1].localUri);
 assert.notEqual(firstOverride.key,secondOverride.key);
 assert.equal(secondOverride.position,4000);
 assert.equal(messages.filter(m=>m.command==='saveAudio').length,2);
 console.log('PASS: native queue submission, auto-transition UI sync, async pause cancellation, stale state and seek');
})().catch(e=>{console.error(e);process.exitCode=1;});
