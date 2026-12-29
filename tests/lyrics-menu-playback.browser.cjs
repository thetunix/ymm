'use strict';
// Open Lyrics from an actual track-menu button, without fetching music or real lyrics.
const {launchChromium}=require('./helpers/browser.cjs'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'../public'),wav=Buffer.alloc(44+16000*15);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
(async()=>{
 const browser=await launchChromium();
 try{for(const width of [1280,390]){
  const page=await browser.newPage({viewport:{width,height:844},reducedMotion:'reduce'});
  await page.route('**/*',r=>{
   const u=new URL(r.request().url()),p=u.pathname;
   if(u.host!=='ymm.test')return r.abort();
   if(p.startsWith('/api/stream/'))return r.fulfill({body:wav,contentType:'audio/wav'});
   if(p==='/api/lyrics')return r.fulfill({json:{ok:true,lyrics:{source:'library',plain:'Test lyric '+u.searchParams.get('id')}}});
   if(p.startsWith('/api/'))return r.fulfill({json:p==='/api/me'?{ok:true,me:{uid:'qa'},stats:{}}:{ok:true,ids:[],items:[],tracks:[],albums:[],artists:[],blocks:[]}});
   const f=path.join(root,p==='/'?'app.html':p);
   return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
  });
  await page.goto('https://ymm.test/'); await page.waitForSelector('.home-quicks'); await page.waitForSelector('.startup-splash',{state:'detached'});
  await page.evaluate(()=>{
   localStorage.setItem('ymm.setting.trackMenuStyle','1');
   const tracks=['101','102','103'].map(id=>({id,title:'Fixture '+id,artist:'QA',available:true,durationMs:15000}));
   window.fixtureTracks=tracks;playQueue(tracks.slice(0,2),0);
  });
  await page.waitForFunction(()=>cur_track()?.id==='101'&&!audio.paused&&audio.currentTime>.1);
  const cases=[];
  for(const other of ['102','103']){
   await page.evaluate(id=>openSheet(window.fixtureTracks.find(t=>t.id===id)),other);
   await page.locator('#sheet [onclick="act_lyrics()"]').click();
   await page.waitForTimeout(100);
   const state=await page.evaluate(()=>({id:cur_track()?.id,ids:queue.map(t=>t.id),src:audio.currentSrc,card:!!document.querySelector('#sheet.track-card.on'),paused:audio.paused}));
   const ok=state.card&&state.id==='101'&&state.ids.join(',')==='101,102'&&state.src.includes('/api/stream/101')&&!state.paused;
   cases.push([other,ok,state]);if(ok){
     await page.waitForFunction(id=>$('trackCardLyrics')?.textContent.includes('Test lyric '+id),other);
   }
   await page.evaluate(()=>{closeSheet();closeFull();});
  }
  console.log(width+' '+JSON.stringify(cases));
  for(const [id,ok,state] of cases)assert.ok(ok,'viewing '+id+' must not alter playback '+JSON.stringify(state));
  await page.evaluate(()=>openSheet(window.fixtureTracks[0]));await page.locator('#sheet [onclick="act_lyrics()"]').click();
  assert.ok(await page.evaluate(()=>lyricsShown()&&cur_track().id==='101'&&!audio.paused));
  await page.close();
 }}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
