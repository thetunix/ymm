'use strict';
// Run the real mobile entry point. The only fixtures are offline API responses,
// artwork and a silent audio file; no account, network or actual phone is required.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright');
const root=path.join(__dirname,'../public'), captures=process.env.YMM_HOME_CAPTURES;
const mediaKind=process.env.YMM_TEST_ENGINE||'chromium';
const artDir=process.env.YMM_HOME_QA_ART||'';
const pictures={
  'a':'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><defs><linearGradient id="g" x2="1" y2=".6"><stop stop-color="#073b38"/><stop offset="1" stop-color="#24ded1"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><circle cx="206" cy="99" r="77" fill="#d4ead4"/><path d="M-15 245 116 93l78 99 68-45 82 74V320H-15z" fill="#143a45"/><path d="M0 267q95-65 182-12t132-19v64H0z" fill="#238f88"/></svg>',
  'b':'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#303345"/><path d="m0 235 99-158 122 90 79-47v180H0z" fill="#474762"/><circle cx="99" cy="83" r="52" fill="#70688a"/></svg>',
  'face':'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="430"><path d="M19 428C26 306 90 282 158 254l11-48h77l10 53c72 22 119 61 131 169" fill="#496d73"/><path d="m148 262 52 73 60-73-27-48h-59z" fill="#b9c9b9"/><path d="M137 143c0-77 122-92 133-8 9 44-27 112-66 115-47 4-64-58-67-107z" fill="#c7d8c6"/><path d="M120 159c-18-78 20-124 78-124 81-18 105 53 73 121-8-43-26-63-47-70-19 25-43 43-91 51z" fill="#15242c"/><path d="m163 159 24-3m31-2 23 3m-52 57q15 9 30-2" stroke="#586663" stroke-width="4" fill="none"/></svg>'
};
const names={solo:'КВАРЦ',collab:'Север, Тихий Океан'};
const make=(id,name,artistId,letter,portrait=false)=>({id:String(id),title:portrait?'Берег':'Орбита',artist:name,
  artists:name.split(', '),artistId:String(artistId),artistList:name.split(', ').map((n,i)=>({id:String(artistId+i),name:n,cover:'/img/test-stage-b'})),
  cover:'/img/test-stage-'+letter,artistCover:'/img/test-stage-b',cutoutCover:portrait?'/img/test-stage-face':'',explicit:portrait,durationMs:170000,albumId:'9'});
