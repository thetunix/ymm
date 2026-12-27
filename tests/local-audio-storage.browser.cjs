'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright');
const browserName=process.env.YMM_BROWSER||'chromium';
const server=http.createServer((req,res)=>{const file={'/local.js':'local-audio.js','/backup.js':'device-backup.js'}[req.url];res.setHeader('content-type',file?'text/javascript; charset=utf-8':'text/html; charset=utf-8');res.end(file?fs.readFileSync(path.join(__dirname,'../public/js',file)):'<!doctype html><script src="/backup.js"></script><script src="/local.js"></script>');});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{
 browser=await pw[browserName].launch({headless:true,...(browserName==='chromium'&&process.env.YMM_CHROMIUM?{executablePath:process.env.YMM_CHROMIUM}:{})});const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
 const first=await page.evaluate(async forceFallback=>{
  const local=window.ymmLocalAudio;await local.init('a');
  const nativePut=IDBObjectStore.prototype.put;
  // Chromium exercises actual synchronous clone rejection + fallback; WebKit
  // uses the deterministic compatible byte path without intercepting IDB.
  if(forceFallback)IDBObjectStore.prototype.put=function(value,key){if(value?.blob)throw new DOMException('fixture clone failure','DataCloneError');return nativePut.call(this,value,key);};
  try{
   await local.setRename('123','Fixture edited');await local.setCover('123',new File(['fixture cover'],'cover.png',{type:'image/png'}));
   await local.put('123',new File(['fixture replacement'],'sound.wav',{type:'audio/wav'}));
   await local.putUpload('u42',new File(['fixture upload'],'upload.mp3',{type:'audio/mpeg'}),{title:'Fixture upload',durationMs:1000});
  }finally{IDBObjectStore.prototype.put=nativePut;}
  const read=async id=>{const response=await fetch(await local.resolve(id));return [await response.text(),response.headers.get('content-type')];};
  const decorated=local.decorate({id:'123',durationMs:1000});const cover=await(await fetch(decorated.cover)).text();
  return {title:decorated.title,cover,replacement:await read('123'),upload:await read('u42'),uploaded:local.hasUpload('u42')};
 },browserName==='chromium');
 assert.deepEqual(first,{title:'Fixture edited',cover:'fixture cover',replacement:['fixture replacement','audio/wav'],upload:['fixture upload','audio/mpeg'],uploaded:true});
 await page.reload();
 const after=await page.evaluate(async()=>{
  const local=window.ymmLocalAudio;await local.init('a');const decorated=local.decorate({id:'123',durationMs:1});
  const actualBytes=await (await fetch(await local.resolve('123'))).text(),cover=await(await fetch(decorated.cover)).text();
  const open=()=>new Promise((resolve,reject)=>{const open=indexedDB.open('ymm-device-audio',2);open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error);});
  const db=await open(),trackRecord=await new Promise((resolve,reject)=>{const req=db.transaction('tracks').objectStore('tracks').get('a:123');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});db.close();
  // Native Android save receives a reconstructed Blob independent of format.
  window.ymmAndroid={saveLocalFile:async (blob,name)=>({name,text:await blob.text(),mime:blob.type})};const downloaded=await local.download('123');delete window.ymmAndroid;
  // Existing backup format remains unchanged and round-trips both stored files.
  const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){};
  const exported=await local.exportBackup();HTMLAnchorElement.prototype.click=click;
  await local.init('b');const isolated=!local.contains('123')&&!local.hasUpload('u42');
  const imported=await local.importBackup(exported);const importedCover=await(await fetch(local.decorate({id:'123',durationMs:1}).cover)).text();const importedAudio=await(await fetch(await local.resolve('123'))).text();
  // A file write in flight during account change must reject without making the
  // replacement visible in the new account (or stale same-UID generation).
  const nativePut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(value,key){if(value?.blob)throw new DOMException('fixture clone failure','DataCloneError');return nativePut.call(this,value,key);};
  const late=new File(['stale write'],'stale.wav',{type:'audio/wav'}),raw=await late.arrayBuffer();let resume,started;
  const wait=new Promise(resolve=>started=resolve);late.arrayBuffer=()=>new Promise(resolve=>{resume=()=>resolve(raw);started();});
  const pending=local.put('999',late).then(()=>false,e=>/Аккаунт изменился/.test(e.message));await wait;await local.init('c');resume();const rejected=await pending;IDBObjectStore.prototype.put=nativePut;
  const isolatedLate=!local.contains('999');await local.init('b');const absentPrevious=!local.contains('999');
  // Genuine quota rejection must not appear successful or overwrite prior cover.
  IDBObjectStore.prototype.put=function(value,key){if(value?.bytes||value?.blob)throw new DOMException('fixture quota','QuotaExceededError');return nativePut.call(this,value,key);};
  let quota=false;try{await local.setCover('123',new File(['wrong'],'bad.png',{type:'image/png'}));}catch(e){quota=e.name==='QuotaExceededError';}finally{IDBObjectStore.prototype.put=nativePut;}
  const oldCover=await(await fetch(local.decorate({id:'123',durationMs:1}).cover)).text();
  return {title:decorated.title,actualBytes,cover,byteRecord:trackRecord.bytes instanceof ArrayBuffer&&!trackRecord.blob,downloaded,isolated,imported:imported.counts,importedCover,importedAudio,rejected,isolatedLate,absentPrevious,quota,oldCover};
 });
 assert.deepEqual(after,{title:'Fixture edited',actualBytes:'fixture replacement',cover:'fixture cover',byteRecord:true,downloaded:{name:'sound.wav',text:'fixture replacement',mime:'audio/wav'},isolated:true,imported:{tracks:2,covers:1,renames:1,uploads:1},importedCover:'fixture cover',importedAudio:'fixture replacement',rejected:true,isolatedLate:true,absentPrevious:true,quota:true,oldCover:'fixture cover'});
 console.log(`${browserName}: real IDB byte compatibility, cover/audio/upload persistence, ZIP roundtrip, native download, quota and account isolation PASS`);
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(err=>{console.error(err);process.exitCode=1;});
