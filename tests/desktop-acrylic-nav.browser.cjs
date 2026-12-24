'use strict';
// Exercise the shipped app.html, its actual route rendering, and its settings
// switch. Only the API and native Windows boundary are fixtures. Comparing
// real screenshot pixels (not just computed styles) catches layered seams.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const publicDir=path.resolve(__dirname,'../public');
const artist={id:'88',name:'Тестовый исполнитель',cover:'/img/vibe-cover.png'};
const album={id:'19',title:'Тестовый альбом',cover:artist.cover,artist:artist.name,artistId:artist.id,artistList:[artist],year:2026};
const tracks=Array.from({length:42},(_,i)=>({id:String(i+1),title:'Запись '+(i+1),artist:artist.name,artistId:artist.id,artistList:[artist],albumId:album.id,durationMs:187000,cover:artist.cover}));
const playlist={id:'12:4',uid:'12',kind:'4',title:'Тестовый плейлист',cover:artist.cover,trackCount:tracks.length};
const transparent=c=>c==='transparent'||c==='rgba(0, 0, 0, 0)';
async function fixture(browser,width,full,material=1){
  const page=await browser.newPage({viewport:{width,height:width>1600?1440:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(30000);
  await page.addInitScript(({flag,material})=>{
    localStorage.setItem('ymm.setting.desktopMaterial',String(material));
    localStorage.setItem('ymm.setting.desktopFullTranslucent',String(flag));
    window.ymmDesktop={setWindowMaterial: async n=>{window.materialRequest=n;}};
  },{flag:full,material});
  await page.route('**/*',r=>{
    const u=new URL(r.request().url()),p=u.pathname;
    if(u.hostname!=='ymm.test')return r.abort();
    if(p==='/img/test-yellow.svg'||p==='/img/test-blue.svg'){
      const pigment=p.includes('yellow')?'#ffd000':'#164bff';
      return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="'+pigment+'"/><circle cx="150" cy="150" r="52" fill="#121216"/></svg>'});
    }
    if(p==='/api/img')return r.fulfill({path:path.join(publicDir,'img/vibe-cover.png')});
    // Home is only the entry point here. Use its normal no-shader fallback
    // so a software GPU need not compile or animate a 2560px wave in CI.
    if(p==='/api/vibe-shader')return r.fulfill({json:{ok:true,source:''}});
    if(p==='/api/stream'||r.request().resourceType()==='media')return r.fulfill({path:path.join(publicDir,'silence.mp3')});
    if(p.startsWith('/api/')){
      const data={'/api/me':{me:{uid:'12',name:'Слушатель'},stats:{}},'/api/library':{items:tracks,total:tracks.length,hasMore:false},
        '/api/playlists':{items:[playlist],hasMore:false},'/api/playlist':{items:tracks,total:tracks.length,hasMore:false},
        '/api/album':{album,items:tracks},'/api/artist':{info:{artist,popularTracks:tracks.slice(0,5),albums:[album]}},
        '/api/artist/familiar':{collection:[],wave:[]},'/api/search/landing':{blocks:[{type:'more-new',title:'Альбомы',items:[{...album,entityType:'album'}]}]},
        '/api/searchall':{tracks,artists:[artist],albums:[album]}}[p]||{ids:[],items:[],blocks:[]};
      return r.fulfill({json:{ok:true,...data}});
    }
    const f=path.join(publicDir,p==='/'?'app.html':p);
    return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
  });
  await page.goto('https://ymm.test/');await page.locator('.home-quicks').waitFor();
  // This is a stand-in for DWM wallpaper, not a claim that Linux renders
  // Windows acrylic. Its visible response distinguishes the two material modes.
  await page.addStyleTag({content:'body::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:var(--test-wall,#383440)}'});
  return page;
}
async function pixels(page,x,y,w,h){
  const png=await page.screenshot({clip:{x:Math.round(x),y:Math.round(y),width:w,height:h}});
  return page.evaluate(async encoded=>{const img=new Image();img.src='data:image/png;base64,'+encoded;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const g=c.getContext('2d');g.drawImage(img,0,0);
    return Array.from(g.getImageData(0,0,c.width,c.height).data);
  },png.toString('base64'));
}
async function seam(page,x,y,label){
  const v=await pixels(page,x,y-4,2,8),last=v.length-8;
  const delta=Math.max(...[0,1,2].map(c=>Math.abs(v[c]-v[last+c])));
  assert.ok(delta<=6,label+': sudden colour step across boundary = '+delta);
}
async function photo(page,width,full,name){
  if(!process.env.YMM_ACRYLIC_CAPTURES)return;
  fs.mkdirSync(process.env.YMM_ACRYLIC_CAPTURES,{recursive:true});
  await page.screenshot({path:path.join(process.env.YMM_ACRYLIC_CAPTURES,width+'-'+(full?'full':'frame')+'-'+name+'.png')});
}
async function check(browser,width,full){
  const pg=await fixture(browser,width,full),errors=[];pg.on('pageerror',e=>errors.push(String(e)));
  try{
    assert.ok(await pg.locator('html').evaluate(x=>x.classList.contains('ymm-acrylic-mode')));
    assert.equal(await pg.evaluate(()=>window.materialRequest),1);
    await pg.locator('#side .side-liked').click();
    for(const [name,hero,cover] of [['liked','.liked-hero','.liked-cover'],['album','.album-hero','.album-cover'],['playlist','.lhead','.lcov']]){
      if(name==='album')await pg.evaluate(()=>openAlbum('19'));
      if(name==='playlist')await pg.evaluate(()=>openPlaylist('12:4'));
      await pg.locator(cover).first().waitFor();
      const bounds=await pg.evaluate(([a,b])=>{
        const el=s=>document.querySelector(s),box=s=>{const r=el(s).getBoundingClientRect();return {t:r.top,b:r.bottom,x:r.right-90,l:r.left+12}};
        return {main:box('#main'),nav:box('#top'),hero:box(a),cover:box(b),pos:getComputedStyle(el('#top')).position,navBg:getComputedStyle(el('#top')).backgroundImage,
          overlay:getComputedStyle(el('#top')).pointerEvents,buttons:getComputedStyle(el('#backb')).pointerEvents};
      },[hero,cover]);
      assert.equal(bounds.pos,'absolute',name+' / overlay');assert.equal(bounds.navBg,'none',name+' / initial toolbar');
      assert.ok(Math.abs(bounds.hero.t-bounds.nav.t)<=2,name+' under toolbar '+JSON.stringify(bounds));assert.ok(bounds.cover.t>=bounds.nav.b-1,name+' cover hidden by buttons '+JSON.stringify(bounds));
      assert.equal(bounds.overlay,'none');assert.equal(bounds.buttons,'auto');
      await seam(pg,bounds.main.x,bounds.nav.b,name+' toolbar');
      await seam(pg,bounds.main.x,bounds.hero.b,name+' hero tail');
      if(name==='liked'){
        const original=await pixels(pg,bounds.main.x,bounds.hero.t+14,1,1);
        await pg.evaluate(()=>document.documentElement.style.setProperty('--test-wall','#80a491'));
        const changed=await pixels(pg,bounds.main.x,bounds.hero.t+14,1,1);
        const delta=Math.max(...[0,1,2].map(c=>Math.abs(original[c]-changed[c])));
        assert.ok(full?delta>8:delta<=2,'full material transmits wallpaper, frame-only isolates it: '+delta);
        await pg.evaluate(()=>document.documentElement.style.removeProperty('--test-wall'));
        await pg.locator('#content').evaluate(e=>e.scrollTop=420);
        await pg.waitForFunction(()=>document.querySelector('#content').classList.contains('detail-scrolled'));
        assert.notEqual(await pg.locator('#top').evaluate(e=>getComputedStyle(e).backgroundImage),'none','readable scrolled toolbar');
        await pg.locator('#content').evaluate(e=>e.scrollTop=0);
        await pg.waitForFunction(()=>!document.querySelector('#content').classList.contains('detail-scrolled'));
      }
      await photo(pg,width,full,name);
    }
    await pg.evaluate(()=>openArtist('88'));await pg.locator('.artist-desktop-nav').waitFor();
    assert.equal(await pg.locator('#top').isVisible(),false,'artist uses its own navigation');
    for(const s of ['.artist-desktop-card','.art-cols'])assert.ok(transparent(await pg.locator(s).first().evaluate(e=>getComputedStyle(e).backgroundColor)),s+' must not paint another black panel');
    assert.match(await pg.locator('.artist-desktop-card').evaluate(e=>getComputedStyle(e,'::before').backgroundImage),/gradient/);
    await photo(pg,width,full,'artist');
    await pg.locator('#side [data-v="search"]').click();await pg.locator('.search-page').waitFor();
    const surface=()=>pg.locator('#main').evaluate(e=>({paint:getComputedStyle(e).backgroundImage,top:document.getElementById('top').getBoundingClientRect().bottom,x:e.getBoundingClientRect().right-100}));
    let main=await surface();assert.match(main.paint,/gradient/);await seam(pg,main.x,main.top,'search');
    assert.ok(transparent(await pg.locator('.search-page').evaluate(e=>getComputedStyle(e).backgroundColor)));
    await pg.locator('#q').fill(artist.name);await pg.locator('.search-card,.search-row,.tr').first().waitFor();
    await photo(pg,width,full,'search');
    await pg.locator('#side [data-v="settings"]').click();await pg.locator('#settingsLookPreview').waitFor();
    main=await surface();assert.equal(main.paint,'none','settings has a neutral surface independent of track');await seam(pg,main.x,main.top,'settings');
    // Use the ordinary renderer's now-playing entry point, without playback or credentials.
    await pg.evaluate(t=>{queue=[t];qi=0;updateNow()},tracks[0]);
    await pg.waitForFunction(()=>getComputedStyle(document.querySelector('.settings-look-cover')).backgroundImage.includes('vibe-cover.png'));
    await pg.waitForFunction(()=>!!document.documentElement.style.getPropertyValue('--ymm-playing-tone'));
    assert.match(await pg.locator('.settings-look-art').evaluate(e=>getComputedStyle(e,'::before').backgroundImage),/vibe-cover/);
    await photo(pg,width,full,'settings');
    await pg.locator('#sidefoot').click();await pg.locator('#profileMenu.open').waitFor();
    assert.match(await pg.locator('#profileMenu').evaluate(e=>getComputedStyle(e).backgroundImage),/gradient/);
    await pg.locator('#profileMenu [role=menuitem]').click();await pg.locator('#logoutConfirm.on .confirm-dialog').waitFor();
    await photo(pg,width,full,'account');await pg.locator('#logoutCancel').click();
    assert.equal(await pg.locator('#logoutConfirm.on').count(),0);
    await pg.evaluate(t=>{queue=[{...t,cover:'',coverHd:''}];qi=0;updateNow()},tracks[1]);
    assert.ok(!(await pg.locator('.settings-look-cover').evaluate(e=>getComputedStyle(e).backgroundImage)).includes('vibe-cover.png'),'no stale cover');
    assert.equal(await pg.evaluate(()=>document.documentElement.style.getPropertyValue('--ymm-playing-tone')),'');
    assert.deepEqual(errors,[]);
  }finally{await pg.close()}
}
async function run(browser){for(const [width,full] of [[1440,1],[1440,0],[2560,1],[2560,0]])await check(browser,width,full);}
module.exports={run,fixture,pixels,seam,tracks};
if(require.main===module){(async()=>{const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');const b=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{await run(b);console.log('Desktop acrylic navigation and surface pixels passed in full and frame-only modes at 1440 and 2560.')}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1;});}
