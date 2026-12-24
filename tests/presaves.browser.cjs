'use strict';
// Browser entry points. All traffic is intercepted before it can leave the fixture.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const engine=process.env.YMM_PRESAVE_BROWSER||'chromium',browserType=require(process.env.YMM_PLAYWRIGHT||'playwright')[engine];
const root=path.resolve(process.env.YMM_PRESAVE_UI_ROOT||path.join(__dirname,'../public')),plain={id:'80321',name:'Тестовый исполнитель'};
const sample={id:'812345',title:'Тестовый анонс',type:'single',artist:plain.name,artistId:plain.id,artistList:[plain],releaseDate:'2030-10-24T21:00:00Z',cover:'/fixtures/presave-cover.svg',explicit:true};
const prior={...sample,id:'700',title:'Старый альбом',releaseDate:'2020-01-01',available:true};
const recentHistory=[
  {...prior,id:'701',title:'Релиз на границе окна',releaseDate:'2030-09-25T21:00:00Z'},
  {...prior,id:'702',title:'За границей окна',releaseDate:'2030-09-25T20:59:59Z'},
  {...prior,id:'703',title:'Дата неизвестна',releaseDate:''},
  {...prior,id:'704',title:'Будущая дата',releaseDate:'2030-10-25T21:00:00Z'},
  {...prior,id:'705',title:'Релиз ещё недоступен',releaseDate:'2030-10-24',available:false}
];
// DOM visibility and Playwright click alone missed the old photo gradient: it covered
// title, artwork and button, but its pointer-events:none still passed interaction checks.
async function assertPaint(page,card){
 await card.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await card.locator('.ymm-presave-art img').evaluate(i=>i.decode());
 await page.evaluate(()=>document.fonts.ready);
 const snap=async()=>(await card.screenshot({animations:'disabled'})).toString('base64');
 const before=await snap(),checks={};
 for(const [part,selector] of [['cover','.ymm-presave-art'],['title','strong'],['heart','[data-presave-action] svg'],['date','.ymm-presave-date']]){
   const element=card.locator(selector).first();
   await element.evaluate(el=>el.style.visibility='hidden');
   let after;try{after=await snap();}finally{await element.evaluate(el=>el.style.removeProperty('visibility'));}
   const score=await page.evaluate(async pair=>{
     const buffers=await Promise.all(pair.map(async bytes=>{const img=new Image();img.src='data:image/png;base64,'+bytes;await img.decode();
       const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);return ctx.getImageData(0,0,c.width,c.height).data;}));
     const [a,b]=buffers;let altered=0;for(let i=0;i<a.length;i+=4)if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>30)altered++;return altered;
   },[before,after]);
   assert.ok(score>({cover:1300,title:45,heart:25,date:60}[part]),part+' did not paint ('+score+' pixels)');checks[part]=score;
 }
 return checks;
}
async function run(browser,width){
 const page=await browser.newPage({viewport:{width,height:900},timezoneId:width<900?'Asia/Tokyo':'America/Los_Angeles',locale:'ru-RU',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true}:{})}),writes=[],media=[],errors=[],albums=[],details=[],listCalls=[];
 let selected=false,release=false,sparse=false,denied=0,selectionKnown=true,delayMutation=null,delayList=null,readError=0;
 const upcoming=()=>({...sample,...(sparse?{title:'',cover:null,releaseDate:''}:{}),upcoming:true,available:false,presaved:selectionKnown?selected:null});
 const official=()=>({...sample,available:true});
 page.on('pageerror',e=>errors.push(String(e)));
 try{
  await page.route('**/*',async r=>{
    const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
    if(r.request().resourceType()==='media'||p.startsWith('/api/stream')||p.startsWith('/api/download')){media.push(p);return r.abort();}
    if(u.hostname==='raw.githubusercontent.com'&&p.endsWith('.json'))return r.fulfill({json:{},headers:{'access-control-allow-origin':'*'}});
    if(u.hostname!=='ymm.test')return r.abort();
    if(p==='/fixtures/presave-cover.svg'||p==='/api/img'&&u.search.includes('presave-cover'))return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#d32444"/><path d="M0 5L155 160" stroke="#57b9ac" stroke-width="24"/></svg>'});
    if(p==='/api/img')return r.fulfill({path:path.join(root,'img/heart.png')});
    if(p==='/api/vibe-shader')return r.fulfill({path:path.join(root,'js/vibe-shader.json')});
    if(p==='/api/presaves'){
      assert.equal(u.searchParams.get('account'),'42');
      if(m==='GET'){
        listCalls.push(1);const snapshot=release?{upcoming:[],released:[official(),prior,...recentHistory]}:{upcoming:selected?[{...upcoming(),presaved:true}]:[],released:[]};
        if(delayList){const d=delayList;delayList=null;await d;}
        if(readError)return r.fulfill({status:readError,json:{ok:false,error:'Тест: доступ ограничен'}});
        return r.fulfill({json:{ok:true,...snapshot}});
      }
      assert.equal(u.searchParams.get('id'),sample.id);writes.push(m);
      if(delayMutation){const d=delayMutation;delayMutation=null;await d;}
      if(denied)return r.fulfill({status:denied,json:{ok:false,error:'Региональное ограничение пресейва'}});
      selected=m==='POST';return r.fulfill({json:{ok:true,id:sample.id,presaved:selected}});
    }
    if(p==='/api/artist'){
      details.push(u.searchParams.get('id'));
      return r.fulfill({json:{ok:true,info:{artist:plain,upcomingAlbum:release?null:upcoming(),albums:release?[official(),prior]:[prior],popularTracks:[],alsoAlbums:[],similar:[]}}});
    }
    if(p==='/api/album'){
      albums.push(u.searchParams.get('id'));return r.fulfill({json:{ok:true,album:release?official():upcoming(),items:[]}});
    }
    if(p.startsWith('/api/')){
      const data={'/api/me':{me:{uid:'42',name:'Тест'},stats:{}},'/api/artist/familiar':{collection:[],wave:[]},'/api/collection/albums':{items:[prior]},'/api/searchall':{albums:[upcoming()],artists:[],tracks:[]}}[p]||{items:[],ids:[],blocks:[],hasMore:false};
      return r.fulfill({json:{ok:true,...data}});
    }
    const filename=path.join(root,p==='/'?'app.html':p);
    return r.fulfill(fs.existsSync(filename)&&fs.statSync(filename).isFile()?{path:filename}:{status:404});
  });
  await page.goto('https://ymm.test/');await page.waitForSelector('.home-quicks');
  await page.evaluate(id=>openArtist(id),plain.id);
  const card=page.locator('#artRelease [data-presave-card]'),btn=card.getByRole('button');
  await card.waitFor();assert.match(await card.innerText(),/25 октября 2030/);
  assert.equal(await btn.getAttribute('aria-pressed'),'false');assert.equal(await card.locator('a,[onclick]').count(),0);
  assert.equal(await page.locator('#artRelease h2').innerText(),'Предстоящий релиз');
  const cover=card.locator('.ymm-presave-art'),coverBox=await cover.boundingBox(),buttonBox=await btn.boundingBox();
  assert.ok(buttonBox.width>=44&&buttonBox.height>=44);assert.ok(Math.abs(coverBox.width-coverBox.height)<1);
  assert.equal(await card.locator('.explicit-ic').count(),1);
  assert.equal((await btn.innerText()).trim(),'','no extra text badge on top of artwork');
  assert.equal(await card.locator('.ymm-presave-lock[aria-hidden="true"] svg').count(),1);
  // A sparse DIFFERENT ID must never reuse the previous cover/title (even on the same artist).
  const blank=await page.evaluate(a=>{const t=document.createElement('template');t.innerHTML=ymmPresaves.card({...a,id:'981234',title:'',cover:null});const el=t.content;
    return [el.querySelector('strong').textContent,!!el.querySelector('.ymm-presave-art img'),!el.querySelector('[aria-label="Обложка пока недоступна"]').hidden];},upcoming());
  assert.deepEqual(blank,['Название пока не указано',false,true]);
  if(width<900){
    assert.equal(await page.locator('.artist-mobile-hero [data-presave-card]').count(),0);
    assert.ok(Math.abs(coverBox.width-80)<1);assert.ok(Math.abs(coverBox.x-16)<2);
    assert.ok(buttonBox.x>coverBox.x+coverBox.width);assert.ok(!(await card.innerText()).includes(plain.name));
    assert.deepEqual(await page.locator('#artRelease').evaluate(el=>[el.previousElementSibling.className,el.nextElementSibling.className]),['artist-mobile-hero','artist-mobile-body']);
  }else{
    assert.equal(await card.locator('.art-release-art').count(),1);
    // Compare the actual release template's square in this exact column at the same breakpoint.
    const expected=await card.evaluate((el,a)=>{const probe=document.createElement('div');probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none';probe.innerHTML=artistReleaseCard({...a,available:true});el.parentElement.append(probe);
      try{return probe.querySelector('.art-release-art').getBoundingClientRect().width;}finally{probe.remove();}},sample);
    assert.ok(coverBox.width>=150&&Math.abs(expected-coverBox.width)<1);
  }
  assert.deepEqual(await page.evaluate(()=>['2026-12-24T21:00:00Z','2026-12-25T00:00:00+03:00','2026-12-25','2026-12-25T00:00:00','2026-12-24T20:59:59Z','2026-12-24','2026-02-31','unknown'].map(ymmPresaves.dateLabel)),
    ['выйдет 25 декабря 2026','выйдет 25 декабря 2026','выйдет 25 декабря 2026','выйдет 25 декабря 2026','выйдет 24 декабря 2026','выйдет 24 декабря 2026','Дата выхода пока не объявлена','Дата выхода пока не объявлена']);
  const paint=await assertPaint(page,card);
  // A verified, but now broken, cover must yield an actual visible branded cover, not a broken
  // image forced visible by the desktop album template's display:block!important rule.
  const realImg=cover.locator('img'),placeholder=cover.locator('.ymm-presave-placeholder');
  await realImg.evaluate(img=>{img.src='/fixtures/no-such-art.png';});
  await placeholder.waitFor({state:'visible'});assert.match(await placeholder.evaluate(e=>getComputedStyle(e).backgroundImage),/album-fallback\.png/);assert.equal(await realImg.isVisible(),false);
  const nb=await placeholder.boundingBox(),cb=await cover.boundingBox();
  assert.ok(Math.abs(nb.y-cb.y)<1&&Math.abs(nb.width-cb.width)<1&&Math.abs(nb.height-cb.height)<1);
  await realImg.evaluate((img,src)=>{img.hidden=false;img.nextElementSibling.hidden=true;img.src=src;return img.decode();},sample.cover);
  await card.locator('strong').click();await page.evaluate(id=>{openAlbum(id);playAlbum(id);},sample.id);
  assert.deepEqual(albums,[]);assert.deepEqual(writes,[]);
  // Repeated clicks while one request is outstanding cannot send another mutation or optimistic success.
  let unblock;delayMutation=new Promise(r=>unblock=r);
  if(width<900)await btn.tap();else{await btn.focus();await page.keyboard.press('Enter');}
  await page.waitForFunction(()=>document.querySelector('[data-presave-action]').disabled);
  await page.evaluate(()=>document.querySelector('[data-presave-action]').click());
  assert.equal(await btn.getAttribute('aria-pressed'),'false');unblock();
  await page.waitForFunction(()=>document.querySelector('[data-presave-action]').getAttribute('aria-pressed')==='true');
  assert.deepEqual(writes,['POST']);assert.equal(selected,true);
  const heartColor=await btn.locator('svg').evaluate(el=>getComputedStyle(el).fill);
  assert.match(heartColor,/^rgb\(255,\s*(56|72),\s*(63|78)\)$/);
  // A sparse refresh of precisely this ID cannot discard the verified title, artwork or day.
  sparse=true;await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/artist'),page.evaluate(()=>window.dispatchEvent(new Event('focus')))]);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal(await card.locator('strong').innerText(),sample.title);assert.ok(await cover.locator('img').getAttribute('src'));assert.match(await card.innerText(),/25 октября 2030/);sparse=false;
  // A 451 preserves selection and serves an honest error.
  denied=451;await btn.click();await page.waitForFunction(()=>!document.querySelector('[data-presave-action]').disabled);
  assert.equal(await btn.getAttribute('aria-pressed'),'true');assert.equal(selected,true);denied=0;
  // Collection membership is server state, and refreshes after explicit removal.
  await page.evaluate(()=>go('collection'));
  const saved=page.locator('.desktop-collection [data-presave-action]');await saved.waitFor();assert.equal(await saved.getAttribute('aria-pressed'),'true');
  await saved.click();await page.getByText('Пока нет предстоящих релизов в пресейвах.').waitFor();
  assert.equal(selected,false);assert.deepEqual(writes,['POST','DELETE','DELETE']);
  // Unknown is not false: after an error the retry button reads, it cannot write.
  selectionKnown=false;readError=403;
  await page.reload();await page.evaluate(id=>openArtist(id),plain.id);await card.waitFor();
  await page.getByRole('button',{name:'Проверить, сохранён ли релиз'}).waitFor();
  const count=writes.length;await btn.click();assert.equal(writes.length,count);
  readError=0;await btn.click();await page.getByRole('button',{name:'Сохранить релиз при выходе'}).waitFor();
  await btn.click();await page.waitForFunction(()=>document.querySelector('[data-presave-action]').getAttribute('aria-pressed')==='true');selectionKnown=true;
  // After restart the original account's true selection is reflected.
  await page.reload();await page.evaluate(id=>openArtist(id),plain.id);await card.waitFor();
  assert.equal(await btn.getAttribute('aria-pressed'),'true');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await card.waitFor();assert.deepEqual(albums,[]);
  // Freeze the browser wall clock at the actual release date. Keep timers real.
  await page.clock.setFixedTime(new Date('2030-10-25T12:00:00Z'));
  release=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const unlocked=page.locator(width<900?'#artRelease .artist-mob-release button':'#artRelease .art-release').filter({hasText:sample.title});
  await unlocked.waitFor();assert.equal(await card.count(),0);assert.deepEqual(albums,[]);await unlocked.click();
  await page.waitForSelector('.album-page');assert.ok(albums.includes(sample.id));
  await page.evaluate(()=>go('collection'));await page.getByRole('heading',{name:'Уже вышли'}).waitFor();
  const releasedShelf=page.locator('.desktop-collection section').filter({has:page.getByRole('heading',{name:'Уже вышли',exact:true})});
  assert.deepEqual(await releasedShelf.locator('[data-album]').evaluateAll(nodes=>nodes.map(el=>el.dataset.album)),['812345','701']);
  assert.match(await releasedShelf.innerText(),/Релиз ещё недоступен/);
  const favoriteShelf=page.locator('.desktop-collection section').filter({has:page.getByRole('button',{name:/Любимые альбомы/})});
  await favoriteShelf.locator('[data-album="700"]').waitFor(); // historical likes are not filtered
  await page.clock.setFixedTime(new Date('2030-10-26T12:00:00Z'));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await releasedShelf.locator('[data-album="701"]').waitFor({state:'detached'});
  assert.equal(await releasedShelf.locator('[data-album="812345"]').count(),1);
  // A standalone catalog card also refreshes itself without requesting the prerelease track list.
  release=false;await page.evaluate(a=>{document.getElementById('content').innerHTML=albumCard(a);},upcoming());
  await page.locator('#content [data-presave-card]').waitFor();const beforeCatalog=albums.length;
  release=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.locator('#content [data-album="812345"]').waitFor();assert.equal(albums.length,beforeCatalog);
  await page.evaluate(()=>go('collection'));await page.getByRole('heading',{name:'Уже вышли'}).waitFor();
  // Switch account during a delayed read: no old private shelf is displayed or mutated.
  release=false;selected=true;let doneRead;delayList=new Promise(r=>doneRead=r);
  const n=listCalls.length;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(()=>true);for(let i=0;listCalls.length===n&&i<50;i++)await new Promise(r=>setTimeout(r,10));
  assert.ok(listCalls.length>n);await page.evaluate(()=>{me={uid:'43',name:'Другой'};window.dispatchEvent(new Event('focus'));});doneRead();
  await page.waitForFunction(()=>{const el=document.querySelector('[data-presave-owner="42"]');return !el||el.hidden;});
  assert.equal(await page.locator('[data-presave-owner="42"]:visible').count(),0);
  assert.deepEqual(media,[]);assert.deepEqual(errors,[]);console.log(engine,width+'px: actual paint',paint,'; announcement, date, add/remove, failure/retry, account change and release handoff passed.');
 }finally{await page.close();}
}
if(require.main===module)(async()=>{const browser=await browserType.launch({executablePath:engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM});try{for(const width of [1440,390,320])await run(browser,width);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
