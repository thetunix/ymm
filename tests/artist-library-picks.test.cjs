'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const shared=require('../public/js/shared-library');
const app=fs.readFileSync(require.resolve('../public/js/app.js'),'utf8'),ctx=vm.createContext({});
vm.runInContext(app.slice(app.indexOf('function artistGroups('),app.indexOf('function artistSnapshotDate(')),ctx);
const api=(artist,tracks=[],chart)=>({artist,popularTracks:tracks,libraryChart:chart});
const artist={id:'42',name:'Artist'},row=(id,albumId,extra={})=>({id,title:'Song '+id,artistId:'42',albumId,available:true,...extra});
const upload=(id,album,extra={})=>row(id,album,{uploaded:true,...extra});
const ids=items=>Array.from(items,t=>String(t.id));
test('a short top keeps official tracks first, then a stable spread over playable releases',()=>{
  const hit=row('9','777'),album=(id,n)=>Array.from({length:n},(_,i)=>upload('u'+id+i,id));
  const uploads=[...album(100,10),...album(200,2),...album(300,3),...album(400,1)];
  const skip=[upload('u9','999',{title:hit.title}),upload('u10','888',{artistId:'99',artist:'Artist'}),upload('u11','888',{available:false}),
    upload('u12','888',{localReplacement:true,replacementEnabled:false}),row('81','888',{replaced:true}),
    upload('u13','888',{localMetadataPlaceholder:true}),upload('u14','888',{title:''})];
  const info=api(artist,[...uploads,...skip,hit,{...hit,id:9}]);
  const top=ctx.artistCardGroups(info);
  assert.equal(top.rankedCount,1);assert.equal(top.libraryPicks,4);
  assert.equal(top.popular[0].id,'9');assert.equal(top.popular.length,5);assert.equal(new Set(ids(top.popular)).size,5);
  assert.equal(new Set(top.popular.slice(1).map(t=>t.albumId)).size,4);
  assert(top.popular.slice(1).every(t=>uploads.includes(t)));
  assert.deepEqual(ids(ctx.artistCardGroups(api(artist,[hit,...skip,...uploads.slice().reverse()])).popular),ids(top.popular));
  const playback=ctx.artistListenQueue(info);assert.deepEqual(ids(playback.slice(0,5)),ids(top.popular));
  assert.equal(new Set(ids(playback)).size,playback.length);
  for(const id of ['u10','u11','u12','u13','u14'])assert(!ids(playback).includes(id));
});
test('only explicit credits qualify for fallback, including guests; no padding or noise for empty artists',()=>{
  const guest=upload('u1','',{artistId:'3',artistList:[{id:3},{id:42}]}),bad=upload('u2','',{artistId:'',artistList:[{id:'4',name:'Artist'}]});
  const partial=ctx.artistCardGroups(api(artist,[guest,guest,bad,upload('u3','',{artistId:null,artist:'Artist'})]));
  assert.deepEqual(ids(partial.popular),['u1']);assert.equal(partial.libraryPicks,1);
  assert.deepEqual(ids(ctx.artistCardGroups(api(artist,[bad])).popular),[]);
  const legacy=row('11',null,{artistId:null});assert.deepEqual(ids(ctx.artistCardGroups(api(artist,[legacy])).popular),['11']);
});
test('complete genuine charts retain their order and number of real rows, including long mobile tops',()=>{
  const tracks=Array.from({length:12},(_,i)=>row(String(100+i),String(i)));
  const other=[upload('u9','77'),row('5','77',{available:false}),row('6','77',{artistId:'77'})];
  const full=ctx.artistCardGroups(api(artist,[...other,...tracks]));
  assert.deepEqual(ids(full.popular),ids(tracks));assert.equal(full.libraryPicks,0);
  const known=[4,2,5,1,3].map(i=>upload('u'+i,'22',{spotifyPlays:i*100}));
  const face=ctx.artistCardGroups(api(artist,[...known,...other],{source:'Spotify',tracks:known}));
  assert.deepEqual(ids(face.popular),ids(known));assert.equal(face.libraryPicks,0);
});
test('owner-only artist cards can open offline; indexing cannot turn file counts into listeners or duplicate artist identities',async()=>{
  const artist={id:'123',name:'Owner artist'},alOnly={id:'99',name:'Only credited on an album'};
  const c=shared.parse({tracks:{u1:{title:'A'},u2:{enabled:false},u3:{title:'C'}},
    uploads:{u1:{artists:[artist,artist]},u2:{artists:[artist]},u3:{artists:[{id:'',name:artist.name}]}},
    albums:{a1:{title:'Fixture',artists:[artist,alOnly],trackIds:['u1']}}});
  const route='/api/artist?id=123';
  const fallback=shared.decorate({ok:false,error:'not found'},route,c);
  assert.equal(fallback.info.artist.trackCount,1);assert.equal(fallback.info.artist.listeners,undefined);
  assert.deepEqual(ids(ctx.artistCardGroups(fallback.info).popular),['u1']);assert.deepEqual(ids(fallback.info.albums),['a1']);
  assert.deepEqual(ids(shared.decorate({ok:false},'/api/searchall?q=Owner',c).artists),['123']);
  assert.equal(shared.decorate({ok:false,error:'auth'},route,c).ok,false);
  const provider=shared.decorate({ok:true,info:{artist:{id:'123',name:'Official',cover:'portrait',listeners:72,photos:['p']}}},route,c);
  assert.deepEqual(provider.info.artist,{id:'123',name:'Official',cover:'portrait',listeners:72,photos:['p']});
  assert.equal(shared.decorate({ok:false},'/api/artist?id=99',c).info.artist.trackCount,0);
  assert.deepEqual((await shared.discography(c,'99',0,20,async()=>({ok:false,error:'not found'}))).items.map(a=>a.id),['a1']);
});
test('album-only and mixed owner links require returned playable track credits; fail closed offline',async()=>{
  const al={id:'a17',artistList:[artist],sharedAlbum:true,trackIds:['1','2','u13','3','4','5','6','7','8','9','2']};
  const info={artist,albums:[al],popularTracks:[upload('u24','a22')]};
  const response={ok:true,items:[row('1','a7'),row('2','a8'),row('3','a9'),row('4','a10'),
    row('5','x',{artistId:77}),row('6','y',{available:false}),row('7','z',{replaced:true}),row('8','x',{artistId:null}),row('23','unknown')]};
  const catalog={albums:new Map([[al.id,al]])},requests=[];
  await ctx.addArtistAlbumPicks(info,catalog,async ids=>{requests.push(Array.from(ids));return response;});
  assert.deepEqual(requests,[['1','2','3','4','5','6','7','8','9']]);assert.deepEqual(ids(info.libraryAlbumPicks),['1','2','3','4']);
  const mixed=ctx.artistCardGroups(info);assert.equal(mixed.rankedCount,0);assert.equal(mixed.libraryPicks,5);
  assert.deepEqual(ids(ctx.artistListenQueue(info)),ids(mixed.popular));
  const offline={...info,libraryAlbumPicks:undefined};await ctx.addArtistAlbumPicks(offline,catalog,async()=>{throw Error('offline');});
  assert.deepEqual(ids(ctx.artistCardGroups(offline).popular),['u24']);
  for(const a of Array.from({length:65},(_,i)=>({...al,id:'a'+(100+i),trackIds:Array.from({length:300},(_,j)=>String(i*300+j+1000))}))){
    info.albums.push(a);catalog.albums.set(a.id,a);
  }
  delete info.libraryAlbumPicks;let batch=0;
  await ctx.addArtistAlbumPicks(info,catalog,async ids=>{assert.equal(ids.length,50);batch++;return {ok:true,items:[]};});assert.equal(batch,1);
  info.popularTracks=response.items.slice(0,4).concat(row('77','next'));
  await ctx.addArtistAlbumPicks(info,catalog,assert.fail);
});
