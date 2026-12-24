'use strict';
// Browser entry points. All traffic is intercepted before it can leave the fixture.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const engine=process.env.YMM_PRESAVE_BROWSER||'chromium',browserType=require(process.env.YMM_PLAYWRIGHT||'playwright')[engine];
const root=path.resolve(process.env.YMM_PRESAVE_UI_ROOT||path.join(__dirname,'../public')),plain={id:'80321',name:'Тестовый исполнитель'};
const sample={id:'812345',title:'Тестовый анонс',type:'single',artist:plain.name,artistId:plain.id,artistList:[plain],releaseDate:'2030-10-24T21:00:00Z',cover:'/fixtures/presave-cover.svg',explicit:true};
const prior={...sample,id:'700',title:'Старый альбом',releaseDate:'2020-01-01',available:true};
// Realistic shape: liked albums mixed with prior pre-saves, some lacking availability.
const pastCatalog=[
 ['901','Две стороны неба','Бумажный город','album','#354bb6','#9ee5df'],
 ['902','Северный ветер','Линии','single','#141721','#ce81f1'],
 ['903','Жёлтый сад','Линии','album','#e7c713','#5d3c13'],
 ['904','После дождя','Бумажный город','album','#46312b','#ef8264'],
 ['905','Перегон','Спутник','single','#d23443','#241b29']
].map(([id,title,artist,type,ink,accent],i)=>({id,title,artist,type,cover:'/fixtures/art-'+i+'.svg',releaseDate:'2024-12-24',explicit:i===1,ink,accent}));
function albumArtwork(i){
 const a=pastCatalog[i],shape=[
 '<g fill="none" stroke-width="2">'+Array.from({length:10},(_,i)=>'<circle cx="125" cy="112" r="'+(12+i*13)+'"/>').join('')+'</g>',
 '<g fill="none" stroke-width="5">'+Array.from({length:7},(_,i)=>'<path d="M-25 '+(i*22)+' Q90 '+(196+i*6)+' 225 '+(i*20)+'"/>').join('')+'</g>',
 '<g fill="none" stroke-width="22"><path d="M10 250L40 100l42 35 45-121 70-41"/><path d="M95 250l25-74 67-52"/></g>',
 '<g fill="none" stroke-width="3">'+Array.from({length:8},(_,i)=>'<ellipse cx="'+(100+i*4)+'" cy="90" rx="'+(22+i*12)+'" ry="'+(70+i*11)+'" transform="rotate(-32 105 100)"/>').join('')+'</g>',
 '<path d="M-32 160l188-198h60L12 170zm60 85L243 21v67L109 245z"/>'
 ][i];
 return '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><defs><linearGradient id="b" x2="1" y2="1"><stop stop-color="'+a.ink+'"/><stop offset="1" stop-color="'+a.accent+'"/></linearGradient></defs><rect width="200" height="200" fill="url(#b)"/><g stroke="'+a.accent+'" fill="'+a.ink+'">'+shape+'</g></svg>';
}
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
 let selected=false,release=false,rights=true,sparse=false,denied=0,selectionKnown=true,delayMutation=null,delayList=null,readError=0;
 const upcoming=()=>({...sample,...(sparse?{title:'',cover:null,releaseDate:''}:{}),upcoming:true,available:false,presaved:selectionKnown?selected:null});
 const official=()=>({...sample,available:rights});
 page.on('pageerror',e=>errors.push(String(e)));
 try{
  await page.route('**/*',async r=>{
    const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
    if(r.request().resourceType()==='media'||p.startsWith('/api/stream')||p.startsWith('/api/download')){media.push(p);return r.abort();}
    if(u.hostname==='raw.githubusercontent.com'&&p.endsWith('.json'))return r.fulfill({json:{},headers:{'access-control-allow-origin':'*'}});
    if(u.hostname!=='ymm.test')return r.abort();
    const artwork=/art-([0-4])\.svg/.exec(p==='/api/img'?decodeURIComponent(u.search):p);
    if(artwork)return r.fulfill({contentType:'image/svg+xml',body:albumArtwork(Number(artwork[1]))});
    if(p==='/fixtures/presave-cover.svg'||p==='/api/img'&&u.search.includes('presave-cover'))return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#d32444"/><path d="M0 5L155 160" stroke="#57b9ac" stroke-width="24"/></svg>'});
    if(p==='/api/img')return r.fulfill({path:path.join(root,'img/heart.png')});
    if(p==='/api/vibe-shader')return r.fulfill({path:path.join(root,'js/vibe-shader.json')});
    if(p==='/api/presaves'){
      assert.equal(u.searchParams.get('account'),'42');
      if(m==='GET'){
        listCalls.push(1);const wasSaved=[{...pastCatalog[1],cover:null}, {...pastCatalog[2],available:false},pastCatalog[3],{...pastCatalog[4],available:true}];
        const snapshot=release?{upcoming:[],released:[...wasSaved,official()]}:{upcoming:selected?[{...upcoming(),presaved:true}]:[],released:wasSaved};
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
      const id=u.searchParams.get('id');albums.push(id);return r.fulfill({json:{ok:true,album:pastCatalog.find(a=>a.id===id)||(release?official():upcoming()),items:[]}});
    }
    if(p.startsWith('/api/')){
      const data={'/api/me':{me:{uid:'42',name:'Тест'},stats:{}},'/api/collection/albums':{items:[pastCatalog[0],{...pastCatalog[1],id:Number(pastCatalog[1].id)}]},'/api/artist/familiar':{collection:[],wave:[]},'/api/searchall':{albums:[upcoming()],artists:[],tracks:[]}}[p]||{items:[],ids:[],blocks:[],hasMore:false};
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
  if(process.env.YMM_COLLECTION_SNAPS){
    // Use the app's own solid material in headless Chrome: no Windows compositor behind acrylic.
    await page.evaluate(()=>setSetting('desktopMaterial',0));
    const dismiss=page.locator('#toast.on .toast-close');if(await dismiss.isVisible())await dismiss.click();
  }
  const nav=page.locator('.navi[data-v="collection"]');
  if(await nav.isVisible())await nav.click();else await page.evaluate(()=>go('collection'));
  const shelf=page.locator('.desktop-collection section').filter({has:page.getByRole('heading',{name:'Любимые альбомы'})}),row=shelf.locator('.dc-album-row');
  const albumsTab=shelf.getByRole('button',{name:'Альбомы',exact:true}),nextTab=shelf.getByRole('button',{name:'Будущие релизы',exact:true});
  await row.locator('[data-album="905"]').waitFor();assert.equal(await albumsTab.getAttribute('aria-pressed'),'true');
  assert.equal(await page.getByRole('heading',{name:'Будущие релизы'}).count(),0);
  assert.deepEqual(await row.locator('.album-card .card-name').allTextContents(),pastCatalog.map(a=>a.title));
  assert.equal(await row.locator('[data-presave-action]').count(),0);assert.doesNotMatch(await shelf.innerText(),/Релиз вышел|Недоступен для воспроизведения|Уже вышли/);
  assert.equal(await row.locator('[data-album="902"] .explicit-ic').count(),1);assert.equal(await row.locator('[data-album="902"] .card-art img').getAttribute('src'),pastCatalog[1].cover);
  for(const id of ['902','903','904'])assert.equal(await row.locator('[data-album="'+id+'"] .cc.play').count(),0);
  assert.equal(await row.locator('[data-album="905"] .cc.play').count(),1);
  const artBoxes=await row.locator('.card-art').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return [r.width,r.height];}));
  assert.ok(artBoxes.every(([w,h])=>w>120&&Math.abs(w-h)<2));
  if(process.env.YMM_COLLECTION_SNAPS&&(width===1440||width===390)){
    fs.mkdirSync(process.env.YMM_COLLECTION_SNAPS,{recursive:true});
    await shelf.evaluate(el=>{el.scrollIntoView({block:'start',behavior:'instant'});const c=document.getElementById('content');c.scrollTop=c.scrollHeight;});await row.locator('.card-art img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));await page.evaluate(()=>document.fonts.ready);
    await page.mouse.move(1,1);await shelf.screenshot({path:path.join(process.env.YMM_COLLECTION_SNAPS,'albums-'+width+'.png'),animations:'disabled'});
  }
  // Denied catalog playback doesn't make a published album cease to be an album.
  await row.locator('[data-album="903"] .card-name').click();await page.locator('.album-page[data-album-id="903"]').waitFor();
  assert.equal(albums.pop(),'903');assert.deepEqual(media,[]);
  await page.evaluate(()=>go('collection'));await nextTab.click();
  const saved=row.locator('[data-presave-action]');await saved.waitFor();assert.equal(await saved.getAttribute('aria-pressed'),'true');
  assert.equal(await row.locator('[data-album]').count(),0);
  const pendingCard=row.locator('.dc-upcoming-album');
  const pendingBox=await pendingCard.locator('.card-art').boundingBox();
  assert.ok(Math.abs(pendingBox.width-artBoxes[0][0])<1&&Math.abs(pendingBox.height-artBoxes[0][1])<1,'future artwork must be exactly the size of a regular album cover');
  assert.equal(await pendingCard.locator('a,[onclick],.cc.play').count(),0);
  assert.equal(await pendingCard.locator('.ymm-presave-lock svg').count(),1);
  assert.match(await pendingCard.innerText(),/25 октября 2030/);assert.match(await pendingCard.innerText(),new RegExp(plain.name));
  if(process.env.YMM_COLLECTION_SNAPS&&(width===1440||width===390)){
    await shelf.evaluate(el=>{el.scrollIntoView({block:'start',behavior:'instant'});const c=document.getElementById('content');c.scrollTop=c.scrollHeight;});
    await pendingCard.locator('.ymm-presave-art img').evaluate(img=>img.decode());await page.mouse.move(1,1);
    await shelf.screenshot({path:path.join(process.env.YMM_COLLECTION_SNAPS,'upcoming-'+width+'.png'),animations:'disabled'});
  }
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
  release=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const unlocked=page.locator(width<900?'#artRelease .artist-mob-release button':'#artRelease .art-release').filter({hasText:sample.title});
  await unlocked.waitFor();assert.equal(await card.count(),0);assert.deepEqual(albums,[]);await unlocked.click();
  await page.waitForSelector('.album-page');assert.ok(albums.includes(sample.id));
  await page.evaluate(()=>go('collection'));await row.locator('[data-album="812345"]').waitFor();
  assert.equal(await row.locator('[data-album="812345"]').count(),1);
  assert.equal(await row.locator('[data-presave-action]').count(),0);await nextTab.click();
  await row.getByText('Пока нет предстоящих релизов в пресейвах.').waitFor();
  await albumsTab.click();await row.locator('[data-album="812345"]').waitFor();
  // A standalone catalog card also refreshes itself without requesting the prerelease track list.
  release=false;await page.evaluate(a=>{document.getElementById('content').innerHTML=albumCard(a);},upcoming());
  await page.locator('#content [data-presave-card]').waitFor();const beforeCatalog=albums.length;
  release=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.locator('#content [data-album="812345"]').waitFor();assert.equal(albums.length,beforeCatalog);
  await page.evaluate(()=>go('collection'));await row.locator('[data-album="812345"]').waitFor();
  // The release ledger confirms publication even without playback rights. Stale
  // announcement locks vanish; future-only controls must not survive the transition.
  release=false;selected=true;await nextTab.click();await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await saved.waitFor();
  release=true;rights=undefined;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await row.getByText('Пока нет предстоящих релизов в пресейвах.').waitFor();
  await albumsTab.click();const historical=row.locator('[data-album="812345"]');await historical.waitFor();
  assert.equal(await historical.locator('.cc.play').count(),0);
  assert.equal(await page.evaluate(id=>!!ymmPresaves.locked(id),sample.id),false);
  // A denied refresh should report in the future tab, not replace valid favorites;
  // retry does not collapse the active tab or issue any write.
  readError=403;const beforeRetry=writes.length;
  await nextTab.click();await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const retry=shelf.getByRole('button',{name:'Повторить'});await retry.waitFor();
  await albumsTab.click();await row.locator('[data-album="904"]').waitFor();assert.equal(await retry.isVisible(),false);
  await nextTab.click();readError=0;await retry.click();await retry.waitFor({state:'hidden'});
  assert.equal(await nextTab.getAttribute('aria-pressed'),'true');assert.equal(writes.length,beforeRetry);
  // Switch account during a delayed read: no old private shelf is displayed or mutated.
  release=false;selected=true;let doneRead;delayList=new Promise(r=>doneRead=r);
  const n=listCalls.length;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(()=>true);for(let i=0;listCalls.length===n&&i<50;i++)await new Promise(r=>setTimeout(r,10));
  assert.ok(listCalls.length>n);await page.evaluate(()=>{me={uid:'43',name:'Другой'};window.dispatchEvent(new Event('focus'));});doneRead();
  await page.waitForFunction(()=>{const el=document.querySelector('[data-presave-owner="42"]');return !el||el.hidden;});
  assert.equal(await page.locator('[data-presave-owner="42"]:visible').count(),0);
  assert.deepEqual(media,[]);assert.deepEqual(errors,[]);console.log(engine,width+'px: actual paint',paint,'; announcement, date, add/remove, failure/retry, account change and release handoff passed.');
 }catch(e){console.error('Fixture state',width,JSON.stringify({selected,release,readError,writes,media,errors}),await page.locator('#artRelease [data-presave-action]').evaluateAll(nodes=>nodes.map(el=>[el.getAttribute('aria-label'),el.getAttribute('aria-pressed'),el.disabled])));throw e;}finally{await page.close();}
}
if(require.main===module)(async()=>{const browser=await browserType.launch({executablePath:engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM});try{for(const width of [1440,390,320])await run(browser,width);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
