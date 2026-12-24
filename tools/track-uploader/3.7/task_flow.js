/* Task-first navigation; the legacy editor remains available for full edits. */
'use strict';
(() => {
  const icons={upload:'<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',album:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="12" cy="12" r="4"/><path d="M12 12h.01"/>',link:'<path d="M10 13a4 4 0 0 0 6 0l3-3a4 4 0 1 0-5.7-5.7L11 6.6M14 11a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 5.7 5.7l2.3-2.3"/>',order:'<path d="M4 5h10M4 10h10M4 15h7m7-7v12m-4-4 4 4 4-4"/>',edit:'<path d="M4 20h4L20 8l-4-4L4 16v4zM14 6l4 4"/>',image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m4 18 5-5 4 3 3-5 5 7"/>',swap:'<path d="M3 7h17l-4-4m4 4-4 4M21 17H4l4-4m-4 4 4 4"/>',text:'<path d="M4 6V3h16v3M12 3v18m-4 0h8"/>'};
  const tasks={'official-order':['Изменить порядок в альбоме Яндекс Музыки','Найди оригинальный альбом. Измени места только своих добавленных ссылок YMM.'],official:['Трек Яндекс Музыки → альбом Яндекс Музыки','Добавить уже существующую запись в существующий альбом, только как ссылку в YMM.'],home:['Что нужно сделать?','Выбери действие. Треки, альбомы и замены — отдельно.'],link:['Привязать готовый трек к альбому','Три шага: выбрать загруженный трек, найти альбом, сохранить.'],upload:['Загрузить свой MP3','Добавь собственный файл, выбери альбом и проверь данные перед публикацией.'],album:['Создать свой альбом','Собери альбом из своих файлов или ссылок на готовые записи.'],order:['Изменить порядок треков','Выбери пользовательский альбом, затем расставь треки и диски.'],custom:['Добавить готовый трек в свой альбом','Выбери свой альбом и найди запись, которую нужно добавить.'],manage:['Изменить или удалить запись','Найди запись в библиотеке и открой редактор.'],metadata:['Название, имя или обложка','Изменения отображаются только в YMM.'],replace:['Заменить аудио или обложку','Выбери оригинальный трек и укажи только то, что хочешь изменить.'],rename:['Переименовать оригинальный трек','Найди оригинальный трек и укажи новое название. MP3 не требуется.']};
  let current='home',seq=0,wizard={step:1,snapshot:null,id:'',album:null,working:false};
  const selected=()=>wizard.snapshot?.catalog?.uploads?.[wizard.id];
  const wiz=()=>current==='link';
  const still=n=>wiz()&&seq===n;
  function goTop(){window.scrollTo({top:0,behavior:'instant'});}
  function message(value='',error=false){$('wizardStatus').textContent=value;$('wizardStatus').classList.toggle('error',error);}
  function connection(){if(window.YMMCredentials){window.YMMCredentials.render();return;}const entered=!!$('token').value.trim();$('taskConnectionDot').classList.toggle('set',entered);$('taskConnectionLabel').textContent=entered?($('connText').textContent.startsWith('Чтение и запись доступны')?'Доступ подтверждён':'Токен GitHub введён'):'Введи токен GitHub для работы';}
  function needToken(){if($('token').value.trim())return true;$('connectionPanel').open=true;$('token').focus();return false;}
  function setStep(n){wizard.step=n;for(const e of document.querySelectorAll('[data-w-panel]'))e.hidden=Number(e.dataset.wPanel)!==n;for(const e of document.querySelectorAll('[data-w-step]')){const i=Number(e.dataset.wStep);e.classList.toggle('complete',i<n);if(i===n)e.setAttribute('aria-current','step');else e.removeAttribute('aria-current');}message();}
  function resetWizard(){seq++;wizard={step:1,snapshot:null,id:'',album:null,working:false};$('wizardLoad').disabled=false;$('wizardFind').disabled=false;$('wizardLoad').textContent='Загрузить мою библиотеку';$('wizardTrackPicker').hidden=true;$('wizardTrackList').replaceChildren();$('wizardTrackQuery').value='';$('wizardAlbumList').replaceChildren();$('wizardAlbumQuery').value='';$('wizardOAuth').value=getYandexToken();setStep(1);}
  function chooseTask(task,{keepUpload=false}={}){
    if(busy||!Object.hasOwn(tasks,task))return;
    if(['upload','replace','rename'].includes(task)&&!keepUpload){
      const target=task==='upload'?'new':'replace';
      $(task==='upload'?'modeNew':task==='rename'?'modeRename':'modeReplace').click();
      // Respect the original unsaved-files confirmation in setMode.
      if(mode!==target)return;
      if(task==='rename'&&(!changes().title||changes().audio||changes().cover))return;
      if(task==='replace'&&changes().title&&!changes().audio&&!changes().cover)return;
    }
    if(['manage','metadata','order','custom'].includes(task)&&!managing)showManagement(true);
    if(task!=='link'){seq++;$('wizardOAuth').value='';}
    if(task!=='official')window.YMMOfficialWizard?.close();if(task!=='official-order')window.YMMOfficialOrder?.close();
    current=task;document.body.dataset.task=task;$('taskToolbar').hidden=task==='home';$('taskCrumb').textContent=tasks[task][0];$('pageTitle').textContent=tasks[task][0];$('pageSub').textContent=tasks[task][1];
    $('linkWizard').hidden=task!=='link';$('officialWizard').hidden=task!=='official';$('officialOrderWorkspace').hidden=task!=='official-order';if(task==='official-order')window.YMMOfficialOrder.open();$('taskAlbumBrief').hidden=task!=='album';
    if(task==='official')window.YMMOfficialWizard.open();
    if(task==='link'){resetWizard();if($('token').value.trim())loadTracks();}
    if(task==='album')$('openArtistAlbum').click();
    if(task==='order'||task==='custom'){$('taskReferenceTitle').textContent='1. Выбрать свой альбом';$('taskReferenceHelp').textContent=task==='order'?'Загрузи список альбомов. Выбери нужный и нажми «Открыть порядок треков».':'Загрузи список альбомов, затем найди готовую запись. Для обычных треков можно ввести ID или ссылку.';}
    if(task==='manage'){$('manageFilter').value='all';renderManagement();}
    if(['upload','replace','rename'].includes(task))$('uploadPublishPanel').querySelector('h2').textContent=task==='upload'?'3. Проверка и сохранение':task==='rename'?'3. Сохранить название':'3. Проверка и сохранение';
    goTop();
  }
  function rowTitle(c,id){return c.renames?.[id]||c.uploads[id]?.title||c.tracks[id]?.title||id;}
  function credit(u){return u?.artistName||u?.artist||(u?.artists||[]).map(a=>a.name).join(', ')||'Исполнитель не указан';}
  function parentTitle(c,u){const id=String(u.albumId||'');return id?(c.albums?.[id]?.title||u.album||'Альбом '+id)+' · ID '+id:'Без альбома';}
  function itemButton(title,detail,onClick,{cover='',id='',kind='track'}={}){
    const b=document.createElement('button');b.type='button';b.className='wizard-result';if(id)b.dataset[kind]=id;
    if(cover){const im=new Image();im.src=cover;im.alt='';im.onerror=()=>im.remove();b.append(im);}
    const copy=document.createElement('span'),name=document.createElement('b'),sub=document.createElement('small'),choose=document.createElement('span');copy.className='result-copy';name.textContent=title;sub.textContent=detail;copy.append(name,sub);choose.className='choose';choose.textContent='Выбрать →';b.append(copy,choose);b.onclick=onClick;return b;
  }
  function trackRows(){
    const c=wizard.snapshot?.catalog;if(!c)return;const q=normalize($('wizardTrackQuery').value).split(' ').filter(Boolean),root=$('wizardTrackList');root.replaceChildren();
    const rows=Object.entries(c.uploads).filter(([id,u])=>/^u\d{1,20}$/.test(id)&&c.tracks[id]&&q.every(w=>normalize([id,rowTitle(c,id),credit(u),parentTitle(c,u)].join(' ')).includes(w))).sort((a,b)=>rowTitle(c,a[0]).localeCompare(rowTitle(c,b[0]),'ru'));
    $('wizardTrackCount').textContent=rows.length?rows.length>60?'Найдено: '+rows.length+' · показаны первые 60, уточни поиск':'Найдено: '+rows.length:'Ничего не найдено. Попробуй другое название или ID.';
    for(const [id,u] of rows.slice(0,60))root.append(itemButton(rowTitle(c,id),[credit(u),parentTitle(c,u),id].join(' · '),()=>selectTrack(id),{id}));
  }
  async function loadTracks(){
    if(!wiz()||wizard.working||busy)return;
    if(!needToken()){message('Введи токен GitHub в открывшемся разделе «Доступ к библиотеке», затем нажми «Загрузить мою библиотеку».',true);return;}
    const n=++seq;wizard.working=true;$('wizardLoad').disabled=true;message('Загружаем записи твоей библиотеки…');
    try{const s=await snapshot(getToken(),false);if(!still(n))return;wizard.snapshot=s;$('wizardTrackPicker').hidden=false;trackRows();$('wizardLoad').textContent='Обновить список';$('connectionPanel').open=false;message();$('wizardTrackQuery').focus();}
    catch(e){if(still(n))message(e.message,true);}finally{if(still(n)){wizard.working=false;$('wizardLoad').disabled=false;}}
  }
  function selectedCard(target,kicker,title,detail,cover=''){
    const box=$(target);box.replaceChildren();if(cover){const im=new Image();im.src=cover;im.alt='';im.onerror=()=>im.remove();box.append(im);}const copy=document.createElement('div'),label=document.createElement('span'),name=document.createElement('b'),sub=document.createElement('small');label.className='chosen-kicker';label.textContent=kicker;name.textContent=title;sub.textContent=detail;copy.append(label,name,sub);box.append(copy);
  }
  function selectedTrack(target){const u=selected(),c=wizard.snapshot.catalog;selectedCard(target,'Загруженный трек',rowTitle(c,wizard.id),[credit(u),parentTitle(c,u),wizard.id].join(' · '));}
  function selectTrack(id){if(!wizard.snapshot?.catalog?.uploads?.[id]||wizard.working)return;wizard.id=id;wizard.album=null;seq++;selectedTrack('wizardChosenTrack');$('wizardAlbumList').replaceChildren();$('wizardAlbumQuery').value='';setStep(2);$('wizardAlbumQuery').focus();}
  function chooseAlbum(a){wizard.album=a;const u=selected();selectedTrack('wizardReviewTrack');selectedCard('wizardReviewAlbum','Новый альбом',a.title,[a.artists.join(', '),a.date,'ID '+a.id].filter(Boolean).join(' · '),safeCover(a.cover));
    const same=String(u.albumId||'')===a.id;$('wizardDisc').value=same?(u.discNumber||1):1;$('wizardPosition').value=same&&u.trackNumber?u.trackNumber:'';setStep(3);positionHint();}
  async function findAlbum(id=''){
    if(!wiz()||wizard.working||!selected()||wizard.step!==2)return;const q=id||$('wizardAlbumQuery').value.trim(),key=parseId(q,'album'),token=getYandexToken(),n=++seq;
    wizard.working=true;$('wizardFind').disabled=true;$('wizardAlbumList').replaceChildren();message('Ищем альбом…');
    try{if(!q||/^a\d+$/.test(key))throw Error('Укажи название, ID или ссылку на настоящий альбом Яндекс Музыки.');const items=await lookupLinkAlbum(q,key,token);if(!still(n))return;
      if(key){const a=items.map(YMMAlbumLink.normalize).find(a=>a?.id===key);if(!a)throw Error('Яндекс Музыка не подтвердила этот альбом. Проверь ссылку.');chooseAlbum(a);return;}
      for(const row of items){const a=YMMAlbumLink.normalize(row);if(a)$('wizardAlbumList').append(itemButton(a.title,[a.artists.join(', '),a.date,'ID '+a.id].filter(Boolean).join(' · '),()=>findAlbum(a.id),{cover:safeCover(a.cover),id:a.id,kind:'album'}));}
      message($('wizardAlbumList').childElementCount?'Выбери подходящий альбом. Мы проверим его ID.':'Не найдено. Уточни название или вставь ссылку.');
    }catch(e){if(still(n))message(e.message,true);}finally{if(still(n)){wizard.working=false;$('wizardFind').disabled=false;}}
  }
  function positionHint(){if(!wizard.album)return;const disc=Number($('wizardDisc').value)||1,at=wizard.album.discs?.[disc-1],c=wizard.snapshot.catalog;
    const own=Object.entries(c.uploads).filter(([k,u])=>k!==wizard.id&&String(u.albumId)===wizard.album.id&&(u.discNumber||1)===disc).length;
    $('wizardPositionHint').textContent=(at!=null?'Оригинальные треки: '+at+' · Загрузки YMM: '+own+'. ':own?'Загрузки YMM на диске: '+own+'. ':'')+'Пустое место — добавить в конец.';
  }
  async function commit(){
    if(!wiz()||wizard.step!==3||busy||wizard.working||!wizard.album||!selected())return;
    const w=wizard,album=w.album,id=w.id;
    try{
      if(!needToken())throw Error('Сначала введи токен GitHub.');const token=getToken(),disc=YMMOrder.positive($('wizardDisc').value,1),at=YMMOrder.positive($('wizardPosition').value,null);
      setBusy(true);message('Проверяем актуальный каталог…');const s=await snapshot(token,false);if(s.sha!==w.snapshot.sha)throw Error('Библиотека изменилась. Вернись к шагу 1 и обнови список, затем выбери трек заново.');
      const c=s.catalog,before=JSON.stringify(c);YMMAlbumLink.relink(c,id,album,disc,at);if(before===JSON.stringify(c))throw Error('Такая привязка уже сохранена.');
      if(!confirm('Сохранить привязку «'+rowTitle(c,id)+'» → «'+album.title+'» (ID '+album.id+')? Диск '+disc+', '+(at?'место '+at:'в конец диска')+'. Изменится только библиотека YMM. MP3 не будет перезагружен.')){message('Сохранение отменено. Можно продолжить редактирование.');return;}
      message('Сохраняем только метаданные…');const blob=await request('/git/blobs','POST',{encoding:'utf-8',content:JSON.stringify(c,null,2)+'\n'},token);
      const tree=await request('/git/trees','POST',{base_tree:s.tree,tree:[{path:'custom_tracks.json',mode:'100644',type:'blob',sha:blob.sha}]},token),commit=await request('/git/commits','POST',{message:'Привязать '+id+' к альбому '+album.id,tree:tree.sha,parents:[s.sha]},token);
      await request('/git/refs/heads/'+BRANCH,'PATCH',{sha:commit.sha,force:false},token);adoptSnapshot({catalog:c,sha:commit.sha,tree:tree.sha});
      $('wizardReceipt').textContent=rowTitle(c,id)+' → '+album.title+' · диск '+disc+(at?', место '+at:' · в конце');$('wizardOAuth').value='';setStep(4);
    }catch(e){message(e.message,true);}finally{setBusy(false);}
  }
  window.YMMTaskFlow={chooseTask};
  document.addEventListener('DOMContentLoaded',()=>{
    for(const span of document.querySelectorAll('[data-icon]')){span.setAttribute('aria-hidden','true');span.innerHTML='<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round">'+icons[span.dataset.icon]+'</svg>';}
    for(const b of document.querySelectorAll('[data-task-go]'))b.onclick=()=>chooseTask(b.dataset.taskGo);
    $('taskBack').onclick=()=>chooseTask('home');$('taskCreateAlbum').onclick=()=>$('openArtistAlbum').click();
    $('token').addEventListener('input',connection);new MutationObserver(connection).observe($('connText'),{childList:true,subtree:true,characterData:true});connection();
    $('wizardLoad').onclick=loadTracks;$('wizardTrackQuery').oninput=trackRows;$('wizardFind').onclick=()=>findAlbum();$('wizardAlbumQuery').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();findAlbum();}};
    $('wizardDisc').oninput=positionHint;$('wizardCommit').onclick=commit;
    for(const b of document.querySelectorAll('[data-w-back]'))b.onclick=()=>{if(busy)return;seq++;wizard.working=false;$('wizardFind').disabled=false;$('wizardLoad').disabled=false;setStep(Number(b.dataset.wBack));};
    $('wizardAgain').onclick=()=>{resetWizard();loadTracks();};
    // Existing album editor can hand off its selected album/track list; don't
    // reset the old form after it already selected the newly created album.
    $('aaMoreMp3').addEventListener('click',()=>{if(mode==='new'&&!$('artistAlbumDialog').open)chooseTask('upload',{keepUpload:true});});
    // Keep reopening another upload possible from the legacy management editor.
    $('recordDialog').addEventListener('close',()=>{if(current==='manage')connection();});
  });
})();
