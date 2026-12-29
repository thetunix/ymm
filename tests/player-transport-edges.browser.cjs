'use strict';
// Exercise the real Next/Pause controls. All services are intercepted; only a silent test WAV is served.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {launchChromium}=require('./helpers/browser.cjs'),root=path.join(__dirname,'../public');
const wav=Buffer.alloc(44+16000*10);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
(async()=>{
 const browser=await launchChromium();
 try{
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const init=async()=>{
   await page.route('**/*',r=>{
    const u=new URL(r.request().url()),p=u.pathname;
    if(u.host!=='ymm.test')return r.abort();
    if(p.startsWith('/api/stream/'))return r.fulfill({body:wav,contentType:'audio/wav'});
    if(p.startsWith('/api/'))return r.fulfill({json:p==='/api/me'?{ok:true,me:{uid:'qa'},stats:{}}:{ok:true,ids:[],items:[],tracks:[],albums:[],artists:[],blocks:[]}});
    const f=path.join(root,p==='/'?'app.html':p);
    return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
   });
   await page.goto('https://ymm.test/'); await page.waitForSelector('.home-quicks'); await page.waitForSelector('.startup-splash',{state:'detached'});
   await page.evaluate(()=>{
    queue=['101','102','103'].map(id=>({id,title:'Fixture '+id,artist:'QA',available:true,durationMs:180000}));qi=-1;queueNatural=queue.slice();openQueue();
   });
  };
  await init();
  await page.locator('.qtrack').last().click();await page.waitForFunction(()=>cur_track()?.id==='103'&&!audio.paused&&audio.currentTime>.05);
  const cases=[];
  await page.locator('#brep').click();await page.evaluate(()=>rememberFailedTrack('101'));await page.locator('#bnext').click();
  cases.push(['wrap past unavailable first track',await page.evaluate(()=>cur_track().id),'102']);
  await page.waitForFunction(()=>new URL(audio.currentSrc).pathname.endsWith('/'+cur_track().id)&&!audio.paused&&audio.currentTime>.1);
  await page.evaluate(()=>{rememberFailedTrack('101');rememberFailedTrack('102');rememberFailedTrack('103');});
  await page.locator('#bnext').click();
  cases.push(['stop if every track failed',await page.evaluate(()=>!playbackWanted&&audio.paused),true]);

  // Use the production Android bridge. Only the Java Media3 endpoint and the wall clock are simulated.
  await page.reload();await page.waitForSelector('.home-quicks');await page.waitForSelector('.startup-splash',{state:'detached'});
  await page.evaluate(()=>{
   window.calls=[];window.ymmNativeAndroid={postMessage:s=>{const m=JSON.parse(s);calls.push(m);window.ymmAndroid.resolve(m.id,{ok:true});}};
  });
  await page.addScriptTag({path:path.join(__dirname,'../android/web/android-bridge.js')});
  await page.evaluate(async()=>{
   audio=window.ymmAndroid.createAudio();attachAudio(audio);
   queue=['111','222'].map(id=>({id,title:'Fixture '+id,artist:'QA',durationMs:180000}));queueNatural=queue.slice();qi=0;
   audio.src='ymm://track/111';playbackWanted=true;updateNow();await audio.play();
   const sent=calls.find(m=>m.command==='player:play').data;
   window.state=(index,position)=>window.ymmAndroid.event('player-state',{generation:sent.generation,key:sent.key,index,id:queue[index].id,ready:true,playing:true,wanted:true,duration:180,position},'');
   window.realNow=Date.now.bind(Date);window.shift=0;Date.now=()=>realNow()+shift;
   state(0,120);
  });
  const seek=page.locator('#seek'),rect=await seek.boundingBox();
  await seek.click({position:{x:Math.floor(rect.width*.1),y:Math.max(1,Math.floor(rect.height*.5))}});
  assert.equal(await page.evaluate(()=>calls.filter(m=>m.command==='player:seek').length>0),true);
  await page.evaluate(()=>{for(let n=1;n<=13;n++){shift+=1000;state(0,18+n);}});
  const prior=await page.evaluate(()=>calls.length);
  await page.locator('#bplay').click();
  const post=await page.evaluate(n=>calls.slice(n).map(m=>m.command),prior);
  cases.push(['seek backwards then Pause, no Play/reload',post.includes('player:pause')&&!post.includes('player:play')&&!post.includes('player:resume'),true]);

  // A native track change while playing may arrive as timeupdate alone (no seek or playing event).
  await page.evaluate(()=>{state(0,120);for(let n=1;n<=13;n++){shift+=1000;state(1,n);}});
  const beforeNative=await page.evaluate(()=>calls.length);await page.locator('#bplay').click();
  const native=await page.evaluate(n=>calls.slice(n).map(m=>m.command),beforeNative);
  cases.push(['after native next track, Pause stays Pause',native.includes('player:pause')&&!native.includes('player:play')&&!native.includes('player:resume'),true]);
  console.log(cases.map(([what,got,want])=>(got===want?'PASS':'FAIL')+': '+what+' (got '+got+')').join('\n'));
  for(const [what,got,want] of cases)assert.equal(got,want,what);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
