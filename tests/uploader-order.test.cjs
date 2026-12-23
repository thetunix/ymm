'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm');
const lib=require('../public/js/shared-library');
const fork=require('./fixtures/fork-library.json');
const fixture=()=>({tracks:{u1:{},u2:{}},uploads:{
  u1:{title:'Первый',albumId:'a8',discNumber:1,trackNumber:9},
  u2:{title:'Второй',albumId:'a8',discNumber:2,trackNumber:9}},
  albums:{a8:{title:'Сборник',trackIds:['u1',42,'u2','81'],trackDiscs:{42:2}}}});
const linked={id:'42',title:'Привязанный',albumId:'120',discNumber:7,trackNumber:19,durationMs:170000};
test('Uploader 3.1 sequence, linked-source metadata and per-disc numbering stay album-local',async()=>{
  const raw=fixture(),c=lib.parse(raw),ys=[{...linked,id:'81'},linked];
  const view=await lib.albumView(c,'a8',async()=>ys);
  assert.deepEqual(view.items.map(t=>[t.id,t.discNumber,t.trackNumber]),[['u1',1,1],['42',2,1],['u2',2,2],['81',1,2]]);
  assert.equal(ys[1].discNumber,7);assert.equal(ys[1].trackNumber,19);
  assert.equal(c.uploads.get('u1').trackNumber,9);assert.equal(view.items[1].originalAlbumId,'120');
  raw.albums.a8.trackIds=['u2','42','u1','81'];
  assert.deepEqual((await lib.albumView(lib.parse(raw),'a8',async()=>ys)).items.map(t=>t.id),raw.albums.a8.trackIds);
});
test('an explicit owner sequence is not overwritten by an inherited album with the same ID',async()=>{
  const ids=['u600000001000047','u600000001000046'];
  const c=lib.parse({albums:{a2000000004:{title:'Мой порядок',trackIds:ids}}},fork);
  const view=await lib.albumView(c,'a2000000004',assert.fail);
  assert.equal(view.album.title,'Мой порядок');assert.deepEqual(view.items.map(t=>t.id),ids);
});
test('validated snapshots survive restart; offline/corrupt storage does not overwrite or block later edits',async()=>{
  let now=1_000_000,online=true,current=fixture();const stored=new Map(),calls=[];
  const storage={getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)};
  const code=fs.readFileSync(require.resolve('../public/js/shared-library'),'utf8');
  function launch(store=storage){
    class Clock extends Date{static now(){return now;}}
    const env={module:{exports:{}},URL,Date:Clock,AbortSignal,window:{localStorage:store},fetch:async(url,opts)=>{
      calls.push(url);assert.equal(opts.credentials,'omit');
      if(!online)throw Error('offline');
      const f=url.includes('/list_v2.json');return {ok:true,headers:{get:()=>null},text:async()=>JSON.stringify(f?fork:current)};
    }};vm.runInNewContext(code,env);return env.module.exports;
  }
  const first=await launch().load();assert.equal(stored.size,2);assert.equal(calls.length,2);
  assert.deepEqual([...first.albums.get('a8').trackIds],['u1','42','u2','81']);
  online=false;
  await launch().load();assert.equal(calls.length,2,'a fresh snapshot does not need the network');
  now+=7*3600000;const cold=launch(),stale=await cold.load();assert.equal(calls.length,4);
  assert.equal(stale.uploads.get('u600000001000046').title,'ПОДРУГА ПОДРУГ');
  assert.deepEqual([...stale.albums.get('a8').trackIds],['u1','42','u2','81']);
  online=true;now+=61000;current.albums.a8.trackIds=['42','u1','u2','81'];
  assert.deepEqual([...(await cold.load()).albums.get('a8').trackIds],current.albums.a8.trackIds);
  stored.set('ymm.public-library.v1.custom_tracks.json','123\nnot JSON');
  assert.deepEqual([...(await launch().load()).albums.get('a8').trackIds],current.albums.a8.trackIds);
  const blocked={getItem(){throw Error('blocked')},setItem(){throw Error('full')}};
  assert.equal((await launch(blocked).load()).uploads.size,first.uploads.size);
});
const personal=require('../public/js/album-order');
function memory(){
  const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v)};
}
test('in-app edits survive reload per account/album and never change original metadata or keep credentials',()=>{
  const store=memory(),album={id:'a8',title:'Альбом'},base=[{id:'12',title:'A',albumId:'800'},{id:'u3',title:'B'}];
  const added={id:'99',title:'Вставка',albumId:'55',token:'not-for-storage',cover:'https://example.test/secret?key=private',source:'data:audio/x-private',artistList:[{name:'Автор',token:'no'}]};
  const rows=[base[1],added,base[0]];
  personal.save(store,'100','a8',null,rows,[added]);const raw=store.getItem(personal.key('100','a8'));
  assert.doesNotMatch(raw,/private|secret|not-for-storage|token|data:audio/);
  const state=personal.read(store,'100','a8');
  assert.deepEqual(personal.project(base,state,album).map(t=>t.id),['u3','99','12']);
  assert.deepEqual(personal.project([...base,{id:'35'}],state,album).map(t=>t.id),['u3','99','12','35']);
  assert.deepEqual(personal.project([{id:'35'}],state,album).map(t=>t.id),['99','35']);
  assert.deepEqual(personal.project(base,personal.read(store,'101','a8'),album),base);
  assert.deepEqual(personal.project(base,personal.read(store,'100','a9'),album),base);
  assert.equal(base[0].albumId,'800');assert.equal(added.albumId,'55');
  assert.equal(personal.project(base,state,album)[1].originalAlbumId,'55');
});
test('in-app editor rejects conflicting saves, invalid coordinates and identifiers',()=>{
  const store=memory(),rows=[{id:'1'},{id:'local-a-b'},{id:'u99'}];
  assert.equal(personal.move(rows,2,0),true);assert.equal(personal.move(rows,0,9),false);
  assert.deepEqual(rows.map(t=>t.id),['u99','1','local-a-b']);personal.save(store,'10','a1',null,rows,[]);
  assert.throws(()=>personal.save(store,'10','a1',null,rows,[]),/другой вкладке/);
  assert.throws(()=>personal.save(store,'other-user','a1',null,[],[]));
  assert.throws(()=>personal.save(store,'10','a2',null,[{id:'../../other'}],[]));
  assert.equal(personal.clean({id:'https://example.test/x'}),null);
});
