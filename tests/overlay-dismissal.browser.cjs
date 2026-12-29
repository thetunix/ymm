'use strict';
// Exercise the real page, its keyboard handlers and Android's JS Back entry point.
// Only local metadata fixtures are supplied; no media or external requests are allowed.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {launchChromium}=require('./helpers/browser.cjs');
const root=path.resolve(__dirname,'../public'),origin='https://ymm.test';
const track={id:'91',albumId:'9',title:'Fixture',artist:'Test',durationMs:60000};
async function run(browser,width,name){
  const mobile=width<900;
  const page=await browser.newPage({viewport:{width,height:mobile?720:850},hasTouch:mobile,isMobile:mobile,reducedMotion:'reduce',serviceWorkers:'block'});
  const faults=[];page.on('pageerror',err=>faults.push(String(err)));
  await page.route('**/*',async r=>{
    const u=new URL(r.request().url()),p=u.pathname;
    if(u.origin!==origin||r.request().resourceType()==='media'||p==='/api/stream')return r.abort();
    if(p.startsWith('/api/')){
      const data={'/api/me':{me:{uid:'101',name:'QA'},stats:{}},'/api/artist':{info:{artist:{id:'10',name:'Fixtures',cover:'/img/heart.png',photos:['/img/heart.png','/img/album-fallback.png']},popularTracks:[],albums:[]}},'/api/library':{items:[track],total:1,nextOffset:1,hasMore:false}};
      return r.fulfill({json:{ok:true,...(data[p]||{items:[],ids:[],blocks:[]})}});
    }
    const f=path.join(root,p==='/'?'app.html':p);
    return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
  });
  const click=l=>mobile?l.tap():l.click();
  try{
    await page.goto(origin+'/#'+(name==='gallery'?'artist/10':'liked'));
    if(name==='gallery'){
      const opener=page.locator(mobile?'#artistMobileGallery .artist-mobile-slide':'#artistDesktopCard img.artava').first();await click(opener);
      const gallery=page.locator('#artistPhotoPreview');await gallery.waitFor();
      const bounds=await gallery.boundingBox();assert.ok(bounds.width>=width-1&&bounds.height>=(mobile?719:849),'gallery covers the viewport');
      await page.keyboard.press('Tab');assert.ok(await gallery.evaluate(d=>d.contains(document.activeElement)),'focus stays inside the photo viewer');
      const muted=await page.evaluate(()=>audio.muted);
      await page.keyboard.press('m');await page.keyboard.press('q');
      assert.equal(await page.evaluate(()=>audio.muted),muted,'M in a photo must not mute the player');
      assert.equal(await page.locator('#sheet.on').count(),0,'Q in a photo must not open the queue behind it');
      await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>document.querySelector('.artist-preview-count')?.textContent==='2 / 2');
      if(mobile){
        // The text counter updates immediately; the native scroll animation takes longer.
        // Begin at slide two, not part way through its transition.
        await page.waitForFunction(()=>{const sc=document.querySelector('.artist-preview-slides');return Math.abs(sc.scrollLeft-sc.clientWidth)<=1;});
        const c=await page.context().newCDPSession(page);
        await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:48,y:300}]});
        for(const x of [70,125,195,265,330])await c.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:300}]});
        await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await page.waitForFunction(()=>document.querySelector('.artist-preview-count')?.textContent==='1 / 2');
        await page.addScriptTag({path:path.resolve(__dirname,'../android/web/android-bridge.js')});
        assert.equal(await page.evaluate(()=>window.ymmAndroid.handleBack()),true);
      }else await page.keyboard.press('Escape');
      await gallery.waitFor({state:'detached'});
      assert.equal(await page.locator('body.artist-preview-open').count(),0);
      assert.equal(await page.locator('#full.on,#sheet.on').count(),0);assert.match(page.url(),/#artist\/10$/);
    }else{
      const row=page.locator('#lst .tr .mid').first();await row.waitFor();
      await page.evaluate(t=>{queue=[t];qi=0;updateNow();},track);
      if(name==='selection')await row.click({modifiers:['Control']});
      // Desktop fullscreen shortcut is also available on mobile with a keyboard.
      await page.keyboard.press('f');await page.locator('#full.on').waitFor();
      if(name==='queue'){
        const button=page.locator('#full [onclick="openQueue()"]:visible').first();
        if(!mobile)await page.locator('#fcover').hover();await click(button);
        await page.locator('#sheet.on.queue-mode').waitFor();
      }else if(name==='lyrics'){
        if(!await page.locator('#lpbtn').isVisible()){const toggle=page.locator('#full [onclick="toggleLyrics()"]:visible').first();await click(toggle);}
        await click(page.locator('#lpbtn'));await page.locator('#lp.on').waitFor();
        await click(page.locator('#lp [data-s="custom"]'));await page.locator('#lycustom').fill('unsaved fixture');
      }
      const back=mobile?async()=>assert.equal(await page.evaluate(()=>window.ymmAndroid.handleBack()),true):async()=>page.keyboard.press('Escape');
      if(mobile)await page.addScriptTag({path:path.resolve(__dirname,'../android/web/android-bridge.js')});
      await back();
      if(name==='selection'){
        assert.equal(await page.locator('#full.on').count(),0,'Back dismisses fullscreen before a background selection');
        assert.equal(await page.locator('.multi-bar').count(),1,'selection survives going back to the list');
        await back();assert.equal(await page.locator('.multi-bar').count(),0);
      }else{
        assert.equal(await page.locator('#sheet.on,#lp.on').count(),0,'only the foreground sheet is dismissed');
        assert.equal(await page.locator('#full.on').count(),1,'fullscreen must stay open on first dismissal');
        if(name==='lyrics'){
          await click(page.locator('#lpbtn'));assert.equal(await page.locator('#lycustom').inputValue(),'unsaved fixture');
          await back();
        }
        await back();assert.equal(await page.locator('#full.on').count(),0,'second dismissal returns to list');
      }
      assert.match(page.url(),/#liked$/);
    }
    assert.deepEqual(faults,[]);
  }finally{await page.close();}
}
(async()=>{const browser=await launchChromium();let failed=false;try{
  for(const w of [1280,390])for(const test of ['queue','lyrics','selection','gallery']){
    try{await run(browser,w,test);console.log('PASS',w,test);}catch(e){failed=true;console.error('FAIL',w,test,String(e));}
  }
}finally{await browser.close();}if(failed)process.exitCode=1;})();
