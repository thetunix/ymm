'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const calls=[];
let blocked=false;
const origin='http://127.0.0.1:18739';
const fetch=async(url,options)=>{
  calls.push({url,options});
  if(url.includes('list_v2.json'))return new Response(JSON.stringify({sources:[]}));
  if(url.includes('list.json'))return new Response(JSON.stringify({tracks:{'123':'https://raw.githubusercontent.com/Hazzz895/FckCensorData/main/tracks/123','456':'https://raw.githubusercontent.com/Hazzz895/FckCensorData/main/tracks/456'}}}));
  if(url.startsWith(origin+'/media/'))return new Response(new Uint8Array([0,1]),{status:blocked?502:206});
  throw Error('Unexpected request '+url);
};
const w={fetch,ymmDirect:{
  streamInfo:async id=>({ok:true,url:'https://audio.yandex.net/get-mp3/'+id}),
  mediaURL:async url=>({ok:true,url:origin+'/media/'+(url.includes('githubusercontent')?'alt-':'normal-')+url.split('/').pop()})
}};
vm.runInNewContext(fs.readFileSync('public/js/ios-direct-api.js','utf8'),{window:w,URL,URLSearchParams,fetch,TextDecoder,Uint8Array,AbortSignal,location:{href:origin+'/app.html',origin},localStorage:{getItem:()=>null}});
(async()=>{
  assert.equal(await w.ymmDirectStream('123',false),origin+'/media/normal-123');
  assert.equal(calls.length,0,'disabled catalog makes no external requests');
  assert.equal(await w.ymmDirectStream('123',true),origin+'/media/alt-123');
  assert(calls.some(c=>c.options?.headers?.Range==='bytes=0-1'));
  assert(calls.every(c=>!c.options?.headers?.Authorization),'no OAuth in catalog or probe requests');
  assert(w.ymmDirectAlternativeFailed('123',origin+'/media/alt-123'));
  assert.equal(await w.ymmDirectStream('123',true),origin+'/media/normal-123');
  w.ymmDirectResetAlternatives();
  assert.equal(await w.ymmDirectStream('123',true),origin+'/media/alt-123');
  blocked=true;
  assert.equal(await w.ymmDirectStream('456',true),origin+'/media/normal-456');
  assert.equal(await w.ymmDirectStream('999',true),origin+'/media/normal-999');
  console.log('PASS: shared iOS catalog opt-in, same-origin stream, failure fallback, no OAuth leakage');
})().catch(e=>{console.error(e);process.exit(1);});
