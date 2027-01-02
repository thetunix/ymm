'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {launchChromium}=require('./helpers/browser.cjs');
const root=path.join(__dirname,'../public'),art='/img/fixture-minibar.svg';
const credits=names=>names.map((name,i)=>({id:String(51+i),name,cover:art}));
const pizza=credits(['5mewmet','SEXBOMBA31','babypills']),gena=credits(['Джарахов','Тилэкс','Big Russian Boss','Fixture additional collaborator']);
const longTitle='A very long track title with more than thirty-two characters '+('and another phrase '.repeat(5)).trim();
const mk=(id,title,artistList,explicit=true)=>({id,title,artist:artistList.map(a=>a.name).join(', '),artistList,artistId:artistList[0].id,cover:art,durationMs:120000,available:true,explicit});
const tracks=[mk('101','pizza from italia',pizza),mk('102','Гена Букин',gena),mk('103',longTitle,[pizza[0]]),mk('104','Short',[pizza[0]],false)];
const fixture='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#817247"/><circle cx="128" cy="128" r="80" fill="#fcd991"/><path d="M20 200L210 32l4 204Z" fill="#8ac0ba"/></svg>';
(async()=>{const browser=await launchChromium();try{
 const page=await browser.newPage({viewport:{width:940,height:800},userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',reducedMotion:'no-preference',serviceWorkers:'block'});
 await page.addInitScript(()=>{window.ymmDesktop={setWindowMaterial:async()=>({ok:true})};});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',r=>{const u=new URL(r.request().url()),p=u.pathname;if(u.hostname!=='ymm.test')return r.abort();if(p===art)return r.fulfill({body:fixture,contentType:'image/svg+xml'});if(p==='/api/artist')return r.fulfill({json:{ok:true,info:{artist:[...pizza,...gena].find(a=>a.id===u.searchParams.get('id'))||pizza[0],popularTracks:tracks,albums:[],similar:[]}}});if(p.startsWith('/api/'))return r.fulfill({json:p==='/api/me'?{ok:true,me:{uid:'qa'},stats:{}}:{ok:true,items:[],ids:[],tracks:[],albums:[],artists:[],blocks:[]}});const f=path.join(root,p==='/'?'app.html':p);return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});});
 await page.goto('https://ymm.test/');await page.waitForSelector('.home-quicks');await page.waitForSelector('.startup-splash',{state:'detached'});await page.evaluate(items=>{queue=items;queueNatural=queue.slice();qi=0;updateNow();},tracks);await page.evaluate(()=>document.fonts.ready);
 const select=async i=>{await page.evaluate(i=>{qi=i;updateNow();},i);await page.waitForFunction(title=>document.querySelector('#bt')?.title===title||document.querySelector('#bt')?.textContent===title,tracks[i].title);};
 const size=async width=>{await page.setViewportSize({width,height:800});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));if(width>=900)await page.waitForFunction(()=>document.querySelector('#bar .binfo').classList.contains('mini-meta-fitted'));};
 const measure=()=>page.evaluate(()=>{const q=s=>document.querySelector(s),box=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width};},bar=q('#bar'),meta=q('#bar .bmeta'),title=q('#bt'),artists=q('#ba .bar-artist-link'),explicit=q('#bexplicit'),center=q('#bar .bctr');const b=box(bar),controls=Array.from(q('#bar .btns').querySelectorAll('button')).concat(Array.from(q('#bar .bright').querySelectorAll('button')));return{bar:b,meta:box(meta),title:{...box(title),client:title.clientWidth,scroll:title.scrollWidth,raw:title.textContent,tip:title.title,ellipsis:getComputedStyle(title).textOverflow,animation:getComputedStyle(title).animationName,aria:title.closest('button').getAttribute('aria-label')},artist:{...box(artists),client:artists.clientWidth,scroll:artists.scrollWidth,raw:artists.textContent,tip:artists.title,ellipsis:getComputedStyle(artists).textOverflow,animation:getComputedStyle(artists).animationName},badge:{...box(explicit),visible:getComputedStyle(explicit).display!=='none'},center:box(center),controls:controls.map(el=>{const r=box(el),hit=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);return{...r,hit:el===hit||el.contains(hit)};})};});
 const fixedGeometry=()=>page.evaluate(()=>{
  const info=document.querySelector('#bar .binfo'),bar=document.querySelector('#bar');
  const nodes=[...bar.querySelectorAll('.bcover,#bcov,.bctr,.btns,.bright,.btns button,.bright button,.bctr .prog')];
  const snapshot=()=>nodes.map(el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height];});
  const fitted=snapshot(),width=info.style.getPropertyValue('--mini-meta-width');
  info.classList.remove('mini-meta-fitted');info.style.removeProperty('--mini-meta-width');const base=snapshot(),baseMeta=info.querySelector('.bmeta').getBoundingClientRect().width;
  info.style.setProperty('--mini-meta-width',width);info.classList.add('mini-meta-fitted');
  const m=info.querySelector('.bmeta').getBoundingClientRect(),edge=Math.min(...nodes.filter(el=>el.matches('.btns button,.bright button,.bctr .prog')).map(el=>el.getBoundingClientRect()).filter(r=>r.width&&r.height&&r.bottom+2>m.top&&r.top-2<m.bottom).map(r=>r.left));
  return {fitted,base,baseMeta,metadata:m.width,clearance:edge-m.right};
 });
 for(const style of [1,0]){
  await page.evaluate(style=>setSetting('desktopBarStyle',style),style);
  for(const w of [900,940,1024,1200,1264,1312,1313,1440,1499,1500,1501,1920]){
   await size(w);await select(0);const m=await measure(),g=await fixedGeometry();if(w===940)assert(Math.abs(m.bar.width-716)<1.5,'viewport 940 must represent actual 716px bar');if(w===1264)assert(Math.abs(m.bar.width-1040)<1.5,'viewport1264 must represent actual 1040px bar');
   assert.deepEqual(g.fitted,g.base,`cover/transport/right controls moved at ${w}, style ${style}`);assert(g.clearance>=7.8,`metadata overlaps nearest fixed control at ${w}`);assert(g.metadata>=g.baseMeta-1);
   assert.equal(m.artist.raw,pizza.map(a=>a.name).join(', '));assert.equal(m.artist.tip,m.artist.raw);assert.equal(m.title.raw,tracks[0].title);assert(m.badge.visible&&m.badge.left>=m.title.right&&m.badge.right<=m.meta.right+1);
   assert.equal(m.artist.ellipsis,'ellipsis');assert.equal(m.artist.animation,'none');assert.equal(m.title.ellipsis,'ellipsis');
   assert(await page.evaluate(()=>{const a=document.querySelector('#ba .bar-artist-link'),r=a.getBoundingClientRect(),hit=document.elementFromPoint(r.right-2,(r.top+r.bottom)/2);return a.contains(hit);}),`extended artist text must stay clickable at ${w}, style ${style}`);
   if(w===1264&&style===1)assert(m.artist.scroll<=m.artist.client+1&&m.title.scroll<=m.title.client+1&&g.metadata>=265,'actual bar1040 has enough existing whitespace');
   if(w===940&&style===1)assert(m.artist.scroll>m.artist.client&&g.metadata>=108,'716 must ellipsize artist, not shift buttons');
   if(w===1920)assert(m.artist.scroll<=m.artist.client+1&&m.title.scroll<=m.title.client+1);
   assert.equal(m.controls.length,11);for(const r of m.controls)assert(r.width>0&&r.left>=m.bar.left&&r.right<=m.bar.right&&r.hit,`control remains inside bar and clickable at ${w}, style ${style}`);
   assert(await page.evaluate(style=>{const el=document.querySelector(style?'#bar .desktop-bar-seek':'#seek'),r=el.getBoundingClientRect(),hit=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);return r.width>0&&r.height>0&&el.contains(hit);},style),`seek remains hittable at ${w}, style ${style}`);
  }
 }
 await page.evaluate(()=>setSetting('desktopBarStyle',1));await size(1264);await select(1);const longArtist=await measure();assert(longArtist.title.scroll<=longArtist.title.client+1&&longArtist.artist.scroll>longArtist.artist.client);assert.equal(longArtist.artist.ellipsis,'ellipsis');assert.equal(longArtist.artist.animation,'none');assert.equal(longArtist.artist.tip,gena.map(a=>a.name).join(', '));
 // The clipped label remains one real clickable button with all credits.
 await page.locator('#ba .bar-artist-link').click({position:{x:longArtist.artist.width-4,y:6}});await page.locator('.artist-credits-list').waitFor();assert.equal(await page.locator('.artist-credit-row').count(),gena.length);await page.locator('.artist-credit-row').nth(1).click();await page.waitForURL(/#artist\/52$/);
 await select(2);let m=await measure();assert(m.title.scroll>m.title.client);assert.equal(m.title.ellipsis,'ellipsis');assert.equal(m.title.animation,'none');assert.equal(m.title.raw,longTitle);assert.equal(m.title.tip,longTitle);assert.equal(m.title.aria,longTitle);assert(m.badge.visible&&m.badge.left>=m.title.right&&m.badge.right<=m.meta.right+1);
 // No 32-character hard cutoff on desktop, even after a resize. The title
 // still opens the fullscreen player, whose overflow animation is unchanged.
 await size(2560);m=await measure();assert.equal(m.title.raw,longTitle);await page.locator('#bt').click();await page.locator('#full.on').waitFor();await page.waitForFunction(()=>document.querySelector('#ft').classList.contains('name-overflow'));assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('#ft .player-name-strip')).animationName),'mqroll');await page.evaluate(()=>closeFull());
 await size(390);await page.waitForFunction(()=>document.querySelector('#bt').textContent.endsWith('...'));assert.equal(await page.locator('#bt').innerText(),longTitle.slice(0,32).trimEnd()+'...');assert.equal(await page.locator('#bar .bctr').isVisible(),false);await page.waitForFunction(()=>!document.querySelector('#bar .binfo').classList.contains('mini-meta-fitted'));await size(940);await page.waitForFunction(title=>document.querySelector('#bt').textContent===title,longTitle);
 await select(3);m=await measure();assert(!m.badge.visible);assert(m.title.client<100);assert.equal(m.artist.raw,pizza[0].name);await page.locator('#ba .bar-artist-link').click();await page.waitForURL(/#artist\/51$/);
 assert.deepEqual(errors,[]);console.log('PASS desktop mini-player: bar716/1040, exact fixed cover/control positions, real ellipsis/ARIA/hover, all controls, artist chooser/single route, fullscreen marquee/mobile unchanged; both desktop styles and 12 widths');
 }finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1;});
