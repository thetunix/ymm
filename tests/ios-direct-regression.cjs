'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const calls=[],storage=new Map();let serverCalls=0;
const w={fetch:async()=>{serverCalls++;throw Error('unexpected server API request');},ymmDirect:{
getToken:async()=>({token:'fixture-token'}),
streamInfo:async id=>({ok:true,url:'https://audio.example/'+id}),
lyricsSignature:async()=>({ok:true,timestamp:123,sign:'fixture-sign'}),
request:async(url,o)=>{calls.push({url,...o});if(url==='https://storage.mds.yandex.net/fixture-lyrics')return {ok:true,status:200,body:'[00:01.00]First line\\n[00:02.00]Second line'};let result={};
if(new URL(url).pathname==='/wheel/new')return {ok:true,status:200,body:JSON.stringify({wheelId:'sample',items:[{type:'WAVE',id:'analytics',data:{agent:{cover:{uri:'avatars.mds.yandex.net/get-music-misc/70850/img.fixture/%%'}},wave:{name:'Моя настоящая станция',seeds:['genre:fixture']}}}]})};
if(new URL(url).pathname.endsWith('/lyrics'))result={downloadUrl:'https://storage.mds.yandex.net/fixture-lyrics'};
else if(url.includes('/account/status'))result={account:{uid:42,login:'fixture'},plus:{hasPlus:true}};
else if(new URL(url).pathname.endsWith('/likes/tracks'))result={library:{tracks:Array.from({length:320},(_,i)=>({id:i+1}))}};
else if(url.endsWith('/tracks'))result=new URLSearchParams(o.body).get('track-ids').split(',').map(id=>({id,title:'Track',coverUri:'avatars.yandex.net/%%',artists:[],albums:[{id:789}]}));
else if(url.endsWith('/playlists/9'))result={revision:7,tracks:[{track:{id:1}},{track:{id:2}},{track:{id:3}}]};
else if(url.includes('/rotor/station/'))result={sequence:[{track:{id:2,title:'Wave'}}]};
else if(new URL(url).pathname==='/plays')result='ok';
return {ok:true,status:200,body:JSON.stringify({result})};}
}};
vm.runInNewContext(fs.readFileSync('public/js/ios-direct-api.js','utf8'),{
window:w,URL,URLSearchParams,setTimeout,clearTimeout,AbortController,AbortSignal,location:{href:'https://shell.example/app.html',origin:'https://shell.example'},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},fetch:w.fetch});
(async()=>{
const coldLyrics=await(await w.ymmDirectApi('/api/lyrics?id=2&source=yandex')).json();
assert.equal(coldLyrics.lyrics.isSynced,true);
assert(!calls.some(call=>call.url.includes('/account/status')),'Lyrics should work without fetching the profile');
assert.equal((await(await w.fetch('/api/me')).json()).me.uid,'42');
assert.equal((await(await w.ymmDirectApi('/api/library')).json()).items.length,320);
const lib=require('../public/js/shared-library');
w.ymmSharedLibrary={...lib,load:async()=>lib.parse({
  tracks:{u42:{}},uploads:{u42:{title:'Uploaded'}},albums:{a91:{title:'Album',trackIds:['u42','9123']}}
})};
const view=await(await w.ymmDirectApi('/api/album?id=a91')).json();
assert.deepEqual(Array.from(view.items,t=>t.id),['u42','9123']);
assert.equal((await(await w.ymmDirectApi('/api/track?id=u42')).json()).track.albumId,'a91');
assert(!calls.some(call=>/a91|u42/.test(call.url+' '+call.body)));
const page=await(await w.ymmDirectApi('/api/library?offset=300&limit=20')).json();
assert.equal(page.items.length,20);assert.equal(page.hasMore,false);
await w.ymmDirectApi('/api/playlist/name',{method:'POST',body:JSON.stringify({kind:'9',title:'New'})});
assert(calls.at(-1).url.endsWith('/users/42/playlists/9/name'));
assert.equal(new URLSearchParams(calls.at(-1).body).get('value'),'New');
await w.ymmDirectApi('/api/playlist/add?kind=9&track=1&album=2',{method:'POST'});
assert(calls.at(-1).url.endsWith('/change-relative'));
assert.equal(new URLSearchParams(calls.at(-1).body).get('revision'),'7');
const bulk=await w.ymmDirectApi('/api/playlist/add-tracks',{method:'POST',body:JSON.stringify({kind:'9',owner:'42',tracks:[{id:'3'},{id:'8',albumId:'20'},{id:'7'},{id:'8'}]})});
assert.deepEqual(JSON.parse(JSON.stringify(await bulk.json())),{ok:true,added:2,skipped:1});
assert.deepEqual(JSON.parse(new URLSearchParams(calls.at(-1).body).get('diff')),[{op:'insert',at:0,tracks:[{id:'8',albumId:'20'},{id:'7',albumId:''}]}]);
assert.equal(new URLSearchParams(calls.at(-1).body).get('revision'),'7');
const foreign=await w.ymmDirectApi('/api/playlist/add-tracks',{method:'POST',body:JSON.stringify({kind:'9',owner:'77',tracks:[{id:'8'}]})});
assert.equal(foreign.status,403);
const directPage=await(await w.ymmDirectApi('/api/playlist?id=42:9')).json();
assert.equal(directPage.items[2].playlistIndex,2);assert.equal(directPage.items[2].playlistRevision,'7');
const rejected=await w.ymmDirectApi('/api/playlist/remove?kind=9&owner=42&track=3&index=2&revision=6',{method:'POST'});
assert.equal(rejected.status,409);
assert(calls.at(-1).url.endsWith('/users/42/playlists/9'),'conflict must not write');
await w.ymmDirectApi('/api/playlist/remove?kind=9&owner=42&track=3&index=2&revision=7',{method:'POST'});
assert(calls.at(-1).url.endsWith('/users/42/playlists/9/change-relative'));
assert.equal(new URLSearchParams(calls.at(-1).body).get('revision'),'7');
assert.equal(JSON.parse(new URLSearchParams(calls.at(-1).body).get('diff'))[0].op,'delete');
assert.equal(JSON.parse(new URLSearchParams(calls.at(-1).body).get('diff'))[0].from,2);
assert.equal(JSON.parse(new URLSearchParams(calls.at(-1).body).get('diff'))[0].to,3);
const wheelReply=await w.ymmDirectApi('/api/stations?view=wave-wheel&station=artist%3A123');assert.equal(wheelReply.body.items[0].id,'genre:fixture');assert.equal(wheelReply.body.items[0].wheelArt[0].url,'https://avatars.mds.yandex.net/get-music-misc/70850/img.fixture/200x200');const wheelCall=calls.find(c=>new URL(c.url).pathname==='/wheel/new');assert.equal(wheelCall.method,'POST');assert.deepEqual(JSON.parse(wheelCall.body),{context:{type:'WAVE',data:{seeds:['artist:123']}},feedbacks:[]});
const playback={trackId:'123',albumId:'456',playId:'123e4567-e89b-12d3-a456-426614174000',timestamp:new Date().toISOString(),duration:180,played:42.125,position:42.2,reportedAt:new Date().toISOString(),fromWave:true,station:'user:onyourwave',batchId:'fixture.batch',changedTrack:true,local:false};
const reported=await w.ymmDirectApi('/api/history/playback',{method:'POST',body:JSON.stringify(playback)});
assert.equal(reported.status,200,'iOS must submit playback to Yandex server history');
assert.equal((await reported.json()).ok,true);
assert.equal(new URL(calls.at(-1).url).pathname,'/plays');
assert(new URL(calls.at(-1).url).searchParams.has('clientNow'));
assert.equal(calls.at(-1).method,'POST');
const submitted=JSON.parse(calls.at(-1).body).plays[0];
assert.equal(submitted.trackId,'123');assert.equal(submitted.totalPlayedSeconds,42.125);
assert.equal(submitted.context,'radio');assert.equal(submitted.contextItem,'user:onyourwave');
assert.equal(submitted.batchId,'fixture.batch');assert.equal(submitted.changeReason,'other_track');
assert.equal(submitted.startTimestamp,playback.timestamp);assert.equal(submitted.timestamp,playback.reportedAt);
const fallback=await w.ymmDirectApi('/api/history/playback',{method:'POST',
  body:JSON.stringify({...playback,trackId:'987654',albumId:'',fromWave:false,playlistId:'42:3',historyGroup:'17967283910001234-1796728391'})});
assert.equal(fallback.status,200);
assert(calls.at(-2).url.endsWith('/tracks'));
const playlistPlay=JSON.parse(calls.at(-1).body).plays[0];
assert.equal(playlistPlay.albumId,'789');
assert.equal(playlistPlay.context,'playlist');
assert.equal(playlistPlay.contextItem,'42:3');
assert.equal(playlistPlay.playlistId,'42:3');
assert.equal(playlistPlay.addTracksToPlayerTime,'17967283910001234-1796728391');
assert.equal(await w.ymmDirectStream('2'),'https://audio.example/2');
assert.equal((await(await w.ymmDirectApi('/api/wave')).json()).items[0].id,'2');
assert(calls.at(-1).url.includes('/rotor/station/'));
const lyrics=await(await w.ymmDirectApi('/api/lyrics?id=2&source=yandex')).json();
assert.equal(lyrics.lyrics.isSynced,true);assert.equal(lyrics.lyrics.synced[0].t,1);
assert.equal((await w.ymmDirectApi('/api/lyrics?id=2&source=lrclib')).status,409);
assert(!calls.some(c=>c.url.includes('lrclib')||c.url.includes('lrcmux')));
assert.equal((await w.fetch('/api/not-implemented')).status,501);
assert.equal(serverCalls,0);
const custom='/api/lyrics/custom?id=2';
await w.ymmDirectApi(custom,{method:'PUT',body:JSON.stringify({text:'saved'})});
for(const payload of ['{}','null','{'])assert.equal((await w.ymmDirectApi(custom,{method:'PUT',body:payload})).status,400);
assert.equal((await(await w.ymmDirectApi(custom)).json()).text,'saved');
assert.equal((await w.ymmDirectApi('/api/like/6',{method:'POST',body:'{}'})).status,502);
const originalRequest=w.ymmDirect.request;
w.ymmDirect.request=async(url,o)=>url.includes('/feedback')?{ok:false,status:401,body:'{}'}:originalRequest(url,o);
const feedback=await w.ymmDirectApi('/api/wave/feedback?station=user:onyourwave&type=trackFinished&track=1&seconds=20',{method:'POST'});
assert.equal(feedback.status,502,'feedback 401 must not log out a valid account');
w.ymmDirect.request=async()=>({ok:false,status:401,body:'{}'});
const revoked=await w.ymmDirectApi('/api/wave/feedback?station=user:onyourwave&type=trackFinished&track=1',{method:'POST'});
assert.equal(revoked.status,401);assert.equal((await revoked.json()).authRequired,true,'confirmed account rejection requires login');
console.log('PASS: direct API regressions (mock upstream; no live account required)');
})().catch(error=>{console.error(error);process.exit(1)});

