'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test');
const fs=require('node:fs'),vm=require('node:vm');
const choice=require('../public/js/lyrics-choice');
const sample=(source,raw)=>({source,synced:choice.parse(raw),plain:raw});
const plain=s=>sample(s,'Синтетическая строка из '+s);
const timed=s=>sample(s,'[00:01.20]Пример A '+s+'\n[00:03.40]Пример B '+s);
const tick=()=>new Promise(r=>setImmediate(r));
function providers(values,calls) {
  return Object.fromEntries(choice.order.map(name=>[name,async()=>{
    calls.push(name);const v=values[name];if(v instanceof Error)throw v;return typeof v==='function'?v():v;
  }]));
}
test('real lyric timings, not metadata, whitespace or an identical/invalid timestamp for every line',()=>{
  assert.equal(choice.normalize(timed('library'),180).isSynced,true);
  for(const raw of ['[ar:Someone]\n[00:00.00]\nСтих 1\nСтих 2',
    '[00:00]Стих 1\n[00:00]Стих 2','[00:66]Стих 1\n[00:90]Стих 2',
    '[99:10]Стих 1\n[99:11]Стих 2','[00:00]Один обычный абзац','[00:01]Раз\n[00:02]Два\nТри без таймкода','Стих 1 [00:01]\nСтих 2 [00:02]']) {
    const v=choice.normalize(sample('library',raw),180);assert(v);assert.equal(v.isSynced,false,raw);assert(v.synced.every(x=>x.t===null));
  }
  for(const fake of [null,'',' ',false,-1,Infinity]){
    const v=choice.normalize({synced:[{t:fake,text:'Стих A'},{t:fake,text:'Стих B'}]},90);
    assert(v&&!v.isSynced);
  }
  assert.equal(choice.normalize(sample('library','[00:01]...\n[00:05]…')),null);
  assert.equal(choice.normalize(sample('yandex','[00:02]Подключите подписку на Плюс, чтобы видеть тексты песен')),null);
});
test('Auto ranks sync first, then provider priority; never asks more when a preferred timed provider answers',async()=>{
  for(const [values,expected,order] of [
    [{library:timed('library'),yandex:timed('yandex')},'library',['library']],
    [{library:plain('library'),yandex:timed('yandex')},'yandex',['library','yandex']],
    [{library:plain('library'),yandex:plain('yandex'),youtube:timed('youtube'),lrclib:timed('lrclib')},'youtube',['library','yandex','youtube']],
    [{library:plain('library'),yandex:new Error('unavailable'),youtube:plain('youtube'),lrcmux:timed('lrcmux'),lrclib:timed('lrclib')},'lrcmux',choice.order],
    [{library:plain('library'),yandex:plain('yandex'),youtube:plain('youtube'),lrcmux:plain('lrcmux')},'library',choice.order],
    [{library:new Error('missing'),yandex:plain('yandex'),youtube:plain('youtube'),lrclib:plain('lrclib')},'yandex',choice.order],
    [{library:sample('library','[00:00]A\n[00:00]B'),yandex:plain('yandex'),lrclib:timed('lrclib')},'lrclib',choice.order]
  ]){
    const calls=[];const got=await choice.auto(providers(values,calls),180);assert.equal(got.source,expected);assert.deepEqual(calls,order);
  }
});
test('abort a superseded request while the first provider is pending; do not contact later sources',async()=>{
  const ac=new AbortController(),calls=[];let finish;
  const job=choice.auto(providers({library:()=>new Promise(r=>{finish=r;}),youtube:timed('youtube')},calls),180,ac.signal);
  await tick();ac.abort();assert.equal(await job,null);finish(plain('library'));await tick();assert.deepEqual(calls,['library']);
});
test('plain cache retries; timed cache stays; scopes do not mix; one cancelled reader cannot cancel a different active reader',async()=>{
  let now=0,n=0;const resolvers=[];
  const cache=choice.createCache((_,signal)=>new Promise(resolve=>{n++;resolvers.push({resolve,signal});}),{now:()=>now});
  const a=new AbortController(),b=new AbortController();
  const first=cache.read('u1|id','id',a.signal),shared=cache.read('u1|id','id',b.signal);await tick();
  a.abort();await assert.rejects(first,{name:'AbortError'});assert.equal(n,1);assert.equal(resolvers[0].signal.aborted,false);
  resolvers[0].resolve({lyrics:choice.normalize(plain('library'))});await shared;
  now=29999;assert.equal((await cache.read('u1|id','id')).lyrics.isSynced,false);assert.equal(n,1);
  now=30001;const retry=cache.read('u1|id','id'),other=cache.read('u2|id','id');await tick();assert.equal(n,3);
  resolvers[1].resolve({lyrics:choice.normalize(timed('yandex'))});resolvers[2].resolve({lyrics:null});assert((await retry).lyrics.isSynced);await other;
  now+=200000;assert.equal((await cache.read('u1|id','id')).lyrics.source,'yandex');assert.equal(n,3);
  const c=new AbortController();const gone=cache.read('u2|id','id',c.signal);await tick();c.abort();await assert.rejects(gone,{name:'AbortError'});assert(resolvers[3].signal.aborted);
  resolvers[3].resolve({lyrics:plain('library')});await tick();const fresh=cache.read('u2|id','id');await tick();assert.equal(n,5);resolvers[4].resolve({lyrics:null});await fresh;
});
function server(values,calls) {
  const box={module:{exports:{}},URLSearchParams,require:name=>name.includes('lyrics-choice')?choice:{},providers:providers(values,calls)};
  vm.createContext(box);vm.runInContext(fs.readFileSync(require.resolve('../src/yandex/lyrics'),'utf8'),box);
  vm.runInContext('libraryLyrics=providers.library;yandexLyrics=providers.yandex;externalLyrics=name=>providers[name]();',box);
  return (source,opts={})=>box.module.exports.getLyrics('fixture','7',{artist:'Пример',title:'Тест',durationSec:100,...opts},source);
}
test('server endpoint resolver: manual plain pins exactly one source; Auto enquires past plain to YouTube Music and then other indexes',async()=>{
  const calls=[];const app=server({library:plain('library'),yandex:plain('yandex'),youtube:timed('youtube'),lrcmux:timed('lrcmux')},calls);
  assert.equal((await app('yandex')).source,'yandex');assert.deepEqual(calls,['yandex']);calls.length=0;
  assert.equal((await app('auto')).source,'youtube');assert.deepEqual(calls,['library','yandex','youtube']);
});
function direct(values,calls,enabled) {
  let allowed=enabled;
  const c=providers(values,calls),win={
    fetch:async()=>{throw Error('real network disabled');},
    ymmDirect:{getToken:async()=>({token:'fixture'}),lyricsSignature:async()=>({ok:true}),
      request:async url=>{
        if(url.startsWith('https://api.music.yandex.net/tracks/')) return {ok:true,body:JSON.stringify({result:{downloadUrl:'https://fixture.invalid/text'}})};
        assert.equal(url,'https://fixture.invalid/text');const d=await c.yandex();return d?{ok:true,body:d.plain}:{ok:false};
      }}
  };
  const ctx={window:win,URL,URLSearchParams,location:{href:'https://fixture.invalid/app.html',origin:'https://fixture.invalid'},
    localStorage:{getItem:k=>k==='ymm.setting.externalLyrics'&&allowed?'1':null},lyricChoice:choice,
    libraryLyrics:c.library,externalLyrics:name=>c[name](),lyricsResult:(source,raw)=>choice.normalize(sample(source,raw),null,true)
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../ios/direct-api-runtime.js'),'utf8'),ctx);
  return {read:async(src='auto')=>win.ymmDirectApi('/api/lyrics?id=7&artist=x&title=y&source='+src),off:()=>{allowed=false;}};
}
test('Direct mobile route respects privacy and source order, including a mid-request external-search revoke',async()=>{
  const calls=[];
  const d=direct({library:plain('library'),yandex:plain('yandex'),youtube:timed('youtube')},calls,true);
  assert.equal((await(await d.read()).json()).lyrics.source,'youtube');assert.deepEqual(calls,['library','yandex','youtube']);
  calls.length=0;d.off();assert.equal((await(await d.read()).json()).lyrics.source,'library');assert.deepEqual(calls,['library','yandex']);assert.equal((await d.read('youtube')).status,409);
  calls.length=0;let finish;
  const d2=direct({library:()=>new Promise(r=>{finish=r;}),yandex:plain('yandex'),youtube:timed('youtube')},calls,true);
  const pending=d2.read();await tick();d2.off();finish(plain('library'));assert.equal((await(await pending).json()).lyrics.source,'library');assert.deepEqual(calls,['library','yandex']);
  calls.length=0;const d3=direct({library:plain('library'),yandex:plain('yandex'),youtube:()=>new Promise(r=>{finish=r;})},calls,true);
  const external=d3.read();await tick();assert.deepEqual(calls,['library','yandex','youtube']);d3.off();finish(timed('youtube'));
  assert.equal((await(await external).json()).lyrics.source,'library');

});
