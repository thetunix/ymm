'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
class Node extends EventTarget{constructor(){super();this.attrs=new Map();}setAttribute(k,v){this.attrs.set(k,v);}getAttribute(k){return this.attrs.get(k)||null;}removeAttribute(k){this.attrs.delete(k);}}
(async()=>{
 const messages=[],disabled=new Set(),pending=[];
 let delayed=false, fail=false;
 const c={console,Event,Map,Promise,String,Number,Math,Error,JSON,setTimeout,clearTimeout,queue:[{id:'1',title:'Fixture One'},{id:'2',title:'Fixture Two'}],qi:0,repeat:0,playbackWanted:true,getSetting:()=>true,directAlternative:async id=>{if(fail)throw Error('fixture failure');const url=disabled.has(id)?'':'fixture://'+id; if(delayed)await new Promise(r=>pending.push(r));return url;},document:{createElement:()=>new Node()},window:{ymmNativeAndroid:{postMessage(raw){const p=JSON.parse(raw);messages.push(p);if(p.command==='player:invalidate')c.window.ymmAndroid.event('player-state',{generation:p.data.generation,key:'',id:'',index:-1,position:0,duration:0,wanted:false,ready:false},'');c.window.ymmAndroid.resolve(p.id,{ok:true});}}}};
 vm.createContext(c);vm.runInContext(fs.readFileSync('android/web/android-bridge.js','utf8'),c);
 const api=c.window.ymmAndroid,audio=api.createAudio(),plays=()=>messages.filter(m=>m.command==='player:play');
 const nativeState=(p,index,position,wanted)=>api.event('player-state',{generation:p.data.generation,key:p.data.key,id:c.queue[index].id,index,position,duration:30,wanted,playing:wanted,ready:true},'');
 audio.src='ymm://track/1';await audio.play();let last=plays().at(-1);nativeState(last,0,14,true);
 // Both current and pre-buffered upcoming may contain old URLs.
 disabled.add('2');await api.invalidatePlaybackSources('2');let next=plays().at(-1);
 assert.equal(next.data.tracks[0].alternative,'fixture://1');assert.equal(next.data.tracks[1].alternative,'');assert.equal(next.data.position,14000);assert.equal(next.data.wanted,true);
 assert.equal(messages.at(-2).command,'player:invalidate');
 // Stale notifications cannot resume or overwrite the refreshed selection.
 nativeState(last,1,29,true);assert.equal(c.qi,0);assert.equal(audio.currentTime,14);api.event('player-error',{generation:last.data.generation,key:last.data.key},'stale');assert.equal(audio.error,null);
 nativeState(next,0,14,true);audio.pause();c.playbackWanted=false;
 disabled.add('1');await api.invalidatePlaybackSources('1');next=plays().at(-1);
 assert.equal(next.data.wanted,false);assert.equal(next.data.position,14000);assert.equal(next.data.tracks[0].alternative,'');assert.equal(audio.paused,true);
 const before=plays().length;await api.invalidatePlaybackSources('999');assert.equal(plays().length,before);
 // Re-enable while paused, then play normally. A globally disabled source can
 // refresh all IDs at once without touching a different user's files.
 disabled.delete('1');await api.invalidatePlaybackSources(null);next=plays().at(-1);
 assert.equal(next.data.wanted,false);assert.equal(next.data.tracks[0].alternative,'fixture://1');
 // Disable during an outstanding native request. Old async source must not win.
 c.playbackWanted=true;delayed=true;let stale=audio.play();await Promise.resolve();
 disabled.add('1');const fresh=api.invalidatePlaybackSources('1');await Promise.resolve();
 delayed=false;while(pending.length)pending.shift()();await Promise.all([stale,fresh]);next=plays().at(-1);
 assert.equal(next.data.tracks[0].alternative,'');assert.equal(next.data.wanted,true);
 // Switching tracks while a refresh is resolving cancels obsolete position/queue.
 delayed=true;let old=api.invalidatePlaybackSources('1');await Promise.resolve();c.qi=1;audio.src='ymm://track/2';delayed=false;let newPlay=audio.play();while(pending.length)pending.shift()();await Promise.all([old,newPlay]);next=plays().at(-1);assert.equal(next.data.index,1);assert.equal(next.data.position,0);
 // A failed resolution leaves the native queue invalidated and UI paused.
 fail=true;await assert.rejects(api.invalidatePlaybackSources('2'),/fixture failure/);assert.equal(audio.paused,true);assert.equal(c.playbackWanted,false);assert.equal(messages.at(-1).command,'player:invalidate');
 console.log('PASS: Android replacement queue invalidation, upcoming/current, paused re-enable, exact position, stale request/state, track switch, failure stays paused');
})().catch(error=>{console.error(error);process.exitCode=1;});
