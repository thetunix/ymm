/* Only a new IPA advertises this capability. Safari/old IPA keep the web UI. */
(function(){
  var bridge=window.ymmIOS;if(!bridge||typeof bridge.chrome!=='function')return;
  var pending=false,last='',artworkKey='',artworkData='';
  function artwork(img){
    if(!img||!img.complete||!img.naturalWidth)return '';
    if(artworkKey===img.src)return artworkData;
    artworkKey=img.src;artworkData='';
    try{
      var canvas=document.createElement('canvas');canvas.width=canvas.height=96;
      canvas.getContext('2d').drawImage(img,0,0,96,96);
      artworkData=canvas.toDataURL('image/jpeg',0.85);
    }catch(_){} // Cross-origin covers fall back to their public HTTPS URL.
    return artworkData;
  }
  function sync(){
    pending=false;
    var dock=document.getElementById('mobile-dock'),bar=document.getElementById('bar');
    if(!dock||!bar)return;
    var wanted=bridge.nativeGlass&&typeof getSetting==='function'&&!!getSetting('liquidGlass');
    var full=document.body.classList.contains('full-open'),compact=document.body.classList.contains('fmob-dock');
    var focused=document.activeElement;
    var keyboard=document.documentElement.classList.contains('keyboard-focus')||
      !!(focused&&focused.matches&&focused.matches('input:not([type="checkbox"]):not([type="radio"]),textarea,[contenteditable="true"]'));
    var blocked=document.body.classList.contains('artist-preview-open')||!!document.querySelector('.startup-splash,#sheet.on,dialog[open],.confirm-layer.on,#profileMenu.open');
    // This opt-in home already has its own real transport and keeps the original web tabs.
    // Do not float a second native mini-player on top of the station wheel.
    var editing=!!document.getElementById('trackEditorPage');
    var stageHome=document.documentElement.classList.contains('ymm-wave-stage')&&!full&&!editing;
    var visible=wanted&&!stageHome&&window.innerWidth<900&&(!full||compact)&&!keyboard&&!blocked;
    var selected=document.querySelector('#nav .nb.act');
    var img=document.getElementById('bcov'),title=document.getElementById('bt'),artist=document.getElementById('ba');
    var like=document.getElementById('mblike');
    var track=typeof cur_track==='function'?cur_track():null;
    var state={visible:visible,navigation:!full,title:track&&track.title||title&&title.textContent||'Нет трека',artist:track&&track.artist||artist&&artist.textContent||'',cover:artwork(img)||img&&img.src||'',selected:selected&&selected.dataset.v||'home',liked:!!(like&&like.classList.contains('on')),playing:typeof audio!=='undefined'&&!audio.paused};
    state.hasTrack=!!track;
    state.tabs=Array.from(document.querySelectorAll?.('#nav .nb:not([hidden])')||[]).map(button=>button.dataset.v);
    state.tabLabels=typeof getSetting==='function'&&!!getSetting('mobileNavLabels');
    var album=editing?null:document.querySelector('.album-page[data-album-id]'),albumTitle=album&&album.querySelector('.album-title'),artistPage=editing?null:document.querySelector('.artist-mobile-page'),artistHead=artistPage&&artistPage.querySelector('.artist-mobile-head');
    var artistCapable=!!(bridge.albumHeader&&window.innerWidth<900&&artistHead),albumCapable=!!(bridge.albumHeader&&window.innerWidth<900&&album);
    document.documentElement.classList.toggle('native-artist-header',artistCapable);document.documentElement.classList.toggle('native-album-header',albumCapable);
    var collapsed=!!(albumTitle&&albumTitle.getBoundingClientRect().bottom<110),artistCollapsed=!!(artistPage&&artistPage.classList.contains('head-solid'));
    state.albumHeader={visible:(albumCapable||artistCapable)&&!full&&!keyboard&&!blocked,collapsed:artistCapable?artistCollapsed:collapsed,title:artistCapable?(artistCollapsed&&artistHead.querySelector('b')?artistHead.querySelector('b').textContent:''):(collapsed&&window._albumPageMeta?window._albumPageMeta.title||'Альбом':'')};
    var serialized=JSON.stringify(state);
    try{
      if(serialized!==last){bridge.chrome(state);last=serialized;}
      // Keep the original targets in the DOM for actions/state, but never put
      // CSS blur or a WebGL canvas underneath the actual native glass layer.
      if(document.documentElement.classList.contains('native-glass-chrome')!==visible)document.documentElement.classList.toggle('native-glass-chrome',visible);
    }catch(_){document.documentElement.classList.remove('native-glass-chrome');}
  }
  function schedule(){if(pending)return;pending=true;requestAnimationFrame(sync);}
  var lifting=false;
  window.addEventListener('ymm-native-action',function(event){
    var command=event.detail;
    if(typeof command==='string'&&/^lift:\d+$/.test(command)){
      if(!lifting){
        if(!cur_track()||document.getElementById('full').classList.contains('on'))return;
        lifting=true;
        openFull(false,true);
        document.getElementById('full').classList.add('mobile-dragging');
      }
      document.getElementById('full').style.transform='translate3d(0,'+Number(command.slice(5))+'px,0)';
      return; // A drag sample must never trigger haptics.
    }
    else if(lifting&&(command==='liftOpen'||command==='liftCancel')){
      lifting=false;
      if(command==='liftOpen')returnFullPlayer(document.getElementById('full'));
      else closeFull();
    }
    else if(command==='albumBack'){if(history.length>1)history.back();else go('home');}
    else if(command==='albumSearch'){if(document.querySelector('.artist-mobile-page'))go('search');else if(typeof searchCurrentAlbum==='function')searchCurrentAlbum();}
    else if(command==='albumMore'){var more=document.querySelector('.artist-mobile-head span button:last-child');if(more)more.click();else if(window._albumPageMeta)openAlbumSheet(window._albumPageMeta.id);}
    else if(command==='like'&&typeof toggleLike==='function')toggleLike();
    else if(command==='play'&&typeof togglePlay==='function')togglePlay();
    else if(command==='next'&&typeof next==='function'&&cur_track())next();
    else if(command==='prev'&&typeof prev==='function'&&cur_track())prev();
    else if(command==='openPlayer'&&typeof openFull==='function')openFull(false);
    else if(command==='search'){if(typeof openSearch==='function')openSearch();else if(typeof go==='function')go('search');}
    else if(['home','mytracks','library','foryou','settings'].indexOf(command)>=0&&typeof go==='function')go(command);
    if(typeof getSetting==='function'&&getSetting('playerHaptics')&&bridge.haptic)bridge.haptic();
    schedule();
  });
  function start(){
    var observer=new MutationObserver(schedule);
    ['mobile-dock','sheet','logoutConfirm','uploadTrackDialog','profileMenu'].forEach(function(id){var node=document.getElementById(id);if(node)observer.observe(node,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','src']});});
    observer.observe(document.body,{attributes:true,attributeFilter:['class']});
    var main=document.getElementById('main');if(main)observer.observe(main,{attributes:true,attributeFilter:['class'],childList:true});
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['class']});
    window.addEventListener('resize',schedule);window.addEventListener('hashchange',schedule);
    var cover=document.getElementById('bcov');if(cover)cover.addEventListener('load',schedule);
    document.addEventListener('focusin',schedule);document.addEventListener('focusout',schedule);
    if(typeof audio!=='undefined')['play','pause','ended'].forEach(function(name){audio.addEventListener(name,schedule);});
    window.addEventListener('ymm-settings-changed',schedule);
    window.addEventListener('ymm-album-changed',schedule);
    window.addEventListener('ymm-startup-finished',schedule);
    var content=document.getElementById('content');if(content){observer.observe(content,{childList:true,subtree:true});content.addEventListener('scroll',schedule,{passive:true});}
    sync();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
