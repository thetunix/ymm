const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launchChromium } = require('./helpers/browser.cjs');
const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'public/css/app.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/app.html'), 'utf8');
const top = html.slice(html.indexOf('<div id="top">'), html.indexOf('<div id="content">'));
const fullStart = html.indexOf('<div class="f-top">');
const toolbar = html.slice(fullStart, html.indexOf('<div class="f-body">', fullStart));
(async () => {
  const browser = await launchChromium();
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => route.abort());
    for (const size of [{width:320,height:568},{width:375,height:812},{width:430,height:932},{width:812,height:375}]) {
      await page.setViewportSize(size);
      const safe = size.width > size.height ? 0 : 59;
      await page.setContent('<style>'+css+'\n:root{--font-text:Arial,sans-serif}</style><div id="app"><main id="main">'+top+'<div id="content">Мои замены</div></main></div><div id="full" class="on lyhide">'+toolbar+'<div class="f-body">Обложка</div></div>');
      await page.evaluate(safe => {
        document.documentElement.style.setProperty('--mobile-safe-top',safe+'px');
        window.toggleLyrics = () => document.getElementById('full').classList.add('lyhide');
        window.openAudioDevices = window.openQueue = window.closeFull = () => {};
      }, safe);
      for (const lyrics of [false,true]) {
        await page.evaluate(lyrics => document.getElementById('full').className = lyrics ? 'on lyon' : 'on lyon lyhide', lyrics);
        const result = await page.evaluate(() => {
          const rect = e => {const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,x:r.x+r.width/2,y:r.y+r.height/2,width:r.width,height:r.height};};
          const full=document.getElementById('full'), header=full.querySelector('.f-top');
          // The centered context now contains two fixed text rows (title, output route).
          const context=rect(header.querySelector('.f-context'));
          const title=rect(document.getElementById('fcontext'));
          const controls=[...header.querySelectorAll('button')].filter(b=>getComputedStyle(b).display!=='none').map(rect);
          const topButtons=[...document.querySelectorAll('#top .rnd')].filter(b=>getComputedStyle(b).display!=='none').map(rect);
          return {context,title,controls,topButtons,input:rect(document.getElementById('searchbox')),header:rect(header)};
        });
        assert(Math.abs(result.context.x-size.width/2)<1,'context centered on screen');
        assert(result.title.top>=result.context.top && result.title.bottom<=result.context.bottom,'title stays inside its context');
        for (const r of result.controls) {
          assert(r.width>=44 && r.height>=44,'44px hit target');
          assert(Math.abs(r.y-result.context.y)<1,'all controls on same baseline');
          assert(r.top>=safe && r.bottom<=result.header.bottom,'controls below status area');
          assert(r.right<=result.context.left || r.left>=result.context.right,'no title/control overlap');
        }
        for (const r of result.topButtons) assert(r.left>=0 && r.right<=size.width,'search action remains in viewport');
        assert(result.input.width>40 && result.input.right<=size.width,'search input shrinks');
        await page.evaluate(()=>document.getElementById('fcontext').textContent='Плейлист «Очень длинное название, которое не должно закрывать кнопки»');
        if (lyrics) {
          await page.locator('#flytoggle').click();
          assert((await page.locator('#full').getAttribute('class')).includes('lyhide'),'lyrics exit responds');
        }
      }
      await page.evaluate(()=>{
        document.getElementById('full').remove();
        const main=document.getElementById('main');main.classList.add('home-mode');
        document.getElementById('content').innerHTML='<section class="home-stage"><div class="home-version">YMM 5.40.4</div></section>';
      });
      const home=await page.evaluate(()=>({top:document.querySelector('.home-stage').getBoundingClientRect().top,badge:document.querySelector('.home-version').getBoundingClientRect().top,mask:getComputedStyle(document.getElementById('main'),'::before').display}));
      assert.equal(home.top,0,'wave fills top safe region');
      assert(home.badge>=safe,'version badge clears status bar');
      assert.equal(home.mask,'none','no solid mask above wave');
    }
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.setViewportSize({width:375,height:812});
    await page.setContent('<style>'+css+'</style><div id="full" class="on lyon" style="--mobile-player-color:#307a3c">'+toolbar+'<div class="f-body">Загрузка текста…</div></div>');
    await page.evaluate(()=>document.documentElement.style.setProperty('--mobile-safe-top','59px'));
    await page.screenshot({path:path.join(root,'out/mobile-toolbar-check.png')});
    console.log('Mobile toolbars: 320/375/430/812px, status inset, title alignment, lyrics escape, input shrink and seamless home PASS (Chromium fixture, not iOS)');
  } finally { await browser.close(); }
})().catch(e => {console.error(e);process.exitCode=1;});
