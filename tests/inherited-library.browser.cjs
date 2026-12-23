'use strict';
// Point YMM_FORK_MANIFEST and YMM_OWNER_MANIFEST at downloaded JSON files to
// exercise the complete production metadata without fetching any audio.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const fork=JSON.parse(fs.readFileSync(process.env.YMM_FORK_MANIFEST||path.join(__dirname,'fixtures/fork-library.json'))),
  owned=process.env.YMM_OWNER_MANIFEST?JSON.parse(fs.readFileSync(process.env.YMM_OWNER_MANIFEST)):{};
const publicDir=path.join(__dirname,'../public'),face='5330511',track='u600000001000046',album='a2000000004';
const expected=new Set(fork.sources.flatMap(s=>Object.entries(s.tracks).filter(([id,t])=>
  /^600000001\d{6}$/.test(id)&&t.artists?.some(a=>String(a.id)===face)).map(([id])=>id))).size;
const catalog=require('../public/js/shared-library').parse(owned,fork);
const ranked=[['u600000001000064',74015805],['u600000001000046',41655574],['u600000001000085',22924779],['u600000001000091',58242094],['u600000001000049',48684720]].filter(([id])=>catalog.uploads.has(id));
async function check(browser,width){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),audioRequests=[],errors=[];page.on('pageerror',e=>errors.push(String(e)));
  try{
    await page.route('**/*',async r=>{
      const u=new URL(r.request().url()),p=u.pathname;
      if(u.hostname==='raw.githubusercontent.com'&&p.endsWith('.json'))return r.fulfill({json:p.endsWith('/list_v2.json')?fork:owned,headers:{'access-control-allow-origin':'*'}});
      if(r.request().resourceType()==='image'&&u.hostname!=='ymm.test')return r.fulfill({path:path.join(publicDir,'img/heart.png')});
      if(u.hostname!=='ymm.test'){if(p.includes('/tracks/'))audioRequests.push(p);return r.abort();}
      if(p==='/api/img')return r.fulfill({path:path.join(publicDir,'img/heart.png')});
      if(p==='/api/vibe-shader')return r.fulfill({path:path.join(publicDir,'js/vibe-shader.json')});
      if(p.startsWith('/api/')){
        // Reproduce both the observed archived YM portrait + 1 listener and a missing profile.
        if(width>=900&&p==='/api/artist')return r.fulfill({json:{ok:true,info:{artist:{id:face,name:'FACE',cover:'/img/heart.png',listeners:1},popularTracks:[],albums:[]}}});
        if(p.startsWith('/api/artist')&&!p.endsWith('/familiar'))return r.fulfill({status:404,json:{ok:false,error:'not found'}});
        const data={'/api/me':{me:{uid:'12',name:'Тест'},stats:{}},'/api/artist/familiar':{collection:[],wave:[]},
          '/api/searchall':{tracks:[],artists:[],albums:[]}}[p]||{items:[],ids:[],blocks:[]};
        return r.fulfill({json:{ok:true,...data}});
      }
      const filename=path.join(publicDir,p==='/'?'app.html':p);
      return r.fulfill(fs.existsSync(filename)&&fs.statSync(filename).isFile()?{path:filename}:{status:404});
    });
    await page.goto('https://ymm.test/');await page.waitForSelector('.home-quicks');
    const nav=width<900?'#nav':'#side';await page.locator(nav+' [data-v="mytracks"]').click();
    const card=page.locator('[data-library-artist="'+face+'"]');await card.waitFor();assert.match(await card.innerText(),/FACE/);assert.match(await card.innerText(),new RegExp('\\b'+expected+'\\b'));
    await card.click();await page.waitForSelector('.artist-extras');
    assert.match(await page.locator('#content').innerText(),/FACE/);
    const header=page.locator(width<900?'.artist-mobile-listeners':'.artist-desktop-card .artsub');
    const audience=(await header.innerText()).replace(/\s/g,' ');assert.match(audience,/1 584 305 слушателей в месяц · Spotify, 23\.12\.2026/);
    const top=page.locator(width<900?'.artist-mobile-pop .artist-mob-track':'.art-pop-col #lst .tr');
    assert.equal(await top.count(),Math.min(5,expected));
    const topIds=await top.evaluateAll(rows=>rows.map(r=>r.dataset.id||_artistMobTracks[Number(r.dataset.mi)].id));
    assert.deepEqual(topIds.slice(0,ranked.length),ranked.map(t=>t[0]));
    assert(topIds.every(id=>catalog.uploads.get(id)?.artistList.some(a=>a.id===face)));
    assert.equal(new Set(topIds).size,topIds.length);
    for(let i=0;i<topIds.length;i++){
      const subtitle=top.nth(i).locator(width<900?'small':'.ar');assert(await subtitle.isVisible());
      assert.equal((await subtitle.innerText()).trim(),catalog.uploads.get(topIds[i]).artist);
    }
    assert.equal(await page.locator('.artist-chart-source a').getAttribute('href'),'https://open.spotify.com/artist/2z20q6EEfm6w6PiIKsgtb3');
    assert.match(await page.locator('#artRelease h2').innerText(),/библиотек/);
    assert(await page.locator('#artRelease h2').evaluate(h=>h.scrollWidth<=h.clientWidth+1),'long release heading must fit the column');
    // Click the real Listen button; capture only the queue, never request any audio.
    await page.evaluate(()=>{window._realTestPlayQueue=playQueue;playQueue=(tracks,index)=>{window._queueTest={ids:tracks.map(t=>t.id),first:tracks[index]?.id,uploaded:!!tracks[index]?.uploaded};};});
    await page.locator(width<900?'.artist-mobile-actions':'.artist-desktop-card .artctl').getByRole('button',{name:'Слушать',exact:true}).click();
    await page.waitForFunction(()=>window._queueTest);const queue=await page.evaluate(()=>{playQueue=window._realTestPlayQueue;return window._queueTest;});
    assert.equal(queue.first,ranked[0][0]);assert(queue.uploaded);assert.equal(new Set(queue.ids).size,queue.ids.length);
    await page.locator('.artist-extras h2').click();
    await page.getByRole('button',{name:'Загруженные',exact:true}).click();
    await page.waitForSelector('#artistUploads .tr');
    assert.equal(await page.evaluate(()=>_rowGroups.get(document.querySelector('#artistUploads')).length),expected);
    assert(await page.locator('#artistUploads .tr .badge').first().textContent()==='ЗАГРУЖЕН');
    await page.locator(nav+' [data-v="search"]').click();
    await page.locator('#q').fill('FACE');await page.waitForSelector('#content .rndc b');
    assert.equal(await page.locator('#content .rndc b').first().textContent(),'FACE');
    await page.locator('#content .rndc').first().click();await page.waitForSelector('[data-album="'+album+'"]');
    await page.locator('[data-album="'+album+'"]').last().click();
    await page.waitForSelector('.tr[data-id="'+track+'"]');assert.match(await page.locator('#content').innerText(),/SLIME/);
    const siblings=await page.locator('.tr[data-id="'+track+'"]').first().innerText();assert.match(siblings,/ПОДРУГА ПОДРУГ/);
    assert.equal(audioRequests.length,0);assert.deepEqual(errors,[]);
    console.log(width+'px: Spotify monthly listeners + '+ranked.length+' verified ranked tracks, track play counts hidden; library & search → FACE → '+expected+' uploads → SLIME → ПОДРУГА ПОДРУГ');
  }finally{await page.close();}
}
(async()=>{const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{for(const width of [1440,390]){await check(browser,width);await require('./artist-library-picks.browser.cjs')(browser,width);}}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