const stations=[{id:'mood:night',type:'mood',name:'Ночной пульс',color:'#974f85'},{id:'genre:neo',type:'genre',name:'Электроника',color:'',wheelArt:[{kind:'agent',url:'/img/test-stage-a'}]},{id:'artist:91',type:'artist',name:'Север',image:'/img/test-stage-face',color:'#485978'},{id:'artist:92',type:'artist',name:'MORGENSHTERN',color:'#473749'},{id:'activity:drive',type:'activity',name:'В дороге',color:'#527d3d'}];
async function setup(browser, profile, options={}, motionPermission='granted'){
  const small=profile!=='desktop',device=small?(pw.devices[profile==='iphone'?'iPhone 15':'Pixel 7']||{}):{},ctx=await browser.newContext({...device,...options,viewport:small?{width:profile==='iphone'?393:412,height:profile==='iphone'?852:915}:{width:1400,height:900},hasTouch:small,isMobile:small,deviceScaleFactor:options.deviceScaleFactor??1,reducedMotion:'reduce'}),pg=await ctx.newPage();
  const obj={ctx,pg,likes:new Set(),waves:0,stationIds:[],offline:false,empty:false,account:12,errors:[]};
  pg.setDefaultTimeout(18000);
  // The test page emits synthetic sensor events; it must not depend on a
  // real OS prompt or grant a system permission to the runner.
  await pg.addInitScript(permission=>{window.DeviceMotionEvent=class extends Event{static requestPermission(){return Promise.resolve(permission);}};},motionPermission);
  pg.on('pageerror',e=>obj.errors.push(String(e)));
  await pg.route('**/*',async r=>{
    const u=new URL(r.request().url()),p=u.pathname;
    if(u.hostname!=='ymm.test')return r.abort();
    if(p.startsWith('/img/test-stage-')){
      const k=p.slice('/img/test-stage-'.length),f=artDir&&['a','b','face'].includes(k)?path.join(artDir,k+'.png'):'';
      if(f&&fs.existsSync(f))return r.fulfill({path:f});return r.fulfill({contentType:'image/svg+xml',body:pictures[k]||pictures.b});
    }
    if(p==='/api/img'){const raw=u.searchParams.get('url')||u.searchParams.get('src')||'';const k=raw.split('test-stage-').at(-1);return r.fulfill({contentType:'image/svg+xml',body:pictures[k]||pictures.a});}
    if(p==='/api/vibe-shader')return r.fulfill({json:{ok:true,source:''}});
    if(p==='/js/original-icons.js')return r.fulfill({contentType:'text/javascript',body:'window.YM_ORIGINAL_ICONS={};'});
    if(p==='/api/stream'||r.request().resourceType()==='media')return r.fulfill({path:path.join(root,'silence.mp3')});
    if(p.startsWith('/api/')){
      let info={ids:[],items:[],blocks:[]};if(p==='/api/me')info={me:{uid:String(obj.account),name:'Тестовый слушатель'},stats:{}};
      else if(p==='/api/stations')info={items:stations};
      else if(p==='/api/wave'){const pick=u.searchParams.get('station');obj.stationIds.push(pick);const group=obj.waves++;
        if(obj.offline)return r.fulfill({status:503,json:{ok:false}});const collab=pick==='mood:night';
        info={station:pick,batchId:'batch-'+group,items:obj.empty?[]:Array.from({length:6},(_,i)=>make((group+1)*100+i,collab||i%2?names.collab:names.solo,collab||i%2?91:44,collab||i%2?'b':'a',!collab&&i%2===0))};}
      else if(p.startsWith('/api/like/')){const id=p.split('/').at(-1);if(r.request().method()==='DELETE')obj.likes.delete(id);else obj.likes.add(id);}
      else if(p==='/api/likes')info={ids:Array.from(obj.likes)};
      else if(p==='/api/artist')info={info:{artist:{id:u.searchParams.get('id'),name:names.solo,cover:''},popularTracks:[],albums:[]}};
      return r.fulfill({json:{ok:true,...info}});
    }
    const f=path.join(root,p==='/'?'app.html':p);
    return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
  });
  return obj;
}
async function shot(pg,label){if(!captures)return;fs.mkdirSync(captures,{recursive:true});await pg.screenshot({path:path.join(captures,label+'.png')});}
async function setOpt(pg,on,motion=false){
  await pg.locator('#nav [data-v=settings]').click();await pg.locator('#settingsPage').waitFor();
  await pg.locator('[data-settings-filter=mobile]').click();const check=pg.locator('#setMobileHomeStage');await check.setChecked(on);
  if(motion&&await pg.locator('#setMobileHomeMotion').isVisible())await pg.locator('#setMobileHomeMotion').setChecked(true);
  await pg.locator('#nav [data-v=home]').click();
}
async function swipe(pg,sel,dx,dy){const element=pg.locator(sel);await element.evaluate((t,[x,y])=>{const r=t.getBoundingClientRect(),startX=r.left+r.width/2,startY=r.top+r.height/2;
  for(const [kind,cx,cy] of [['touchstart',startX,startY],['touchend',startX+x,startY+y]]){
    const touch={identifier:1,clientX:cx,clientY:cy,target:t};const ev=new Event(kind,{bubbles:true,cancelable:true});
    Object.defineProperties(ev,{touches:{value:kind==='touchstart'?[touch]:[]},changedTouches:{value:[touch]}});t.dispatchEvent(ev);}},[dx,dy]);}
