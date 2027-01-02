'use strict';
// Exercise the real mobile player with controlled artwork responses and no
// external media. The separate artist-navigation test covers trusted CDP touch.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const engine=process.env.YMM_TEST_ENGINE||'chromium',pw=require(process.env.YMM_PLAYWRIGHT||'playwright');
const root=path.join(__dirname,'../public'),art='/img/fixture-warm.svg',cold='/img/fixture-cold.svg',other='/img/fixture-other.svg';
const artist={id:'51',name:'A deliberately long artist credit for a narrow mobile player',cover:'/img/fixture-portrait.svg'};
const tracks=[art,art,cold,other,art].map((cover,i)=>({id:String(101+i),title:'Fixture '+i+(i===1?' '+('long title with scrolling text '.repeat(5)):''),artist:artist.name,artistId:'51',artistList:[artist],cover,durationMs:60000,available:true}));
const svg=color=>`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="${color}"/><circle cx="128" cy="128" r="78" fill="#fff"/></svg>`;
const wav=Buffer.alloc(44+16000*60);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
(async()=>{
 const executablePath=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;
 const browser=await pw[engine].launch({headless:true,...(executablePath?{executablePath}:{})});let releaseCold;
 try{
  const page=await browser.newPage({viewport:{width:393,height:852},hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',reducedMotion:'no-preference',serviceWorkers:'block'});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  const gate=new Promise(resolve=>releaseCold=resolve);let coldRequested=false;
  await page.route('**/*',async r=>{const u=new URL(r.request().url()),p=u.pathname;
   if(u.hostname!=='ymm.test')return r.abort();
   if(p===cold){coldRequested=true;await gate;return r.fulfill({body:svg('#f0dedd'),contentType:'image/svg+xml'});}
   if([art,other,artist.cover].includes(p))return r.fulfill({body:svg(p===other?'#c23947':'#5572bf'),contentType:'image/svg+xml'});
   if(p.startsWith('/api/stream/'))return r.fulfill({body:wav,contentType:'audio/wav'});
   if(p==='/api/artist')return r.fulfill({json:{ok:true,info:{artist,popularTracks:tracks,albums:[],similar:[]}}});
   if(p.startsWith('/api/'))return r.fulfill({json:p==='/api/me'?{ok:true,me:{uid:'qa'},stats:{}}:{ok:true,ids:[],items:[],tracks:[],albums:[],artists:[],blocks:[]}});
   const f=path.join(root,p==='/'?'app.html':p);return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
  });
  await page.goto('https://ymm.test/');await page.waitForSelector('.home-quicks');await page.waitForSelector('.startup-splash',{state:'detached'});
  await page.evaluate(items=>{queue=items;queueNatural=queue.slice();qi=0;updateNow();openFull(false);window.swipeAnimations=[];document.querySelector('#fcov').addEventListener('animationstart',e=>swipeAnimations.push({name:e.animationName,track:cur_track().id,src:e.currentTarget.currentSrc}));},tracks);
  const loaded=src=>page.waitForFunction(src=>{const img=document.querySelector('#fcov');return img.complete&&img.naturalWidth&&img.currentSrc.endsWith(src);},src);
  await loaded(art);await page.waitForFunction(()=>document.querySelector('#full').classList.contains('on')&&!document.querySelector('#full').classList.contains('mobile-returning'));
  await page.evaluate(()=>{window.sendCoverTouch=(kind,x,y)=>{const target=document.querySelector('#fcov'),finger={identifier:17,target,clientX:x,clientY:y,pageX:x,pageY:y,screenX:x,screenY:y},end=kind==='touchend'||kind==='touchcancel',event=new Event(kind,{bubbles:true,cancelable:true});Object.defineProperties(event,{touches:{value:end?[]:[finger]},targetTouches:{value:end?[]:[finger]},changedTouches:{value:[finger]}});target.dispatchEvent(event);};window.coverGesture=(dx,kind='touchend')=>{const r=document.querySelector('#fcover').getBoundingClientRect(),x=r.left+r.width*.6,y=r.top+r.height*.3;sendCoverTouch('touchstart',x,y);for(let n=1;n<=10;n++)sendCoverTouch('touchmove',x+dx*n/10,y);sendCoverTouch(kind,x+dx,y);return cur_track().id;};});
  assert.equal(await page.evaluate(()=>coverGesture(-110)),'102','transport must commit in the touch event');
  await page.waitForFunction(()=>document.querySelector('#ft').classList.contains('name-overflow'));
  // Cached image was already decoded. Entrance must be short, directed and
  // never create a second delayed transition on a subsequent ordinary Next.
  await page.waitForFunction(()=>swipeAnimations.some(x=>x.track==='102'&&x.name==='coverSwipeEnterRight'),{},{timeout:2000});
  assert.equal(await page.evaluate(()=>coverGesture(110)),'101');
  await page.waitForFunction(()=>swipeAnimations.some(x=>x.track==='101'&&x.name==='coverSwipeEnterLeft'),{},{timeout:2000});
  const rapid=await page.evaluate(()=>{const ids=[coverGesture(-110),coverGesture(-110)];const cover=document.querySelector('#fcover'),img=document.querySelector('#fcov');const coldState={placeholder:cover.classList.contains('cover-swipe-loading'),hidden:getComputedStyle(img).opacity==='0',noArrival:!img.classList.contains('cover-swipe-enter-right')};ids.push(coverGesture(-110));ids.push(coverGesture(110));return{ids,coldState,final:cur_track().id};});
  assert.deepEqual(rapid.ids,['102','103','104','103']);assert.deepEqual(rapid.coldState,{placeholder:true,hidden:true,noArrival:true});assert.equal(rapid.final,'103');
  // Allow the pending response only after the decorative 250 ms budget.
  assert(coldRequested);await page.waitForTimeout(300);releaseCold();await loaded(cold);
  await page.waitForFunction(()=>!document.querySelector('#fcover').classList.contains('cover-swipe-loading'));
  assert.equal(await page.evaluate(()=>swipeAnimations.filter(x=>x.track==='103').length),0,'cold artwork must not replay a late transition');
  // Very short or cancelled swipe returns without transport; the touchmove
  // burst paints once on the next animation frame, not once per event.
  const cancel=await page.evaluate(async()=>{const r=document.querySelector('#fcover').getBoundingClientRect(),x=r.left+r.width*.6,y=r.top+r.height*.3;sendCoverTouch('touchstart',x,y);for(let n=1;n<=20;n++)sendCoverTouch('touchmove',x-n,y);const queued=!document.querySelector('#fcov').classList.contains('cover-swipe-drag');await new Promise(r=>requestAnimationFrame(r));await new Promise(r=>requestAnimationFrame(r));const painted=document.querySelector('#fcov').classList.contains('cover-swipe-drag');sendCoverTouch('touchcancel',x-20,y);return{queued,painted,id:cur_track().id};});
  assert.deepEqual(cancel,{queued:true,painted:true,id:'103'});await page.waitForFunction(()=>!document.querySelector('#fcov').classList.contains('cover-swipe-return')&&!document.querySelector('#fcov').classList.contains('cover-swipe-drag'));
  await page.emulateMedia({reducedMotion:'reduce'});const reduced=await page.evaluate(()=>{const count=swipeAnimations.length,id=coverGesture(-110);return{id,count};});assert.equal(reduced.id,'104');await loaded(other);await page.waitForTimeout(180);assert.equal(await page.evaluate(()=>swipeAnimations.length),reduced.count);
  assert.deepEqual(errors,[]);console.log(`PASS ${engine}: cached next/previous animation; 4 rapid swipes, blocked artwork placeholder and late-response safety; coalesced paint; cancellation; reduced motion`);
 }finally{releaseCold?.();await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
