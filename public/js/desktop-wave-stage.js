/* Opt-in desktop My Wave. No second audio engine and no embedded remote player.
   Recommendation rows and portraits come from the same signed-in catalog as YMM. */
(function(w,d){
  'use strict';
  const desktop=w.matchMedia('(min-width: 900px)'), reduced=w.matchMedia('(prefers-reduced-motion: reduce)');
  let active=null;
  function eligible(){return desktop.matches && !w.ymmIOS && !w.ymmAndroid && !w.ymmDirect;}
  function prefKey(uid){return /^\d{1,24}$/.test(String(uid||''))?'ymm.desktop-wave.v1.'+uid:'';}
  function enabled(uid){try{return !!prefKey(uid)&&localStorage.getItem(prefKey(uid))==='1';}catch(_){return false;}}
  function choose(uid,on){const k=prefKey(uid);if(!k)return false;try{if(on)localStorage.setItem(k,'1');else localStorage.removeItem(k);return true;}catch(_){return false;}}
  const visuals=Object.freeze({portrait:'Фото артиста',none:'Без фото артиста',cover:'Обложка вместо фото'});
  function visualMode(uid){try{const m=localStorage.getItem(prefKey(uid)+'.visual');return Object.hasOwn(visuals,m)?m:'portrait';}catch(_){return 'portrait';}}
  function setVisual(uid,m){const k=prefKey(uid);if(!k||!Object.hasOwn(visuals,m))return false;try{if(m==='portrait')localStorage.removeItem(k+'.visual');else localStorage.setItem(k+'.visual',m);return true;}catch(_){return false;}}
  function setting(uid){
    if(!eligible()||!prefKey(uid))return '';const on=enabled(uid),mode=visualMode(uid);
    return '<label class="setting-row" data-setting-key="desktopWaveStage" data-search="главная колесо рекомендаций компьютер"><span class="setting-copy"><b>Новая «Моя волна» на компьютере</b><small>Колесо рекомендаций слева, трек и управление справа.</small></span><input id="setDesktopWaveStage" type="checkbox" class="setting-toggle" '+(on?'checked':'')+'></label>'+
      '<label class="setting-row" data-setting-key="desktopWaveVisual" data-search="портрет фото артиста фон обложка волна компьютер"><span class="setting-copy"><b>Изображение в «Моей волне»</b><small>Что показывать на сцене новой настольной волны.</small></span><span class="setting-control"><select class="setting-select" id="setDesktopWaveVisual" '+(on?'':'disabled')+'>'+Object.entries(visuals).map(([v,n])=>'<option value="'+v+'" '+(v===mode?'selected':'')+'>'+n+'</option>').join('')+'</select></span></label>';
  }
  function bindSetting(c,uid){
    const b=c.querySelector('#setDesktopWaveStage'),v=c.querySelector('#setDesktopWaveVisual');if(!b||!v)return;
    b.onchange=()=>{if(!choose(uid,b.checked)){b.checked=!b.checked;toast('Не удалось сохранить выбор');}v.disabled=!b.checked;};
    v.onchange=()=>{if(!setVisual(uid,v.value)){v.value=visualMode(uid);toast('Не удалось сохранить выбор');}};
  }
  const drawings={
    play:'<path fill="currentColor" stroke="none" d="M7.1 4.1a1 1 0 0 1 1.5-.86l13 7.9a1 1 0 0 1 0 1.72l-13 7.9a1 1 0 0 1-1.5-.86z"/>',
    pause:'<g fill="currentColor" stroke="none"><rect x="5" y="3" width="5" height="18" rx="1"/><rect x="14" y="3" width="5" height="18" rx="1"/></g>',
    previous:'<path d="M5 5v14"/><path fill="currentColor" stroke="none" d="m18.7 4.7-11.4 6.4a1 1 0 0 0 0 1.8l11.4 6.4c.8.5 1.3.2 1.3-.7V5.4c0-.9-.5-1.2-1.3-.7Z"/>',
    next:'<path d="M19 5v14"/><path fill="currentColor" stroke="none" d="m5.3 4.7 11.4 6.4a1 1 0 0 1 0 1.8L5.3 19.3c-.8.5-1.3.2-1.3-.7V5.4c0-.9.5-1.2 1.3-.7Z"/>',
    heart:'<path d="M12 20.1C7.2 16.8 2.8 13.4 2.8 8.8A4.9 4.9 0 0 1 12 6.5a4.9 4.9 0 0 1 9.2 2.3c0 4.6-4.4 8-9.2 11.3Z"/>',
    dislike:'<path d="M6.1 4.7c2.4-1.1 4.5-.2 5.9 1.8a4.9 4.9 0 0 1 9.2 2.3c0 1.9-.8 3.6-2 5.1M3.3 7c-.3.6-.5 1.2-.5 1.8 0 4.6 4.4 8 9.2 11.3 1.1-.7 2.1-1.5 3.2-2.3M2 2l20 20"/>',
    more:'<g fill="currentColor" stroke="none"><circle cx="4.3" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19.7" cy="12" r="1.8"/></g>',
    vol:'<path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
    mute:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9l5 6m0-6-5 6"/>',
    explicit:'<circle cx="12" cy="12" r="8.6"/><path d="M12 7.9v5.2"/><circle fill="currentColor" stroke="none" cx="12" cy="16.15" r="1.12"/>',
    explicitE:'<rect x="3" y="3" width="18" height="18" rx="4.25"/><path d="M15.2 7.5H9.4v9h5.8m-5.8-4.6h4.9"/>',
    shake:'<path d="M2 7h3c3 0 4.2 1.6 6.8 5.2s3.7 4.8 6.4 4.8H22m-4.1-4L22 17l-4.1 4M2 19v-2h3c1.6 0 2.9-.7 4-2m4.5-5.8C15 7.5 16 7 18.7 7H22m-4.1-4L22 7l-4.1 4"/>',
    reset:'<path d="m9 4-6 6 6 6M4 10h10a5.4 5.4 0 0 1 0 10H4"/>',
    wave:'<path d="M2.5 12h3l2.2-6 3.1 12 3.4-14 3.3 14.5 1.9-6.5h2.1"/>',
    music:'<path d="M9 17V6l11-2v11M9 7l11-2"/><ellipse cx="6" cy="17.5" rx="3" ry="2.4"/><ellipse cx="17" cy="15.5" rx="3" ry="2.4"/>'
  };
  function svgIcon(name){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+drawings[name]+'</svg>';}
  function b(cls,label,icon){const x=d.createElement('button');x.type='button';x.className=cls;x.setAttribute('aria-label',label);x.title=label;if(icon)x.innerHTML=svgIcon(icon);return x;}
  function setImage(im,raw,fail){if(!raw||typeof raw!=='string'){fail?.();return;}const src=plCoverUrl(raw);if(!src){fail?.();return;}im.onerror=fail||null;im.src=src;}
  function actionChoice(){return {id:'.shake',type:'action',name:'Встряхнуть Мою волну'};}
  function imageFor(st){const raw=st.image||st.cover||st.icon;if(typeof raw==='string')return raw;if(raw&&typeof raw.url==='string')return raw.url;return '';}
  // The wheel already supplies the artwork for this exact seed. Do not select an icon
  // by a translated label, CSS recolouring, a silhouette test or a radio directory tile.
  function cropCandidates(s){
    const kind=s.type==='artist'?'portrait':'agent';
    const art=(Array.isArray(s.wheelArt)?s.wheelArt:[]).filter(a=>a?.kind===kind&&typeof a.url==='string');
    if(!art.length&&kind==='portrait'&&!s.wheelSource&&imageFor(s))return [{kind,url:imageFor(s)}];
    return art;
  }
  // The chosen station and the playing track are different things: a
  // recommendation from an artist may feature a completely different artist.
  // Remember labels obtained from real station metadata or an explicit source
  // action; scope these transient names to the current account.
  const stationContexts=new Map();let stationOwner='';
  function rememberStation(st){
    const owner=typeof me!=='undefined'?String(me?.uid||''):'';if(!owner||!st?.id)return;
    if(stationOwner!==owner){stationContexts.clear();stationOwner=owner;}
    const id=String(st.id),name=typeof st.name==='string'?st.name.trim():'',old=stationContexts.get(id);
    if(stationContexts.size>=48&&!old)stationContexts.delete(stationContexts.keys().next().value);
    stationContexts.set(id,{...old,id,type:st.type||old?.type||id.split(':')[0],name:name||old?.name||'',color:st.color||old?.color||'',image:imageFor(st)||old?.image||''});
  }
  const stationKinds={artist:'Волна по артисту',genre:'Волна по жанру',language:'Волна по языку',mood:'Волна под настроение',activity:'Волна под занятие',epoch:'Волна по эпохе',character:'Волна по характеру',track:'Волна по треку',album:'Волна по альбому',playlist:'Волна по плейлисту',recommendation:'Рекомендации'};
  function stationCaption(st){
    if(!st?.id||st.id==='user:onyourwave')return 'Моя волна';
    const name=typeof st.name==='string'&&!['undefined','null'].includes(st.name)?st.name.trim():'',type=st.type||String(st.id).split(':')[0];
    const kind=stationKinds[type]||(type==='personal'||type==='user'?'Моя волна':'Волна');
    return name&&name.toLocaleLowerCase('ru')!==kind.toLocaleLowerCase('ru')?kind+' · '+name:kind;
  }
  function stop(){if(active){active.dispose();active=null;}}
  function mount(c,uid){
    stop();let live=true,wheelRequest=0,rows=[],logical=[],loopPad=0,rawStations=[],enriched=[],preview=null,choice=currentWaveChoice(),pending=0,artTicket=0,loading=false,error='',currentKey='',rowKey='',anim=0,lastPx=-1,lastCenter=-1,lastGain=-1,likedTrackInFlight=false;
    const visual=visualMode(uid),shutdown=new AbortController(),o={signal:shutdown.signal},portraits=new Map();
    function actualStation(){
      const t=cur_track();if(!waveMode||!t)return null;
      const id=String(t._waveStation||waveStation||'');if(!id)return null;if(id==='user:onyourwave')return defaultWaveChoice();
      const sources=[stationOwner===String(uid)&&stationContexts.get(id),rawStations.find(x=>String(x.id)===id),enriched.find(x=>String(x.id)===id),String(choice.id)===id&&choice].filter(Boolean);
      if(sources.length){const known={...sources[0]};for(const key of ['name','type','color','image']){known[key]=sources.find(x=>x[key])?.[key]||'';}return known;}
      // Only a matching source artist ID is evidence for its name. Never use
      // the unrelated artist of a recommended track as the station's name.
      const type=id.split(':')[0],sameArtist=type==='artist'&&t.artistList?.find(a=>'artist:'+String(a.id)===id);
      return {id,type,name:sameArtist?.name||''};
    }
    const playingStation=actualStation();if(playingStation)choice=playingStation;
    const scene=d.createElement('section');scene.className='desktop-wave-stage';scene.dataset.visual=visual;scene.setAttribute('aria-label','Моя волна');
    scene.innerHTML='<div class="dws-wash" aria-hidden="true"></div><section class="dws-left" aria-label="Рекомендации моей волны"><div class="dws-wheel" tabindex="0" role="group" aria-label="Колесо рекомендаций. Используйте стрелки вверх и вниз"><div class="dws-tracklist"></div></div></section>'+
      '<section class="dws-right" aria-label="Выбранная волна"><div class="dws-halo" aria-hidden="true"><canvas id="homeShader" aria-hidden="true"></canvas></div><div class="dws-stage-tag"><span class="dws-stage-context" aria-live="polite">Моя волна</span><button type="button" class="dws-reset" aria-label="Вернуться к привычной волне" hidden><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>'+
      '<div class="dws-hero"><div class="dws-stage-name"><strong>Моя волна</strong></div><div class="dws-visual"><button type="button" class="dws-portrait-link" aria-label="Открыть страницу исполнителя" hidden disabled><img class="dws-portrait" alt="" hidden></button></div></div>'+
      '<div class="dws-console"><div class="dws-thumb-slot"><button type="button" class="dws-cover" aria-label="Открыть полноэкранный плеер"><img alt=""></button></div><div class="dws-line"><div class="dws-gain"></div><div class="dws-time"><button type="button" class="dws-label"></button><span class="dws-explicit" role="img" aria-label="Ненормативная лексика" hidden></span><input class="dws-scrub" type="range" min="0" max="1000" step="1" value="0" aria-label="Позиция в треке"><small class="dws-clock" aria-hidden="true"></small></div></div><div class="dws-transport"></div></div>'+
      '<div class="dws-bottom"><p class="dws-status" aria-live="polite"></p><button class="dws-retry" type="button" hidden>Повторить</button></div></section>';
    c.replaceChildren(scene);c.scrollTop=0;d.documentElement.classList.add('ymm-desktop-wave');scene.dataset.motion=String(!!getSetting('waveMotion'));
    const $s=s=>scene.querySelector(s),wheel=$s('.dws-wheel'),list=$s('.dws-tracklist'),label=$s('.dws-label'),cover=$s('.dws-cover'),coverIm=cover.firstElementChild,hero=$s('.dws-stage-name strong'),portrait=$s('.dws-portrait'),portraitLink=$s('.dws-portrait-link'),stationName=$s('.dws-stage-context'),status=$s('.dws-status'),retry=$s('.dws-retry'),scrub=$s('.dws-scrub'),clock=$s('.dws-clock'),time=$s('.dws-time'),mark=$s('.dws-explicit'),gain=$s('.dws-gain'),line=$s('.dws-line'),transport=$s('.dws-transport');
    // Only the large-cover layout has a separate track heading and artist credit.
    const credit=visual==='cover'?d.createElement('div'):null;
    if(credit){const slot=d.createElement('div');slot.className='dws-art-slot';slot.append(cover);credit.className='dws-artist-credit';credit.hidden=true;$s('.dws-visual').append(slot,credit);label.hidden=true;}
    const neutral=[103,103,103],pigments=new Map();let palette='';
    const reset=$s('.dws-reset');reset.onclick=()=>select(defaultWaveChoice(),true);
    function tint(rgb,source,white=false){
      const value='rgb('+rgb.join(',')+')';
      scene.dataset.pigmentSource=source;
      // Two different gray covers can produce the same capped shader pigment.
      // Set this from the source artwork (before that cap), even on cache hits.
      scene.dataset.whitePigment=String(white);
      if(value===palette)return;
      palette=value;
      const light=rgb.map(n=>{const f=n/255;return f<=.04045?f/12.92:((f+.055)/1.055)**2.4;});
      scene.dataset.brightPigment=String(.2126*light[0]+.7152*light[1]+.0722*light[2]>=.35);
      scene.style.setProperty('--dws-pigment',palette);
      if(homeShaderGL&&scene.contains(homeShaderCanvas))homeShaderGL.setColor(palette);
    }
    function coverPigment(rgb){
      // Use the player's natural artwork sample. Preserve hue/exposure; only lift
      // pure blacks and cap whites so the one existing halo remains visible.
      const tone=homeVibeColorHsl('rgb('+rgb.join(',')+')'),hi=Math.max(...rgb),lo=Math.min(...rgb),delta=hi-lo;
      const muted=delta<14||delta<.18*hi;
      return {rgb:homeVibeHsl2rgb(muted?0:tone.h,muted?0:tone.s/100,Math.max(.19,Math.min(.70,tone.l/100))).map(x=>Math.round(x*255)),
        // Only neutral white / near-white may use dark text. Bright chromatic
        // art (including yellow) or light gray is not white.
        white:lo>=232&&delta<=12};
    }
    function paintPalette(t,ticket,src){
      const adaptive=!!getSetting('waveCoverColor');
      if(!adaptive||!t){
        const hex=/^#([0-9a-f]{6})$/i.exec(choice.color||'');
        tint(hex?hex[1].match(/../g).map(n=>parseInt(n,16)):neutral,hex?'station':'neutral');return;
      }
      // Never use the station accent, artist avatar, placeholder, or old track
      // as a substitute for missing/failed artwork of a real track.
      const placeholder=/(?:^|\/)(?:track|album)-fallback\.png(?:[?#]|$)/i;
      const candidates=[...new Set([src,t.cover].filter(c=>c&&typeof c==='string'&&!placeholder.test(c)).map(plCoverUrl))];
      const saved=candidates.map(c=>pigments.get(c)).find(Boolean);
      if(saved){tint(saved.rgb,'artwork',saved.white);return;}
      tint(neutral,'neutral');
      const tid=String(t.id),valid=()=>isActive()&&ticket===artTicket&&String(track()?.id)===tid&&fullCover(track())===src&&!!getSetting('waveCoverColor');
      function sample(i){
        const url=candidates[i];if(!url||!valid())return;
        artColor(url,(_col,ok,rgb)=>{
          if(!valid())return;
          if(!ok||!rgb){sample(i+1);return;}
          const tone=coverPigment(rgb);
          // Keep the cache bounded and do not retain large embedded cover URLs.
          if(url.length<=2048){if(pigments.size>=32)pigments.delete(pigments.keys().next().value);pigments.set(url,tone);}
          tint(tone.rgb,'artwork',tone.white);
        });
      }
      sample(0);
    }
    const mute=b('dws-button dws-volume','Выключить звук','vol'),dislike=b('dws-button dws-dislike','Не нравится','dislike'),like=b('dws-button dws-like','Нравится','heart'),menu=b('dws-button dws-menu','Меню трека','more'),prevBtn=b('dws-key dws-prev','Предыдущий трек','previous'),play=b('dws-play','Слушать','play'),nextBtn=b('dws-key dws-next','Следующий трек','next');
    const gainPop=d.createElement('div'),vol=d.createElement('input');gainPop.className='dws-gain-pop';vol.type='range';vol.min='0';vol.max='100';vol.step='1';vol.setAttribute('aria-label','Громкость');vol.setAttribute('aria-orientation','vertical');gainPop.append(vol);gain.append(mute,gainPop);line.insertBefore(dislike,time);line.append(like,menu);transport.append(prevBtn,play,nextBtn);mark.innerHTML=svgIcon('explicit');
    const isActive=()=>live&&scene.isConnected&&String(me?.uid||'')===String(uid),track=()=>cur_track()||preview?.items?.[0]||null;
    function artistId(t){const id=String(t?.artistList?.[0]?.id??t?.artistId??'');return id&&!['undefined','null'].includes(id)?id:'';}
    function navigateTrack(){
      const t=track();if(!isActive()||!t?.id)return;
      if(t.albumId)return openAlbumTrack(t.albumId,t.id,false);
      // A local or standalone track can lack an album. Show its actual
      // information card instead of starting it or guessing an album.
      return openTrackCard(t);
    }
    const mod=(a,n)=>((a%n)+n)%n;
    function center(i,instant=false){const row=rows[i];if(!row)return;const y=row.offsetTop+row.offsetHeight/2-wheel.clientHeight/2;wheel.scrollTo({top:y,behavior:instant||loopPad||reduced.matches?'instant':'smooth'});}
    function loopTop(top){
      if(!loopPad||!logical.length||!rows[loopPad])return top;
      const anchor=rows[loopPad]._mid-wheel.clientHeight/2,step=list._step||rowStep(),period=logical.length*step;
      // Preserve the fractional pixel between two cards when a full rotation
      // wraps. Both ends contain identical presentation-only copies.
      return period>0?anchor+mod(top-anchor+step/2,period)-step/2:top;
    }
    function normalizeScroll(){
      if(!loopPad)return;const next=loopTop(wheel.scrollTop);
      if(Math.abs(next-wheel.scrollTop)>1)wheel.scrollTo({top:next,behavior:'instant'});
    }
    function paintArc(){
      anim=0;if(!isActive()||!rows.length)return;normalizeScroll();
      const step=Math.max(1,list._step||rowStep()),h=wheel.clientHeight,sc=wheel.scrollTop,m=sc+h/2;
      if(sc===lastPx&&h===lastCenter)return;lastPx=sc;lastCenter=h;
      const base=rows[0]._mid||0,low=Math.max(0,Math.floor((sc-base)/step)-1),high=Math.min(rows.length-1,Math.ceil((sc+h-base)/step)+1);
      const width=wheel.clientWidth;
      for(let i=low;i<=high;i++){const row=rows[i],dist=Math.min(1,Math.abs((row._mid-m)/Math.max(1,h/2))),curve=(1-Math.cos(dist*Math.PI/2))*Math.min(width*.19,142);
        row.style.setProperty('--arc',curve.toFixed(1)+'px');row.style.setProperty('--depth',(1-.54*dist*dist).toFixed(3));}
    }
    function rowStep(){return rows.length>1?rows[1].offsetTop-rows[0].offsetTop:rows[0]?.offsetHeight||1;}
    function measure(){if(!isActive()||!rows.length)return;list._step=rowStep();for(const row of rows)row._mid=row.offsetTop+row.offsetHeight/2;lastPx=-1;paintArc();}
    function frame(){if(!anim)anim=requestAnimationFrame(paintArc);}
    wheel.addEventListener('scroll',frame,{...o,passive:true});
    wheel.addEventListener('wheel',e=>{
      if(!loopPad||!e.deltaY||e.ctrlKey)return;
      // Native wheel clamping at the edge would lose long / high-resolution
      // deltas, so fold the intended scroll position before applying it.
      e.preventDefault();const delta=e.deltaMode===1?e.deltaY*16:e.deltaMode===2?e.deltaY*wheel.clientHeight:e.deltaY;
      wheel.scrollTo({top:loopTop(wheel.scrollTop+delta),behavior:'instant'});frame();
    },{...o,passive:false});
    function pickCenter(){const m=wheel.scrollTop+wheel.clientHeight/2;let idx=0;for(let i=1;i<rows.length;i++)if(Math.abs(rows[i]._mid-m)<Math.abs(rows[idx]._mid-m))idx=i;return idx;}
    wheel.addEventListener('keydown',e=>{if(!logical.length||!['ArrowDown','ArrowUp','Home','End','PageDown','PageUp'].includes(e.key))return;e.preventDefault();e.stopPropagation();
      const focused=logical.findIndex(s=>String(s.id)===d.activeElement?.dataset.station),at=focused>=0?focused:mod(pickCenter()-loopPad,logical.length),step=e.key==='PageUp'||e.key==='PageDown'?4:1;
      const i=e.key==='Home'?0:e.key==='End'?logical.length-1:mod(at+step*(['ArrowDown','PageDown'].includes(e.key)?1:-1),logical.length),row=rows[loopPad+i];row.focus({preventScroll:true});center(loopPad+i,true);
    },o);
    function normalizedStations(){
      const seen=new Set(),out=[];
      function add(s){if(!s||!s.name||!s.id||seen.has(String(s.id)))return;
        if(!s.wheelSource&&(s.type==='track'||s.id==='user:onyourwave'||s.id==='.shake'))return;
        seen.add(String(s.id));out.push({...s});}
      if(rawStations.some(s=>s.wheelSource))rawStations.forEach(add);
      else {rawStations.slice(0,2).forEach(add);enriched.slice(0,1).forEach(add);rawStations.slice(2,5).forEach(add);enriched.slice(1,2).forEach(add);rawStations.slice(5).forEach(add);enriched.slice(2).forEach(add);}
      const real=out.slice(0,60),mid=Math.floor(real.length/2);
      if(!real.some(s=>s.type==='return')&&choice.id!=='user:onyourwave')real.splice(mid,0,{...defaultWaveChoice(),type:'return',name:'Назад к привычному'});
      if(!real.some(s=>s.id==='.shake'))real.splice(Math.floor(real.length/2),0,actionChoice());
      return real;
    }
    function drawWheel(){
      if(!isActive())return;
      const items=normalizedStations(),key=items.map(s=>JSON.stringify([s.id,s.name,s.type,s.artistCaption,s.unavailable,s.target,s.wheelArt])).join('~~');
      if(key===rowKey){rows.forEach(x=>{x.classList.toggle('is-selected',x.dataset.station===choice.id);if(x.hasAttribute('data-id'))x.setAttribute('aria-pressed',String(x.dataset.station===choice.id));});return;}
      const old=rows.length?rows[pickCenter()]?.dataset.station:null,focus=d.activeElement?.closest('.dws-station')?.dataset.station;
      rowKey=key;list.replaceChildren();logical=items;
      // One semantic list; surround it with presentation-only copies, as in
      // the observed cyclic wheel. No new recommendations or network calls
      // are synthesized during rotations. Copies never get a duplicate ID.
      loopPad=items.length>1?Math.max(items.length,8):0;
      wheel.classList.toggle('dws-looping',!!loopPad);
      rows=Array.from({length:items.length+2*loopPad},(_,index)=>{
        const local=mod(index-loopPad,items.length),s=items[local],id=String(s.id),ghost=index<loopPad||index>=loopPad+items.length;
        const el=b('dws-station',s.type==='artist'?'Волна по исполнителю '+s.name:s.name);el.dataset.station=id;el.dataset.kind=s.type||'';
        el.classList.toggle('is-selected',id===choice.id);if(ghost){el.setAttribute('aria-hidden','true');el.tabIndex=-1;el.addEventListener('mousedown',e=>e.preventDefault());}
        else{el.dataset.id=id;el.setAttribute('aria-pressed',String(id===choice.id));}
        if(s.unavailable){el.setAttribute('aria-disabled','true');el.title='Эта рекомендация пока не поддерживается текущим плеером';}
        const icon=d.createElement('span'),txt=d.createElement('span');icon.className='dws-station-art';txt.className='dws-station-copy';
        if(s.type==='artist'){const t=d.createElement('small');t.textContent=s.artistCaption||'Артист';txt.append(t);}
        const name=d.createElement('strong');name.textContent=s.name;txt.append(name);el.append(icon,txt);
        const action=s.type==='action'||s.type==='return',candidates=action&&!(s.wheelArt||[]).length?waveStageActionImages(s.type==='return').map(url=>({kind:'control',url})):cropCandidates(s),img=d.createElement('img');
        img.alt='';img.loading='lazy';img.decoding='async';icon.append(img);let n=0;
        const showNext=()=>{
          const art=candidates[n];if(!art){img.onload=img.onerror=null;icon.replaceChildren();icon.dataset.art='unavailable';if(s.type==='artist')icon.textContent=Array.from(s.name)[0]||'';return;}
          n++;icon.dataset.art=art.kind;setImage(img,art.url,showNext);
        };showNext();
        el.onclick=()=>{center(loopPad+local,true);if(s.unavailable)return;
          if(s.type==='setting'){go('settings');return;}
          if(s.type==='album'){openAlbum(s.albumId);return;}
          if(s.type==='promo'){const [kind,target]=String(s.target||'').split(':');if(kind==='album')openAlbum(target);else if(kind==='artist')openArtist(target);return;}
          if(id==='.shake'){scene.dataset.shaking=String(Date.now());scene.classList.remove('dws-pulse');void scene.offsetWidth;scene.classList.add('dws-pulse');if(homeShaderGL)homeShaderGL.react();select(choice,true);}
          else select(s.type==='return'?defaultWaveChoice():s,true);
        };
        list.append(el);return el;});
      measure();const id=old&&items.some(s=>String(s.id)===old)?old:choice.id==='user:onyourwave'?'.shake':String(choice.id);
      const wanted=items.findIndex(s=>String(s.id)===id),index=wanted>=0?wanted:Math.max(0,items.findIndex(s=>s.type==='return'));center(loopPad+index,true);paintArc();if(focus)rows.find(x=>x.dataset.id===focus)?.focus({preventScroll:true});
    }
    const size=new ResizeObserver(()=>{measure();});size.observe(wheel);wheel.addEventListener('focusin',e=>{const row=e.target.closest('.dws-station');if(row&&row.matches(':focus-visible'))center(rows.indexOf(row));},o);
    function saveChoice(st){try{localStorage.setItem(WAVE_PICK_KEY,JSON.stringify({id:String(st.id),name:String(st.name),type:String(st.type||''),color:String(st.color||''),image:imageFor(st)}));}catch(_){}window._homeWave=[];window._homeWaveStation='';}
    function begin(batch,st){if(!batch?.items?.length)return;waveStation=batch.station||st.id;waveBatchId=batch.batchId||'';window._homeWave=[];playQueue(batch.items,0,true);const ct=d.getElementById('fcontext');if(ct&&st.id!=='user:onyourwave')ct.textContent='Моя волна · '+st.name;}
    let armed=false;
    async function select(st,wantsPlay){
      const epoch=++pending,changed=String(choice.id)!==String(st.id);choice=st;loading=true;error='';preview=null;armed=!!wantsPlay;rememberStation(st);if(changed)stations();
      if(wantsPlay)saveChoice(st);refresh();drawWheel();
      try{const batch=await fetchHomeWave(st.id);if(!isActive()||epoch!==pending)return;preview=batch?.items?.length?batch:null;
        if(!preview)error='Пока нет рекомендаций';else{enriched=preview.items.flatMap(t=>(t.artistList||[]).filter(a=>a?.id&&a.name).map(a=>({id:'artist:'+a.id,type:'artist',name:a.name,image:a.cover||''})));if(armed)begin(preview,st);}
      }catch(_){if(epoch===pending)error='Не удалось загрузить волну';}
      finally{if(isActive()&&epoch===pending){loading=false;armed=false;refresh();drawWheel();}}
    }
    async function stations(){const seq=++wheelRequest;try{const result=(await jget('/api/stations?view=desktop-wheel&station='+encodeURIComponent(choice.id))).items||[];if(isActive()&&seq===wheelRequest&&Array.isArray(result)){rawStations=result;refresh();drawWheel();}}catch(_){/* The real wave can still supply artist rows. */}}
    function attemptArt(t,ticket,showPortrait){
      portrait.hidden=portraitLink.hidden=true;portrait.removeAttribute('src');scene.classList.remove('has-portrait');
      if(visual!=='portrait'||!t||!showPortrait)return;
      const candidates=[t.cutoutCover,t.artistList?.[0]?.cutoutCover],tried=new Set();let asked=false;const primary=artistId(t);portraitLink.disabled=!primary;portraitLink.setAttribute('aria-label','Открыть страницу исполнителя '+(t.artistList?.[0]?.name||t.artist||''));
      const valid=()=>isActive()&&artTicket===ticket;
      function nextPortrait(){if(!valid())return;let p;while(candidates.length&&!p){const x=candidates.shift();if(typeof x==='string'&&x&&!tried.has(x)){tried.add(x);p=x;}}
        if(!p){const id=primary;if(!asked&&/^\d+$/.test(id)){asked=true;if(!portraits.has(id)){if(portraits.size>=40)portraits.delete(portraits.keys().next().value);portraits.set(id,jget('/api/artist?id='+encodeURIComponent(id)).then(r=>r?.info?.artist?.cutoutCover||'').catch(()=>''));}portraits.get(id).then(x=>{if(valid()&&x){candidates.push(x);nextPortrait();}});}return;}
        const probe=new Image();probe.onload=()=>{if(valid()&&probe.naturalWidth){portrait.src=probe.src;portrait.hidden=portraitLink.hidden=false;scene.classList.add('has-portrait');}};probe.onerror=nextPortrait;setImage(probe,p,nextPortrait);
      }nextPortrait();
    }
    function paintCover(t){
      const current=cur_track(),id=++artTicket,artist=String(t?.artist||t?.artistList?.map(a=>a.name).filter(Boolean).join(', ')||(t?.artists||[]).join(', ')||'');const showArtist=!!current&&!!artist;
      const title=(credit?t?.title:showArtist&&artist)||choice.name||'Моя волна';
      hero.parentElement.dataset.long=String(title.length>18);hero.parentElement.dataset.artists=String(!credit&&showArtist);hero.title=title;
      if(credit&&t?.id){
        const link=b('dws-track-link','Открыть трек: '+title);link.textContent=title;link.onclick=navigateTrack;hero.replaceChildren(link);
      }else if(!credit&&showArtist){hero.innerHTML=artistLinks(t)||esc(artist);}
      else{hero.textContent=title;}
      if(credit){credit.innerHTML=t?(artistLinks(t)||esc(artist)):'';credit.title=credit.textContent;credit.hidden=!credit.textContent;credit.dataset.long=String(credit.textContent.length>42);}
      const src=t&&fullCover(t);cover.hidden=!t;
      if(t){
        const missing=()=>{if(id===artTicket){coverIm.onerror=null;coverIm.src='/img/track-fallback.png';}};
        setImage(coverIm,src||'/img/track-fallback.png',()=>{if(id===artTicket&&t.cover&&t.cover!==src)setImage(coverIm,t.cover,missing);else missing();});
      }else coverIm.removeAttribute('src');
      time.title=t?[artist,t.title].filter(Boolean).join(' — '):'';label.textContent=t?.title||(loading?'Подбираем музыку…':'Моя волна');label.disabled=!t?.id;label.setAttribute('aria-label',t?.id?'Открыть трек: '+(t.title||''):(label.textContent||'Моя волна'));label.title=t?.title||'';mark.hidden=!t?.explicit||!getSetting('showExplicit');mark.innerHTML=svgIcon(getSetting('explicitStyle')===1?'explicit':'explicitE');
      paintPalette(t,id,src);
      attemptArt(t,id,showArtist);
    }
    function symbol(btn,s,label){if(btn.dataset.icon!==s){btn.dataset.icon=s;btn.innerHTML=svgIcon(s);}btn.setAttribute('aria-label',label);btn.title=label;}
    function progress(){
      if(!isActive())return;const now=cur_track(),t=track(),dur=now?seekDuration():Number(t?.durationMs||0)/1000,ct=now?(audio.currentTime||0):0,frac=dur?Math.max(0,Math.min(1,ct/dur)):0;scrub.disabled=!now||!dur;
      if(!scrub.matches(':active'))scrub.value=String(Math.round(frac*1000));time.style.setProperty('--played',(frac*100).toFixed(3)+'%');const value=fmtS(ct)+' / '+fmtS(dur);if(clock.textContent!==value){clock.textContent=value;scrub.setAttribute('aria-valuetext',value);}
      const gain=Math.round((audio.muted?0:Math.sqrt(audio.volume))*100);if(gain!==lastGain){lastGain=gain;vol.value=String(gain);symbol(mute,gain?'vol':'mute',gain?'Выключить звук':'Включить звук');}
    }
    function refresh(){
      if(!isActive())return;
      if(!loading){
        const actual=actualStation();
        if(actual){const changed=String(actual.id)!==String(choice.id);choice=actual;if(changed){drawWheel();stations();}}
      }
      const caption=stationCaption(choice);
      if(stationName.textContent!==caption)stationName.textContent=caption;
      stationName.title=caption;reset.hidden=choice.id==='user:onyourwave';
      const t=track(),current=cur_track(),same=!!(t&&current&&String(t.id)===String(current.id)),playing=same&&!audio.paused&&!audio.ended,key=[t?.id,t?.title,t?.artist,t?.artistId,t?.albumId,t?.artistList?.map(a=>a.id+':'+a.name).join(','),t?.artists?.join(','),t&&fullCover(t),t?.cutoutCover,t?.artistList?.[0]?.cutoutCover,!!t?.explicit,!!current,choice.id,choice.color,t?.cover,!!getSetting('waveCoverColor'),loading&&!t].join('|');
      if(key!==currentKey){currentKey=key;paintCover(t);}symbol(play,playing?'pause':'play',playing?'Пауза':'Слушать');scene.dataset.playing=String(playing);const on=!!t&&_likes.has(String(t.id));like.setAttribute('aria-pressed',String(on));like.setAttribute('aria-label',on?'Убрать из «Мне нравится»':'Нравится');like.title=like.getAttribute('aria-label');like.disabled=!t||likedTrackInFlight;dislike.disabled=menu.disabled=!t;prevBtn.disabled=nextBtn.disabled=!current||loading;cover.disabled=!current&&!preview?.items?.length;cover.setAttribute('aria-label',visual==='cover'?'Открыть трек: '+(t?.title||''):'Открыть полноэкранный плеер');
      const message=error||(!t&&loading?'Подбираем музыку…':'');if(status.textContent!==message)status.textContent=message;retry.hidden=!error;progress();
    }
    play.onclick=()=>{if(cur_track())togglePlay();else if(preview?.items?.length)begin(preview,choice);else if(loading)armed=true;else select(choice,true);refresh();};
    label.onclick=navigateTrack;
    portraitLink.onclick=()=>{const id=artistId(track());if(id&&isActive())openArtist(id);};
    cover.onclick=()=>{if(visual==='cover')return navigateTrack();if(!cur_track()&&preview?.items?.length)begin(preview,choice);if(cur_track())openFull(false);};
    like.onclick=async()=>{const t=track();if(!t||likedTrackInFlight)return;likedTrackInFlight=true;refresh();try{await likeTrack(t,!_likes.has(String(t.id)));}finally{likedTrackInFlight=false;refresh();}};
    dislike.onclick=async()=>{const t=track();if(!t)return;if(cur_track())await dislikeTrack(t,true);else if(await dislikeTrack(t,false)&&isActive()){if(preview?.items.length>1){preview={...preview,items:preview.items.slice(1)};refresh();}else select(choice,false);}};
    menu.onclick=()=>{if(track())openSheet(track(),menu);};prevBtn.onclick=()=>{if(cur_track())prev();};nextBtn.onclick=()=>{if(cur_track())next(false,true);};
    mute.onclick=()=>{toggleMute();progress();};vol.oninput=()=>{setVolumeLevel(+vol.value/100);progress();};
    vol.onkeydown=e=>{if(!['Home','End','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();e.stopPropagation();const step=['ArrowDown','ArrowLeft'].includes(e.key)?-3:3;setVolumeLevel((e.key==='Home'?0:e.key==='End'?100:Math.max(0,Math.min(100,+vol.value+step)))/100);progress();};
    scrub.oninput=()=>{if(cur_track()&&seekDuration()){audio.currentTime=+scrub.value/1000*seekDuration();refreshPlaybackProgress();}};scrub.onkeydown=e=>{const dur=seekDuration();if(!cur_track()||!dur||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))return;e.preventDefault();e.stopPropagation();const pos=e.key==='Home'?0:e.key==='End'?dur:(audio.currentTime||0)+(['ArrowLeft','ArrowDown'].includes(e.key)?-5:5);audio.currentTime=Math.max(0,Math.min(dur,pos));refreshPlaybackProgress();};
    retry.onclick=()=>{stations();select(choice,false);};
    const observer=new ResizeObserver(measure);observer.observe(list);
    active={refresh,progress,dispose(){live=false;pending++;artTicket++;if(scene.querySelector('#homeShader')===homeShaderCanvas)stopHomeShader();shutdown.abort();size.disconnect();observer.disconnect();cancelAnimationFrame(anim);d.documentElement.classList.remove('ymm-desktop-wave');portraits.clear();}};
    function syncShader(){if(!isActive())return;const moving=!!getSetting('waveMotion')&&!reduced.matches&&!d.hidden;scene.dataset.still=String(!moving);if(reduced.matches||!getSetting('waveMotion')||d.hidden){stopHomeShader();scene.classList.remove('dws-live-shader');return;}const canvas=scene.querySelector('#homeShader');startHomeShader().then(()=>{if(!isActive()||canvas!==homeShaderCanvas||!homeShaderGL)return;homeShaderGL.setPlaying(!!cur_track()&&!audio.paused);homeShaderGL.setColor(palette);scene.classList.add('dws-live-shader');});}
    reduced.addEventListener('change',syncShader,o);d.addEventListener('visibilitychange',syncShader,o);w.addEventListener('ymm-settings-changed',refresh,o);
    drawWheel();refresh();stations();select(choice,false);syncShader();return true;
  }
  desktop.addEventListener('change',()=>{if(typeof me!=='undefined'&&me?.uid&&enabled(me.uid)&&d.getElementById('main')?.classList.contains('home-mode'))showHome();});
  w.ymmDesktopWave=Object.freeze({eligible,enabled,choose,setVisual,setting,bindSetting,stop,mount,rememberStation,ownsPalette:canvas=>!!active&&!!canvas?.closest('.desktop-wave-stage'),refresh:()=>active?.refresh(),progress:()=>active?.progress()});
})(window,document);

