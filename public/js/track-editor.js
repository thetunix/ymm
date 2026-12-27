/* Per-track personal editor. Only established device stores are written here. */
function act_edit_track(){const track=sheetTrack,origin=sheetAnchor;closeSheet();if(track)window.ymmTrackEditor.open(track,origin);}
(function(){
 'use strict';
 function open(track,origin){
   if(document.getElementById('trackEditorDialog'))return;
   const local=window.ymmLocalAudio,uid=String(me?.uid||''),id=String(track.id||''),lib=window.ymmAlbumOrder;
   const metadata=local?.decorate?.({id,durationMs:0})||{},canLocal=!!(uid&&local&&/^(?:u?\d{1,20}|local-[a-zA-Z0-9_-]{1,96})$/.test(id));
   let busy=false,lookup=0,albumDraft=null,coverUrl='',savedTitle=track.title||'',closed=false;
   const d=document.createElement('dialog');d.id='trackEditorDialog';d.className='track-editor-dialog';
   d.setAttribute('aria-labelledby','trackEditorTitle');
   d.innerHTML='<header class="te-header"><button type="button" class="te-back" aria-label="Назад">'+svg('back')+'</button><div><small>МОЯ КОЛЛЕКЦИЯ</small><h2 id="trackEditorTitle">Редактор трека</h2></div><button type="button" class="te-close" aria-label="Закрыть">'+svg('close')+'</button></header>'+
   '<div class="te-body"><p class="te-notice">Изменения хранятся на этом устройстве. Они не меняют официальный каталог Яндекс Музыки и не публикуются в библиотеке других пользователей.</p>'+
   '<div class="te-grid"><section class="te-cover"><h3>Обложка</h3><div class="te-art">'+coverImage(track.cover,trackCoverFallback)+'</div><label class="te-file">Выбрать обложку<input type="file" id="teCover" accept="image/png,image/jpeg,image/webp,image/gif" '+(!canLocal?'disabled':'')+'></label><small>PNG, JPG, WebP, GIF · до 20 МБ</small><span class="te-file-name" data-te-cover-name></span>'+
   (metadata.customCover?'<button class="te-link" data-te-reset-cover>Вернуть исходную обложку</button>':'')+'</section>'+
   '<section class="te-meta"><h3>Информация о треке</h3><label>Название<input id="teTitle" type="text" maxlength="240" autocomplete="off" '+(!canLocal?'disabled':'')+'></label><label>Исполнитель<input type="text" id="teArtist" readonly></label><small>Имя исполнителя берётся из каталога, редактирование не поддерживается.</small>'+
   (metadata.renamed?'<button class="te-link" data-te-reset-title>Вернуть исходное название</button>':'')+
   '<h3>Аудиофайл</h3><label class="te-file">Выбрать свой аудиофайл<input type="file" id="teAudio" accept=".mp3,.m4a,.aac,.wav,audio/mpeg,audio/mp4,audio/aac,audio/wav" '+(!canLocal?'disabled':'')+'></label><small>MP3, M4A, AAC, WAV · до 100 МБ <span data-te-audio-name></span></small>'+
   (localTrackAudio(id)?'<p class="te-local-state">Запись хранится на этом устройстве.</p>'+(!track.uploaded?'<button class="te-link" data-te-remove-audio>Убрать локальную замену</button>':''):'')+'</section></div>'+
   '<section class="te-album"><h3>Альбом и порядок</h3><p>Добавить трек или изменить его место в доступном для персонального редактирования альбоме YMM. С исходным альбомом ничего не произойдёт.</p>'+
   '<div class="te-album-search"><label>Название, ID или ссылка альбома<input type="search" id="teAlbumQuery" placeholder="Поиск альбома" autocomplete="off"></label><button type="button" data-te-find>Найти</button></div><div class="te-album-results" aria-live="polite"></div>'+
   '<div class="te-album-place" hidden><div><b data-te-album-title></b><small data-te-album-note></small></div><label>Место<input id="tePlace" type="number" min="1" inputmode="numeric"></label></div><small>Номер диска отображается по данным каталога. Отдельное изменение диска пока не поддерживается.</small></section>'+
   (local?.hasUpload?.(id)?'<section class="te-danger"><button type="button" data-te-delete>Удалить свой загруженный трек с устройства</button><small>Чтобы удалить текущий трек, сначала переключитесь на другой.</small></section>':'')+
   (!canLocal?'<p class="te-notice">Редактирование файлов и метаданных недоступно: войдите в аккаунт или проверьте локальное хранилище.</p>':'')+'</div>'+
   '<footer class="te-footer"><p class="te-status" role="status" aria-live="polite"></p><div><button type="button" data-te-cancel>Отмена</button><button type="button" class="te-save" data-te-save>Сохранить изменения</button></div></footer>';
   const q=s=>d.querySelector(s),title=q('#teTitle'),cover=q('#teCover'),audioFile=q('#teAudio'),search=q('#teAlbumQuery'),place=q('#tePlace'),result=q('.te-album-results'),status=q('.te-status');
   title.value=savedTitle;q('#teArtist').value=track.artist||'Неизвестен';search.value=String(track.album||track.albumId||'');
   function validAccount(){if(!uid||String(me?.uid||'')!==uid||closed||!d.isConnected)throw Error('Аккаунт или редактор изменился. Откройте трек заново.');}
   function message(text,kind=''){status.textContent=text;status.dataset.kind=kind;}
   function setBusy(on){busy=on;d.setAttribute('aria-busy',String(on));d.querySelectorAll('button,input').forEach(x=>{if(on){x.dataset.teDisabled=String(x.disabled);x.disabled=true;}else if(x.dataset.teDisabled!==undefined){x.disabled=x.dataset.teDisabled==='true';delete x.dataset.teDisabled;}});}
   function close(){if(!busy)d.close();}
   q('.te-back').onclick=q('.te-close').onclick=q('[data-te-cancel]').onclick=close;
   d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
   d.addEventListener('close',()=>{closed=true;lookup++;if(coverUrl)URL.revokeObjectURL(coverUrl);d.remove();if(origin?.isConnected)origin.focus({preventScroll:true});},{once:true});
   const validCover=f=>f&&f.size>0&&f.size<=20*1024*1024&&/\.(jpe?g|png|webp|gif)$/i.test(f.name);
   const validAudio=f=>f&&f.size>0&&f.size<=100*1024*1024&&/\.(mp3|m4a|aac|wav)$/i.test(f.name);
   cover.onchange=()=>{const f=cover.files[0];if(!f)return;if(!validCover(f)){cover.value='';message('Выберите PNG, JPG, WebP или GIF до 20 МБ','error');return;}
     if(coverUrl)URL.revokeObjectURL(coverUrl);coverUrl=URL.createObjectURL(f);const img=document.createElement('img');img.src=coverUrl;img.alt='Новая обложка';q('.te-art').replaceChildren(img);q('[data-te-cover-name]').textContent=f.name;message('Обложка выбрана, нажмите «Сохранить изменения».');};
   audioFile.onchange=()=>{const f=audioFile.files[0];if(!f)return;if(!validAudio(f)){audioFile.value='';q('[data-te-audio-name]').textContent='';message('Выберите MP3, M4A, AAC или WAV до 100 МБ','error');return;}q('[data-te-audio-name]').textContent=f.name;message('Аудиофайл выбран, нажмите «Сохранить изменения».');};
   async function loadAlbum(albumId,automatic=false){
     const n=++lookup;albumDraft=null;q('.te-album-place').hidden=true;result.textContent='Проверяем альбом…';
     try{if(!lib||!uid||!lib.key(uid,albumId))throw Error('Персональное редактирование этого альбома недоступно');
       const data=await jget('/api/album?id='+encodeURIComponent(albumId));if(n!==lookup||closed)return;validAccount();
       const album=data?.album,items=data?.items||[];if(!data?.ok||!album||String(album.id)!==String(albumId)||!editableAlbum(album,items))throw Error('Альбом нельзя персонально редактировать. Выберите свой альбом YMM или альбом с локально добавленными треками.');
       const current=items.findIndex(t=>String(t.id)===id),clean=lib.clean(track);if(!clean)throw Error('Этот трек нельзя добавить в персональный альбом');
       const before=lib.read(localStorage,uid,albumId);albumDraft={album,items:[...items],before,clean,current,automatic};
       result.textContent='Доступно для редактирования на устройстве.';q('[data-te-album-title]').textContent=album.title||String(albumId);
       q('[data-te-album-note]').textContent=current>=0?'Трек уже находится в альбоме':'Трек будет добавлен в этот альбом';q('.te-album-place').hidden=false;
       place.max=String(items.length+(current<0?1:0));place.value=String(current<0?items.length+1:current+1);
     }catch(err){if(n===lookup&&!closed)result.textContent=err.message||'Альбом не найден';}
   }
   search.oninput=()=>{lookup++;albumDraft=null;q('.te-album-place').hidden=true;result.textContent='';};
   q('[data-te-find]').onclick=async()=>{if(busy)return;const value=search.value.trim();if(!value){result.textContent='Введите название или ID альбома';return;}
     const direct=value.match(/^(a?\d{1,20})$/)||value.match(/^https:\/\/music\.yandex\.(?:ru|com)\/album\/(\d{1,20})(?:[/?#].*)?$/);
     if(direct){loadAlbum(direct[1]);return;}
     const n=++lookup;albumDraft=null;q('.te-album-place').hidden=true;result.textContent='Поиск…';
     try{const response=await jget('/api/search?type=album&q='+encodeURIComponent(value));if(n!==lookup||closed)return;validAccount();
       result.replaceChildren();let visible=0;for(const a of (response?.items||[]).slice(0,30)){if(!lib?.key(uid,a?.id))continue;
         const b=document.createElement('button');b.type='button';b.textContent=(a.title||a.id)+(a.artist?' · '+a.artist:'');b.onclick=()=>loadAlbum(String(a.id));result.append(b);visible++;}
       if(!visible)result.textContent='Ничего не найдено. Попробуйте ссылку или ID.';
     }catch(_){if(n===lookup&&!closed)result.textContent='Не удалось найти альбом. Можно указать ID или ссылку.';}
   };
   function saveAlbum(){if(!albumDraft)return false;const {album,items,before,clean,current}=albumDraft,num=Number(place.value);
     if(!Number.isInteger(num)||num<1||num>Number(place.max))throw Error('Укажите допустимое место в альбоме');
     if(current===num-1||albumDraft.automatic&&current<0&&num===items.length+1)return false;
     const draft=items.slice(),added=new Map(before.added.map(t=>[String(t.id),t]));
     if(current>=0){lib.move(draft,current,num-1);}else{draft.splice(num-1,0,clean);added.set(id,clean);}
     lib.save(localStorage,uid,String(album.id),before.raw,draft,[...added.values()]);
     albumDraft=null;return true;
   }
   q('[data-te-save]').onclick=async()=>{if(busy)return;const wanted=title.value.trim(),cov=cover.files[0],file=audioFile.files[0];
     if(canLocal&&!wanted){message('Введите название трека','error');title.focus();return;}
     if(cov&&!validCover(cov)||file&&!validAudio(file)){message('Проверьте выбранные файлы','error');return;}
     if(albumDraft&&(!Number.isInteger(Number(place.value))||Number(place.value)<1||Number(place.value)>Number(place.max))){message('Укажите допустимое место в альбоме','error');return;}
     setBusy(true);let done=[],warning='';
     try{validAccount();if(canLocal&&wanted!==savedTitle){await local.setRename(id,wanted);validAccount();applyTrackTitle(id,wanted);savedTitle=wanted;done.push('название');}
       if(canLocal&&cov){await local.setCover(id,cov);validAccount();applyCustomCover(id,true);cover.value='';done.push('обложка');}
       if(canLocal&&file){await local.put(id,file);validAccount();audioFile.value='';clearPreload();updateReplacementState(id,true);done.push('аудиофайл');
         try{await refreshLocalPlayback(id);}catch(_){warning=' Запись сохранена, но проигрыватель пока не обновился.';}finally{preloadNext();}}
       validAccount();if(saveAlbum())done.push('альбом');
       if(done.length){clearApiReadCache();for(const row of document.querySelectorAll('.tr[data-id]')){if(String(row.dataset.id)!==id)continue;if(done.includes('название')){const label=row.querySelector('.track-title-copy');if(label)label.textContent=savedTitle;}if(done.includes('обложка')){const img=row.querySelector('.tcbox img'),uri=local.decorate({id,durationMs:0}).cover;if(img&&uri){img.hidden=false;img.src=uri;}}}const page=$('content')?.querySelector('.album-page');if(page?.dataset.albumId)renderAlbum(page.dataset.albumId);else refreshView();}
       if(!done.length){setBusy(false);message('Нет изменений');return;}
       toast('Сохранено на этом устройстве: '+done.join(', ')+'.'+warning,warning?'error':undefined);setBusy(false);d.close();
     }catch(e){if(done.length){clearApiReadCache();refreshView();}message((done.length?'Уже сохранено: '+done.join(', ')+'. ':'')+(e.message||'Не удалось сохранить изменения'),'error');}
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
   async function destructive(text,fn){if(busy||!confirm(text))return;setBusy(true);
     try{validAccount();const note=await fn();validAccount();clearApiReadCache();refreshView();toast(note||'Локальные данные обновлены');setBusy(false);d.close();}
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
       const active=cur_track();await local.deleteTrack(id);validAccount();
       if(String(cur_track()?.id)!==id){queue=queue.filter(t=>String(t.id)!==id);queueNatural=queueNatural.filter(t=>String(t.id)!==id);if(active)qi=Math.max(0,queue.indexOf(active));else qi=-1;}
       clearPreload();preloadNext();saveLast();go('mytracks');
     });
   });
   document.body.append(d);d.showModal();q('.te-back').focus({preventScroll:true});
   if(lib&&uid&&track.albumId&&lib.key(uid,String(track.albumId)))loadAlbum(String(track.albumId),true);
 }
 window.ymmTrackEditor={open};
})();
