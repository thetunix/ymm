'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),R=require('../tools/track-uploader/3.5/official_refs');
const artist={id:91,name:'Artist'},song=id=>R.track({id,title:'Record '+id,artists:[artist],available:true,albums:[{id:99,title:'Original'}]});
const target=R.album({id:42,title:'Destination',artists:[artist],trackCount:3,volumes:[[{id:10},{id:11}],[{track:{id:12}}]]});
test('adds/moves/removes only numeric metadata references, no data source mutations',()=>{
 const c={tracks:{u1:{title:'Owner'}},uploads:{u1:{albumId:'42',trackNumber:2,discNumber:1}},albums:{a1:{trackIds:['u1']}},covers:{u1:'.png'}},before=structuredClone(c);
 R.put(c,target,song(900),1,2);R.put(c,target,song(901),1,2);assert.deepEqual(R.rows(c,'42'),[{trackId:'900',discNumber:1,trackNumber:3},{trackId:'901',discNumber:1,trackNumber:2}]);
 R.put(c,target,song(901),2,null,true);assert.deepEqual(R.rows(c,'42'),[{trackId:'900',discNumber:1,trackNumber:2},{trackId:'901',discNumber:2,trackNumber:null}]);
 R.remove(c,'42','900');R.remove(c,'42','901');delete c.albumTrackRefs;assert.deepEqual(c,before);
});
test('rejects originals already present, duplicates, unavailable, incomplete album, invalid coords or synthetic IDs',()=>{
 const c={};for(const [a,t,d,p] of [[target,song(10),1,1],[target,{...song(900),available:false},1,1],[{...target,trackIds:null},song(900),1,1],[target,song(900),3,1],[target,song(900),1,99]]){assert.throws(()=>R.put(c,a,t,d,p));assert.deepEqual(c,{});}
 assert.equal(R.track({id:600000001123456,title:'No',available:true}),null);assert.equal(R.album({id:2000000004,title:'No'}),null);assert.equal(R.album({id:42,title:'Incomplete',trackCount:10,volumes:[[{id:1}]]}).trackIds,null);
 R.put(c,target,song(900),1,1);const before=structuredClone(c);assert.throws(()=>R.put(c,target,song(900),1,2));assert.deepEqual(c,before);
});
