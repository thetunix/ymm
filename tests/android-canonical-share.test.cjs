const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const bridge=fs.readFileSync('android/web/android-bridge.js','utf8');
const app=fs.readFileSync('public/js/app.js','utf8');
const share=app.slice(app.indexOf('function rememberPublicShareMetadata'),app.indexOf('let actTarget=null;'));
const canonical=id=>'https://thetunix.github.io/ymm/t/'+id+'/';
const fixture={id:'76711323',title:'Original fixture',artist:'Fixture',albumId:'88',cover:'https://avatars.yandex.net/get-music-content/1/fixture/400x400',sourceUrl:'https://music.yandex.ru/track/76711323'};
function setup(){
 const calls=[],requests=[],notices=[];
 const state={network:'online',overrides:true};
 const scope={URL,Map,AbortController,atob,btoa,setTimeout,clearTimeout,console,Date,
  location:new URL('https://appassets.androidplatform.net/app.html'),getSetting:()=>0,
  publicTrackShareMetadata:new Map(),
  navigator:{clipboard:{writeText:async()=>{throw Error('Document is not focused');}}},
  toast:m=>notices.push(m),closeSheet(){},
  fetch:async(url,options)=>{
   requests.push({url,method:options.method,body:options.body});
   assert.equal(url,'https://thetunix.github.io/ymm/t/known.json');
   assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');
   if(state.network==='offline')throw Error('Network unavailable');
   if(typeof state.wait==='function')await state.wait();
   return {ok:true,json:async()=>({schema:2,catalogSha:'a'.repeat(40),ids:[fixture.id,'91340238'],withCover:[fixture.id,'91340238'],incomplete:{}})};
  }};
 const window={isSecureContext:true,ymmLocalAudio:{hasUpload:()=>false},
  ymmSharedLibrary:{cachedShareOverrides:()=>state.overrides,cachedChanges:id=>({uploaded:id===fixture.id})},
  ymmNativeAndroid:{postMessage(raw){const message=JSON.parse(raw);calls.push(message);scope.window.ymmAndroid.resolve(message.id,{ok:true});}}};
 scope.window=window;vm.createContext(scope);vm.runInContext(bridge,scope);vm.runInContext(share,scope);
 return {scope,state,calls,requests,notices};
}
test('real Android native bridge receives only canonical IDs after a public rename and replacement cover',async()=>{
 const {scope,calls,requests}=setup();
 scope.rememberPublicShareMetadata({items:[fixture]});
 await scope.shareTrack({...fixture,title:'New shared title',renamed:true});
 await scope.shareTrack({...fixture,id:'91340238',cover:'blob:private-cover',customCover:true});
 assert.deepEqual(calls.map(x=>[x.command,x.data.url]),[['copyShareLink',canonical(fixture.id)],['copyShareLink',canonical('91340238')]]);
 assert.deepEqual(requests.map(x=>[x.url,x.method,x.body]),[
  ['https://thetunix.github.io/ymm/t/known.json','GET',undefined]]);
});
test('native clipboard still copies when lookup completes after the browser loses focus',async()=>{
 const {scope,state,calls,notices}=setup();
 let unblock;state.wait=()=>new Promise(r=>unblock=r);
 const pending=scope.shareTrack(fixture);
 for(let i=0;i<100&&!unblock;i++)await new Promise(r=>setImmediate(r));
 assert.equal(typeof unblock,'function','The route must begin its asynchronous canonical lookup');
 assert.equal(calls.length,0);unblock();await pending;
 assert.equal(calls.at(-1).data.url,canonical(fixture.id));
 assert.equal(notices.at(-1),'Ссылка скопирована');
});
test('ordinary unindexed provider track copies YMM track ID only through Android bridge',async()=>{
 const {scope,state,calls}=setup();state.overrides=false;
 const t={...fixture,id:'18669569',sourceUrl:'https://music.yandex.ru/track/18669569',albumId:'2077427',catalogAvailable:true};
 scope.rememberPublicShareMetadata(t);await scope.shareTrack({...t,albumId:'999'});
 assert.equal(calls.at(-1).data.url,'https://thetunix.github.io/ymm/t/?id=18669569');
 await scope.shareTrack(t,true);
 assert.equal(calls.at(-1).data.url,'https://music.yandex.ru/album/2077427/track/18669569');
});
test('offline published library track retains its verified canonical route',async()=>{
 const {scope,state,requests,calls,notices}=setup();state.network='offline';
 scope.rememberPublicShareMetadata({items:[fixture]});await scope.shareTrack(fixture);
 assert.equal(calls.at(-1).data.url,canonical(fixture.id));
 assert.deepEqual(requests.map(r=>r.url),['https://thetunix.github.io/ymm/t/known.json']);
 assert.equal(notices.at(-1),'Ссылка скопирована');
});
