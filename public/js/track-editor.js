/* Per-track personal editor. Only established device stores are written here. */
function act_edit_track(){const track=sheetTrack,origin=sheetAnchor;closeSheet();if(track)window.ymmTrackEditor.open(track,origin);}
(function(){
 'use strict';
 let active=null;
 const prefix='#track-editor/';
 function routeEditor(){
   const hash=location.hash;
   if(active){
     if(hash===active.hash)return true;
     if(!active.canLeave()){history.forward();return true;}
     const same=hash===active.previousHash;active.teardown(same);return same;
   }
   if(hash.startsWith(prefix)){
     // Editor drafts are device-local and not deep-linked. A reload or a stale
     // Forward entry returns to the originating page instead of applying drafts.
     const previous=history.state?.ymmEditorPrevious;
     history.replaceState(null,'',typeof previous==='string'&&previous.startsWith('#')&&!previous.startsWith(prefix)?previous:'#home');
   }
   return false;
 }
 function beforeNavigate(hash){
   if(!active)return true;
   if(active.isLeaving()||!active.canLeave())return false;
   active.teardown(false);
   // Replace the editor entry; Back leads to the preceding real page.
   history.replaceState(null,'',hash);
   return true;
 }
 function open(track,origin){
   if(active){toast('Сначала завершите редактирование текущего трека');return;}
   const priorContent=$('content'),main=$('main'),previousHash=location.hash,previousScroll=priorContent.scrollTop,previousInert=priorContent.getAttribute('inert'),previousAriaHidden=priorContent.getAttribute('aria-hidden');
   const wasFull=$('full')?.classList.contains('on'),wasLyrics=wasFull&&lyricsShown();
   if(wasFull)closeFull();
   const hash=prefix+encodeURIComponent(String(track.id||''));history.pushState({ymmEditorPrevious:previousHash},'',hash);
   const local=window.ymmLocalAudio,uid=String(me?.uid||''),id=String(track.id||''),lib=window.ymmAlbumOrder;
   const metadata=local?.decorate?.({id,durationMs:0})||{},canLocal=!!(uid&&local&&/^(?:u?\d{1,20}|local-[a-zA-Z0-9_-]{1,96})$/.test(id));
   let busy=false,lookup=0,albumDraft=null,coverUrl='',savedTitle=track.title||'',closed=false;
   const d=document.createElement('section');d.id='trackEditorPage';d.className='track-editor-page';
   d.setAttribute('aria-labelledby','trackEditorTitle');
   const hasCover=typeof track.cover==='string'&&track.cover.trim()&&track.cover!==trackCoverFallback&&!/(?:^|\/)track-fallback\.png(?:[?#]|$)/i.test(track.cover);
   let audioLocal=localTrackAudio(id),audioCaption=audioLocal?(track.uploaded?'Своя запись':'Локальная замена'):'Исходная запись';
   let savedCover=hasCover?coverImage(track.cover,trackCoverFallback):'<div class="te-art-placeholder">'+svg('image')+'<span>Нет обложки</span></div>',savedHasCover=!!hasCover,searchTimer=0,albumLoading=false;
   d.innerHTML='<div class="te-workspace">'+
     '<header class="te-header"><button type="button" class="te-back" aria-label="Назад">'+svg('back')+'</button><div class="te-heading"><div class="te-crumb">Моя коллекция <span aria-hidden="true">›</span> Трек</div><h1 id="trackEditorTitle">Редактор трека</h1><p class="te-heading-track">'+esc(track.title||'Без названия')+(track.artist?' · '+esc(track.artist):'')+'</p></div></header>'+

     '<p class="te-status" role="status" aria-live="polite"></p>'+
     '<div class="te-body"><p class="te-notice">'+svg('info')+'<span><b>Локальные изменения.</b> Каталог Яндекс Музыки не меняется.</span></p>'+
     '<div class="te-grid"><aside class="te-media" aria-label="Файлы трека">'+
       '<section class="te-cover"><div class="te-section-head"><h3>Обложка</h3></div><div class="te-cover-layout"><div class="te-art'+(!hasCover?' te-art-empty':'')+'">'+
       savedCover+
       '</div><div class="te-cover-controls"><label class="te-file"><span aria-hidden="true">'+svg('image')+'</span><span data-te-cover-action>'+(hasCover?'Заменить обложку':'Выбрать обложку')+'</span><input type="file" id="teCover" accept="image/png,image/jpeg,image/webp,image/gif" '+(!canLocal?'disabled':'')+'></label><small>PNG, JPG, WebP, GIF · до 20 МБ</small><div class="te-picked" data-te-cover-pick hidden><span class="te-file-name" data-te-cover-name></span><button type="button" class="te-clear-file" data-te-clear-cover aria-label="Отменить выбор обложки">Отмена</button></div>'+
       (metadata.customCover?'<button class="te-link" data-te-reset-cover>Вернуть исходную обложку</button>':'')+'</div></div></section>'+
       '<section class="te-audio"><div class="te-section-head"><h3>Аудиофайл</h3></div><div class="te-audio-state"><span class="te-audio-icon" aria-hidden="true">'+svg('swap')+'</span><div><b data-te-audio-state>'+audioCaption+'</b><small data-te-audio-note>'+ (audioLocal?'На устройстве':'Без локальной замены')+'</small></div></div>'+
       '<label class="te-file"><span aria-hidden="true">'+svg('upload')+'</span><span data-te-audio-action>'+(audioLocal?'Заменить аудио':'Выбрать аудиофайл')+'</span><input type="file" id="teAudio" accept=".mp3,.m4a,.aac,.wav,audio/mpeg,audio/mp4,audio/aac,audio/wav" '+(!canLocal?'disabled':'')+'></label><small>MP3, M4A, AAC, WAV · до 100 МБ</small><div class="te-picked" data-te-audio-pick hidden><span class="te-file-name" data-te-audio-name></span><button type="button" class="te-clear-file" data-te-clear-audio aria-label="Отменить выбор аудиофайла">Отмена</button></div>'+
       (audioLocal&&!track.uploaded?'<button class="te-link" data-te-remove-audio>Убрать локальную замену</button>':'')+'</section></aside>'+
       '<article class="te-fields" aria-label="Метаданные трека">'+
       '<section class="te-meta"><div class="te-section-head"><h3>Информация о треке</h3></div><label>Название<input id="teTitle" type="text" maxlength="240" autocomplete="off" '+(!canLocal?'disabled':'')+'></label><label><span class="te-label-caption">Исполнитель <small>Из каталога</small></span><input type="text" id="teArtist" readonly></label>'+
       (metadata.renamed?'<button class="te-link" data-te-reset-title>Вернуть исходное название</button>':'')+'</section>'+
       '<section class="te-album"><div class="te-section-head"><h3>Альбом и порядок</h3><span class="te-subtle">Личная версия</span></div><p>Альбом и порядок меняются только в вашей коллекции.</p>'+
       '<div class="te-album-search"><label>Найти альбом<input type="search" id="teAlbumQuery" placeholder="Название или ссылка" autocomplete="off"></label><button type="button" data-te-find>'+svg('search')+'Найти</button></div><div class="te-album-results" aria-live="polite"></div>'+
       '<div class="te-album-place" hidden><div class="te-selected-album"><span class="te-album-icon" aria-hidden="true">'+svg('album')+'</span><div><b data-te-album-title></b><small data-te-album-note></small></div></div><div class="te-position"><label for="tePlace">Позиция <small data-te-place-max></small></label><div class="te-stepper"><button type="button" data-te-step="-1" aria-label="Выше">−</button><input id="tePlace" type="number" min="1" inputmode="numeric" aria-label="Позиция в альбоме"><button type="button" data-te-step="1" aria-label="Ниже">+</button></div></div><div class="te-album-draft-actions"><button type="button" class="te-link" data-te-add-to-album hidden>Добавить в альбом</button><button type="button" class="te-link" data-te-clear-album hidden>Отменить выбор</button></div></div><small class="te-disc-note">Номер диска берётся из каталога.</small></section></article></div>'+
       (local?.hasUpload?.(id)?'<section class="te-danger"><button type="button" data-te-delete>Удалить свой загруженный трек с устройства</button><small>Чтобы удалить текущий трек, сначала переключитесь на другой.</small></section>':'')+
       (!canLocal?'<p class="te-notice">Редактирование файлов и метаданных недоступно: войдите в аккаунт или проверьте локальное хранилище.</p>':'')+'</div>'+
     '<footer class="te-footer"><div class="te-actions"><button type="button" data-te-cancel>Отмена</button><button type="button" class="te-save" data-te-save aria-keyshortcuts="Control+Enter Meta+Enter" title="Ctrl+Enter" disabled>Сохранить изменения</button></div><span class="te-dirty-state" role="status" aria-live="polite">Нет изменений</span></footer></div>';
   const q=s=>d.querySelector(s),title=q('#teTitle'),cover=q('#teCover'),audioFile=q('#teAudio'),search=q('#teAlbumQuery'),place=q('#tePlace'),result=q('.te-album-results'),status=q('.te-status');
   title.value=savedTitle;q('#teArtist').value=track.artist||'Неизвестен';search.value=String(track.album||albumInfo(track.albumId)?.title||'');
   function validAccount(){if(!uid||String(me?.uid||'')!==uid||closed||!d.isConnected)throw Error('Аккаунт или редактор изменился. Откройте трек заново.');}
   function message(text,kind=''){status.textContent=text;status.dataset.kind=kind;}
   function setBusy(on){busy=on;d.setAttribute('aria-busy',String(on));d.querySelectorAll('button,input').forEach(x=>{if(on){x.dataset.teDisabled=String(x.disabled);x.disabled=true;}else if(x.dataset.teDisabled!==undefined){x.disabled=x.dataset.teDisabled==='true';delete x.dataset.teDisabled;}});updateDirty();}
   let approved=false,leaving=false,resizeObserver=null;
   function albumChanged(){if(!albumDraft)return false;const n=Number(place.value)-1;return albumDraft.current>=0?n!==albumDraft.current:!albumDraft.automatic||n!==albumDraft.items.length;}
   function dirty(){return !!(canLocal&&(title.value.trim()!==savedTitle||cover.files.length||audioFile.files.length)||albumChanged());}
   function updateDirty(){
     const changed=dirty(),indicator=q('.te-dirty-state');indicator.classList.toggle('changed',changed);indicator.textContent=busy?'Сохраняем…':changed?'Не сохранено':'Нет изменений';
     q('[data-te-save]').disabled=busy||albumLoading||!changed;
     q('[data-te-cover-pick]').hidden=!cover.files.length;q('[data-te-audio-pick]').hidden=!audioFile.files.length;
     q('[data-te-add-to-album]').hidden=!(albumDraft&&albumDraft.current<0&&albumDraft.automatic);
     q('[data-te-clear-album]').hidden=!albumChanged();
     if(!busy)for(const step of d.querySelectorAll('[data-te-step]'))step.disabled=!albumDraft||!Number.isFinite(Number(place.value))||(Number(step.dataset.teStep)<0?Number(place.value)<=1:Number(place.value)>=Number(place.max));
   }
   function canLeave(){
     if(approved)return true;
     if(busy){toast('Дождитесь сохранения изменений');return false;}
     return !dirty()||confirm('Выйти из редактора без сохранения изменений?');
   }
   function exit(ask=true){if(leaving||busy||ask&&!canLeave())return;approved=true;leaving=true;history.back();}
   function teardown(restore){
     closed=true;lookup++;clearTimeout(searchTimer);if(coverUrl)URL.revokeObjectURL(coverUrl);
     resizeObserver?.disconnect();window.removeEventListener('resize',measureDock);window.visualViewport?.removeEventListener('resize',measureDock);document.removeEventListener('focusin',measureDock);document.removeEventListener('focusout',measureDock);
     main.classList.remove('track-editor-active');if(previousInert===null)priorContent.removeAttribute('inert');else priorContent.setAttribute('inert',previousInert);if(previousAriaHidden===null)priorContent.removeAttribute('aria-hidden');else priorContent.setAttribute('aria-hidden',previousAriaHidden);
     d.remove();active=null;
     if(restore){
       priorContent.scrollTop=previousScroll;
       requestAnimationFrame(()=>{if(!active){priorContent.scrollTop=previousScroll;if(wasFull&&cur_track())openFull(wasLyrics);if(origin?.isConnected)origin.focus({preventScroll:true});}});
     }
   }
   function measureDock(){
     if(closed)return;
     const dock=$('mobile-dock'),r=main.getBoundingClientRect(),dockRect=dock?.getBoundingClientRect();
     const vv=window.visualViewport,mobile=innerWidth<900;
     const keyboard=mobile&&vv&&innerHeight-vv.height>100&&d.contains(document.activeElement);
     const reserve=mobile&&!keyboard&&dockRect&&dockRect.height>0?Math.max(0,Math.min(r.height-220,r.bottom-dockRect.top+6)):0;
     d.style.setProperty('--te-dock-reserve',reserve+'px');
     if(keyboard)d.style.setProperty('--te-viewport-cap',Math.max(220,Math.min(r.height,vv.height+vv.offsetTop-r.top))+'px');else d.style.removeProperty('--te-viewport-cap');
   }
   q('.te-back').onclick=q('[data-te-cancel]').onclick=()=>exit(true);
   d.addEventListener('keydown',e=>{
     if(e.key==='Escape'){e.preventDefault();e.stopPropagation();exit(true);return;}
     if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!q('[data-te-save]').disabled)q('[data-te-save]').click();}
   });
   active={hash,previousHash,canLeave,teardown,exit,isLeaving:()=>leaving};
   const validCover=f=>f&&f.size>0&&f.size<=20*1024*1024&&/\.(jpe?g|png|webp|gif)$/i.test(f.name);
   const validAudio=f=>f&&f.size>0&&f.size<=100*1024*1024&&/\.(mp3|m4a|aac|wav)$/i.test(f.name);
   function clearCover(){
     cover.value='';if(coverUrl)URL.revokeObjectURL(coverUrl);coverUrl='';
     q('.te-art').classList.toggle('te-art-empty',!savedHasCover);q('.te-art').innerHTML=savedCover;
     q('[data-te-cover-name]').textContent='';q('[data-te-cover-action]').textContent=savedHasCover?'Заменить обложку':'Выбрать обложку';updateDirty();
   }
   function clearAudio(){
     audioFile.value='';q('[data-te-audio-name]').textContent='';q('[data-te-audio-state]').textContent=audioCaption;q('[data-te-audio-note]').textContent=audioLocal?'На устройстве':'Без локальной замены';q('[data-te-audio-action]').textContent=audioLocal?'Заменить аудио':'Выбрать аудиофайл';updateDirty();
   }
   q('[data-te-clear-cover]').onclick=()=>{clearCover();message('');};
   q('[data-te-clear-audio]').onclick=()=>{clearAudio();message('');};
   title.oninput=()=>{message('');updateDirty();};
   place.oninput=()=>{message('');updateDirty();};
   for(const step of d.querySelectorAll('[data-te-step]'))step.onclick=()=>{if(!albumDraft)return;place.value=String(Math.max(1,Math.min(Number(place.max),Number(place.value)+Number(step.dataset.teStep))));updateDirty();};
   cover.onchange=()=>{const f=cover.files[0];if(!f){clearCover();return;}if(!validCover(f)){clearCover();message('Выберите PNG, JPG, WebP или GIF до 20 МБ','error');return;}
     if(coverUrl)URL.revokeObjectURL(coverUrl);coverUrl=URL.createObjectURL(f);const img=document.createElement('img');img.src=coverUrl;img.alt='Новая обложка';q('.te-art').classList.remove('te-art-empty');q('.te-art').replaceChildren(img);q('[data-te-cover-name]').textContent=f.name;q('[data-te-cover-action]').textContent='Выбрать другую';message('');updateDirty();};
   audioFile.onchange=()=>{const f=audioFile.files[0];if(!f){clearAudio();return;}if(!validAudio(f)){clearAudio();message('Выберите MP3, M4A, AAC или WAV до 100 МБ','error');return;}q('[data-te-audio-name]').textContent=f.name;q('[data-te-audio-state]').textContent='Выбран новый файл';q('[data-te-audio-note]').textContent='Ожидает сохранения';q('[data-te-audio-action]').textContent='Выбрать другой файл';message('');updateDirty();};
   async function loadAlbum(albumId,automatic=false){
     clearTimeout(searchTimer);const n=++lookup;albumLoading=!automatic;result.textContent='Проверяем альбом…';updateDirty();
     try{if(!lib||!uid||!lib.key(uid,albumId))throw Error('Персональное редактирование этого альбома недоступно');
       const data=await jget('/api/album?id='+encodeURIComponent(albumId));if(n!==lookup||closed)return;validAccount();
       const album=data?.album,items=data?.items||[];if(!data?.ok||!album||String(album.id)!==String(albumId)||!editableAlbum(album,items))throw Error('Альбом недоступен для личного редактирования. Выберите свой альбом YMM или альбом с локально добавленными треками.');
       const current=items.findIndex(t=>String(t.id)===id),clean=lib.clean(track);if(!clean)throw Error('Этот трек нельзя добавить в персональный альбом');
       const before=lib.read(localStorage,uid,albumId);albumDraft={album,items:[...items],before,clean,current,automatic};rememberAlbum(album);
       albumLoading=false;result.textContent='';search.value=album.title||String(albumId);q('[data-te-album-title]').textContent=album.title||'Альбом';
       q('[data-te-album-note]').textContent=current>=0?'Уже в альбоме':automatic?'Можно добавить в альбом':'Будет добавлен';q('.te-album-place').hidden=false;
       place.max=String(items.length+(current<0?1:0));place.value=String(current<0?items.length+1:current+1);q('[data-te-place-max]').textContent='из '+place.max;updateDirty();
     }catch(err){if(n===lookup&&!closed){albumLoading=false;result.textContent=err.message||'Альбом не найден';updateDirty();}}
   }
   q('[data-te-add-to-album]').onclick=()=>{if(albumDraft&&albumDraft.current<0){albumDraft.automatic=false;q('[data-te-album-note]').textContent='Будет добавлен';updateDirty();}};
   q('[data-te-clear-album]').onclick=()=>{clearTimeout(searchTimer);lookup++;albumLoading=false;albumDraft=null;q('.te-album-place').hidden=true;result.textContent='';search.value=String(track.album||albumInfo(track.albumId)?.title||'');updateDirty();if(lib&&uid&&track.albumId&&lib.key(uid,String(track.albumId)))loadAlbum(String(track.albumId),true);};
   function knownAlbums(value){const term=value.toLocaleLowerCase('ru');return Object.values(albumMeta||{}).filter(a=>lib?.key(uid,a?.id)&&((a.title||'')+' '+(a.artist||'')).toLocaleLowerCase('ru').includes(term)).slice(0,12);}
   function showAlbums(items){const seen=new Set();result.replaceChildren();
     for(const a of items){const aid=String(a?.id||'');if(!lib?.key(uid,aid)||seen.has(aid)||seen.size>=12)continue;seen.add(aid);const b=document.createElement('button');b.type='button';b.dataset.albumChoice=aid;b.textContent=(a.title||aid)+(a.artist?' · '+a.artist:'');b.onclick=()=>loadAlbum(aid);result.append(b);}
     return seen.size;
   }
   async function findAlbums(){
     if(busy||closed)return;clearTimeout(searchTimer);const value=search.value.trim();if(!value){lookup++;result.textContent='Введите название альбома';return;}
     const direct=value.match(/^(a?\d{1,20})$/)||value.match(/^https:\/\/music\.yandex\.(?:ru|com)\/album\/(\d{1,20})(?:[/?#].*)?$/);
     if(direct){loadAlbum(direct[1]);return;}
     const n=++lookup,known=knownAlbums(value);if(!showAlbums(known))result.textContent='Поиск…';
     try{const response=await jget('/api/search?type=album&q='+encodeURIComponent(value));if(n!==lookup||closed||busy)return;validAccount();
       if(!showAlbums([...known,...(response?.items||[])]))result.textContent='Ничего не найдено. Попробуйте другое название.';
     }catch(_){if(n===lookup&&!closed&&!known.length)result.textContent='Не удалось найти альбом. Можно указать ссылку.';}
   }
   search.oninput=()=>{lookup++;albumLoading=false;updateDirty();clearTimeout(searchTimer);const value=search.value.trim();if(!value){result.textContent='';return;}showAlbums(knownAlbums(value));if(value.length>=2)searchTimer=setTimeout(findAlbums,350);};
   search.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();findAlbums();}});
   q('[data-te-find]').onclick=findAlbums;
   function saveAlbum(){if(!albumDraft)return false;const {album,items,before,clean,current}=albumDraft,num=Number(place.value);
     if(!Number.isInteger(num)||num<1||num>Number(place.max))throw Error('Укажите допустимое место в альбоме');
     if(current===num-1||albumDraft.automatic&&current<0&&num===items.length+1)return false;
     const draft=items.slice(),added=new Map(before.added.map(t=>[String(t.id),t]));
     if(current>=0){lib.move(draft,current,num-1);}else{draft.splice(num-1,0,clean);added.set(id,clean);}
     lib.save(localStorage,uid,String(album.id),before.raw,draft,[...added.values()]);
     albumDraft=null;return true;
   }
   q('[data-te-save]').onclick=async()=>{if(busy||albumLoading||!dirty())return;const wanted=title.value.trim(),cov=cover.files[0],file=audioFile.files[0];
     if(canLocal&&!wanted){message('Введите название трека','error');title.focus();return;}
     if(cov&&!validCover(cov)||file&&!validAudio(file)){message('Проверьте выбранные файлы','error');return;}
     if(albumDraft&&(!Number.isInteger(Number(place.value))||Number(place.value)<1||Number(place.value)>Number(place.max))){message('Укажите допустимое место в альбоме','error');return;}
     setBusy(true);let done=[],warning='';
     try{validAccount();if(canLocal&&wanted!==savedTitle){await local.setRename(id,wanted);validAccount();applyTrackTitle(id,wanted);savedTitle=wanted;done.push('название');}
       if(canLocal&&cov){await local.setCover(id,cov);validAccount();applyCustomCover(id,true);savedHasCover=true;savedCover=coverImage(local.decorate({id,durationMs:0}).cover,trackCoverFallback);clearCover();done.push('обложка');}
       if(canLocal&&file){await local.put(id,file);validAccount();audioLocal=true;audioCaption=track.uploaded?'Своя запись':'Локальная замена';clearAudio();clearPreload();updateReplacementState(id,true);done.push('аудиофайл');
         try{await refreshLocalPlayback(id);}catch(_){warning=' Запись сохранена, но проигрыватель пока не обновился.';}finally{preloadNext();}}
       validAccount();if(saveAlbum())done.push('альбом');
       if(done.length){clearApiReadCache();for(const row of document.querySelectorAll('.tr[data-id]')){if(String(row.dataset.id)!==id)continue;if(done.includes('название')){const label=row.querySelector('.track-title-copy');if(label)label.textContent=savedTitle;}if(done.includes('обложка')){const img=row.querySelector('.tcbox img'),uri=local.decorate({id,durationMs:0}).cover;if(img&&uri){img.hidden=false;img.src=uri;}}}const page=$('content')?.querySelector('.album-page');if(page?.dataset.albumId&&done.includes('альбом'))await renderAlbum(page.dataset.albumId);}
       if(!done.length){setBusy(false);message('Нет изменений');return;}
       toast('Сохранено на этом устройстве: '+done.join(', ')+'.'+warning,warning?'error':undefined);setBusy(false);exit(false);
     }catch(e){if(done.length){clearApiReadCache();}message((done.length?'Уже сохранено: '+done.join(', ')+'. ':'')+(e.message||'Не удалось сохранить изменения'),'error');}
     finally{if(!closed)setBusy(false);}
   };
   function matchingTracks(){
     const lists=[queue,queueNatural,_rowCtx,..._rowGroups.values(),window._liked,window._plq,window._homeWave,window._homeRecent,window._chart,window._searchChart,window._alb,[sheetTrack,track]];
     return [...new Set(lists.flatMap(items=>Array.isArray(items)?items.filter(t=>t&&String(t.id)===id):[]))];
   }
   function syncRowMetadata(titleValue,coverValue){
     for(const row of document.querySelectorAll('.tr[data-id]')){if(String(row.dataset.id)!==id)continue;
       if(titleValue!==undefined){const label=row.querySelector('.track-title-copy');if(label)label.textContent=titleValue;}
       if(coverValue!==undefined){const img=row.querySelector('.tcbox img');if(img){img.hidden=false;img.src=coverValue||trackCoverFallback;}}
     }
   }
   async function restoreMetadata(which){
     clearApiReadCache();const ownLocal=local.hasUpload?.(id)?local.list()?.find(x=>String(x.id)===id):null;let fresh=ownLocal;
     if(!fresh)try{const data=await jget('/api/tracks?ids='+encodeURIComponent(id));fresh=(data?.items||[]).find(x=>String(x.id)===id);}catch(_){}
     validAccount();
     if(!fresh&&!ownLocal){if(which==='cover'){for(const t of matchingTracks()){t.cover=t.coverHd=trackCoverFallback;delete t.customCover;}syncRowMetadata(undefined,trackCoverFallback);}
       else for(const t of matchingTracks())delete t.renamed;
       if(String(cur_track()?.id)===id)updateNow();return 'Данные сброшены. Исходные метаданные появятся при обновлении каталога.';
     }
     for(const t of matchingTracks()){if(which==='title'){t.title=fresh.title||t.title;t.renamed=!!fresh.renamed;}else{t.cover=fresh.cover||trackCoverFallback;t.coverHd=fresh.coverHd||t.cover;t.customCover=!!fresh.customCover;}}
     syncRowMetadata(which==='title'?fresh.title:undefined,which==='cover'?fresh.cover||trackCoverFallback:undefined);
     if(String(cur_track()?.id)===id){updateNow();saveLast();}return '';
   }
   // Restoring and deleting are explicit, independently confirmed actions.
   async function destructive(text,fn){if(busy||!confirm(text+(dirty()?' Несохранённые изменения будут отменены.':'')))return;setBusy(true);
     try{validAccount();const note=await fn();validAccount();clearApiReadCache();toast(note||'Локальные данные обновлены');setBusy(false);exit(false);}
     catch(e){message(e.message||'Не удалось сохранить','error');}finally{if(!closed)setBusy(false);}
   }
   q('[data-te-reset-title]')?.addEventListener('click',()=>destructive('Вернуть исходное название?',async()=>{await local.removeRename(id);return restoreMetadata('title');}));
   q('[data-te-reset-cover]')?.addEventListener('click',()=>destructive('Вернуть исходную обложку?',async()=>{await local.removeCover(id);return restoreMetadata('cover');}));
   q('[data-te-remove-audio]')?.addEventListener('click',()=>destructive('Убрать локальную замену аудио?',async()=>{
     await local.remove(id);validAccount();clearApiReadCache();clearPreload();updateReplacementState(id,false,'device');
     for(const t of matchingTracks()){t.localReplacement=localTrackAudio(id);t.replaced=trackReplacementStatus(t)!==null;t.replacementEnabled=trackReplacementStatus(t)===true;}
     refreshLegacyReplacementBadges(id);try{await refreshLocalPlayback(id,true);}catch(_){return 'Локальная замена убрана, но обычная запись сейчас недоступна.';}finally{preloadNext();saveLast();}
   }));
   q('[data-te-delete]')?.addEventListener('click',()=>{
     if(String(cur_track()?.id)===id){message('Сначала переключитесь на другой трек, затем удалите этот.','error');return;}
     destructive('Удалить эту собственную запись с устройства?',async()=>{
       if(String(cur_track()?.id)===id)throw Error('Трек уже играет. Сначала переключитесь.');
       if(!local.hasUpload?.(id))throw Error('Это не ваша локальная загрузка');
       await local.deleteTrack(id);validAccount();
       const current=cur_track();
       if(String(current?.id)!==id){queue=queue.filter(t=>String(t.id)!==id);queueNatural=queueNatural.filter(t=>String(t.id)!==id);if(current)qi=Math.max(0,queue.indexOf(current));else qi=-1;}
       clearPreload();preloadNext();saveLast();
       for(const row of priorContent.querySelectorAll('.tr[data-id]'))if(String(row.dataset.id)===id)row.remove();
     });
   });
   main.classList.add('track-editor-active');priorContent.setAttribute('inert','');priorContent.setAttribute('aria-hidden','true');
   main.append(d);updateDirty();measureDock();
   window.addEventListener('resize',measureDock,{passive:true});window.visualViewport?.addEventListener('resize',measureDock,{passive:true});document.addEventListener('focusin',measureDock);document.addEventListener('focusout',measureDock);
   if(window.ResizeObserver){resizeObserver=new ResizeObserver(measureDock);resizeObserver.observe(main);const dock=$('mobile-dock');if(dock)resizeObserver.observe(dock);}
   q('.te-back').focus({preventScroll:true});
   if(lib&&uid&&track.albumId&&lib.key(uid,String(track.albumId)))loadAlbum(String(track.albumId),true);
 }
 window.ymmTrackEditor={open,route:routeEditor,beforeNavigate,active:()=>!!active,back:()=>active?.exit(true)};
})();
