'use strict';
// Exercise the production JS bridge with a native transport double. No audio
// URLs are requested: a controller command is equivalent to Media3 pause().
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {test}=require('node:test');
class Audio extends EventTarget{
 constructor(){super();this.attrs=new Map();}
 setAttribute(k,v){this.attrs.set(k,v);}
 getAttribute(k){return this.attrs.get(k)||null;}
 removeAttribute(k){this.attrs.delete(k);}
}
function fixture(createPrimary=true){
 const pending=[],messages=[];let delay=false,source={generation:0,key:'',id:'',index:-1},revision=0,remoteWanted=false,wanted=false;
 const c={console,Event,Map,Promise,String,Number,Math,Error,JSON,setTimeout,clearTimeout,
  queue:[{id:'1'},{id:'2'}],qi:0,repeat:0,playbackWanted:true,getSetting:()=>true,
  directAlternative:async()=>{if(delay)await new Promise(r=>pending.push(r));return '';},
  document:{createElement:()=>new Audio()},
  window:{ymmNativeAndroid:{postMessage(raw){
   const p=JSON.parse(raw);messages.push(p);
   if(p.command==='player:play'){
    const d=p.data;source={generation:d.generation,key:d.key,index:d.index,id:d.tracks[d.index].id};
    wanted=d.transportRevision<revision?remoteWanted:d.wanted;
    broadcast();
   }else if(p.command==='player:pause'){wanted=false;broadcast();}
   else if(p.command==='player:invalidate'){source={generation:p.data.generation,key:'',id:'',index:-1};wanted=false;broadcast();}
   c.window.ymmAndroid.resolve(p.id,{ok:true});
  }}}
 };
 vm.createContext(c);vm.runInContext(fs.readFileSync(process.env.YMM_ANDROID_BRIDGE_SCRIPT||'android/web/android-bridge.js','utf8'),c);
 const api=c.window.ymmAndroid;
 const createAudio=()=>{const audio=api.createAudio();audio.src='ymm://track/1';return audio;};
 const audio=createPrimary?createAudio():null;
 function broadcast(overrides={}){api.event('player-state',{...source,position:2.4,duration:20,ready:!!source.id,playing:wanted,wanted,transportRevision:revision,remoteWanted,...overrides},'');}
 function remote(value){remoteWanted=wanted=value;revision++;broadcast();}
 function proceed(){delay=false;pending.splice(0).forEach(r=>r());}
 return {c,api,audio,createAudio,remote,proceed,delay:()=>{delay=true;},messages,broadcast,wanted:()=>wanted,source:()=>({...source})};
}
test('watch pause during pending native queue submission cannot be undone',async()=>{
 const f=fixture();await f.audio.play();assert.equal(f.audio.paused,false);
 f.delay();const p=f.audio.play();
 f.remote(false);assert.equal(f.c.playbackWanted,false);assert.equal(f.audio.paused,true);
 f.proceed();await p;
 assert.equal(f.wanted(),false,'the delayed play must not resume ExoPlayer');
 assert.equal(f.messages.at(-1).data.transportRevision,0,'queue keeps the transport revision captured at request start');
 f.c.playbackWanted=true;await f.audio.play();assert.equal(f.wanted(),true,'a fresh explicit Play still works');
 assert.equal(f.messages.at(-1).data.transportRevision,1);
});
test('remote controls work when no queue request is pending and stale progress is ignored',async()=>{
 const f=fixture();await f.audio.play();const old=f.source();
 f.remote(false);assert.equal(f.audio.paused,true);assert.equal(f.c.playbackWanted,false);
 f.remote(true);assert.equal(f.audio.paused,false);assert.equal(f.c.playbackWanted,true);
 await f.audio.play();
 f.broadcast({...old,transportRevision:1,remoteWanted:false,wanted:false,position:99});
 assert.equal(f.audio.paused,false);assert.equal(f.audio.currentTime,2.4);
});
test('pause during native source invalidation also wins over asynchronous rebuild',async()=>{
 const f=fixture();await f.audio.play();f.delay();
 const p=f.api.invalidatePlaybackSources('1');await Promise.resolve();
 f.remote(false);f.proceed();await p;assert.equal(f.wanted(),false);
});
test('latest remote play beats an older requested pause during invalidation',async()=>{
 const f=fixture();await f.audio.play();f.remote(false);f.delay();
 const p=f.api.invalidatePlaybackSources('2');await Promise.resolve();
 f.remote(true);f.proceed();await p;assert.equal(f.wanted(),true);
});

test('native auto-extension of queue cannot restart playback after watch pause',async()=>{
 const f=fixture();await f.audio.play();
 f.c.queue.push({id:'3'});f.delay();f.broadcast();
 await Promise.resolve(); // auto-sync begins its real asynchronous source fetch
 f.remote(false);f.proceed();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.wanted(),false);
 const plays=f.messages.filter(m=>m.command==='player:play');
 assert.equal(plays.length,2);
 assert.equal(plays[1].data.tracks.length,3);
 assert.equal(plays[1].data.transportRevision,0);
});

test('a remote command observed before WebView creates its audio element does not suppress fresh explicit Play',async()=>{
 const f=fixture(false);f.remote(false);
 const audio=f.createAudio();await audio.play();
 assert.equal(f.messages.at(-1).data.transportRevision,1);
 assert.equal(f.wanted(),true);
});
test('recursive queue rebuild preserves the original revision after a remote pause',async()=>{
 const f=fixture();await f.audio.play();f.delay();
 const p=f.audio.play();f.remote(false);f.c.queue.push({id:'3'});f.proceed();await p;
 assert.equal(f.messages.at(-1).data.tracks.length,3);
 assert.equal(f.messages.at(-1).data.transportRevision,0);
 assert.equal(f.wanted(),false);
});
test('new explicit web Pause still cancels a stale rebuild after remote Play',async()=>{
 const f=fixture();await f.audio.play();f.remote(false);f.delay();
 const p=f.api.invalidatePlaybackSources('1');await Promise.resolve();
 f.remote(true);f.audio.pause();f.proceed();await p;
 assert.equal(f.wanted(),false);
 assert.equal(f.messages.at(-1).command,'player:pause');
});
