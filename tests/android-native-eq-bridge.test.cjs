const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
test('Android EQ bridge reports effects before a media element exists and follows route profiles',()=>{
 const messages=[],events=[];
 class DetailEvent extends Event{constructor(type,options){super(type);this.detail=options.detail}}
 const window=new EventTarget();
 window.ymmNativeAndroid={postMessage(raw){const p=JSON.parse(raw);messages.push(p);window.ymmAndroid.resolve(p.id,{ok:true});}};
 const c={window,Event,CustomEvent:DetailEvent,Map,Promise,String,Number,Math,Error,JSON,setTimeout,clearTimeout,document:{documentElement:{classList:{add(){}}}},navigator:{}};
 vm.createContext(c);vm.runInContext(fs.readFileSync('android/web/android-bridge.js','utf8'),c);
 window.addEventListener('ymm-android-equalizer-status',e=>events.push(e.detail.state));
 window.ymmAndroid.event('equalizer-status',{state:'unavailable'},'');
 assert.equal(window.ymmAndroid.equalizerStatus.state,'unavailable');
 assert.deepEqual(events,['unavailable']);
 let profile={enabled:true,bands:[5,3,0,-1,0,1]};
 window.ymmEqualizer={profile:()=>profile};
 vm.runInContext(fs.readFileSync('android/web/android-player.js','utf8'),c);
 const first=messages.filter(m=>m.command==='player:eq').at(-1);
 assert.deepEqual(first.data,{...profile,limiter:true});
 for(let i=0;i<100;i++)window.ensurePlayerAudioFx();
 assert.equal(messages.filter(m=>m.command==='player:eq').length,1);
 profile={...profile,limiter:false};
 window.ensurePlayerAudioFx();
 assert.deepEqual(messages.filter(m=>m.command==='player:eq').at(-1).data,profile);
 assert.equal(messages.filter(m=>m.command==='player:eq').length,2);
 profile={enabled:false,bands:[0,0,0,0,0,0],limiter:true};
 window.dispatchEvent(new DetailEvent('ymm-audio-session',{detail:{type:'route',id:'another'}}));
 assert.deepEqual(messages.filter(m=>m.command==='player:eq').at(-1).data,profile);
 assert.equal(messages.filter(m=>m.command==='player:volume').length,0);
 assert.equal(messages.filter(m=>m.command==='player:play').length,0);
});
