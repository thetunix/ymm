'use strict';
// Run the real player UI with a local synthetic metadata/art fixture, not user media.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const root=path.join(__dirname,'../public'),art='/fixture-title-art.svg';
const short='Печальная',long='Очень длинное название музыкальной композиции, которое не должно пересекать кнопки '.repeat(3).trim();
const artist={id:'51',name:'Fixture Artist',cover:art};
const tracks=[short,long,'Тихий вечер',short].map((title,i)=>({id:String(101+i),title,explicit:i!==2,artist:artist.name,artistId:artist.id,artistList:[artist],artistCover:art,cover:art,coverHd:art,durationMs:120000,available:true}));
const fixtureArt='<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" fill="#d2c820"/><circle cx="256" cy="256" r="155" fill="#efd54b"/><path d="M75 405L237 110l200 295Z" fill="#a16b2e"/></svg>';
const iphoneUA='Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1';
const androidUA='Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const desktopUA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36';
async function profile(browser,name,width,height,ua,mobile){
 const page=await browser.newPage({viewport:{width,height},hasTouch:mobile,isMobile:mobile,userAgent:ua,reducedMotion:'no-preference',serviceWorkers:'block'});
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',r=>{
  const u=new URL(r.request().url()),p=u.pathname;
  if(u.hostname!=='ymm.test')return r.abort();
  if(p===art)return r.fulfill({body:fixtureArt,contentType:'image/svg+xml'});
  if(p.startsWith('/api/'))return r.fulfill({json:p==='/api/me'?{ok:true,me:{uid:'fixture'},stats:{}}:{ok:true,items:[],ids:[],tracks:[],albums:[],artists:[],blocks:[]}});
  const f=path.join(root,p==='/'?'app.html':p);
  return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
 });
 const bounds=()=>page.evaluate(()=>{
  const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,top:r.top,bottom:r.bottom};};
  const text=document.querySelector('#ft'),first=text.querySelector('.player-name-strip>span:first-child'),badge=document.querySelector('#fexplicit'),share=document.querySelector('#full .f-share'),button=text.closest('button');
  return {text:rect(text),first:rect(first),badge:rect(badge),share:rect(share),button:rect(button),gap:getComputedStyle(badge.parentElement).columnGap,overflow:text.classList.contains('name-overflow'),animation:getComputedStyle(first.parentElement).animationName,visible:getComputedStyle(badge).display!=='none'};
 });
 const select=async i=>{await page.evaluate(i=>{qi=i;updateNow();},i);await page.waitForFunction(title=>document.querySelector('#ft')?.dataset.playerName===title,tracks[i].title);};
 const closeInfo=async()=>{await page.locator('#sheet.track-info .track-info-head button').click();await page.locator('#sheet.on').waitFor({state:'hidden'});};
 try{
  await page.goto('https://ymm.test/');await page.waitForSelector('.home-quicks');await page.waitForSelector('.startup-splash',{state:'detached'});
  await page.evaluate(items=>{queue=items;queueNatural=queue.slice();qi=0;updateNow();openFull(false,true);},tracks);
  await page.waitForSelector('#full.on #fexplicit.show');await page.evaluate(()=>document.fonts.ready);
  await page.waitForFunction(()=>document.querySelector('#ft .player-name-strip')&&!document.querySelector('#ft').classList.contains('name-overflow'));
  const b=await bounds();
  if(process.env.YMM_BADGE_SCREENSHOT&&name==='iphone-390')await page.locator('#full .f-meta').screenshot({path:process.env.YMM_BADGE_SCREENSHOT});
  console.log(name,'short title gap',+(b.badge.left-b.first.right).toFixed(2),'px; badge width',b.badge.width,'title width',b.text.width);
  assert(b.visible&&b.badge.width>=14);
  if(!mobile&&width<900)assert(b.badge.left-b.first.right>30,'narrow desktop keeps the original title layout');else assert(Math.abs(b.badge.left-b.first.right-5)<=1.5,'short title and explicit badge must touch at the existing 5px gap');
  assert(!b.overflow&&b.animation==='none');
  if(mobile&&width<900)assert(b.badge.right<=b.share.left+.5,'badge does not cross into Share');
  if(mobile)await page.locator('#fexplicit').tap();else await page.locator('#fexplicit').click();
  await page.locator('#sheet.track-info .track-info-head h2').waitFor();assert.match(await page.locator('#sheet.track-info .track-info-head h2').innerText(),/Печальная/);
  await closeInfo();
  await select(1);await page.waitForFunction(()=>document.querySelector('#ft').classList.contains('name-overflow')&&getComputedStyle(document.querySelector('#ft .player-name-strip')).animationName==='mqroll');
  let l=await bounds();
  assert(l.visible&&Math.abs(l.badge.left-l.text.right-5)<=1.5,'marquee viewport and badge must stay adjacent without overlap');
  if(mobile&&width<900)assert(l.badge.right<=l.share.left+.5);
  await page.emulateMedia({reducedMotion:'reduce'});await page.waitForFunction(()=>getComputedStyle(document.querySelector('#ft .player-name-strip')).animationName==='none');
  l=await bounds();assert(l.badge.right<=l.button.right+.5);assert(l.badge.left>=l.text.right+3.5);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await select(2);await page.waitForFunction(()=>!document.querySelector('#fexplicit').classList.contains('show')&&!document.querySelector('#ft').classList.contains('name-overflow'));assert(!(await bounds()).visible);
  await select(3);await page.waitForFunction(()=>document.querySelector('#fexplicit').classList.contains('show')&&!document.querySelector('#ft').classList.contains('name-overflow'));
  const again=await bounds();if(!mobile&&width<900)assert(again.badge.left-again.first.right>30,'desktop layout remains unchanged after track change');else assert(Math.abs(again.badge.left-again.first.right-5)<=1.5,'last long title cannot leave the new short title stretched');
  assert.deepEqual(errors,[]);
  console.log('PASS',name,'short/long/reduced motion/badge click/track change');
 }finally{await page.close();}
}
(async()=>{
 const useWebKit=process.env.YMM_BADGE_ENGINE==='webkit',engine=useWebKit?webkit:chromium,exe=useWebKit?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;
 const browser=await engine.launch({headless:true,...(exe?{executablePath:exe}:{}),...(!useWebKit?{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});
 try{
  if(useWebKit){await profile(browser,'iphone-390',390,844,iphoneUA,true);await profile(browser,'iphone-375',375,812,iphoneUA,true);}
  else{await profile(browser,'iphone-390',390,844,iphoneUA,true);await profile(browser,'android-375',375,812,androidUA,true);await profile(browser,'desktop-1280',1280,800,desktopUA,false);await profile(browser,'desktop-narrow-390',390,844,desktopUA,false);await profile(browser,'landscape-844',844,390,iphoneUA,true);}
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
