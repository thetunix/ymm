'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../public/js/app.js'),'utf8');
const read=(start,end)=>src.slice(src.indexOf(start),src.indexOf(end,src.indexOf(start)+start.length));
test('stored per-account opt-out excludes both library indexes on direct and server requests; cache entries cannot collide',async()=>{
  const keys=new Map(),calls=[];
  const window={ymmSharedLibrary:{audio:async id=>{calls.push('shared:'+id);return 'fixture:shared'}},
    ymmUncensored:{findTrack:async()=>{calls.push('extra');return {url:'fixture:extra'}}},
    ymmDirect:{alternativeStream:async value=>({ok:true,url:value})},ymmDirectStream:async()=>{calls.push('original');return 'fixture:origin'}};
  const env=vm.createContext({window,me:{uid:'A'},SET_PREFIX:'test.',getSetting:()=>true,localStorage:{getItem:k=>keys.get(k)||null}});
  vm.runInContext(read('const unavailableAlternatives=','async function ensureDirectStream(')+read('function uncensoredDisableKey(','let sourceAssignment='),env);
  const a=env.directStreamKey('71',false);keys.set(env.uncensoredDisableKey('71'),'1');
  assert.notEqual(a,env.directStreamKey('71',false));
  assert.equal(await env.directAlternative('71'),'');
  assert.equal(await env.resolveDirectPlayback('71',false),'fixture:origin');
  assert.deepEqual(calls,['original']);
  assert.equal(await env.resolveDirectPlayback('72',false),'fixture:shared');
  env.me.uid='B';assert.equal(await env.directAlternative('71'),'fixture:shared');
  env.me.uid='A';window.ymmDirectStream=null;
  assert.equal(env.streamUrl('71'),'/api/stream/71?library=0');
  keys.clear();assert.equal(env.streamUrl('71'),'/api/stream/71?uncensored=1');
  env.getSetting=()=>false;
  assert.equal(await env.directAlternative('71'),'fixture:shared'); // existing custom shared collection is independent of optional catalogue
  assert.equal(await env.directAlternative('u44'),'fixture:shared'); // an upload is not a replacement
});
test('opting out during an in-flight alternative lookup never returns a stale URL',async()=>{
  let done,allowed=true;
  const window={ymmSharedLibrary:{audio:async()=>'fixture:alt'},ymmDirect:{alternativeStream:async()=>new Promise(r=>done=r)},
    ymmDirectStream:async()=>'fixture:original'};
  const env=vm.createContext({window,libraryOverridesAllowed:()=>allowed,usesUncensoredTrack:()=>true});
  vm.runInContext(read('const unavailableAlternatives=','async function ensureDirectStream('),env);
  const p=env.resolveDirectPlayback('71',false);await new Promise(r=>setImmediate(r));allowed=false;
  done({ok:true,url:'fixture:stale'});assert.equal(await p,'fixture:original');assert.equal(env.alternativeRelayUrl('71'),undefined);
});
test('server honors a personal opt-out before either library lookup, respects real file priority and does not fabricate an accessible original',async()=>{
  const seen=[];let denied=false,local=false;
  const module={exports:{}},requireMock=k=>{
    if(k==='../store')return {db:{get replacements(){return local?{'71':{file:'fixture',ext:'.mp3'}}:{}}}};
    if(k==='../stream')return {streamLocal(){seen.push('local')},async streamRemote(_,__,url){seen.push(url);return true;}};
    if(k==='../uncensored')return {findTrack:async()=>{seen.push('extra');return {url:'fixture:extra'}}};
    if(k.endsWith('/shared-library'))return {audio:async()=>{seen.push('shared');return 'fixture:shared'}};
    if(k==='../yandex')return {getStreamInfo:async()=>{seen.push('original');if(denied)throw Error('not available');return {url:'fixture:original',codec:'fixture'};}};
    if(k==='../config')return {AUDIO_DIR:'/fixture'};if(k==='fs')return {existsSync:()=>true};
    if(k==='path')return path;if(k==='../http')return {send(_,code){seen.push(code)}};
    if(k==='../log')return {log() {}};throw Error(k);
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/routes/stream'),'utf8'),{module,require:requireMock,URL});
  async function check(query,session={token:'fixture'},id='71'){seen.length=0;const p='/api/stream/'+id,u=new URL('http://fixture'+p+query);
    return module.exports({p,u,s:session,req:{method:'GET',url:p+query,headers:{}},res:{}});}
  await check('?library=0&uncensored=1');assert.deepEqual(seen,['original','fixture:original']);
  denied=true;await assert.rejects(check('?library=0'),/not available/);assert.deepEqual(seen,['original']);
  await check('?library=0',null);assert.deepEqual(seen,[401]);denied=false;
  await check('');assert.deepEqual(seen,['shared','fixture:shared']);
  local=true;await check('?library=0');assert.deepEqual(seen,['local']);
  local=false;await check('?library=0',{},'u22');assert.deepEqual(seen,['shared','fixture:shared']);
});
test('library opt-out stops the already-playing source before lookup and remains silent on failure',async()=>{
  let reject,played=0,stops=0,updates=0;
  const el={src:'fixture:old',currentTime:23,removeAttribute(k){if(k==='src')this.src='';},load(){},pause(){}};
  const win={ymmDirect:true,ymmLocalAudio:{has:()=>false}};
  const env=vm.createContext({audio:el,window:win,cur_track:()=>({id:'71'}),desktopPlayer:true,replacementRequest:0,
    playbackWanted:true,audioPlayEpoch:0,sourceAssignment:0,pausePlayback(){stops++;env.playbackWanted=false;env.audioPlayEpoch++;},
    ensureDirectStream:async()=>new Promise((_,r)=>{reject=r}),updateNow(){updates++},requestAudioPlay(){played++}});
  vm.runInContext(read('async function refreshLocalPlayback(','async function act_local_remove('),env);
  const p=env.refreshLocalPlayback('71',true);assert.equal(el.src,'');assert.equal(stops,1);
  reject(Error('fixture:unavailable'));await assert.rejects(p,/unavailable/);
  assert.equal(el.src,'');assert.equal(env.playbackWanted,false);assert.equal(played,0);
});
