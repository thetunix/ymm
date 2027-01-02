'use strict';
// Real DOM and player controls on desktop/touch. All requests intercepted; only synthetic silent WAV and fixture metadata/artwork.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {launchChromium}=require('./helpers/browser.cjs');
const root=path.join(__dirname,'../public'),portrait='/fixture-portrait.svg';
const artist={id:'51',name:'Fixture Artist',cover:portrait,photos:[portrait],listeners:1200};
const longName='Collaborator with an exceptionally long artist display name '.repeat(5).trim();
const artistTwo={id:'52',name:longName,cover:portrait,photos:[portrait]};
const tracks=['101','102','103'].map(id=>({id,title:'Fixture '+id,artist:artist.name,artistId:artist.id,artistList:[artist],artistCover:portrait,cover:portrait,durationMs:60000,available:true}));
const wav=Buffer.alloc(44+16000*60);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
async function profileTest(browser,width,touch){
  const page=await browser.newPage({viewport:{width,height:width<900?844:900},hasTouch:touch,isMobile:touch&&width<900,reducedMotion:'reduce',serviceWorkers:'block'});
  let response='description',errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',async r=>{
    const u=new URL(r.request().url()),p=u.pathname;
    if(u.hostname!=='ymm.test')return r.abort();
    if(p===portrait)return r.fulfill({path:path.join(__dirname,'fixtures/artist-portrait.svg')});
    if(p.startsWith('/api/stream/'))return r.fulfill({body:wav,contentType:'audio/wav'});
    if(p==='/api/artist'){
      if(response==='error')return r.fulfill({status:503,json:{ok:false}});
      if(response==='slow')await new Promise(ok=>setTimeout(ok,400));
      return r.fulfill({json:{ok:true,info:{artist:u.searchParams.get('id')==='52'?artistTwo:artist,description:response==='empty'?'':'Fixture biography <script>not executable</script>.',popularTracks:tracks,albums:[],similar:[]}}});
    }
    if(p.startsWith('/api/'))return r.fulfill({json:p==='/api/me'?{ok:true,me:{uid:'qa'},stats:{}}:{ok:true,ids:[],items:[],tracks:[],albums:[],artists:[],blocks:[]}});
    const f=path.join(root,p==='/'?'app.html':p);return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
  });
  const gesture=async(dx,dy,cancel=false)=>{
    const rect=await page.locator('#fcover').boundingBox(),x=rect.x+rect.width*.67,y=rect.y+rect.height*.25;
    if(touch){
      const cdp=await page.context().newCDPSession(page);
      const emit=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x,y,id:1}]});
      await emit('touchStart',x,y);
      for(let i=1;i<=5;i++)await emit('touchMove',x+dx*i/5,y+dy*i/5);
      await emit(cancel?'touchCancel':'touchEnd');await cdp.detach();
    }else{
      await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:5});await page.mouse.up();
    }
  };
  try{
    await page.goto('https://ymm.test/');await page.waitForSelector('.home-quicks');await page.waitForSelector('.startup-splash',{state:'detached'});
    await page.evaluate(id=>openArtist(id),artist.id);await page.waitForSelector(width<900?'.artist-mobile-page':'#artistDesktopCard');
    const more=page.locator(width<900?'.artist-mobile-head button:last-child':'.artctl button:last-child');
    const openAbout=async()=>{await page.evaluate(()=>clearApiReadCache());await more.click();await page.getByRole('button',{name:'Об исполнителе',exact:true}).click();await page.locator('.artist-about-details').waitFor();};
    await openAbout();await page.waitForFunction(()=>document.querySelector('.artist-about-details')?.textContent.includes('Fixture biography'));
    assert.equal(await page.locator('.artist-about-details script').count(),0);assert.match(await page.locator('.artist-about-profile p').innerText(),/слушател/);
    await page.getByRole('button',{name:'Закрыть',exact:true}).click();
    response='empty';await openAbout();await page.waitForFunction(()=>document.querySelector('.artist-about-details')?.textContent.includes('пока недоступно'));
    await page.getByRole('button',{name:'Закрыть',exact:true}).click();
    response='error';await openAbout();await page.getByRole('button',{name:'Повторить',exact:true}).waitFor();response='description';await page.getByRole('button',{name:'Повторить',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.artist-about-details')?.textContent.includes('Fixture biography'));
    await page.getByRole('button',{name:'Открыть страницу артиста',exact:true}).click();assert.match(page.url(),/#artist\/51$/);
    response='slow';await more.waitFor();await openAbout();await page.getByRole('button',{name:'Закрыть',exact:true}).click();await more.click();await page.waitForTimeout(500);assert.equal(await page.locator('.artist-about-details:visible').count(),0);await page.evaluate(()=>closeSheet());response='description';
    await page.evaluate(items=>{queue=items;queueNatural=queue.slice();qi=0;updateNow();openFull(false);},tracks);
    await page.locator('#favatarLink').waitFor();assert.equal(await page.locator('#favatarLink').isEnabled(),true);
    await page.evaluate(()=>{window.playEpochBefore=audioPlayEpoch;window.queueBefore=queue;});
    await page.locator('#favatarLink').click();await page.waitForSelector('#full',{state:'hidden'});assert.match(page.url(),/#artist\/51$/);
    assert(await page.evaluate(()=>audioPlayEpoch===playEpochBefore&&queue===queueBefore&&cur_track().id==='101'));
    await page.evaluate(()=>openFull(false));await page.locator('#full.on').waitFor();
    await page.evaluate(()=>window.beforeMode=getSetting('mobileFsMode'));
    await gesture(-100,0);await page.waitForFunction(()=>cur_track()?.id==='102');
    assert(await page.evaluate(()=>getSetting('mobileFsMode')===beforeMode), 'swipe must not toggle background');
    await page.waitForFunction(()=>!audio.paused&&audio.readyState>=2);await page.evaluate(()=>audio.currentTime=5);
    await gesture(100,0);await page.waitForFunction(()=>cur_track()?.id==='101'); // actual previous, even after 3s
    await gesture(100,0);assert.equal(await page.evaluate(()=>cur_track().id),'101');
    await gesture(-20,0);assert.equal(await page.evaluate(()=>cur_track().id),'101');
    if(touch){await gesture(-100,0,true);assert.equal(await page.evaluate(()=>cur_track().id),'101');}
    // Tap remains the background-mode control and is not swallowed after a drag.
    const box=await page.locator('#fcover').boundingBox();await page.locator('#fcover').click({position:{x:box.width*.67,y:box.height*.25}});
    assert(await page.evaluate(()=>getSetting('mobileFsMode')!==beforeMode));
    if(touch&&width<900){await gesture(0,160);await page.waitForSelector('#full',{state:'hidden'});assert.equal(await page.evaluate(()=>cur_track().id),'101');}
    // Two credited IDs with one unresolved row. Both entry points show every
    // credit, Escape dismisses the chooser first, and B opens its own card.
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(({artist,artistTwo,longName})=>{
      queue[qi]={...queue[qi],title:longName,artistList:[artist,artistTwo,{id:'undefined',name:'Unresolved credit'}]};updateNow();openFull(false);
    },{artist,artistTwo,longName});
    await page.waitForFunction(()=>document.querySelector('#ft').classList.contains('name-overflow')&&document.querySelector('#fa').classList.contains('name-overflow'));
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#fa .player-name-strip')).animationName==='mqroll');
    const activate=async selector=>touch?page.locator(selector).tap():page.locator(selector).click();
    await activate('#fa');await page.locator('.artist-credits-list').waitFor();
    assert.equal(await page.locator('.artist-credit-row').count(),3);assert.equal(await page.locator('.artist-credit-row').last().isDisabled(),true);
    await page.waitForFunction(()=>document.querySelectorAll('.artist-credit-row')[1].querySelector('.artist-credit-name').classList.contains('name-overflow'));
    assert.equal(await page.locator('.artist-credit-row').nth(1).getAttribute('aria-label'),longName);
    await page.emulateMedia({reducedMotion:'reduce'});await page.waitForFunction(()=>getComputedStyle(document.querySelector('#fa .player-name-strip')).animationName==='none');
    await page.keyboard.press('Escape');await page.locator('.artist-credits-list').waitFor({state:'hidden'});assert(await page.locator('#full.on').isVisible());
    await activate('#favatarLink');await page.locator('.artist-credits-list').waitFor();await page.evaluate(()=>window.beforeArtistEpoch=audioPlayEpoch);
    await activate('.artist-credit-row:nth-child(2)');await page.waitForSelector('#full',{state:'hidden'});assert.match(page.url(),/#artist\/52$/);
    assert(await page.evaluate(()=>audioPlayEpoch===beforeArtistEpoch&&cur_track().id==='101'));
    assert.deepEqual(errors,[]);
    console.log(`PASS ${width}px ${touch?'touch':'mouse'}: real menu, info/error/retry/stale response, avatar route without transport change, horizontal next/previous, tap, ${touch&&width<900?'vertical close, ':''}drag cancellation/threshold, all artists picker and overflow/reduced-motion`);
  }finally{await page.close();}
}
(async()=>{const browser=await launchChromium();try{await profileTest(browser,1440,false);await profileTest(browser,390,true);await profileTest(browser,1100,true);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
