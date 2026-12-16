'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.YMM_PLAYWRIGHT || 'playwright');
const root = path.join(__dirname, '../public');
const tracks = Array.from({length:8}, (_,i)=>({
  id:String(i+1), title:'Трек '+i, artist:'Артист', durationMs:180000,
  uploaded:i===0, replaced:i<=1, sharedReplacement:i===1, customCover:i===1,
  cover:'/img/heart.png?v='+i
}));
async function run(){
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1280,height:800}});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.hostname!=='ymm.test')return route.abort();
      if(url.pathname.startsWith('/api/')){
        if(url.pathname==='/api/img')return route.fulfill({path:path.join(root,'img/heart.png')});
        const data={
          '/api/me':{me:{uid:'fixture'},stats:{}},
          '/api/artist':{info:{artist:{id:'10',name:'Артист'},popularTracks:tracks,albums:[],similar:[]}},
          '/api/artist/tracks':{items:tracks,hasMore:false}
        };
        return route.fulfill({json:{ok:true,...(data[url.pathname]||{items:[],blocks:[],ids:[]})}});
      }
      const file=path.join(root,url.pathname==='/'?'app.html':url.pathname);
      return route.fulfill(require('node:fs').existsSync(file)?{path:file}:{status:404});
    });
    await page.goto('https://ymm.test/');
    await page.waitForFunction(()=>typeof me!=='undefined'&&!!me);
    await page.waitForSelector('.startup-splash',{state:'detached'});
    await page.evaluate(()=>showSettings());
    assert.equal(await page.locator('[data-settings-category="mobile"]').count(),0);
    await page.evaluate(()=>renderArtistTracks('10','Артист'));
    assert.equal(await page.locator('#lst .tr').first().getAttribute('data-id'),'3');
    const star=page.locator('#lst .tr[data-id="2"] .replacement-mark');
    assert.equal(await star.getAttribute('title'),null);
    assert.match(await star.getAttribute('aria-label'),/библиотеки.*обложки/);
    await star.scrollIntoViewIfNeeded();
    await star.hover();
    await page.waitForSelector('.track-changes',{timeout:3000}).catch(async error=>{
      console.error(errors,await star.evaluate(el=>[el.matches(':hover'),el.outerHTML,el.getBoundingClientRect().toJSON()]));
      throw error;
    });
    assert.equal(await page.locator('.track-changes .change-line').count(),2);
    const route=page.url();
    await star.click();
    await page.mouse.move(1,1);
    assert.equal(await page.locator('.track-changes.pinned').count(),1);
    assert.equal(page.url(),route);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.track-changes').count(),0);
    await page.evaluate(()=>setSetting('showTrackMarks',0));
    assert.equal(await star.isVisible(),false);
    await page.evaluate(()=>setSetting('showTrackMarks',1));
    assert.equal(await star.isVisible(),true);
    await page.evaluate(()=>document.querySelectorAll('.artist-tabs button')[1].click());
    assert.equal(await page.locator('#artistUploads .tr').count(),1);
    assert.equal(await page.locator('#artistUploads .replacement-mark').getAttribute('aria-label'),'Загруженный трек');
    await page.evaluate(items=>{queue=items;qi=1;updateNow();},tracks);
    assert.equal(await page.locator('.now-track-title .replacement-mark').count(),2);
    await page.evaluate(items=>{
      queue=items;qi=0;
      $('full').classList.add('on','lyon');$('full').classList.remove('lyhide');
      lyIsSynced=true;
      lyLines=[{t:0,text:'Начало'},{t:2,text:'Длинная фраза с переносами на несколько строк для проверки отступов'},{t:4,text:'Далее'}];
      renderLyrics();toggleLp();
    },tracks);
    await page.waitForTimeout(600);
    await page.evaluate(()=>syncLyrics(2.2,true));
    await page.waitForTimeout(700);
    const gaps=await page.evaluate(()=>{
      const [a,b,c]=lyLineEls.map(el=>el.getBoundingClientRect());
      return [b.top-a.bottom,c.top-b.bottom,$('lp').offsetWidth];
    });
    assert(gaps[0]>12&&gaps[1]>12&&gaps[2]>0&&gaps[2]<410,JSON.stringify(gaps));
    await page.evaluate(()=>closeFull());
    const client=await page.context().newCDPSession(page);
    for(let i=0;i<3;i++){
      await page.evaluate(async()=>{
        for(let j=0;j<40;j++){
          qi=j%queue.length;updateNow();
          await new Promise(resolve=>setTimeout(resolve,20));
        }
      });
      await page.waitForFunction(()=>mediaArtworkPending.size===0);
      await client.send('HeapProfiler.collectGarbage');
      console.log('After '+40*(i+1)+' player updates',await client.send('Runtime.getHeapUsage'),await client.send('Memory.getDOMCounters'));
    }
    assert(await page.evaluate(()=>!lyricsShown()&&!lyLineEls.length&&mediaArtworkCache.size<=6));
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>showSettings());
    assert.equal(await page.locator('[data-settings-category="mobile"]').count(),1);
    assert.equal(await page.locator('[data-setting-key="desktopMaterial"]').count(),0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
