'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const shared=require('../public/js/shared-library');
const fork=require('./fixtures/fork-library.json');
// Metadata-only excerpt of the owner's list_v2.json, blob 58dfe456713db1a8026f0a616a9eb7334a086ed3.
const owned={tracks:{123:{title:'Original',enabled:true},u22:{title:'Owner upload'}},
  uploads:{u22:{artists:[{id:'42',name:'Artist'}]}}};
const face='5330511',track='u600000001000046',album='a2000000004';
test('only declared standalone uploads with metadata AND approved stored audio get upload identities',()=>{
  const c=shared.parse(owned,fork),uploads=shared.decorate({items:[]},'/api/uploaded',c);
  assert.equal(uploads.items.length,5);assert.equal(c.uploads.get(track).title,'ПОДРУГА ПОДРУГ');
  assert.equal(c.uploads.get(track).durationMs,164963);assert.equal(c.uploads.get(track).albumId,album);
  assert.match(c.tracks.get(track).url,/^https:\/\/raw\.githubusercontent\.com\/fcensor-data\/FkCensorData_\d\d\/refs\/heads\/main\/tracks\/600000001000046$/);
  for(const key of ['123','u123','110945082','u110945082','600000001000046'])assert.equal(c.uploads.has(key),false);
  assert.equal(c.uploads.get('u600000001000194').albumId,'11856084');
  assert.deepEqual(shared.decorate({items:[]},'/api/mytracks',c).items.map(t=>t.id),['123']);
  assert.deepEqual(uploads.artists.map(a=>[a.id,a.name,a.trackCount]),[[face,'FACE',3]]);
  assert.equal(new Set(shared.decorate(uploads,'/api/uploaded',c).items.map(t=>t.id)).size,5);
  const spoof=structuredClone(fork);
  spoof.sources[0].tracksStorages.forEach(st=>st.urlTemplate=st.urlTemplate.replace('fcensor-data','elsewhere'));
  assert.equal(shared.parse(owned,spoof).uploads.size,1);
  // Missing storage or incomplete track metadata is not evidence of an upload.
  const unplayable=structuredClone(fork);unplayable.sources[0].tracks['600000001999999']=unplayable.sources[0].tracks['600000001000046'];
  delete unplayable.sources[0].tracks['600000001000046'].title;
  assert.equal(shared.parse(owned,unplayable).uploads.get(track),undefined);
  assert.equal(shared.parse(owned,unplayable).uploads.get('u600000001999999'),undefined);
});
test('search → FACE card → uploaded tracks and releases survive an unavailable official profile',async()=>{
  const c=shared.parse(owned,fork);
  const result=shared.decorate({ok:true,artists:[{id:5330511,name:'FACE',cover:'official.jpg'}],tracks:[]},'/api/searchall?q=face',c);
  assert.equal(result.artists.length,1);assert.equal(result.artists[0].cover,'official.jpg');
  assert.equal(result.tracks.length,3);assert.equal(result.albums[0].title,'SLIME');
  const search=shared.decorate({ok:false},'/api/search?type=artist&q=FACE',c);
  assert.deepEqual(search.items.map(a=>a.id),[face]);
  const detail=shared.decorate({ok:false},'/api/artist?id='+face,c);
  assert.equal(detail.info.artist.name,'FACE');assert.equal(detail.info.albums[0].id,album);
  assert.deepEqual(detail.info.popularTracks.map(t=>t.id),['u600000001000047',track,'u600000001000161']);
  const list=shared.decorate({ok:false},'/api/artist/tracks?id='+face+'&page=0',c);
  assert.equal(list.items.length,3);assert(list.items.every(t=>t.uploaded&&!/^\d+$/.test(t.id)));
  assert.equal(shared.decorate({ok:false},'/api/artist/tracks?id='+face+'&page=1',c).items.length,0);
  assert.equal(shared.decorate({ok:false,error:'auth'},'/api/artist?id='+face,c).ok,false);
  const view=await shared.albumView(c,album,assert.fail);
  assert.equal(view.items[0].id,track);assert.equal(view.items[1].id,'u600000001000047');
  assert.equal(view.album.title,'SLIME');assert.equal(view.album.cover,view.items[0].cover);
  const disc=await shared.discography(c,face,0,20,async()=>({ok:false}));assert.equal(disc.items.length,1);
  const batch=await shared.trackList(c,[track,'123'],async ids=>{assert.deepEqual(ids,['123']);return [{id:'123'}]},()=>null);
  assert.deepEqual(batch.map(t=>t.id),[track,'123']);
});
test('a stale fork index survives a refresh failure, without losing owner updates or hammering GitHub',async()=>{
  const calls=[],headers={get:()=>null};let now=10_000_000,up=true,ownedRaw=owned;
  class Clock extends Date{static now(){return now;}}
  const env={module:{exports:{}},URL,Date:Clock,AbortSignal,fetch:async(url)=>{
    const forkUrl=url.includes('list_v2.json');calls.push(forkUrl?'fork':'owner');
    return {ok:!forkUrl||up,headers,text:async()=>JSON.stringify(forkUrl?fork:ownedRaw)};
  }};
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/shared-library'),'utf8'),env);
  const api=env.module.exports;await Promise.all([api.load(),api.load()]);
  assert.deepEqual(calls,['owner','fork']);assert.match(await api.audio(track),/\/tracks\/600000001000046$/);
  now+=31000;ownedRaw={};await api.load();assert.deepEqual(calls,['owner','fork','owner']);
  now+=6*3600000;up=false;const c=await api.load();assert(c.uploads.has(track));assert(!c.uploads.has('u22'));
});
test('a fork upload is playable from shared audio but never becomes an official history event',async()=>{
  const snapshot=shared.parse(owned,fork),row=snapshot.uploads.get(track),expected=snapshot.tracks.get(track).url;
  const source=fs.readFileSync(require.resolve('../public/js/app.js'),'utf8'),messages=[],events=[];
  const env=vm.createContext({window:{ymmSharedLibrary:{audio:async id=>snapshot.tracks.get(id)?.url||''},
    ymmListeningHistory:{record:k=>events.push(k)},
    ymmDirect:{alternativeStream:async url=>{messages.push(url);return {ok:true,url:'http://127.0.0.1/fixture-audio'};}},
    ymmDirectStream:assert.fail},usesUncensoredTrack:()=>false});
  vm.runInContext(source.slice(source.indexOf('const unavailableAlternatives='),source.indexOf('async function ensureDirectStream(')),env);
  vm.runInContext(source.slice(source.indexOf('function beginPlaybackEvent('),source.indexOf('\n}',source.indexOf('function beginPlaybackEvent('))+2),env);
  env.beginPlaybackEvent(row);assert.deepEqual(events,['non_catalog_track']);
  assert.equal(await env.resolveDirectPlayback(track,false),'http://127.0.0.1/fixture-audio');assert.deepEqual(messages,[expected]);
  env.window.ymmDirect.alternativeStream=async()=>({ok:false});
  await assert.rejects(env.resolveDirectPlayback(track,false),/Аудиофайл библиотеки недоступен/);
});
