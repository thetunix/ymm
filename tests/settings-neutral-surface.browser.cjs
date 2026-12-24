'use strict';
// Regression for the coloured acrylic stripe behind the settings heading.
// The application and navigation are real; DWM wallpaper and artwork are
// deterministic fixtures. No signed-in account, fetched music or audio needed.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {fixture,pixels,seam,tracks}=require('./desktop-acrylic-nav.browser.cjs');
const cap=process.env.YMM_SETTINGS_CAPTURES;
const diff=(a,b)=>Math.max(...[0,1,2].map(c=>Math.abs(a[c]-b[c])));
async function check(browser,material,full){
  const pg=await fixture(browser,1440,full,material),label=material===0?'dark':full?'acrylic-full':'acrylic-frame',errors=[];
  pg.on('pageerror',e=>errors.push(String(e)));
  const nav=async k=>pg.locator('#side [data-v="'+k+'"]').click();
  async function setTrack(name,id){
    await pg.evaluate(t=>{queue=[t];qi=0;updateNow()}, {...tracks[0],id,title:'Цвет '+name,cover:'/img/test-'+name+'.svg'});
    await pg.waitForFunction(()=>!!document.documentElement.style.getPropertyValue('--ymm-playing-tone')&&!!document.querySelector('#bar').style.getPropertyValue('--desktop-bar-color'));
    return pg.evaluate(()=>[document.documentElement.style.getPropertyValue('--ymm-playing-tone'),getComputedStyle(document.querySelector('#bar')).backgroundColor]);
  }
  async function surface(){
    return pg.evaluate(()=>{
      const dom=s=>document.querySelector(s),box=s=>dom(s).getBoundingClientRect(),sty=getComputedStyle(dom('#main')),head=box('#settingsPage .settings-intro');
      return {color:sty.backgroundColor,image:sty.backgroundImage,top:box('#top').bottom,x:Math.round(box('#main').right-125),headY:Math.round(head.top+12),
        topColor:getComputedStyle(dom('#top')).backgroundColor,topImage:getComputedStyle(dom('#top')).backgroundImage};
    });
  }
  async function shot(name){
    if(cap){fs.mkdirSync(cap,{recursive:true});await pg.screenshot({path:path.join(cap,label+'-'+name+'.png')});}
  }
  try{
    await setTrack('yellow','8111');await nav('settings');await pg.locator('#settingsPage').waitFor();
    await pg.evaluate(()=>document.fonts.ready);
    const y=await surface(),yellow=await pg.evaluate(()=>[document.documentElement.style.getPropertyValue('--ymm-playing-tone'),getComputedStyle(document.querySelector('#bar')).backgroundColor]),p=await pixels(pg,y.x,y.headY,1,1);
    await shot('yellow');
    const b=await setTrack('blue','8112'),q=await pixels(pg,y.x,y.headY,1,1);
    await shot('blue');
    console.log(label,JSON.stringify({yellow,blue:b,headingYellow:p.slice(0,3),headingBlue:q.slice(0,3),image:y.image,base:y.color}));
    assert.notEqual(yellow[0],b[0],label+' different art colours were sampled');
    assert.notEqual(yellow[1],b[1],label+' the mini-player still follows the cover');
    assert.equal(y.image,'none',label+' track-independent main paint');
    assert.ok(diff(p,q)<=2,label+' heading was tinted by current track '+diff(p,q));
    if(material===1){
      assert.equal(y.topImage,'none');assert.equal(y.topColor,'rgba(0, 0, 0, 0)');
      await seam(pg,y.x,y.top,label+' toolbar');
      const before=await pixels(pg,y.x,y.headY,1,1);
      await pg.evaluate(()=>document.documentElement.style.setProperty('--test-wall','#80a491'));
      const after=await pixels(pg,y.x,y.headY,1,1);
      assert.ok(full?diff(before,after)>8:diff(before,after)<=2,label+' material response: '+diff(before,after));
      await pg.evaluate(()=>document.documentElement.style.removeProperty('--test-wall'));
      await nav('search');await pg.locator('.search-page').waitFor();
      assert.match(await pg.locator('#main').evaluate(e=>getComputedStyle(e).backgroundImage),/gradient/,'search keeps its own surface');
      await nav('settings');await pg.locator('#settingsPage').waitFor();
      assert.equal((await surface()).image,'none','search colour must not survive navigation');
    }
    // A real page-local lookup must remain usable; the artwork preview remains
    // the only part of settings that deliberately consumes now-playing art.
    await pg.locator('#settingsSearch').fill('Сила импульса');
    await pg.locator('.setting-row[data-setting-key="waveReaction"]').waitFor();
    const cover=await pg.locator('.settings-look-cover').evaluate(e=>getComputedStyle(e).backgroundImage);
    if(material===1)assert.match(cover,/test-blue.svg/);
    assert.deepEqual(errors,[]);
  } finally {await pg.close();}
}
(async()=>{const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');const b=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{
  const failures=[];for(const [material,full] of [[1,1],[1,0],[0,0]]){try{await check(b,material,full);}catch(e){failures.push(e.stack||String(e));}}
  if(failures.length)throw Error(failures.join('\n'));console.log('PASS settings neutral: yellow/blue artwork, live player, acrylic full/frame transparency, solid dark, search navigation');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1;});
