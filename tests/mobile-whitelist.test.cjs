'use strict';
// Exercise the production iOS source assignment and native Android play entry
// point with synthetic identities, no account, network, or external audio.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(require.resolve('../public/js/app.js'),'utf8');
const range=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+a.length));
const tick=()=>new Promise(r=>setImmediate(r));
function fixture(platform){
  const events=[],ids=new Map(),settings={uncensoredTracks:0};
  const state={id:'91',paused:false,metadata:async()=>'fixture:replacement'};
  const w={ymmDirect:{alternativeStream:async value=>({ok:true,url:value})},
    ymmSharedLibrary:{audio:async id=>{events.push('library:'+id);return state.metadata(id);}},
    ymmUncensored:{findTrack:async()=>{events.push('other');return null;}},
    ymmDirectStream:async id=>{events.push('official:'+id);return 'fixture:official:'+id;}};
  if(platform==='ios')w.ymmIOS={};
  const c=vm.createContext({window:w,me:{uid:'A'},SET_PREFIX:'test.',IS_IOS:true,
    localStorage:{getItem:k=>ids.get(k)||null},getSetting:k=>settings[k]||0,cur_track:()=>({id:state.id}),
    audio:{src:'',removeAttribute(){this.src='';},load(){}},playbackWanted:true,requestAudioPlay(){events.push('play');},
    scheduleAudioRecovery(){events.push('recover');},setTimeout,clearTimeout,Date,console,Event,
    withRequestDeadline:run=>Promise.resolve().then(run),queue:[{id:'91'},{id:'92'}],qi:0,repeat:0});
  vm.runInContext(range('const directStreamCache=','function upcomingId('),c);
  if(platform==='android'){
    class AudioNode extends EventTarget{constructor(){super();this.attrs={};}setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k];}removeAttribute(k){delete this.attrs[k];}}
    c.document={createElement:()=>new AudioNode()};w.ymmNativeAndroid={postMessage:s=>{
      const msg=JSON.parse(s);events.push(msg);
      w.ymmAndroid.resolve(msg.id,{ok:true});}};
    vm.runInContext(fs.readFileSync(require.resolve('../android/web/android-bridge.js'),'utf8'),c);c.audio=w.ymmAndroid.createAudio();
  }
  return {c,w,state,events,settings};
}
test('iOS assigns official sources on cold play and skip; stale lookups cannot overwrite local choice',async()=>{
  const {c,w,state,events,settings}=fixture('ios');c.assignPlayerSource('91');await tick();
  assert.equal(c.audio.src,'fixture:official:91');assert.deepEqual(events,['official:91','play']);
  state.id='92';c.assignPlayerSource('92');await tick();assert.equal(c.audio.src,'fixture:official:92');
  settings.uncensoredTracks=1;state.id='93';let late;state.metadata=()=>new Promise(r=>late=r);c.assignPlayerSource('93');await tick();
  settings.uncensoredTracks=0;state.id='91';c.assignPlayerSource('91');late('fixture:stale');await tick();
  assert.equal(c.audio.src,'fixture:official:91');
  w.ymmLocalAudio={has:id=>id==='92',cached:()=>'blob:fixture-local'};state.id='92';c.assignPlayerSource('92');await tick();assert.equal(c.audio.src,'blob:fixture-local');
});
test('iOS bounds stalled metadata, suppresses new requests after timeout, never makes a fabricated Yandex ID',async()=>{
  const {c,state,events,settings}=fixture('ios');settings.uncensoredTracks=1;state.metadata=()=>new Promise(()=>{});
  const urls=await Promise.all(['91','92'].map(id=>c.ensureDirectStream(id,false)));
  assert.deepEqual(urls,['fixture:official:91','fixture:official:92']);
  assert.equal(await c.ensureDirectStream('93',false),'fixture:official:93');assert(!events.includes('library:93'));
  await assert.rejects(c.ensureDirectStream('u94',false),/библиотеки недоступен/);assert(!events.includes('official:u94'));
});
test('iOS failed bridge uses only the existing provider; originals unavailable remain unavailable',async()=>{
  const {c,w,settings}=fixture('ios');settings.uncensoredTracks=1;
  w.ymmDirect.alternativeStream=async()=>({ok:false});assert.equal(await c.ensureDirectStream('91',false),'fixture:official:91');
  w.ymmDirectStream=async()=>{throw Error('fixture entitlement denied');};await assert.rejects(c.ensureDirectStream('92',false),/entitlement denied/);
});
test('Android play, cached queue invalidation and next use original media IDs when database is off',async()=>{
  const {c,w,settings,events}=fixture('android');settings.uncensoredTracks=1;
  c.audio.src='ymm://track/91';await c.audio.play();
  const last=()=>events.filter(m=>m.command==='player:play').at(-1).data;
  assert.equal(last().tracks[1].alternative,'fixture:replacement');
  events.length=0;settings.uncensoredTracks=0;await w.ymmAndroid.invalidatePlaybackSources(null);
  assert.deepEqual(last().tracks.map(t=>[t.id,t.alternative]),[['91',''],['92','']]);
  c.qi=1;c.audio.src='ymm://track/92';await c.audio.play();assert.equal(last().index,1);assert(!events.some(m=>typeof m==='string'&&m.startsWith('library:')));
});
