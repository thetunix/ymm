'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const calls=[];let serverCalls=0;
const w={fetch:async()=>{serverCalls++;throw Error('unexpected server API request');},ymmDirect:{
getToken:async()=>({token:'fixture-token'}),
streamInfo:async id=>({ok:true,url:'https://audio.example/'+id}),
request:async(url,o)=>{calls.push({url,...o});let result={};
if(url.includes('/account/status'))result={account:{uid:42,login:'fixture'},plus:{hasPlus:true}};
else if(new URL(url).pathname.endsWith('/likes/tracks'))result={library:{tracks:Array.from({length:320},(_,i)=>({id:i+1}))}};
else if(url.endsWith('/tracks'))result=new URLSearchParams(o.body).get('track-ids').split(',').map(id=>({id,title:'Track',coverUri:'avatars.yandex.net/%%',artists:[]}));
else if(url.endsWith('/playlists/9'))result={revision:7};
else if(url.includes('/rotor/station/'))result={sequence:[{track:{id:2,title:'Wave'}}]};
return {ok:true,status:200,body:JSON.stringify({result})};}
}};
vm.runInNewContext(fs.readFileSync('public/js/ios-direct-api.js','utf8'),{
window:w,URL,URLSearchParams,location:{href:'https://shell.example/app.html',origin:'https://shell.example'},localStorage:{getItem:()=>null},fetch:w.fetch});
(async()=>{
assert.equal((await(await w.fetch('/api/me')).json()).me.uid,'42');
assert.equal((await(await w.ymmDirectApi('/api/library')).json()).items.length,320);
const page=await(await w.ymmDirectApi('/api/library?offset=300&limit=20')).json();
assert.equal(page.items.length,20);assert.equal(page.hasMore,false);
await w.ymmDirectApi('/api/playlist/name',{method:'POST',body:JSON.stringify({kind:'9',title:'New'})});
assert(calls.at(-1).url.endsWith('/users/42/playlists/9/name'));
assert.equal(new URLSearchParams(calls.at(-1).body).get('value'),'New');
await w.ymmDirectApi('/api/playlist/add?kind=9&track=1&album=2',{method:'POST'});
assert(calls.at(-1).url.endsWith('/change-relative'));
assert.equal(new URLSearchParams(calls.at(-1).body).get('revision'),'7');
assert.equal(await w.ymmDirectStream('2'),'https://audio.example/2');
assert.equal((await(await w.ymmDirectApi('/api/wave')).json()).items[0].id,'2');
assert(calls.at(-1).url.includes('/rotor/station/'));
assert.equal((await w.fetch('/api/not-implemented')).status,501);
assert.equal(serverCalls,0);
console.log('PASS: direct API regressions (mock upstream; no live account required)');
})().catch(error=>{console.error(error);process.exit(1)});
