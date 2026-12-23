'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.YMM_PLAYWRIGHT || 'playwright');
const root = path.join(__dirname, '../public');
const rows = Array.from({length:48}, (_, i) => ({
  id:String(i+1), title:'Трек '+(i+1), artist:'Исполнитель', durationMs:160000, cover:'/img/heart.png'
}));
const playlist = {id:'12:4',uid:'12',kind:'4',title:'Плейлист',cover:'/img/heart.png',trackCount:rows.length};
async function fixture(browser, width, material, full, deviceScaleFactor=1) {
  const page = await browser.newPage({viewport:{width,height:768},deviceScaleFactor,reducedMotion:'reduce'});
  await page.addInitScript(([m,f]) => {
    localStorage.setItem('ymm.setting.desktopMaterial', String(m));
    localStorage.setItem('ymm.setting.desktopFullTranslucent', String(f));
  }, [material,full]);
  await page.route('**/*', route => {
    const {hostname,pathname:p} = new URL(route.request().url());
    if (hostname !== 'ymm.test') return route.abort();
    if (p === '/api/vibe-shader') return route.fulfill({path:path.join(root,'js/vibe-shader.json')});
    if (p === '/api/img') return route.fulfill({path:path.join(root,'img/heart.png')});
    if (p.startsWith('/api/')) {
      const fixture = {
        '/api/me':{me:{uid:'12',name:'Тест'},stats:{}},
        '/api/library':{items:rows,total:rows.length,hasMore:false},
        '/api/playlists':{items:[playlist],hasMore:false},
        '/api/playlist':{items:rows,total:rows.length,hasMore:false},
        '/api/album':{album:{id:'88',title:'Альбом',cover:'/img/heart.png'},items:rows},
        '/api/history':{items:[],hasMore:false},
        '/api/artist':{info:{artist:{id:'77',name:'Артист',cover:'/img/heart.png'},popularTracks:rows.slice(0,5),albums:[]}}
      };
      return route.fulfill({json:{ok:true,...(fixture[p] || {items:[],ids:[],blocks:[]})}});
    }
    const filename=path.join(root,p==='/'?'app.html':p);
    return route.fulfill(fs.existsSync(filename) ? {path:filename} : {status:404});
  });
  await page.goto('https://ymm.test/');
  await page.waitForSelector('.home-quicks');
  return page;
}

async function edge(page, selector) {
  await page.waitForSelector(selector);
  // For a physically real classic gutter the source viewport must extend
  // under the rail, not stop next to a visually similar flat-colour strip.
  const metrics = () => page.evaluate(sel=>{
    const main=document.querySelector('#main'),sc=document.querySelector('#content'),art=document.querySelector(sel);
    const m=main.getBoundingClientRect(),b=art.getBoundingClientRect(),s=sc.getBoundingClientRect();
    const rail=main.querySelector('.ymm-material-rail');
    return {start:m.left+main.clientLeft,end:m.right-main.clientLeft,left:b.left,right:b.right,
      srcRight:s.left+sc.clientWidth,scrollX:sc.scrollWidth-sc.clientWidth,
      radii:getComputedStyle(main).borderRadius,visibleClip:getComputedStyle(main).overflow,
      classic:rail && (rail.offsetWidth-rail.clientWidth)>0,
      enabled:main.hasAttribute('data-overlay-rail')};
  },selector);
  await page.waitForFunction(()=>{const rail=document.querySelector('.ymm-material-rail');return rail && (rail.offsetWidth===rail.clientWidth || rail.parentNode.hasAttribute('data-overlay-rail'));});
  const r=await metrics();
  assert(Math.abs(r.left-r.start)<1 && Math.abs(r.right-r.end)<1,selector+' must meet both inner borders: '+JSON.stringify(r));
  assert(Math.abs(r.srcRight-r.end)<1 && r.scrollX<=1 && r.radii!=='0px' && r.visibleClip==='hidden',selector+' must leave a rounded, unbroken nonoverflowing pane');
  assert.equal(r.enabled,r.classic,'keep native overlay OS scrollbars; supply a rail only for classic gutters');
}

