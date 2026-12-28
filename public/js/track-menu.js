/* Shared track menu layouts. Existing action handlers remain authoritative. */
(function(){
  'use strict';
  const names=['По разделам','Быстрые действия','Три вкладки','Короткое меню','Пульт команд'];
  const help=['Все команды разбиты на четыре группы','Частые действия в верхней строке','Переключение между тремя разделами','Главное сразу, остальное внутри разделов','Навигация по категориям и поиск'];
  const groups=[['Слушать','queue',['wave','next','last']],['Коллекция','library',['like','dislike','playlist','dl']],['Ссылки','share',['share','ym']],['О треке','album',['album','artist','lyrics','info']]];
  let state=null,frame=0;
  function variant(){const v=Number(getSetting('trackMenuStyle'));return Number.isInteger(v)&&v>=1&&v<=5?v:2;}
  function menuScale(){return getSetting('trackMenuScale');}
  function icon(n){return '<span class="ic" aria-hidden="true" data-i="'+n+'"></span>';}
  function box(markup,short){const tmp=document.createElement('template');tmp.innerHTML=markup;return [...tmp.content.children].map(el=>{
    const b=document.createElement('button');for(const attr of el.attributes)b.setAttribute(attr.name,attr.value);b.type='button';
    const text=el.querySelector('.sit-label')?.textContent||el.querySelector('.sit-arrow')&&el.querySelector('span:not(.ic):not(.sit-arrow)')?.textContent||el.textContent;
    b.setAttribute('aria-label',text.trim());b.title=text.trim();b.innerHTML=el.innerHTML;if(el.getAttribute('onclick')==='act_unlike()')b.setAttribute('aria-pressed','true');else if(el.getAttribute('onclick')==='act_like()')b.setAttribute('aria-pressed','false');
    if(el.classList.contains('sit-toggle')){b.setAttribute('aria-pressed',String(!!el.querySelector('.sheet-switch.on')));}
    if(short){b.classList.add('tm-tile');const ic=el.querySelector('.ic');b.innerHTML=(ic?.outerHTML||'')+'<span>'+esc(short)+'</span>';}
    return b.outerHTML;
  }).join('');}
  function actionMap(t){const sharing=document.createElement('template');sharing.innerHTML=trackShareActions(t);
    return {like:_likes.has(String(t.id))?sit('heartf','Убрать отметку «Нравится»','act_unlike'):sit('heart','Нравится','act_like'),
      wave:sit('wave','Моя волна по треку','act_wave_track'),next:sit('playNext','Играть следующим','act_playnext'),last:sit('playLast','Добавить в конец очереди','act_addqueue'),
      dislike:sit('dislike','Не нравится','act_dislike'),playlist:sitSub('playlistAdd','Добавить в плейлист','act_playlist'),dl:t.ymmAlbumReference?'':sit('download','Скачать','act_download'),
      share:sharing.content.children[0]?.outerHTML||'',ym:sharing.content.children[1]?.outerHTML||'',
      album:t.albumId?sit('album','Перейти к альбому','act_album'):'',artist:currentArtistId(t)?sit('artist','Перейти к исполнителю','act_artist'):'',
      lyrics:sit('trackLyrics','Текст песни','act_lyrics'),info:sit('info','О треке','act_info')};
  }
  function rows(keys){return keys.map(k=>box(state.map[k]||'')).join('');}
  function group(label,keys){const content=rows(keys);return content?'<section class="tm-group">'+(label?'<h3>'+label+'</h3>':'')+content+'</section>':'';}
  function tiles(keys,short){return '<div class="tm-tiles">'+keys.map((k,i)=>state.map[k]?box(state.map[k],short[i]):'').join('')+'</div>';}
  function choice(key,n,label,on,iconId){return '<button type="button" class="tm-choice" data-tm-'+key+'="'+n+'" aria-pressed="'+on+'">'+(iconId?icon(iconId):'')+esc(label)+'</button>';}
  function navCard(n,title,desc){return '<button type="button" class="sit tm-card" data-tm-route="'+n+'"><span class="tm-icon-box">'+icon(groups[n][1])+'</span><span class="tm-card-copy"><b>'+title+'</b><small>'+desc+'</small></span>'+icon('arrowRight')+'</button>';}
  function searchResults(){const term=state.query.trim().toLocaleLowerCase('ru'),keys=term?Object.keys(state.map).filter(k=>{
    const tmp=document.createElement('template');tmp.innerHTML=state.map[k];return tmp.content.textContent.toLocaleLowerCase('ru').includes(term);
  }):groups[state.category][2];
    return group(term?'Результаты':groups[state.category][0],keys)||'<p class="tm-empty">Ничего не найдено</p>';
  }
  function content(){
    if(state.v===1)return group('Слушать',groups[0][2])+group('Коллекция',groups[1][2])+group('Ссылки',groups[2][2])+group('Открыть',groups[3][2]);
    if(state.v===2)return tiles(['like','wave','dl','share'],[_likes.has(String(state.t.id))?'Нравится':'Нравится','Волна','Скачать','Поделиться'])+
      group('Очередь и плейлисты',['next','last','playlist'])+group('Подробнее',groups[3][2])+group('Ещё',['ym','dislike']);
    if(state.v===3)return '<div class="tm-segs" role="group" aria-label="Разделы">'+['Слушать','Коллекция','О треке'].map((l,n)=>choice('tab',n,l,state.tab===n)).join('')+'</div>'+
      (state.tab===0?group('',groups[0][2])+group('Ссылки',groups[2][2]):state.tab===1?group('Моя музыка',groups[1][2]):group('Переходы и сведения',groups[3][2]));
    if(state.v===4){if(state.route!==null)return '<div class="tm-back"><button type="button" data-tm-back>'+icon('back')+'Все действия</button></div><h3 class="tm-section-name">'+groups[state.route][0]+'</h3>'+group('',groups[state.route][2]);
      return tiles(['like','share'],['Нравится','Поделиться'])+navCard(0,'Волна и очередь','Включить по треку или поставить в очередь')+
      navCard(1,'Моя коллекция','Плейлист, загрузка и оценки')+navCard(3,'Подробнее о треке','Альбом, исполнитель, текст и сведения')+rows(['ym']);}
    return '<label class="tm-finder">'+icon('search')+'<input type="search" data-tm-search aria-label="Найти действие" placeholder="Найти действие" autocomplete="off" value="'+esc(state.query)+'"></label>'+
      '<div class="tm-split"><nav class="tm-categories" aria-label="Категории">'+groups.map((g,n)=>choice('category',n,g[0],!state.query&&state.category===n,g[1])).join('')+'</nav><div class="tm-results">'+searchResults()+'</div></div>';
  }
  function refresh(focusSelector){const s=$('sheet'),body=s.querySelector('.tm-body');if(!body||!state)return;body.innerHTML=content();paintIcons(body);
    if(focusSelector)body.querySelector(focusSelector)?.focus({preventScroll:true});reposition();}
  // Measure the actual unscaled content, including asynchronously loaded switches.
  // Zoom only the inner layout: outer fixed positioning remains in viewport CSS pixels.
  function fitMenu(s){
    const layout=s.querySelector('.tm-layout'),scroll=s.querySelector('.tm-scroll');if(!layout||!scroll)return;const previousScroll=scroll.scrollTop;
    s.classList.remove('tm-fit-tight');s.style.removeProperty('width');s.style.maxHeight='none';layout.style.width='100%';layout.style.maxHeight='none';layout.style.zoom='1';
    const baseWidth=layout.offsetWidth,outerWidth=s.offsetWidth;let baseHeight=layout.offsetHeight,outerHeight=s.offsetHeight;
    if(!baseWidth||!baseHeight)return;
    const chromeW=Math.max(0,outerWidth-baseWidth),popup=s.classList.contains('track-popover');let chromeH=Math.max(0,outerHeight-baseHeight);
    const viewportW=Math.min(innerWidth,window.visualViewport?.width||innerWidth),viewportH=Math.min(innerHeight,window.visualViewport?.height||innerHeight);
    const maxW=Math.max(1,viewportW-(popup?24:0)),maxH=Math.max(1,viewportH-(popup?24:12));
    const wanted=menuScale()/100;let fit=Math.min(wanted,(maxW-chromeW)/baseWidth,(maxH-chromeH-8)/baseHeight);
    // Normal windows fit all actions. In an exceptionally small viewport, keep
    // targets at least 24 CSS px and retain the existing accessible scrolling fallback.
    const rows=[...scroll.querySelectorAll('button.sit:not(.tm-tile)')],smallest=Math.min(...rows.map(b=>b.offsetHeight).filter(Boolean));
    const minScale=Number.isFinite(smallest)?Math.min(wanted,24/Math.max(24,smallest)):0.6;
    // At the smallest windows recover space from decorative padding first,
    // not from the click/touch targets or the actions themselves.
    if(fit<minScale){s.classList.add('tm-fit-tight');baseHeight=layout.offsetHeight;outerHeight=s.offsetHeight;chromeH=Math.max(0,outerHeight-baseHeight);fit=Math.min(wanted,(maxW-chromeW)/baseWidth,(maxH-chromeH-8)/baseHeight);}
    let scale=Math.max(minScale,Math.floor(fit*1000)/1000);
    function applyZoom(value){
      s.style.width=Math.min(maxW,baseWidth*value+chromeW)+'px';s.style.maxHeight=maxH+'px';
      layout.style.width=baseWidth+'px';layout.style.zoom=String(value);layout.style.maxHeight=Math.max(24,(maxH-chromeH)/value)+'px';
    }
    function realOverflow(){
      // Integer scrollHeight can round away a fractional scroll range under CSS zoom.
      // Inspect the actual maximum before paint, and restore the old position at the end.
      scroll.scrollTop=1e6;const remaining=Math.max(0,scroll.scrollTop,scroll.scrollHeight-scroll.clientHeight);scroll.scrollTop=0;return remaining;
    }
    applyZoom(scale);
    // Chromium and WebKit may round zoomed font/pixel metrics differently. Refit
    // against the real laid-out range, not a guessed platform-specific allowance.
    let remaining=realOverflow();
    if(remaining>0&&!s.classList.contains('tm-fit-tight')){s.classList.add('tm-fit-tight');remaining=realOverflow();}
    for(let retry=0;remaining>0&&retry<4;retry++){
      const next=Math.max(minScale,Math.floor((scale*Math.max(0,baseHeight-remaining-6)/baseHeight)*1000)/1000);
      if(next>=scale)break;scale=next;applyZoom(scale);remaining=realOverflow();
    }
    s.dataset.trackMenuScale=String(menuScale());s.dataset.trackMenuEffectiveScale=String(Math.round(scale*100));
    scroll.scrollTop=remaining>0?Math.min(previousScroll,remaining):0;
  }
  function reposition(){cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const s=$('sheet');if(!state||!s.classList.contains('track-menu-v'))return;fitMenu(s);if(s.classList.contains('track-popover')&&sheetAnchor?.isConnected)positionTrackPopover(s,sheetAnchor);});}
  function open(t,anchor){
    const s=$('sheet'),veil=$('veil');closeSheet();sheetTrack=t;sheetAnchor=anchor||null;state={t,v:variant(),map:actionMap(t),tab:0,route:null,query:'',category:0};
    const popover=!!(anchor&&matchMedia('(min-width:900px)').matches);
    s.classList.add('track-menu-v');s.dataset.trackMenuStyle=String(state.v);s.dataset.trackMenuScale=String(menuScale());s.classList.toggle('track-popover',popover);veil.classList.toggle('popover',popover);
    const pick=window.ymmPlaylistSelection?.available(anchor)?'<button type="button" class="tm-multi-select" data-tm-multi title="Выбрать несколько треков" aria-label="Выбрать несколько треков">'+icon('playlistAdd')+'</button>':'';
    const f=trackFileSources(t),extra=(!t.uploaded?trackFileSwitches(t):'')+(f.device?sit('download','Сохранить копию локальной замены','act_local_export'):'');
    s.innerHTML='<div class="tm-layout" role="dialog" aria-modal="true" aria-label="Действия с треком">'+
      '<div class="sh-h">'+coverImage(t.cover,trackCoverFallback)+'<div class="tm-head-copy"><div class="bt sheet-track-title">'+esc(t.title||'Без названия')+explicitMarkup(t)+replacementMark(t)+'</div><div class="ba sheet-track-artist">'+esc(t.artist||'')+'</div></div>'+pick+'<button type="button" class="tm-dismiss" aria-label="Закрыть меню">'+icon('close')+'</button></div>'+
      '<div class="tm-scroll"><div class="tm-body">'+content()+'</div><section class="tm-extra">'+box(extra)+'<div data-uncensored-track hidden></div></section></div>'+
      ((canReplaceTrackFile()||canEditTrackLibrary())?'<footer class="tm-footer">'+box(sitSub('edit','Редактировать трек','act_edit_track'))+'</footer>':'')+'</div>';
    paintIcons(s);s.classList.add('on');veil.classList.add('on');fitMenu(s);reposition();document.fonts?.ready.then(()=>{if(state?.t===t)reposition();});
    // Only the active menu owns this slot, even if an asynchronous lookup returns late.
    const slot=s.querySelector('[data-uncensored-track]');Promise.resolve(showUncensoredTrackToggle(t,s)).then(()=>{if(slot?.isConnected&&!slot.hidden){slot.innerHTML=box(slot.innerHTML);paintIcons(slot);reposition();}});
    // A native button is always focusable; no global player shortcuts on navigation.
    s.querySelector('.tm-dismiss')?.focus({preventScroll:true});
  }
  function cleanup(){cancelAnimationFrame(frame);state=null;}
  function settings(){
    const n=variant(),scale=menuScale();return '<section class="settings-section" data-settings-category="appearance"><header>'+icon('more')+'<div><h2>Меню трека</h2><p>Пять компоновок действий, настройка для этого устройства</p></div></header>'+
      settingSelect('trackMenuStyle','Вариант меню','По умолчанию: Быстрые действия',names.map((label,i)=>({label:(i+1)+'. '+label,value:i+1})))+
      '<label class="setting-row" data-setting-key="trackMenuScale"><span class="setting-copy"><b>Масштаб меню</b><small>100% — исходный размер. Подстраивается под окно, чтобы все действия помещались.</small></span><span class="setting-control tm-scale-control"><output class="tm-scale-readout" for="trackMenuScaleRange" id="trackMenuScaleValue">'+scale+'%</output><input type="range" id="trackMenuScaleRange" aria-label="Масштаб меню" min="80" max="150" step="5" value="'+scale+'" oninput="setSetting(\'trackMenuScale\',+this.value)"></span></label>'+
      '<div class="tm-setting-preview" id="trackMenuPreview" data-style="'+n+'"><div class="tm-mini" aria-hidden="true"><i></i><b></b><em></em><em></em><em></em></div><div><b>'+names[n-1]+'</b><small>'+help[n-1]+' · '+scale+'%</small></div></div>'+
      '<button class="tm-preview-button" type="button" onclick="window.ymmTrackMenu.preview()">Открыть меню текущего трека</button></section>';
  }
  function settingsChanged(){const p=$('trackMenuPreview'),n=variant(),scale=menuScale(),out=$('trackMenuScaleValue');if(p){p.dataset.style=n;p.querySelector('div:last-child b').textContent=names[n-1];p.querySelector('small').textContent=help[n-1]+' · '+scale+'%';}if(out)out.value=scale+'%';if(state&&$('sheet').dataset.trackMenuScale!==String(scale))reposition();}
  function preview(){const t=cur_track()||_rowCtx?.[0];if(!t){toast('Сначала выберите трек для предпросмотра');return;}open(t,document.querySelector('.tm-preview-button'));}
  const s=$('sheet');
  s.addEventListener('click',e=>{if(!state||!s.classList.contains('track-menu-v'))return;const b=e.target.closest('button');if(!b)return;const d=b.dataset;
    if(b.classList.contains('tm-dismiss'))return closeSheet();
    if(b.hasAttribute('data-tm-multi'))return window.ymmPlaylistSelection.fromMenu();
    if(d.tmTab!==undefined){state.tab=Number(d.tmTab);refresh('[data-tm-tab="'+state.tab+'"]');}
    if(d.tmRoute!==undefined){state.route=Number(d.tmRoute);refresh('[data-tm-back]');}
    if(d.tmBack!==undefined){const prev=state.route;state.route=null;refresh('[data-tm-route="'+prev+'"]');}
    if(d.tmCategory!==undefined){state.category=Number(d.tmCategory);state.query='';refresh('[data-tm-category="'+state.category+'"]');}
  });
  s.addEventListener('input',e=>{if(!state||!e.target.matches('[data-tm-search]'))return;state.query=e.target.value;
    const r=s.querySelector('.tm-results');if(r){r.innerHTML=searchResults();paintIcons(r);}
    s.querySelectorAll('[data-tm-category]').forEach(x=>x.setAttribute('aria-pressed',String(!state.query&&Number(x.dataset.tmCategory)===state.category)));reposition();});
  s.addEventListener('keydown',e=>{if(!state||!s.classList.contains('track-menu-v'))return;
    if(e.key==='Tab'){const all=[...s.querySelectorAll('button:not([disabled]),input:not([disabled])')].filter(x=>x.getClientRects().length);if(all.length&&((e.shiftKey&&e.target===all[0])||(!e.shiftKey&&e.target===all.at(-1)))){e.preventDefault();(e.shiftKey?all.at(-1):all[0]).focus();}return;}
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(state.route!==null&&state.v===4){const prev=state.route;state.route=null;refresh('[data-tm-route="'+prev+'"]');}else if(state.query){state.query='';refresh('[data-tm-search]');}else closeSheet();return;}
    if(e.key==='/'&&state.v===5&&!e.target.matches('input')){e.preventDefault();e.stopPropagation();s.querySelector('[data-tm-search]')?.focus();return;}
    const keys=['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'];if(!keys.includes(e.key)||e.target.matches('input'))return;
    const g=e.target.closest('.tm-segs,.tm-categories');const all=[...(g||s).querySelectorAll('button:not([disabled]),input:not([disabled])')].filter(x=>x.getClientRects().length);
    if(!all.length)return;const at=all.indexOf(e.target),next=all[(at+(['ArrowRight','ArrowDown'].includes(e.key)?1:-1)+all.length)%all.length];e.preventDefault();e.stopPropagation();next.focus();if(g)next.click();
  });
  s.addEventListener('touchstart',()=>{if(!state)return;s._dismissFromTop=(s.querySelector('.tm-scroll')?.scrollTop||0)<=1;},{passive:true});
  window.addEventListener('resize',reposition,{passive:true});window.visualViewport?.addEventListener('resize',reposition,{passive:true});
  window.addEventListener('ymm-settings-changed',settingsChanged);
  function addExtra(markup){const x=s.querySelector('.tm-extra');if(!x)return;x.insertAdjacentHTML('afterbegin',box(markup));paintIcons(x);reposition();}
  window.ymmTrackMenu={open,cleanup,settings,preview,settingsChanged,variant,menuScale,names,addExtra};
})();
