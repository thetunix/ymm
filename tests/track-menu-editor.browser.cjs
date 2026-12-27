const assert=require('node:assert/strict');
const fs=require('node:fs/promises');const path=require('node:path');
const {chromium,webkit}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const root=path.join(__dirname,'../public');
const official={id:'12345678901234567',title:'Fixture song',artist:'Fixture artist',artistId:'91',albumId:'88',durationMs:1000,available:true,catalogAvailable:true,sourceUrl:'https://music.yandex.ru/track/12345678901234567',cover:'/img/track-fallback.png'};
const custom={id:'u666',title:'Private fixture',uploaded:true,albumId:'88',artistId:'91',durationMs:1000,cover:'/img/track-fallback.png'};
const other={id:'222',title:'Another',durationMs:1000};
const actions=['like','wave_track','playnext','addqueue','dislike','playlist','download','share','share_yandex','album','artist','lyrics','info','edit_track'];
(async()=>{
 const engine=process.env.YMM_BROWSER==='webkit'?webkit:chromium;
 const browser=await engine.launch({executablePath:engine===chromium?process.env.YMM_CHROMIUM:undefined,args:engine===chromium?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]});
 try{await Promise.all([320,390,1440].map(async width=>{
   const page=await browser.newPage({viewport:{width,height:width===320?668:width===390?844:900},hasTouch:width<900});
   let discard=true,dialogCount=0;page.on('dialog',async d=>{dialogCount++;if(discard)await d.accept();else await d.dismiss();});
   const errors=[],mutations=[],media=[];page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',e.stack)});
   await page.route('**/*',async r=>{
     const u=new URL(r.request().url());if(r.request().resourceType()==='media'||/\/api\/(?:stream|download)/.test(u.pathname)){media.push(u.pathname);return r.abort();}
     if(u.hostname==='raw.githubusercontent.com'&&u.pathname.endsWith('/custom_tracks.json'))return r.fulfill({json:{tracks:{},uploads:{},albums:{}},headers:{'access-control-allow-origin':'*'}});
     if(u.hostname!=='ymm.test')return r.abort();
     if(u.pathname.startsWith('/api/')){
      if(r.request().method()!=='GET'&&u.pathname!=='/api/np')mutations.push(r.request().method()+' '+u.pathname);
      if(u.pathname==='/api/me')return r.fulfill({json:{ok:true,me:{uid:'123',name:'Fixture',admin:true}}});
      if(u.pathname==='/api/tracks')return r.fulfill({json:{ok:true,items:[official,custom]}});
      if(u.pathname==='/api/track')return r.fulfill({json:{ok:true,track:official}});
      if(u.pathname==='/api/album')return r.fulfill({json:{ok:true,album:{id:'88',title:'Fixture album',artist:'Fixture artist'},items:[official,custom,other]}});
      if(u.pathname==='/api/search')return r.fulfill({json:{ok:true,items:[{id:'88',title:'Fixture album'}]}});
      return r.fulfill({json:{ok:true,items:[],ids:[],blocks:[]}});
     }
     const file=path.join(root,u.pathname==='/'?'app.html':u.pathname);try{await fs.access(file);return r.fulfill({path:file});}catch{return r.fulfill({status:404});}
   });
   await page.goto('https://ymm.test/',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.ymmTrackMenu&&typeof me!=='undefined'&&me?.uid==='123');
   await page.waitForTimeout(800);
   const showRows=()=>page.evaluate(({official,custom})=>{document.getElementById('content').innerHTML='<div id="fixtureRows" style="padding-top:90px"></div>';renderTracks(document.getElementById('fixtureRows'),[official,custom]);},{official,custom});
   async function editorClosed(){
     try{await page.waitForSelector('#trackEditorPage',{state:'detached',timeout:12000});}
     catch(err){console.error('EDITOR DID NOT CLOSE',width,await page.evaluate(()=>({hash:location.hash,status:document.querySelector('.te-status')?.textContent,title:document.querySelector('#teTitle')?.value,file:document.querySelector('#teAudio')?.files?.[0]?.name,cover:document.querySelector('#teCover')?.files?.[0]?.name,place:document.querySelector('#tePlace')?.value,busy:document.getElementById('trackEditorPage')?.getAttribute('aria-busy')})),errors);throw err;}
   }
   const row=page.locator('.tr[data-id="'+official.id+'"] .mbtn');
   await showRows();await row.evaluate(e=>e.click());await page.waitForSelector('#sheet.track-menu-v.on');await page.waitForTimeout(250);assert.equal(await page.locator('#sheet').getAttribute('data-track-menu-style'),'2');await page.keyboard.press('Escape');
   for(let v=1;v<=5;v++){
     await page.evaluate(()=>showSettings());await page.locator('[data-settings-filter="appearance"]').click();
     await page.locator('[data-setting-key="trackMenuStyle"] select').selectOption(String(v));
     assert.equal(await page.evaluate(()=>localStorage.getItem('ymm.setting.trackMenuStyle')),String(v));
     assert.equal(await page.locator('#trackMenuPreview').getAttribute('data-style'),String(v));
     await showRows();
     for(const t of [official,custom]){
       await page.locator('.tr[data-id="'+t.id+'"] .mbtn').evaluate(e=>e.click());
       await page.waitForSelector('#sheet.track-menu-v.on');await page.waitForTimeout(250);assert.equal(await page.locator('#sheet').getAttribute('data-track-menu-style'),String(v));
       await page.waitForFunction(()=>document.getElementById('sheet').getBoundingClientRect().top<innerHeight-30);await page.waitForTimeout(250);
       const bounds=await page.locator('#sheet').boundingBox();
       const footer=await page.locator('.tm-footer').boundingBox();
       assert(bounds.x>=-1&&bounds.y>=-1&&bounds.x+bounds.width<=width+1&&footer.y+footer.height<= (width===320?668:width===390?844:900)+1,JSON.stringify({width,v,bounds,footer}));
       assert(await page.locator('.tm-scroll').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
       const grab=()=>page.locator('#sheet .sit[onclick]').evaluateAll(es=>es.map(e=>e.getAttribute('onclick').replace(/^act_/,'').replace(/\(\)$/,'')));
       const found=new Set(await grab());
       async function more(selector){await page.locator(selector).click();for(const a of await grab())found.add(a);}
       if(v===3){for(let i=0;i<3;i++)await more('[data-tm-tab="'+i+'"]');}
       if(v===4){for(const i of [0,1,3]){await more('[data-tm-route="'+i+'"]');await more('[data-tm-back]');}}
       if(v===5){for(let i=0;i<4;i++)await more('[data-tm-category="'+i+'"]');await page.locator('[data-tm-search]').fill('плейлист');assert.equal(await page.locator('#sheet .sit[onclick="act_playlist()"]').count(),1);}
       for(const action of actions){assert.equal(found.has(action),action!=='share_yandex'||t===official,JSON.stringify({v,width,t:t.id,action,found:[...found]}));}
       await page.locator('#sheet [onclick="act_edit_track()"]').click();await page.waitForSelector('#trackEditorPage');assert(await page.locator('#trackEditorPage').evaluate(e=>{const r=e.getBoundingClientRect(),m=e.parentNode.getBoundingClientRect(),footer=e.querySelector('.te-footer').getBoundingClientRect(),dock=document.getElementById('mobile-dock').getBoundingClientRect();return e.tagName==='SECTION'&&e.parentNode.id==='main'&&location.hash.startsWith('#track-editor/')&&!document.querySelector('dialog[open]')&&r.width>=m.width-4&&(innerWidth>=900?r.height>=m.height-4:footer.bottom<=dock.top+2)}));const visual=await page.locator('#trackEditorPage').evaluate(e=>{
  const rect=s=>e.querySelector(s).getBoundingClientRect(),art=rect('.te-art'),workspace=rect('.te-workspace'),icon=rect('.te-art-placeholder svg'),body=e.querySelector('.te-body'),cover=rect('.te-cover'),meta=rect('.te-meta'),audio=rect('.te-audio'),album=rect('.te-album'),save=rect('[data-te-save]');
  return {art:art.width,workspace:workspace.width,icon:icon.width,bodyFits:body.scrollWidth<=body.clientWidth+1,desktop:innerWidth>=900,ordered:innerWidth>=900?(meta.left>=cover.right-1&&album.left>=audio.right-1&&save.top<body.getBoundingClientRect().top):(cover.top<meta.top&&meta.top<audio.top&&audio.top<album.top)};
});assert(visual.workspace<=1081&&visual.art<=(width>=900?169:97)&&visual.icon<=29&&visual.bodyFits&&visual.ordered,JSON.stringify({width,visual}));await page.locator('#teTitle').fill('Never saved');await page.locator('[data-te-cancel]').click();await editorClosed();
       assert.equal(await page.evaluate(id=>window.ymmLocalAudio.decorate({id,durationMs:0}).title||'',t.id),'');
     }
   }
   await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.ymmTrackMenu&&me?.uid==='123');assert.equal(await page.evaluate(()=>window.ymmTrackMenu.variant()),5);await page.waitForTimeout(1500);
   await showRows();
   await page.evaluate(()=>{const c=document.getElementById('content'),spacer=document.createElement('div');spacer.style.height='1600px';c.append(spacer);c.scrollTop=42;window._preservedContentNode=c.firstElementChild;});
   const oldHash=await page.evaluate(()=>location.hash),oldScroll=await page.evaluate(()=>document.getElementById('content').scrollTop);
   await row.evaluate(e=>e.click());await page.locator('#sheet [onclick="act_edit_track()"]').click();await page.locator('#teTitle').fill('Discard attempt');
   discard=false;const beforeDialog=dialogCount;await page.evaluate(()=>history.back());
   for(let i=0;i<80&&dialogCount===beforeDialog;i++)await page.waitForTimeout(25);
   assert(dialogCount>beforeDialog);await page.waitForFunction(()=>location.hash.startsWith('#track-editor/'));assert.equal(await page.locator('#teTitle').inputValue(),'Discard attempt');
   discard=true;await page.locator('.te-back').click();await editorClosed();await page.waitForTimeout(100);
   assert.equal(await page.evaluate(()=>location.hash),oldHash);
   assert.equal(await page.evaluate(()=>document.getElementById('content').firstElementChild===window._preservedContentNode),true);
   assert.equal(await page.evaluate(()=>document.getElementById('content').scrollTop),oldScroll);
   await row.evaluate(e=>e.click());await page.locator('#sheet [onclick="act_edit_track()"]').click();
   await page.waitForSelector('.te-album-place:not([hidden])');assert.equal(await page.locator('#teAlbumQuery').inputValue(),'Fixture album');
   assert(await page.locator('[data-te-save]').isDisabled());assert.equal(await page.locator('.te-dirty-state').textContent(),'Нет изменений');
   const pic={name:'fixture.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0BoAAAAASUVORK5CYII=','base64')};
   const wav={name:'fixture.wav',mimeType:'audio/wav',buffer:Buffer.from('UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=','base64')};
   await page.locator('#teCover').setInputFiles(pic);assert(await page.locator('[data-te-save]').isEnabled());assert.equal(await page.locator('.te-dirty-state').textContent(),'Не сохранено');
   await page.locator('[data-te-clear-cover]').click();assert.equal(await page.locator('#teCover').evaluate(e=>e.files.length),0);assert(await page.locator('.te-art-placeholder').isVisible());assert(await page.locator('[data-te-save]').isDisabled());
   await page.locator('#teAudio').setInputFiles(wav);assert(await page.locator('[data-te-save]').isEnabled());await page.locator('[data-te-clear-audio]').click();assert.equal(await page.locator('#teAudio').evaluate(e=>e.files.length),0);assert(await page.locator('[data-te-save]').isDisabled());
   assert.equal(await page.evaluate(id=>window.ymmLocalAudio.contains(id),official.id),false);
   await page.locator('#teAlbumQuery').fill('Fixture');await page.locator('#teAlbumQuery').press('Enter');
   await page.locator('[data-album-choice="88"]').click();await page.waitForFunction(()=>document.querySelector('#teAlbumQuery').value==='Fixture album');
   await page.locator('[data-te-step="1"]').click();assert.equal(await page.locator('#tePlace').inputValue(),'2');assert(await page.locator('[data-te-save]').isEnabled());
   await page.locator('[data-te-clear-album]').click();await page.waitForSelector('.te-album-place:not([hidden])');assert.equal(await page.locator('#tePlace').inputValue(),'1');assert(await page.locator('[data-te-save]').isDisabled());
   await page.locator('#teTitle').fill('New local fixture title');
   await page.locator('#teCover').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0BoAAAAASUVORK5CYII=','base64')});
   await page.locator('#teAudio').setInputFiles({name:'fixture.wav',mimeType:'audio/wav',buffer:Buffer.from('UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=','base64')});
   await page.waitForSelector('.te-album-place:not([hidden])');await page.locator('#tePlace').fill('2');
   await page.locator('#tePlace').press('Control+Enter');await editorClosed();
   const persisted=await page.evaluate(id=>({title:window.ymmLocalAudio.decorate({id,durationMs:0}).title,cover:!!window.ymmLocalAudio.decorate({id,durationMs:0}).customCover,audio:window.ymmLocalAudio.contains(id),albumOrder:window.ymmAlbumOrder.read(localStorage,'123','88').ids}),official.id);
   assert.equal(persisted.title,'New local fixture title');assert(persisted.cover);assert(persisted.audio);assert.equal(persisted.albumOrder[1],official.id);
   // Reset metadata in current queue without starting or downloading audio.
   await page.evaluate(({official})=>{queue=[window.ymmLocalAudio.decorate(official)];qi=0;updateNow();},{official});

   await page.evaluate(()=>openSheet(cur_track()));await page.locator('#sheet [onclick="act_edit_track()"]').click();await page.locator('[data-te-reset-title]').click();await editorClosed();
   assert.equal(await page.evaluate(()=>cur_track().title),official.title);
   await page.evaluate(()=>openSheet(cur_track()));await page.locator('#sheet [onclick="act_edit_track()"]').click();await page.locator('[data-te-reset-cover]').click();await editorClosed();
   assert.equal(await page.evaluate(()=>cur_track().cover),official.cover);
   assert.equal(await page.evaluate(()=>audio.paused),true);
   await page.evaluate(()=>{queue=[];qi=-1;});
   assert.deepEqual(mutations,[]);assert.deepEqual(media,[]);assert.deepEqual(errors,[]);
   if(process.env.YMM_SCREENSHOTS){await page.evaluate(({official})=>{document.getElementById('content').innerHTML='<div id="fixtureRows" style="padding-top:90px"></div>';renderTracks(document.getElementById('fixtureRows'),[window.ymmLocalAudio.decorate(official)]);setSetting('trackMenuStyle',2);},{official});await row.evaluate(e=>e.click());await page.waitForTimeout(200);await page.screenshot({path:path.join(process.env.YMM_SCREENSHOTS,'menu-'+width+'.png')});await page.locator('[onclick="act_edit_track()"]').click();await page.waitForSelector('#trackEditorPage');await page.waitForTimeout(350);await page.screenshot({path:path.join(process.env.YMM_SCREENSHOTS,'editor-page-'+width+'.png'),animations:'disabled'});}
   console.log(width+': all 5 layouts, settings, both share commands, private tracks, editor cancel + local IDB/title/cover/audio and album order: PASS');await page.close();
 }));}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
