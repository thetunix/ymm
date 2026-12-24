'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const link=require('../tools/track-uploader/3.3/album_link');
const shared=require('../public/js/shared-library');
const a={id:'21',name:'Artist'},artist=[a];
const canon=link.normalize({id:42,title:'Real release',artists:artist,volumes:[[{id:1},{id:2}],[{id:3}]]});
function fixture(){const uploads={u1:{title:'Old custom',artists:artist,albumId:'a1',album:'Old',trackNumber:1,discNumber:2},u2:{title:'Collision',artists:artist,albumId:'42',trackNumber:2},u3:{title:'Next',artists:artist,albumId:'42',trackNumber:3},u4:{title:'Detached',artists:artist},u5:{title:'Old official',artists:artist,albumId:'55',trackNumber:1},u6:{title:'Old next',artists:artist,albumId:'55',trackNumber:2}};
 return {uploads,tracks:Object.fromEntries(Object.entries(uploads).map(([id,t])=>[id,{title:t.title,enabled:true,durationMs:1000,custom:'keep'}])),renames:{u1:'Special title'},covers:{u1:'.png'},trackCoverVersions:{u1:99},albums:{a1:{title:'Old',artists:artist,trackIds:['u1','902'],trackDiscs:{u1:2,902:2}},a2:{title:'Other ref',artists:artist,trackIds:['u1']}},albumCovers:{55:'.png'}};}
test('moves owner upload from custom album into official album metadata only and shifts colliding uploads',()=>{
 const c=fixture(),before=structuredClone(c);link.relink(c,'u1',canon,1,2);
 assert.equal(c.uploads.u1.albumId,'42');assert.equal(c.uploads.u1.album,'Real release');assert.equal(c.uploads.u1.trackNumber,2);assert.equal(c.uploads.u2.trackNumber,3);assert.equal(c.uploads.u3.trackNumber,4);
 assert.deepEqual(c.albums.a1.trackIds,['902']);assert.deepEqual(c.albums.a1.trackDiscs,{902:2});assert.deepEqual(c.albums.a2,before.albums.a2);
 for(const field of ['tracks','renames','covers','trackCoverVersions','albumCovers'])assert.deepEqual(c[field],before[field]);assert.deepEqual(c.uploads.u1.artists,before.uploads.u1.artists);
 const s=shared.parse(c);assert.equal(s.uploads.get('u1').albumId,'42');assert.match(s.uploads.get('u1').cover,/covers\/u1\.png/);
 const d=shared.decorate({ok:true,album:{id:'42',title:'Real release',cover:'album-cover'},items:[{id:'901',title:'one',discNumber:1,durationMs:1000},{id:'902',title:'two',discNumber:1,durationMs:1000}]},'/api/album?id=42',s);
 assert.deepEqual(d.items.map(t=>t.id),['901','u1','u2','u3','902']);assert(!s.albums.get('a1').trackIds.includes('u1'));
});
test('detached track can join a specific disc and existing numeric album can move to another slot without duplicate',()=>{
 const c=fixture();link.relink(c,'u4',canon,2,null);assert.equal(c.uploads.u4.albumId,'42');assert.equal(c.uploads.u4.discNumber,2);assert.equal(c.uploads.u4.trackNumber,undefined);
 link.relink(c,'u5',canon,1,1);assert.equal(c.uploads.u6.trackNumber,1);assert.equal(c.uploads.u5.trackNumber,1);
 link.relink(c,'u5',canon,1,2);assert.equal(c.uploads.u5.trackNumber,2);assert.equal(c.uploads.u2.trackNumber,3);
 const snapshot=JSON.stringify(c);link.relink(c,'u5',canon,1,2);assert.equal(JSON.stringify(c),snapshot);
});
test('rejects original and unknown IDs, synthetic album IDs and invalid coordinates without touching the manifest',()=>{
 const c=fixture(),snapshot=JSON.stringify(c);for(const [id,dest,d,p] of [['1',canon,1,1],['u404',canon,1,1],['u1',{id:'a4',title:'X'},1,1],['u1',{id:'2000000004',title:'X'},1,1],['u1',canon,3,1],['u1',canon,1,100]]){assert.throws(()=>link.relink(c,id,dest,d,p));assert.equal(JSON.stringify(c),snapshot);}
 assert.equal(link.normalize({id:42,title:''}),null);assert.equal(link.normalize({id:'a4',title:'X'}),null);
});
