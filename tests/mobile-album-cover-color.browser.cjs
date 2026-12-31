'use strict';
// Actual YMM app routes with synthetic artwork only; all outside traffic blocked.
const assert=require('node:assert/strict');
const {setup}=require('./mobile-home-stage.browser.cjs');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright');
const engine=process.env.YMM_TEST_ENGINE||'chromium';
const baseline=!!process.env.YMM_EXPECT_BASELINE;
const color={yellow:'#ecce00',blue:'#2856ce',white:'#eeeeee',black:'#191919',red:'#d13124'};
const art=key=>`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="${color[key]}"/><circle cx="150" cy="150" r="58" fill="#282828"/></svg>`;
const album=(id,cover)=>({id:String(id),title:'Тестовый альбом '+id,artist:'Тест',cover,year:2026,type:'album',artistId:'51'});
const tracks=Array.from({length:16},(_,i)=>({id:String(1000+i),title:'Трек '+i,artist:'Тест',durationMs:120000}));
const artwork='/img/album-tone-';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function probe(page){
  const png=await page.screenshot();
  return page.evaluate(async data=>{
    const im=new Image();im.src='data:image/png;base64,'+data;await new Promise((res,rej)=>{im.onload=res;im.onerror=rej;});
    const ca=document.createElement('canvas');ca.width=im.width;ca.height=im.height;const g=ca.getContext('2d');g.drawImage(im,0,0);
    const pixels=(x,y)=>Array.from(g.getImageData(x,y,1,1).data).slice(0,3);
    const root=document.querySelector('.album-page'),hero=root.querySelector('.album-hero');
    return {top:pixels(7,15),header:pixels(7,100),gradient:getComputedStyle(root).backgroundImage,cover:hero.style.getPropertyValue('--albumc'),page:root.style.getPropertyValue('--album-page-color')};
  },png.toString('base64'));
}
async function run(b,profile){
  const {ctx,pg,errors}=await setup(b,profile);
    try{
    const recordsMap=new Map([
      ['1',album(1,artwork+'yellow')],['2',album(2,artwork+'blue')],['3',album(3,artwork+'white')],['4',album(4,artwork+'black')],['5',album(5,'')],['6',album(6,'https://album.test/no-cors')],['7',album(7,'https://avatars.yandex.net/get-music-test/200x200')],['8',album(8,artwork+'slow-red')],['9',album(9,artwork+'blue')]
    ]);
    await pg.route('**/api/album?*',r=>{
      const id=new URL(r.request().url()).searchParams.get('id');return r.fulfill({json:{ok:true,album:recordsMap.get(id),items:tracks}});
    });
    await pg.route('**/img/album-tone-*',async r=>{
      const key=new URL(r.request().url()).pathname.split('album-tone-')[1];if(key==='slow-red'){await delay(1200);return r.fulfill({contentType:'image/svg+xml',body:art('red')});}
      return r.fulfill({contentType:'image/svg+xml',body:art(key)});
    });
    await pg.route('https://album.test/no-cors',r=>{const h=r.request().headers();return h.origin||h['sec-fetch-mode']==='cors'?r.abort():r.fulfill({contentType:'image/svg+xml',body:art('yellow')});});
    await pg.route('https://avatars.yandex.net/**',r=>r.fulfill({status:404}));
    await pg.route('https://avatars.mds.yandex.net/**',r=>r.fulfill({contentType:'image/svg+xml',headers:{'access-control-allow-origin':'*'},body:art('yellow')}));
    await pg.goto('https://ymm.test/');
    await pg.waitForFunction(()=>typeof me!=='undefined'&&!!me);
    await pg.waitForSelector('.startup-splash',{state:'detached'});
    const open=async id=>{await pg.evaluate(id=>openAlbum(id),id);await pg.locator('.album-page[data-album-id="'+id+'"]').waitFor();};
    const waitColor=async (id,col)=>{await open(id);await pg.waitForFunction(({id,col,baseline})=>{const el=document.querySelector('.album-page[data-album-id="'+id+'"]');return el&&(baseline?el.querySelector('.album-hero').style.getPropertyValue('--albumc'):el.style.getPropertyValue('--album-page-color'))===col;},{id,col,baseline});};
    await waitColor('1','rgb(236,206,0)');
    const yellow=await probe(pg);console.log(profile,'yellow',yellow);
    if(baseline){assert.ok(yellow.header[0]===146&&yellow.header[1]===146&&yellow.header[2]===146);return;}
    if(profile==='desktop'){assert.ok(yellow.cover==='rgb(236,206,0)');assert.match(yellow.gradient,/none/);return;}
    assert.ok(yellow.header[0]>yellow.header[2]+30&&yellow.header[1]>yellow.header[2]+25,'yellow painted cover background');
    if(process.env.YMM_ALBUM_CAPTURE)await pg.screenshot({path:process.env.YMM_ALBUM_CAPTURE+'-'+profile+'.png'});
    await waitColor('2','rgb(40,86,206)');const blue=await probe(pg);assert.ok(blue.header[2]>blue.header[0]+30,'blue painted cover background');
    await waitColor('3','rgb(238,238,238)');const white=await probe(pg);assert.ok(Math.max(...white.header)-Math.min(...white.header)<3&&white.header[0]<122,'neutral white stays dark and legible');
    await waitColor('4','rgb(25,25,25)');const black=await probe(pg);assert.ok(black.header[0]<40&&Math.max(...black.header)-Math.min(...black.header)<3,'black stays neutral');
    await open('5');const missing=await probe(pg);assert.equal(missing.page,'');assert.ok(Math.max(...missing.header)<60,'missing cover falls back to quiet dark background');
    // Direct native stack may show a cross-origin image without permission to read its pixels.
    await pg.evaluate(()=>window.ymmDirect=true);
    await open('6');await pg.waitForFunction(()=>document.querySelector('.album-cover')?.naturalWidth>0&&document.querySelector('.album-hero').style.getPropertyValue('--albumc')==='rgb(210,210,210)');
    const cors=await probe(pg);assert.equal(cors.page,'');assert.ok(Math.max(...cors.header)<60,'CORS failure is dark fallback, not stale artwork or white');
    await waitColor('7','rgb(236,206,0)');assert.match(await pg.locator('.album-cover').getAttribute('src'),/avatars\.mds\.yandex\.net/,'colour follows real retried cover');
    await pg.evaluate(()=>window.ymmDirect=false);
    await open('8');await waitColor('9','rgb(40,86,206)');await delay(1400);assert.equal((await probe(pg)).page,'rgb(40,86,206)','late artwork cannot tint another album');
    await pg.evaluate(()=>renderAlbum('9',null,false,{data:{ok:true,album:{id:'9',title:'Новый заголовок',artist:'Тест',cover:'/img/album-tone-yellow'},items:window._alb}}));
    await pg.waitForFunction(()=>document.querySelector('.album-page').style.getPropertyValue('--album-page-color')==='rgb(236,206,0)');
    await pg.evaluate(()=>renderAlbum('9',null,false,{data:{ok:true,album:{id:'9',title:'Медленная смена',artist:'Тест',cover:'/img/album-tone-slow-red?refresh=1'},items:window._alb}}));
    await pg.evaluate(()=>renderAlbum('9',null,false,{data:{ok:true,album:{id:'9',title:'Синий',artist:'Тест',cover:'/img/album-tone-blue'},items:window._alb}}));
    await pg.waitForFunction(()=>document.querySelector('.album-page').style.getPropertyValue('--album-page-color')==='rgb(40,86,206)');await delay(1400);assert.equal((await probe(pg)).page,'rgb(40,86,206)','same-ID refresh keeps newest hero colour');
    await pg.evaluate(()=>{_plmeta['77']={title:'Плейлист',cover:'/img/album-tone-yellow'};return openPlaylist('77');});
    await pg.locator('.mobile-playlist').waitFor();const pl=await probe(pg);assert.equal(pl.page,'');assert.ok(pl.header.every(v=>v===146),'existing playlist style is unchanged');
    assert.deepEqual(errors,[]);console.log(profile,'PASS yellow/blue/white/black, missing, CORS, retry, stale, same-ID refresh and playlist isolation');
  }finally{await ctx.close();}
}
(async()=>{
  const path=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;
  const b=await pw[engine].launch({executablePath:path||undefined,args:engine==='chromium'?['--no-sandbox']:[]});
  try{for(const t of (baseline?['iphone']:engine==='webkit'?['iphone']:['iphone','android','desktop']))await run(b,t);}
  finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
