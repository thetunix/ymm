'use strict';
(async()=>{
 const $=s=>document.querySelector(s),delay=ms=>new Promise(r=>setTimeout(r,ms));
 const ok=(v,m)=>{if(!v)throw Error(m)};
 async function until(fn){let v;for(let i=0;i<130;i++){try{v=fn();if(v)return v}catch{}await delay(60)}throw Error('Timed out: '+String(fn).slice(0,100))}
 async function event(type,payload={}){const base={headers:{'x-ymm-test':QA_NONCE}},r=await fetch('/_qa/event',{...base,method:'POST',body:JSON.stringify({type,...payload})});const {id}=await r.json();for(let i=0;i<180;i++){const c=await (await fetch('/_qa/control',base)).json();if(c.id===id)return c;await delay(50)}throw Error('Controller timeout '+type)}
 async function edge(sel){const el=await until(()=>$(sel)?.getBoundingClientRect().width&&$(sel));let g;
  for(let i=0;i<32;i++){const m=$('#main'),sc=$('#content'),rail=m.querySelector('.ymm-material-rail');g={gap:+(m.getBoundingClientRect().right-parseFloat(getComputedStyle(m).borderRightWidth)-el.getBoundingClientRect().right).toFixed(3),scrollX:sc.scrollWidth-sc.clientWidth,scrollbar:sc.offsetWidth-sc.clientWidth,rail:!!rail,classicRail:!!rail&&rail.offsetWidth>rail.clientWidth,overlay:m.hasAttribute('data-overlay-rail')};if(Math.abs(g.gap)<=1&&g.scrollX<=1)return g;await delay(45)}
  throw Error(sel+' right edge '+JSON.stringify(g));
 }
 try{
  await until(()=>$('.home-quicks')&&$('#ymm-electron-titlebar')&&window.ymmDesktop?.isTauri);
  const zoom=await window.ymmDesktop.setZoomPreference('fixed',1);await event('ready',{native:{tauri:true,ua:navigator.userAgent,version:appVersionLabel(),zoom}});
  for(const width of [1440,2560]){
   const host=await event('resize',{width});await delay(250);
   const screen={cssWidth:innerWidth,cssHeight:innerHeight,dpr:devicePixelRatio};ok(Math.abs(host.win32[4]-screen.cssWidth*screen.dpr)<=4,'App window not at native size '+JSON.stringify({host,screen}));
   for(const [material,full] of [[1,0],[1,1],[2,0],[2,1]]){
    const row={width,win32:host.win32,screen,material,full,pages:{}};
    setSetting('desktopMaterial',material);setSetting('desktopFullTranslucent',full);const accepted=await window.ymmDesktop.setWindowMaterial(material);ok(accepted.material===material,'DWM rejected material '+material);row.nativeMaterial=accepted.material;
    await until(()=>document.documentElement.classList.contains(material===1?'ymm-acrylic-mode':'ymm-mica-mode')&&document.documentElement.classList.contains('ymm-full-translucent')===!!full);
    go('home');await until(()=>$('.home-quicks'));row.pages.wave=await edge('#homeShader');row.pages.home=await edge('.home-stage');
    async function photo(name,geometry){if(material!==1)return;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const c=await event('photo',{label:width+'-'+(full?'full':'frame')+'-'+name,geometry:geometry||null,dpr:devicePixelRatio});return c.pixels;}
    await photo('home');$('#side .side-liked').click();
    for(const [kind,sel,cover] of [['liked','.liked-hero','.liked-cover'],['album','.album-hero','.album-cover'],['playlist','.lbg','.lcov']]){
     if(kind==='album')openAlbum('88');if(kind==='playlist')openPlaylist('12:4');await until(()=>$(cover)?.getBoundingClientRect().width);const v=await edge(sel);row.pages[kind]=v;
     if(material===1){const hero=$(kind==='playlist'?'.lhead':sel).getBoundingClientRect(),nav=$('#top').getBoundingClientRect(),style=getComputedStyle($('#top'));const b={heroY:hero.top,navY:nav.top,navBottom:nav.bottom,coverY:$(cover).getBoundingClientRect().top,heroBottom:hero.bottom,sampleX:$('#main').getBoundingClientRect().right-90,position:style.position,paint:style.backgroundImage,color:style.backgroundColor};
      ok(b.position==='absolute'&&b.paint==='none'&&['transparent','rgba(0, 0, 0, 0)'].includes(b.color),'Opaque toolbar '+JSON.stringify(b));ok(Math.abs(b.heroY-b.navY)<=2&&b.coverY>=b.navBottom-1,'Top gap or hidden cover '+JSON.stringify(b));v.top=b;v.pixels=await photo(kind,b);
      if(kind==='liked'){const sc=$('#content');sc.scrollTop=420;await until(()=>sc.classList.contains('detail-scrolled'));ok(getComputedStyle($('#top')).backgroundImage!=='none','Missing scrolled overlay');sc.scrollTop=0;await until(()=>!sc.classList.contains('detail-scrolled'));v.scrolledOverlay=true;}
     }}
    openArtist('77');row.pages.artist=await edge('.artist-desktop-card');if(material===1)ok(!!$('.artist-desktop-nav')&&$('#top').getBoundingClientRect().height===0,'Artist toolbar');
    go('search');row.pages.search=await edge('.search-page');go('settings');await until(()=>$('#settingsLookPreview'));row.pages.settingsVisible=true;
    await event('record',{row});
   }}
  await event('finish');
 }catch(e){try{await event('failure',{message:String(e.stack||e)})}catch{}}
})();
