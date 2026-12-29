'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const old=process.env.YMM_LEGACY_JS;
if(!old)throw Error('YMM_LEGACY_JS must contain scripts extracted from a verified public legacy or Next APK');
const scripts=['device-backup.js','local-audio.js'],modern=path.resolve(__dirname,'../public/js');
const {launchChromium}=require('./helpers/browser.cjs');
async function profile(browser,source,origin){
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage(),violations=[];
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),name=u.pathname.slice(1);
  if(u.origin!==origin||r.request().method()!=='GET'){violations.push([r.request().method(),u.href]);return r.abort();}
  if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><body><script src="/device-backup.js"></script><script src="/local-audio.js"></script></body>'});
  if(scripts.includes(name))return r.fulfill({path:path.join(source,name),contentType:'text/javascript'});
  return r.fulfill({status:404});
 });
 await page.goto(origin+'/');await page.waitForFunction(()=>!!window.ymmLocalAudio&&!!window.ymmDeviceBackup);
 return {context,page,violations};
}
(async()=>{
 const browser=await launchChromium();
 try {
  const prior=await profile(browser,old,'https://legacy.ymm.test'),next=await profile(browser,modern,'https://next.ymm.test');
  try {
   // Use real export/import in two isolated browser profiles. These bytes are
   // synthetic sentinels, never played or fetched as music.
   const bytes=await prior.page.evaluate(async()=>{
    const a=window.ymmLocalAudio;await a.init('same-fixture-account');
    await a.put('42',new File(['fixture replacement bytes'],'fixture.mp3'));
    await a.put('43',new File(['fixture disabled bytes'],'disabled.mp3'));
    await a.setEnabled('43',false);await a.setRename('42','Fixture renamed');
    await a.setCover('42',new File(['fixture-cover'],'fixture.png',{type:'image/png'}));
    await a.putUpload('u1001',new File(['fixture owned recording bytes'],'owned.mp3'),{title:'Fixture upload',artist:'Fixture',durationMs:1000});
    const oldClick=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){};
    try{return Array.from(new Uint8Array(await(await a.exportBackup()).arrayBuffer()));}finally{HTMLAnchorElement.prototype.click=oldClick;}
   });
   assert(bytes.length>100);
   const imported=await next.page.evaluate(async bytes=>{
    const a=window.ymmLocalAudio;await a.init('same-fixture-account');
    if(a.has('42')||a.contains('u1001'))throw Error('Fresh independent profile already contained old data');
    const r=await a.importBackup(new Blob([new Uint8Array(bytes)],{type:'application/zip'}));
    const t=a.decorate({id:'42',title:'Original',durationMs:1000,cover:''});
    const read=async id=>await(await fetch(await a.resolve(id))).text();
    const result={counts:r.counts,title:t.title,cover:await(await fetch(t.cover)).text(),bytes:await read('42'),uploaded:await read('u1001'),disabled:a.contains('43')&&!a.has('43')};
    await a.init('another-fixture-account');result.isolated=!a.contains('42')&&!a.contains('u1001');
    return result;
   },bytes);
   assert.deepEqual(imported,{counts:{tracks:3,covers:1,renames:1,uploads:1},title:'Fixture renamed',cover:'fixture-cover',bytes:'fixture replacement bytes',uploaded:'fixture owned recording bytes',disabled:true,isolated:true});
   const kept=await prior.page.evaluate(async()=>{let a=window.ymmLocalAudio;return a.has('42')&&!a.has('43')&&a.has('u1001')&&(await(await fetch(await a.resolve('42'))).text())==='fixture replacement bytes';});
   assert(kept,'original remains intact');
   assert.deepEqual(prior.violations,[]);assert.deepEqual(next.violations,[]);
   console.log('Verified old-package export → independent Android Next 2 import: bytes, metadata, owned upload, disabled replacement, cover, account separation, original retained. No media or external requests.');
  }finally{await prior.context.close();await next.context.close();}
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
