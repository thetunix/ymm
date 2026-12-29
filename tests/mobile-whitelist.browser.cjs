'use strict';
// Run the actual track queue click and settings change, offline from every real
// service. Only an in-memory silent WAV and fixture JSON are returned.
const {launchChromium}=require('./helpers/browser.cjs'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../public'),wav=Buffer.alloc(44+8000*2*10);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
(async()=>{const browser=await launchChromium();try{
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const media=[];
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname;
  if(u.hostname!=='ymm.test')return r.abort();
  if(p.startsWith('/silence/')){media.push(p);return r.fulfill({body:wav,contentType:'audio/wav'});}
  if(p.startsWith('/api/'))return r.fulfill({json:p==='/api/me'?{ok:true,me:{uid:'fixture',name:'Fixture',admin:true},stats:{}}:{ok:true,items:[],ids:[],tracks:[],albums:[],artists:[],blocks:[]}});
  const file=path.join(root,p==='/'?'app.html':p);
  return r.fulfill(fs.existsSync(file)&&fs.statSync(file).isFile()?{path:file}:{status:404});
 });
 await page.goto('https://ymm.test/');await page.waitForSelector('.home-quicks');
 await page.evaluate(()=>{
  window.ymmIOS={};window.ymmDirect={alternativeStream:async()=>({ok:true,url:'https://ymm.test/silence/alternative.wav'})};
  window.ymmDirectStream=async id=>'https://ymm.test/silence/'+id+'.wav';
  window.__lookups=[];window.ymmSharedLibrary={...window.ymmSharedLibrary,audio:async id=>{window.__lookups.push(id);return 'fixture:bonus';}};
  localStorage.setItem('ymm.setting.uncensoredTracks','1');
  queue=['101','102'].map(id=>({id,title:'Fixture '+id,artist:'QA',available:true,durationMs:10000}));qi=-1;queueNatural=queue.slice();openQueue();
 });
 await page.locator('.qtrack').nth(0).click();
 const moving=(url)=>page.waitForFunction(url=>audio.currentSrc.endsWith(url)&&audio.currentTime>.05&&!audio.paused,url);
 await moving('/alternative.wav');await page.evaluate(()=>{window.__lookups=[];setUncensoredTracks(false);});
 await moving('/101.wav');await page.evaluate(()=>openQueue());await page.locator('.qtrack').nth(1).click();await moving('/102.wav');
 assert.deepEqual(await page.evaluate(()=>window.__lookups),[]);for(const n of ['alternative','101','102'])assert(media.includes('/silence/'+n+'.wav'));
 console.log('PASS actual queue tap → replacement → global off during playback → same original moving → tap next → next original moving; no library lookup after off');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