// The probe is placed on the existing artwork after verifying its bounds.
// Different colours at two heights catch an opaque or guessed backdrop
// behind a supposedly transparent native scrollbar. It is never shipped.
async function pixelContinuity(page,selector) {
  await page.mouse.move(2,740);
  const marker=await page.evaluate(sel=>{
    const hero=document.querySelector(sel), sc=document.querySelector('#content');
    const before=hero.style.position;
    if(getComputedStyle(hero).position==='static')hero.style.position='relative';
    const probe=document.createElement('i'); probe.id='edge-probe';probe.style.cssText='position:absolute;inset:0;z-index:2147483647;pointer-events:none;background:linear-gradient(to bottom,rgb(20,160,40) 50%,rgb(205,27,73) 50%)';
    hero.append(probe);
    const b=probe.getBoundingClientRect(),s=sc.getBoundingClientRect();
    const coords=[Math.max(s.top+3,b.top+b.height*.36),Math.min(s.bottom-3,b.top+b.height*.72)];
    return {before,x:Math.floor(s.right)-17,coords:coords.map(Math.floor)};
  },selector);
  try {
    await page.waitForFunction(()=>!document.documentElement.classList.contains('is-scrolling'));
    for (const [i,y] of marker.coords.entries()) {
      const png=await page.screenshot({clip:{x:marker.x,y,width:16,height:1},scale:'css'});
      const src=await page.evaluate(async data=>{
        const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
        const c=document.createElement('canvas');c.width=img.width;c.height=1;
        const x=c.getContext('2d');x.drawImage(img,0,0);
        const p=x.getImageData(0,0,c.width,1).data;return [Array.from(p.slice(0,3)),Array.from(p.slice(-4,-1))];
      },png.toString('base64'));
      const wanted=i===0?[20,160,40]:[205,27,73];
      for(const actual of src)assert(Math.max(...actual.map((v,k)=>Math.abs(v-wanted[k])))<=3,selector+' pixels '+src+' expected '+wanted);
    }
  } finally {await page.evaluate(([sel,p])=>{document.querySelector('#edge-probe')?.remove();document.querySelector(sel).style.position=p;},[selector,marker.before]);}
}
async function scrollInputs(page) {
  const sc=page.locator('#content');
  await sc.evaluate(e=>{e.scrollTop=0;});
  const rect=await sc.boundingBox();
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height*.6);
  await page.mouse.wheel(0,450);
  await page.waitForFunction(()=>document.querySelector('#content').scrollTop>100);
  await sc.locator('button').first().focus();
  await page.keyboard.press('End');
  await page.waitForFunction(()=>{const e=document.querySelector('#content');return e.scrollTop>e.scrollHeight-e.clientHeight-2;});
  await sc.evaluate(e=>{e.scrollTop=0;});
  const rail=page.locator('#main[data-overlay-rail] > .ymm-material-rail[data-overflow]');
  if(await rail.count()) {
    await page.waitForFunction(()=>document.querySelector('.ymm-material-rail').scrollTop===0);
    const r=await rail.boundingBox(),x=r.x+r.width-4;
    await page.mouse.move(x,r.y+15);await page.mouse.down();await page.mouse.move(x,r.y+140,{steps:10});await page.mouse.up();
    await page.waitForFunction(()=>document.querySelector('#content').scrollTop>100);
    assert(await page.evaluate(()=>Math.abs(document.querySelector('.ymm-material-rail').scrollTop-document.querySelector('#content').scrollTop)<=1),'native thumb drag reaches the application scrollport');
  }
  await sc.evaluate(e=>{e.scrollTop=0;});
}
async function check(browser,width,material,full,scale) {
  const p=await fixture(browser,width,material,full,scale);
  try {
    await edge(p,'#homeShader');await pixelContinuity(p,'.home-stage');
    await p.locator('#side .side-liked').click();await edge(p,'.liked-hero');
    await pixelContinuity(p,'.liked-hero');await scrollInputs(p);
    for(const [which,sel] of [['album','.album-hero'],['playlist','.lbg'],['artist','.artist-desktop-card'],['search','.search-page']]) {
      await p.evaluate(w=>{if(w==='album')openAlbum('88');else if(w==='playlist')openPlaylist('12:4');else if(w==='artist')openArtist('77');else go('search');},which);
      await edge(p,sel);
    }
    // Returning to a short route and system high-contrast mode must not
    // leave an invisible strip stealing hits from the page.
    if (material===1 && full===1) {
      await p.evaluate(()=>go('history'));
      await p.waitForSelector('.history-page .empty');
      await p.waitForFunction(()=>{
        const e=document.getElementById('content'),r=document.querySelector('.ymm-material-rail');
        return e.scrollHeight===e.clientHeight && r && !r.hasAttribute('data-overflow') && getComputedStyle(r).pointerEvents==='none';
      });
      // Real setting path: preserve position/content and leave no duplicate rail.
      await p.evaluate(()=>{setSetting('desktopMaterial',0);applySettings();});
      await p.waitForFunction(()=>!document.querySelector('.ymm-material-rail'));
      await p.evaluate(()=>{setSetting('desktopMaterial',1);applySettings();});
      await p.waitForFunction(()=>document.querySelectorAll('.ymm-material-rail').length===1);
    }
    await p.emulateMedia({forcedColors:'active'});
    await p.waitForFunction(()=>!document.querySelector('.ymm-material-rail'));
    assert.equal(await p.locator('#content').evaluate(e=>getComputedStyle(e).scrollbarWidth),'thin');
  } finally {await p.close();}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM,ignoreDefaultArgs:['--hide-scrollbars']});
  try {
    await check(browser,1280,1,1,1);
    await check(browser,960,1,0,1.25);
    await check(browser,1600,2,1,1);
    for(const [w,m] of [[1280,0],[390,1]]) {
      const p=await fixture(browser,w,m,1);
      assert.equal(await p.locator('.ymm-material-rail').count(),0,'dark and mobile keep the original scrollport');
      await p.close();
    }
    console.log('Verified full-bleed desktop material at both borders, idle-track pixels, native thumb drag, wheel/keyboard, Mica and forced-colour/mobile/solid fallbacks.');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