async function mobile(browser,profile){
  const h=await setup(browser,profile),{ctx,pg}=h;try{
    await pg.goto('https://ymm.test/');await pg.locator('.home-quicks').waitFor();assert.equal(await pg.locator('.wave-stage').count(),0);
    await setOpt(pg,true,true);await pg.locator('.ws-title:has-text("КВАРЦ")').waitFor();await pg.locator('.wave-stage.is-portrait').waitFor();await pg.locator('.ws-station[data-id="mood:night"]').waitFor();
    assert.equal(await pg.evaluate(()=>Boolean(cur_track())),false,'no autoplay on entry');
    const badge=pg.getByRole('img',{name:'Ненормативная лексика'});assert.equal(await badge.count(),1);
    assert.equal(await badge.locator('svg path').count(),2);assert.equal(await badge.textContent(),'','no synthetic text glyph');
    assert.match(await pg.locator('.ws-portrait').getAttribute('src'),/test-stage-face/);
    assert.equal(await pg.locator('.ws-portrait').evaluate(e=>getComputedStyle(e).maskImage),'none','keep real transparent outline');
    assert.equal(await pg.locator('#bar').isVisible(),false);assert.equal(await pg.locator('#nav').isVisible(),true);assert.equal(await pg.locator('.ws-play').getAttribute('aria-label'),'Слушать');
    assert.equal(await pg.locator('.wave-stage-back').evaluate(e=>getComputedStyle(e,'::before').animationName),'none');
    await pg.evaluate(()=>document.fonts.ready);
    for(const selector of ['.ws-title>span','.ws-head>strong','.ws-track']){
      assert.match(await pg.locator(selector).evaluate(e=>getComputedStyle(e).fontFamily),/YSMusic-HeadlineBold/,'correct bundled release typeface');
    }

    const painted=pg.locator('[data-id="mood:night"]');assert.equal(await painted.getAttribute('data-palette'),'station');
    assert.match(await painted.locator('.ws-station-coat').evaluate(e=>getComputedStyle(e,'::after').backgroundImage),/wave-enamel-light\.png/);
    assert.equal(await painted.locator('.ws-station-coat').evaluate(e=>getComputedStyle(e).color),'rgb(227, 35, 179)');
    await pg.waitForFunction(()=>document.querySelector('[data-id="genre:neo"]')?.dataset.palette==='artwork');
    // Snap the actual card into the viewport; at the side of a circular rail
    // an element screenshot could otherwise contain an overlapping neighbour.
    const originalCenter=await painted.evaluate(e=>{const rail=e.parentElement,old=rail.scrollLeft;rail.scrollLeft=e._mid-rail.clientWidth/2;return old;});
    await pg.waitForFunction(()=>{const e=document.querySelector('[data-id="mood:night"]');return e&&!e.classList.contains('ws-distant')&&Math.abs(e._mid-e.parentElement.scrollLeft-e.parentElement.clientWidth/2)<2;});
    const inkProof=await painted.locator('.ws-station-coat').screenshot();
    const sheen=await pg.evaluate(async(data)=>{
      const im=new Image();im.src='data:image/png;base64,'+data;await im.decode();
      const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const g=c.getContext('2d');g.drawImage(im,0,0);
      const region=(top,bottom)=>{const a=g.getImageData(Math.round(c.width*.49),Math.round(c.height*top),Math.round(c.width*.27),Math.round(c.height*(bottom-top))).data;
        let sum=0;for(let i=0;i<a.length;i+=4)sum+=Math.max(0,Math.min(a[i]-a[i+1],a[i+2]-a[i+1]));return sum/(a.length/4);};
      return [region(.39,.55),region(.79,.92)];
    },inkProof.toString('base64'));
    assert.ok(sheen[0]>sheen[1]+13,'the actual painted enamel has a saturated face and fades into the black lower edge: '+sheen);
    await painted.evaluate((e,x)=>{e.parentElement.scrollLeft=x;},originalCenter);
    const longName=pg.locator('[data-id="artist:92"] .ws-station-mononym');
    assert.ok(await longName.evaluate(e=>e.offsetHeight<=parseFloat(getComputedStyle(e).lineHeight)+1&&e.scrollWidth<=e.clientWidth+1),'whole artist stage name fits on a single line without dropping the last letter');

    const before=await pg.locator('.wave-stage').boundingBox();assert.ok(before.width>=375&&before.height>=550,'full-height stage '+JSON.stringify(before));await shot(pg,profile+'-artist');
    await pg.reload();await pg.locator('.wave-stage.is-portrait').waitFor();assert.ok(await pg.locator('.ws-portrait').evaluate(e=>e.naturalWidth>0));
    await pg.locator('.ws-like').click();await pg.waitForFunction(()=>document.querySelector('.ws-like').getAttribute('aria-pressed')==='true');assert.equal(h.likes.size,1);
    await pg.locator('.ws-play').click();await pg.waitForFunction(()=>!!cur_track());const first=await pg.evaluate(()=>cur_track().id);
    await swipe(pg,'.ws-hall',-95,1);await pg.waitForFunction(id=>cur_track()?.id!==id,first);assert.equal(await pg.locator('.wave-stage').getAttribute('class').then(x=>x.includes('is-portrait')),false);
    assert.equal(await badge.count(),0,'clean track has no explicit badge');assert.equal(await pg.locator('.ws-portrait').getAttribute('src'),null,'no ordinary avatar even when available');
    await swipe(pg,'.ws-hall',0,-110);await pg.locator('#full.on').waitFor();await pg.evaluate(()=>closeFull());await pg.locator('#full.on').waitFor({state:'hidden'});
    const wheel=pg.locator('.ws-rail');const left=await wheel.evaluate(x=>x.scrollLeft);await wheel.evaluate(x=>x.scrollLeft+=172);assert.ok(Math.abs((await wheel.evaluate(x=>x.scrollLeft))-left)>20,'wheel really scrolls');
    await pg.locator('[data-id="mood:night"]').click();await pg.waitForFunction(()=>waveStation==='mood:night');await pg.locator('.ws-title:has-text("Тихий")').waitFor();await shot(pg,profile+'-wheel');
    const n=h.waves;await pg.locator('[data-id=".shake"]').click();await pg.waitForFunction(()=>document.querySelector('.ws-play')&&!document.querySelector('.ws-play').disabled);assert.ok(h.waves>n,'shake button requests another genuine batch');
    await pg.locator('[data-id=".usual"]').click();await pg.waitForFunction(()=>waveStation==='user:onyourwave');
    const hardwareAvailable=await pg.evaluate(()=>Boolean(window.DeviceMotionEvent&&localStorage.getItem('ymm.mobile-home.motion.v1.12')==='1'));
    if(hardwareAvailable){
      await pg.waitForFunction(()=>document.querySelector('.ws-play')&&!document.querySelector('.ws-play').disabled);
      const count=h.waves,sensorRequest=pg.waitForRequest(r=>new URL(r.url()).pathname==='/api/wave');
      await pg.evaluate(async()=>{for(const x of [0,30,-25]){const e=new Event('devicemotion');Object.defineProperty(e,'accelerationIncludingGravity',{value:{x,y:0,z:0}});window.dispatchEvent(e);await new Promise(r=>setTimeout(r,80));}});
      await sensorRequest;assert.ok(h.waves>count,'two genuine-gesture sensor impulses trigger the same station fetch when enabled');
    }
    const navCard=pg.locator('.ws-station:not([aria-hidden])').first();await navCard.focus();await pg.keyboard.press('ArrowRight');assert.equal(await pg.locator('.ws-station:not([aria-hidden])').nth(1).evaluate(e=>e===document.activeElement),true);
    if(mediaKind==='chromium'&&profile==='android'){
      const cdp=await ctx.newCDPSession(pg),r=await wheel.boundingBox(),x=r.x+r.width*.73,y=r.y+Math.min(56,r.height*.37),id=await pg.evaluate(()=>cur_track().id),offset=await wheel.evaluate(e=>e.scrollLeft);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      for(let i=1;i<=7;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-i*15,y}]});await pg.waitForTimeout(22);}
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
      await pg.waitForFunction(o=>Math.abs(document.querySelector('.ws-rail').scrollLeft-o)>28,offset);assert.equal(await pg.evaluate(()=>cur_track().id),id,'browsing wheel must not skip the track');
    }

    if(profile==='iphone'){
      const viewport=pg.viewportSize();await pg.setViewportSize({width:844,height:390});await pg.locator('.ws-track').waitFor();const bounds=await pg.locator('.ws-track').boundingBox();assert.ok(bounds.width>50&&bounds.height>30&&bounds.y>=0&&bounds.y<390);await shot(pg,'landscape');await pg.setViewportSize(viewport);
    }
    await pg.locator('.ws-search').click();await pg.locator('.search-page').waitFor();assert.equal(await pg.locator('html').evaluate(x=>x.classList.contains('ymm-wave-stage')),false);
    await pg.locator('#nav [data-v=home]').click();await pg.locator('.ws-track').waitFor();await setOpt(pg,false);await pg.locator('.home-quicks').waitFor();await pg.reload();await pg.locator('.home-quicks').waitFor();assert.equal(await pg.locator('.wave-stage').count(),0);
    assert.deepEqual(h.errors,[]);
  }finally{await ctx.close();}
}
async function other(browser){
  const h=await setup(browser,'desktop');try{await h.pg.addInitScript(()=>localStorage.setItem('ymm.mobile-home.v1.12','1'));await h.pg.goto('https://ymm.test/');await h.pg.locator('.home-quicks').waitFor();assert.equal(await h.pg.locator('.wave-stage').count(),0);await h.pg.locator('#side [data-v=settings]').click();await h.pg.locator('#settingsPage').waitFor();assert.equal(await h.pg.locator('#setMobileHomeStage').count(),0);}finally{await h.ctx.close();}
  const native=await setup(browser,'iphone');try{
    await native.pg.addInitScript(()=>{window.ymmIOS={nativeGlass:true,chrome:state=>{window._chromeState=state;}};localStorage.setItem('ymm.setting.liquidGlass','1');localStorage.setItem('ymm.mobile-home.v1.12','1');});
    await native.pg.goto('https://ymm.test/');await native.pg.locator('.wave-stage').waitFor();
    await native.pg.waitForFunction(()=>window._chromeState?.visible===false&&!document.documentElement.classList.contains('native-glass-chrome'));
    await native.pg.locator('.ws-account').click();await native.pg.waitForFunction(()=>window._chromeState?.visible===true);
  }finally{await native.ctx.close();}
  const f=await setup(browser,'iphone');try{f.offline=true;await f.pg.addInitScript(()=>localStorage.setItem('ymm.mobile-home.v1.12','1'));await f.pg.goto('https://ymm.test/');await f.pg.locator('.ws-retry').waitFor();assert.match(await f.pg.locator('.ws-caption').textContent(),/Не удалось/);f.offline=false;await f.pg.locator('.ws-retry').click();await f.pg.locator('.wave-stage.is-portrait').waitFor();f.account=84;await f.pg.reload();await f.pg.locator('.home-quicks').waitFor();assert.equal(await f.pg.locator('.wave-stage').count(),0);}
  finally{await f.ctx.close();}
}
module.exports={setup,setOpt,swipe};
if(require.main===module)(async()=>{const executable=mediaKind==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;const b=await pw[mediaKind].launch(executable?{executablePath:executable}:{});try{for(const kind of ['iphone','android'])await mobile(b,kind);await other(b);console.log('Phone home: default/opt-in/off, per-account, no-autoplay, artist, recommendations, likes, player, swipes, wheel, offline, dark theme and desktop guards PASS ('+mediaKind+')');}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
