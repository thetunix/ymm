'use strict';
// Actual previously released Android Next 2 assets -> candidate assets in one isolated
// browser origin. No real account, download, playback or external request.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const old=process.env.YMM_PREVIOUS_NEXT_JS;
if(!old)throw Error('YMM_PREVIOUS_NEXT_JS must contain scripts extracted from the verified public Android Next 2 0.9.38 APK');
const modern=path.resolve(__dirname,'../public/js'),scripts=['device-backup.js','local-audio.js'];
const {launchChromium}=require('./helpers/browser.cjs');
(async()=>{const browser=await launchChromium();try{
 const ctx=await browser.newContext({serviceWorkers:'block'}),page=await ctx.newPage(),violations=[];let source=old;
 try{
  const origin='https://android-next-upgrade.ymm.test';
  await page.route('**/*',async r=>{const u=new URL(r.request().url()),n=u.pathname.slice(1);
   if(u.origin!==origin||r.request().method()!=='GET'){violations.push([r.request().method(),u.href]);return r.abort();}
   if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><body><script src="/device-backup.js"></script><script src="/local-audio.js"></script></body>'});
   if(scripts.includes(n))return r.fulfill({path:path.join(source,n),contentType:'text/javascript'});
   return r.fulfill({status:404});});
  await page.goto(origin+'/');await page.waitForFunction(()=>!!window.ymmLocalAudio);
  await page.evaluate(async()=>{const a=window.ymmLocalAudio;await a.init('same-next-fixture-account');
   await a.put('42',new File(['fixture replacement'],'synthetic.mp3'));await a.setRename('42','Fixture renamed');
   await a.setCover('42',new File(['fixture cover'],'fixture.png',{type:'image/png'}));
   await a.put('43',new File(['fixture disabled'],'disabled.mp3'));await a.setEnabled('43',false);
   await a.putUpload('u1001',new File(['fixture upload'],'owned.mp3'),{title:'Fixture upload',artist:'Fixture',durationMs:1000});
   localStorage.setItem('ymm.equalizer.v1',JSON.stringify({'browser:default':{enabled:true,limiter:false,bands:[6,0,0,0,0,0]}}));
   localStorage.setItem('ymm.setting.waveMotion','0');
  });
  source=modern;await page.reload();await page.waitForFunction(()=>!!window.ymmLocalAudio);
  const kept=await page.evaluate(async()=>{const a=window.ymmLocalAudio;await a.init('same-next-fixture-account');const t=a.decorate({id:'42',title:'Original',durationMs:1000,cover:''});
   const read=async id=>await(await fetch(await a.resolve(id))).text();const result={bytes:await read('42'),title:t.title,cover:await(await fetch(t.cover)).text(),disabled:a.contains('43')&&!a.has('43'),uploaded:await read('u1001'),eq:JSON.parse(localStorage.getItem('ymm.equalizer.v1'))['browser:default'],motion:localStorage.getItem('ymm.setting.waveMotion')};
   await a.init('another-account');result.isolated=!a.contains('42')&&!a.contains('u1001');return result;});
  assert.deepEqual(kept,{bytes:'fixture replacement',title:'Fixture renamed',cover:'fixture cover',disabled:true,uploaded:'fixture upload',eq:{enabled:true,limiter:false,bands:[6,0,0,0,0,0]},motion:'0',isolated:true});
  assert.deepEqual(violations,[]);console.log('PASS Android Next 2 0.9.38 -> candidate isolated same-origin update: IndexedDB replacements/upload/cover/rename/disabled state, settings and account isolation preserved. No media or external requests.');
 }finally{await ctx.close();}
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
