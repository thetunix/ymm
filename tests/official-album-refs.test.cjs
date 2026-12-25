'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const shared=require('../public/js/shared-library');const {normTrack}=require('../src/yandex/normalize');
const refs={42:[{trackId:'900',discNumber:1,trackNumber:2},{trackId:'901',discNumber:2,trackNumber:null},{trackId:'902',discNumber:1,trackNumber:1},{trackId:'903',discNumber:1,trackNumber:null},{trackId:'10',discNumber:1,trackNumber:1},{trackId:'900',discNumber:2,trackNumber:1},{trackId:'u8',discNumber:1},{trackId:'600000001123456',discNumber:1},{trackId:'904',discNumber:0},{trackId:'905',discNumber:1,trackNumber:1,url:'https://invalid'}],a8:[{trackId:'999',discNumber:1}],'2000000004':[{trackId:'999',discNumber:1}]};
const source={albumTrackRefs:refs,tracks:{u1:{title:'Owner track'}},uploads:{u1:{title:'Owner track',albumId:'42',trackNumber:3,discNumber:1,artists:[{id:'66',name:'Owner'}]}}};
const artistList=[{id:'77',name:'Actual artist'}];
function track(id,albumId='99',discNumber=1,extra={}){return {id:String(id),title:'Title '+id,artist:'Actual artist',artistList,artistId:'77',albumId,album:'Source release',cover:'source-cover',durationMs:1100,available:true,catalogAvailable:true,trackNumber:1,discNumber,...extra};}
const targetAlbum={id:'42',title:'Destination',artist:'Destination artist',cover:'destination-cover',trackCount:3};
const response=()=>({ok:true,album:{...targetAlbum},items:[track('10','42',1),track('11','42',1),track('12','42',2)]});
test('validates disjoint official numeric reference slots, preserving original track IDs and all canonical artist/album artwork',async()=>{
 const c=shared.parse(source);assert.deepEqual([...c.albumTrackRefs.keys()],['42']);assert.equal(c.albumTrackRefs.get('42').length,6);assert.deepEqual(c.albumTrackRefs.get('42').at(-1),{trackId:'905',discNumber:1,trackNumber:1});
 const d=shared.decorate(response(),'/api/album?id=42',c),requests=[];await shared.resolveAlbumReferences(d,'42',c,async ids=>{requests.push(ids);return [track('900','99',3),track('901','98',1),track('902','99',1,{available:false}),track('903','99',1,{catalogAvailable:false,available:true}),track('999'),track('10','42'),track('905','99',1,{uploaded:true})];});
 assert.deepEqual(requests,[['900','901','902','903','905']]);assert.deepEqual(d.items.map(x=>x.id),['10','900','u1','11','12','901']);
 const r=d.items[1];assert.equal(r.albumId,'99');assert.equal(r.album,'Source release');assert.equal(r.cover,'source-cover');assert.deepEqual(r.artistList,artistList);assert.equal(r.trackNumber,1);assert.equal(r.discNumber,3);assert.equal(r.ymmReferenceDisc,1);assert.equal(r.ymmReferencePosition,2);assert.equal(r.ymmAlbumReference,true);
 assert.equal(d.album.ymmReferenceCount,2);assert.equal(d.album.ymmReferenceUnavailableCount,3);assert.equal(d.album.trackCount,3);assert.equal(d.album.title,targetAlbum.title);assert.equal(d.album.artist,targetAlbum.artist);assert.equal(d.album.cover,targetAlbum.cover);
});
test('fail closed for locked or incomplete/mismatched albums, unavailable or missing tracks, and metadata lookup failure',async()=>{
 const c=shared.parse(source);for(const extra of [{upcoming:true},{incomplete:true},{available:false},{id:'12'}]){const d=response();Object.assign(d.album,extra);const before=structuredClone(d);assert.deepEqual(await shared.resolveAlbumReferences(d,'42',c,assert.fail),before);}
 const d=response();await shared.resolveAlbumReferences(d,'42',c,async()=>{throw Error('offline');});assert.deepEqual(d.items.map(t=>t.id),['10','11','12']);assert.equal(d.album.ymmReferenceUnavailableCount,5);
 const a=normTrack({id:'55',title:'Test',available:false}),b=normTrack({id:'55',title:'Test'}),p=normTrack({id:'55',title:'Test',available:true});assert.equal(a.catalogAvailable,false);assert.equal(b.catalogAvailable,false);assert.equal(p.catalogAvailable,true);
});
