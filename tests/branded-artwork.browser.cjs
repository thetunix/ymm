'use strict';
// Local fixtures only. A real WebView-style page renders the splash, catalog
// and player; no passwords, external services or playback writes are used.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright');
const {setup}=require('./mobile-home-stage.browser.cjs');
const root=path.join(__dirname,'..'),engine=process.env.YMM_TEST_ENGINE||'chromium';
const capture=process.env.YMM_BRAND_CAPTURES;
const missing='/img/track-fallback.png',albumFallback='/img/album-fallback.png',actual='/img/test-stage-a';
const audio=(id,title,cover)=>({id:String(id),title,artist:'YMM',durationMs:154000,albumId:'812',cover});
const tracks=[audio(101,'Без обложки',null),audio(102,'С обложкой',actual),audio(103,'Недоступная обложка','/img/absent-test-file.png')];
const album={id:'812',title:'Проверка обложек',artist:'YMM',cover:null,trackCount:3,type:'album'};
function equalAssets(){
 const read=name=>fs.readFileSync(path.join(root,'public',name));
 assert.deepEqual(read(missing),read(albumFallback),'media kinds share one neutral fallback');
 assert.notDeepEqual(read(missing),fs.readFileSync(path.join(root,'src-tauri/icons/icon.png')),'do not use the yellow launcher bitmap as artwork');
}
async function shot(pg,name){
 if(!capture)return;fs.mkdirSync(capture,{recursive:true});
 await pg.screenshot({path:path.join(capture,name+'.png')});
}
async function checkImg(locator,url,checkBrand=true){
 await locator.waitFor({state:'attached'});
 await locator.evaluate((el,needle)=>new Promise((resolve,reject)=>{
   function verify(){if(el.getAttribute('src')===needle&&el.complete&&el.naturalWidth){clearTimeout(timer);el.removeEventListener('load',verify);resolve();}}
   const timer=setTimeout(()=>reject(new Error('image not ready: '+el.getAttribute('src')+'; wanted '+needle)),6000);
   el.addEventListener('load',verify);verify();
 }),url);
 if(checkBrand)assert.deepEqual(await locator.evaluate(el=>[el.naturalWidth,el.naturalHeight]),[1024,1024]);
}
async function matchNativeShape(pg){
 const source=await pg.evaluate(async()=>{
  async function load(url){const im=new Image();im.src=url;await im.decode();return im;}
  const [mark,native,cover]=await Promise.all([load('/img/startup-logo.svg'),load('/fixtures/launcher.png'),load('/img/track-fallback.png')]);
  const c=document.createElement('canvas');c.width=c.height=1024;const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(native,0,0,1024,1024);const ref=ctx.getImageData(0,0,1024,1024).data;
  ctx.clearRect(0,0,1024,1024);ctx.drawImage(mark,187,192,640,640);
  const markPixels=ctx.getImageData(0,0,1024,1024).data;ctx.clearRect(0,0,1024,1024);ctx.drawImage(cover,0,0,1024,1024);
  const placeholder=ctx.getImageData(0,0,1024,1024).data;
  let bars=0,bad=0,badCover=0,notGray=0,color=false,gray=false;
  for(let i=0;i<ref.length;i+=4){const a=ref[i]>128,b=markPixels[i+3]>127;if(a)bars++;if(a!==b)bad++;
   if(a!==(placeholder[i]>111))badCover++;
   if(placeholder[i]!==placeholder[i+1]||placeholder[i+1]!==placeholder[i+2]||placeholder[i+3]!==255)notGray++;
   if(a&&placeholder[i]===150)gray=true;
   if(b&&markPixels[i]===255&&markPixels[i+1]===209&&markPixels[i+2]===20)color=true;}
  return {bars,bad,color,badCover,notGray,gray,paper:placeholder[0]};
 });assert.ok(source.bars>185000&&source.bad/source.bars<.01&&source.color&&source.badCover/source.bars<.01&&source.notGray===0&&source.paper===72&&source.gray,JSON.stringify(source));return source;
}
async function splash(browser,shader){
 const {ctx,pg}=await setup(browser,shader?'desktop':'iphone');try{
  await pg.route('**/fixtures/launcher.png',r=>r.fulfill({path:path.join(root,'src-tauri/icons/icon.png')}));
  await pg.emulateMedia({reducedMotion:'no-preference'});
  if(!shader)await pg.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(name,...args){if(name==='webgl2'&&this.closest('.startup-reveal'))return null;return original.call(this,name,...args);};});
  const base=new Date('2026-02-01T00:00:00Z');await pg.clock.install({time:base});await pg.clock.pauseAt(new Date(+base+5000));
  await pg.goto('https://ymm.test/');const mark=pg.locator('.startup-glass-fallback img');await mark.evaluate(i=>i.decode());
  const geometry=await matchNativeShape(pg);
  // Invoke real frames on the existing timeline; do not change production timing.
  await pg.clock.runFor(64);
  if(shader)assert.equal(await pg.locator('.startup-splash.with-shader').count(),1,'GPU reveal did not start');
  else assert.equal(await mark.isVisible(),true,'no-WebGL splash should still render the original mark');
  await pg.clock.runFor(940);
  await shot(pg,shader?'YMM-заставка-WebGL':'YMM-заставка-без-WebGL');
  await pg.clock.runFor(1400);assert.equal(await pg.locator('.startup-splash').count(),0);
  console.log('splash '+(shader?'WebGL':'CSS')+': mask delta '+geometry.bad+'/'+geometry.bars);
 }finally{await ctx.close();}
}
async function playlistAndPlayer(browser,profile){
 const {ctx,pg}=await setup(browser,profile);
 try{
  // The shared audio fixture is intentionally short. Do not let EOF skip the
  // selected track while its artwork and browser screenshots are being checked.
  await pg.addInitScript(()=>{HTMLMediaElement.prototype.play=()=>Promise.resolve();});
  await pg.route('**/api/album?**',r=>r.fulfill({json:{ok:true,album,items:tracks}}));
  await pg.route('**/api/library?**',r=>r.fulfill({json:{ok:true,items:tracks,total:tracks.length}}));
  await pg.route('**/api/playlist?**',r=>r.fulfill({json:{ok:true,items:tracks,total:tracks.length}}));
  await pg.goto('https://ymm.test/');await pg.locator('.home-quicks').waitFor();
  assert.equal(await pg.locator('.startup-splash').count(),0,'reduced motion is respected');
  await pg.evaluate(()=>openAlbum('812'));
  await checkImg(pg.locator('.album-cover').first(),albumFallback);
  // Album track rows intentionally omit per-track artwork in this view.
  await pg.evaluate(()=>document.fonts.ready);
  await shot(pg,'YMM-альбом-'+profile);
  await pg.evaluate(()=>{rememberPlaylist({id:'22:811',title:'Плейлист без обложки',count:3});return openPlaylist('22:811');});
  await checkImg(pg.locator('.album-cover,.lcov').first(),albumFallback);
  await pg.evaluate(()=>go('liked'));
  if(profile==='desktop')await checkImg(pg.locator('.liked-cover'),'/img/heart.png',false);
  await checkImg(pg.locator('.tr[data-id="101"] .tc'),missing);
  await checkImg(pg.locator('.tr[data-id="102"] .tc'),actual,false);
  await checkImg(pg.locator('.tr[data-id="103"] .tc'),missing);
  await shot(pg,'YMM-строки-'+profile);
  await pg.locator('.tr[data-id="101"] .tcbox').click();await checkImg(pg.locator('#bcov'),missing);
  await pg.evaluate(()=>openFull(false));await checkImg(pg.locator('#fcov'),missing);
  await shot(pg,'YMM-плеер-'+profile);
  await pg.evaluate(()=>{closeFull();openSheet(cur_track());});await checkImg(pg.locator('#sheet .sh-h img'),missing);
  await pg.evaluate(()=>closeSheet());
  await pg.evaluate(t=>{queue=[t];qi=0;updateNow();},tracks[1]);await checkImg(pg.locator('#bcov'),actual,false);
  await checkImg(pg.locator('#fcov'),actual,false);
  console.log(profile+': album + playlist + absent + 404 + real image + mini/full player + sheet + switching PASS');
 }finally{await ctx.close();}
}
(async()=>{equalAssets();const browser=await pw[engine].launch(engine==='chromium'?{executablePath:process.env.YMM_CHROMIUM,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}:{executablePath:process.env.YMM_WEBKIT});try{
 if(engine==='chromium')await splash(browser,true);await splash(browser,false);
 for(const profile of ['desktop','iphone'])await playlistAndPlayer(browser,profile);
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
