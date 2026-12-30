/* Copies an explicit, owned local file. The Yandex row fetches the track audio
   itself (server /api/download or ymmDirect.streamInfo, as in the old player)
   and writes it through the same chosen-location writer as the library row. */
(function(){
  'use strict';
  const unit=256*1024, formats=new Set(['mp3','m4a','aac','wav','flac','ogg','opus','webm']);
  const win=()=>window.ymmDesktop?.isTauri&&typeof window.ymmDesktop.beginExport==='function'?window.ymmDesktop:null;
  const abortError=()=>new DOMException('Сохранение отменено','AbortError');
  const bytes=n=>n<1048576?(n/1024).toLocaleString('ru',{maximumFractionDigits:0})+' КБ':(n/1048576).toLocaleString('ru',{maximumFractionDigits:1})+' МБ';
  const checked=(s)=>{if(s.aborted)throw abortError();};
  function el(tag,txt){const n=document.createElement(tag);if(txt!=null)n.textContent=txt;return n;}
  function btn(label,fn,primary){const n=el('button',label);n.type='button';if(primary)n.className='le-primary';n.onclick=fn;return n;}
  function dialog(title,description){
    const previous=document.querySelector('dialog.local-export-dialog[open]');
    if(previous){previous.focus();return null;}
    const focus=document.activeElement,d=el('dialog'),head=el('h2',title),sub=el('p',description),status=el('p'),bar=el('progress'),actions=el('div'),detail=el('div');
    d.className='local-export-dialog';d.setAttribute('aria-label',title);status.setAttribute('role','status');status.className='le-status';sub.className='le-sub';detail.className='le-detail';actions.className='le-actions';bar.setAttribute('aria-label','Ход сохранения');bar.hidden=true;
    d.append(head,sub,detail,status,bar,actions);document.body.appendChild(d);d.showModal();const ctl=new AbortController();
    function cancel(){if(!ctl.signal.aborted)ctl.abort();d.close();}
    d.addEventListener('keydown',e=>e.stopPropagation());
    d.addEventListener('cancel',e=>{e.preventDefault();if(!view.committing)cancel();});
    d.addEventListener('close',()=>{ctl.abort();d.remove();if(focus?.isConnected)focus.focus({preventScroll:true});},{once:true});
    const view={d,head,sub,status,bar,detail,actions,signal:ctl.signal,cancel,committing:false,
      working(text){detail.replaceChildren();sub.hidden=true;status.textContent=text;bar.hidden=false;bar.removeAttribute('value');
        actions.replaceChildren(btn('Отмена',cancel));},
      stop(text,error){bar.hidden=true;status.textContent=text;if(error)status.setAttribute('role','alert');actions.replaceChildren(btn('Закрыть',cancel,true));}
    };
    return view;
  }
  function progress(v,written,total){
    if(total!==null&&Number.isSafeInteger(total)&&total>0){
      v.bar.max=total;v.bar.value=written;
      v.status.textContent='Записано '+bytes(written)+' из '+bytes(total)+' · '+Math.floor(written/total*100)+'%';
    }else{v.bar.removeAttribute('value');v.status.textContent='Записано '+bytes(written);}
  }
  async function save(v,{kind,stem,ext,load,verify=()=>{}}){
    const bridge=win();if(!bridge)return;let id=0,reader=null,done=false;
    const onCancel=()=>{if(reader)reader.cancel().catch(()=>{});if(id&&!done)bridge.cancelExport(id).catch(()=>{});};
    v.signal.addEventListener('abort',onCancel,{once:true});window.addEventListener('pagehide',onCancel,{once:true});
    try{
      checked(v.signal);verify();v.working('Выберите папку и имя файла…');
      const job=await bridge.beginExport(kind,stem,ext);if(!job){if(v.d.open)v.cancel();return;}id=job.id;
      checked(v.signal);verify();v.working(kind==='backup'?'Подготавливаем архив…':'Подготавливаем локальный файл…');
      const source=await load(v.signal);checked(v.signal);verify();
      const total=source.size;if(total!==null&&(!Number.isSafeInteger(total)||total<=0))throw Error('Источник пуст или размер неверен');
      reader=source.stream.getReader();let written=0;progress(v,written,total);
      while(true){
        const {value,done:end}=await reader.read();checked(v.signal);verify();if(end)break;
        for(let i=0;i<value.length;i+=unit){
          checked(v.signal);const chunk=value.subarray(i,i+unit);
          if(total!==null&&written+chunk.byteLength>total)throw Error('Размер файла изменился');
          const next=await bridge.writeExport(id,written,chunk);
          if(next!==written+chunk.byteLength)throw Error('Не удалось подтвердить запись');
          written=next;progress(v,written,total);
        }
      }
      checked(v.signal);verify();if(!written||(total!==null&&written!==total))throw Error('Файл получен не полностью');
      v.committing=true;v.actions.replaceChildren();v.status.textContent='Завершаем запись…';v.bar.removeAttribute('value');
      const result=await bridge.finishExport(id,written);done=true;v.committing=false;
      v.bar.hidden=true;v.head.textContent=kind==='backup'?'Бэкап сохранён':'Файл сохранён';
      v.status.textContent=result.path;v.status.classList.add('le-path');v.detail.textContent=source.note||'';
      v.actions.replaceChildren(btn('Открыть папку',async()=>{try{await bridge.revealExport(id);}catch{v.detail.textContent='Не удалось открыть папку. Путь указан ниже.';}},true),btn('Готово',v.cancel));
    }catch(error){if(!v.signal.aborted&&v.d.open){v.committing=false;v.stop(error?.message||String(error),true);}}
    finally{if(!done&&reader)try{await reader.cancel();}catch{}if(reader)reader.releaseLock();if(!done&&id)await bridge.cancelExport(id).catch(()=>{});
      v.signal.removeEventListener('abort',onCancel);window.removeEventListener('pagehide',onCancel);}
  }
  function normalizeName(t,n){return [typeof t.artist==='string'?t.artist:'',typeof t.title==='string'?t.title:''].filter(Boolean).join(' - ')||(n||'YMM').replace(/\.[a-z0-9]+$/i,'');}
  function extension(n){const ext=String(n||'').split('.').pop().toLowerCase();if(!formats.has(ext))throw Error('Формат локального аудиофайла не поддерживается');return ext;}
  function fromBlob(blob,note){return {size:blob.size,stream:blob.stream(),note};}
  function getLocal(path,method,signal){return fetch(path,{method,signal,credentials:'same-origin',redirect:'error',cache:'no-store'});}
  function fromResponse(r){
    const h=r.headers.get('content-length'),size=h===null?null:Number(h);
    if(!r.ok||!r.body)throw Error('Не удалось прочитать локальный файл');return {size,stream:r.body};
  }
  function fields(t){
    const out={};for(const k of ['id','title','artist','album','albumId','trackNumber','discNumber','year','releaseDate','genre','durationMs','explicit','isrc','label']){
      const x=t[k];if(typeof x==='string')out[k]=x.slice(0,512);else if(typeof x==='number'&&Number.isFinite(x)||typeof x==='boolean')out[k]=x;
    }
    if(Array.isArray(t.artistList))out.artists=t.artistList.slice(0,32).map(a=>a?.name).filter(a=>typeof a==='string').map(a=>a.slice(0,256));
    return out;
  }
  function official(url){try{const u=new URL(url);return u.protocol==='https:'&&u.host==='music.yandex.ru'&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/(?:album\/[1-9]\d*\/)?track\/[1-9]\d*$/.test(u.pathname)?u.href:'';}catch{return '';}}
  async function track(t,officialUrl,getUid){
    if(!t)return;
    const v=dialog('Сохранить трек',normalizeName(t));if(!v)return;
    const uid=getUid(),verify=()=>{if(uid!==getUid())throw Error('Аккаунт изменился');},local=window.ymmLocalAudio,native=win(),url=official(officialUrl),id=String(t.id);
    const library=window.ymmLocalExportLibrary,canLibrary=!!(uid&&library&&/^u?\d{1,20}$/.test(id));
    const own=!!local?.contains?.(id),localPath=/^[a-z0-9_-]{1,80}$/i.test(id)?'/api/local-export/'+encodeURIComponent(id):'';
    let serverExt='',busy=false;
    v.d.classList.add('le-source-choices');
    v.d.addEventListener('click',e=>{if(e.target!==v.d||!v.d.classList.contains('le-source-choices'))return;const r=v.d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)v.cancel();});
    const leave=()=>v.d.classList.remove('le-source-choices');
    function row(label,action,note=''){
      const button=btn(label,action);button.className='le-source-row';button.setAttribute('aria-label',label);
      if(note)button.append(el('small',note));return button;
    }
    function setNote(button,note){button.querySelector('small')?.remove();if(note)button.append(el('small',note));}
    async function prepared(blob,ext,signal){
      if(ext==='mp3'&&window.ymmLocalExportTags){const tagged=await window.ymmLocalExportTags.apply(blob,ext,t);checked(signal);return {blob:tagged.blob,note:tagged.tagged?'Теги взяты из карточки YMM.':'Исходные встроенные теги сохранены.'};}
      return {blob,note:'Исходные встроенные теги сохранены.'};
    }
    async function saveLibrary(){
      if(busy)return;busy=true;leave();v.working('Подготавливаем файл библиотеки…');
      try{
        verify();const file=library.get(uid,id);if(!file)throw Error('Файл не найден в подключённой папке');
        const ext=await window.ymmLocalExportLibraryFormat(file);checked(v.signal);verify();const stem=normalizeName(t,file.name);
        if(native){await save(v,{kind:'audio',stem,ext,verify:()=>{verify();if(library.get(uid,id)!==file)throw Error('Источник файла изменился');},load:async signal=>{const p=await prepared(file,ext,signal);return fromBlob(p.blob,p.note);}});return;}
        const p=await prepared(file,ext,v.signal);checked(v.signal);verify();
        const filename=(stem.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim().slice(0,100)||'YMM')+'.'+ext;
        if(window.ymmAndroid?.saveLocalFile)await window.ymmAndroid.saveLocalFile(p.blob,filename);
        else{const a=el('a'),object=URL.createObjectURL(p.blob);a.href=object;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(object),60000);}
        v.stop('Файл передан системе для сохранения.');
      }catch(e){if(!v.signal.aborted)v.stop(e.message||String(e),true);}finally{busy=false;}
    }
    function selectLibrary(change=false){
      if(!canLibrary||busy)return;verify();if(!change&&library.get(uid,id)){saveLibrary();return;}
      leave();v.head.textContent='Подключить свой файл';v.d.setAttribute('aria-label','Подключить свой файл');v.sub.hidden=true;v.status.textContent='Выберите свой аудиофайл или папку с файлами. Выбор действует до перезапуска и не меняет общую библиотеку YMM.';
      const folderPicker=el('input');folderPicker.type='file';folderPicker.setAttribute('webkitdirectory','');folderPicker.multiple=true;folderPicker.hidden=true;folderPicker.setAttribute('aria-label','Папка моей библиотеки');
      const filePicker=el('input');filePicker.type='file';filePicker.accept='audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg,.opus,.webm';filePicker.hidden=true;filePicker.setAttribute('aria-label','Мой аудиофайл для этого трека');
      folderPicker.onchange=()=>{try{verify();if(!library.attach(uid,folderPicker.files))return;if(library.get(uid,id))saveLibrary();else {v.status.setAttribute('role','alert');v.status.textContent='В выбранной папке нет однозначного файла с этим ID. Выберите свой файл.';}}catch(e){v.status.setAttribute('role','alert');v.status.textContent=e.message||String(e);}finally{folderPicker.value='';}};
      filePicker.onchange=async()=>{try{verify();const f=filePicker.files[0];if(!f)return;await window.ymmLocalExportLibraryFormat(f);checked(v.signal);verify();library.attachFile(uid,id,f);saveLibrary();}catch(e){if(!v.signal.aborted){v.status.setAttribute('role','alert');v.status.textContent=e.message||String(e);}}finally{filePicker.value='';}};
      v.detail.replaceChildren(btn('Выбрать файл…',()=>filePicker.click(),true),btn('Выбрать папку…',()=>folderPicker.click()),filePicker,folderPicker);
      v.actions.replaceChildren(btn('Отмена',v.cancel));
    }
    const attached=canLibrary&&!!library.get(uid,id);
    const lib=attached?row('Сохранить подключённый файл',()=>{try{verify();saveLibrary();}catch(e){leave();v.stop(e.message||String(e),true);}}):null;
    function explainSources(){
      if(v.signal.aborted||!v.d.classList.contains('le-source-choices'))return;
      v.status.textContent=!url&&!own&&!serverExt&&!attached&&t.sharedUpload
        ?'Трек есть в общей библиотеке YMM. Своего файла для сохранения нет; у этой записи нет ссылки на трек в Яндекс Музыке.':'';
    }
    const choose=row(/^u\d+$/.test(id)?'Сохранить свой файл':'Сохранить локальную замену',async()=>{
      if(busy)return;busy=true;leave();choose.disabled=true;
      try{
        verify();if(!native){await local.download(id);v.stop('Файл передан системе для сохранения.');return;}
        v.working('Читаем сведения о файле…');
        const record=own?await local.exportFile(id):null;checked(v.signal);verify();
        const ext=record?extension(record.name):serverExt;if(!ext)throw Error('На этом устройстве нет своего файла для этого трека');
        await save(v,{kind:'audio',stem:normalizeName(t,record?.name),ext,verify,load:async(signal)=>{
          let blob=record?.blob,r;if(!blob){r=await getLocal(localPath,'GET',signal);if(!r.ok||r.headers.get('x-ymm-local-format')!==ext)throw Error('Локальный файл изменился или удалён');}
          if(ext==='mp3'&&window.ymmLocalExportTags){if(!blob)blob=await r.blob();checked(signal);const tagged=await window.ymmLocalExportTags.apply(blob,ext,t);return fromBlob(tagged.blob,tagged.tagged?'Название и теги взяты из карточки YMM.':'Исходные встроенные теги сохранены без изменений.');}
          return blob?fromBlob(blob,'Исходные встроенные теги сохранены.'):Object.assign(fromResponse(r),{note:'Исходные встроенные теги сохранены.'});
        }});
      }catch(e){if(!v.signal.aborted)v.stop(e.message||String(e),true);}finally{busy=false;}
    },own?'':native&&localPath?'Проверяем…':'Нет файла');choose.disabled=!own;
    function codecExt(codec){const ext={'aac':'aac','he-aac':'aac','aac-mp4':'m4a','he-aac-mp4':'m4a',mp3:'mp3',flac:'flac'}[String(codec||'').toLowerCase()]||String(codec||'').toLowerCase();return formats.has(ext)?ext:'mp3';}
    function responseExt(r){
      const d=r.headers.get('content-disposition')||'';let name='';
      try{name=decodeURIComponent((d.match(/filename\*=UTF-8''([^;]+)/i)||[])[1]||'');}catch(_){}
      if(!name)name=(d.match(/filename="?([^";]+)"?/i)||[])[1]||'';
      const ext=String(name).split('.').pop().toLowerCase();if(formats.has(ext))return ext;
      const type=String(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
      return {'audio/mpeg':'mp3','audio/mp3':'mp3','audio/mp4':'m4a','audio/aac':'aac','audio/flac':'flac','audio/ogg':'ogg','audio/opus':'opus','audio/wav':'wav','audio/x-wav':'wav','audio/webm':'webm'}[type]||'mp3';
    }
    async function saveYandex(){
      if(busy)return;busy=true;leave();yandex.disabled=true;
      try{
        verify();let ext='mp3',r;
        if(window.ymmDirect?.streamInfo){
          const info=await window.ymmDirect.streamInfo(id);checked(v.signal);verify();
          if(!info||info.ok===false||!info.url)throw Error(info?.error||'Поток недоступен');
          ext=codecExt(info.codec);
          if(!native&&typeof window.ymmDirect.downloadFile==='function'){
            const saved=await window.ymmDirect.downloadFile(info.url,t.title||'Track',info.codec);checked(v.signal);verify();
            if(!saved?.ok)throw Error(saved?.error||'Не удалось скачать');
            v.stop('Файл сохранён на устройстве');return;
          }
          r=await fetch(info.url,{signal:v.signal,credentials:'omit'});checked(v.signal);verify();
          if(!r.ok||!r.body)throw Error('Не удалось получить файл с Яндекс Музыки');
        }else{
          r=await getLocal('/api/download/'+encodeURIComponent(id),'GET',v.signal);checked(v.signal);verify();
          if(!r.ok||!r.body)throw Error('Не удалось получить файл с Яндекс Музыки');
          ext=responseExt(r);
        }
        if(native){
          await save(v,{kind:'audio',stem:normalizeName(t),ext,verify,load:async()=>Object.assign(fromResponse(r),{note:'Скачано с Яндекс Музыки.'})});
          return;
        }
        const p=await prepared(await r.blob(),ext,v.signal);checked(v.signal);verify();
        const filename=(normalizeName(t).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim().slice(0,100)||'YMM')+'.'+ext;
        if(window.ymmAndroid?.saveLocalFile)await window.ymmAndroid.saveLocalFile(p.blob,filename);
        else{const a=el('a'),object=URL.createObjectURL(p.blob);a.href=object;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(object),60000);}
        v.stop('Файл передан системе для сохранения.');
      }catch(e){if(!v.signal.aborted)v.stop(e.message||String(e),true);}finally{busy=false;}
    }
    const yandex=row('Скачать с Яндекс Музыки',()=>{saveYandex();},url?'':'Недоступно');yandex.disabled=!url;
    v.detail.replaceChildren(...(lib?[lib]:[]),choose,yandex);
    if(!native||own||!localPath)explainSources();
    if(native){v.actions.append(btn('Сведения (.json)',()=>{leave();return save(v,{kind:'metadata',stem:normalizeName(t)+' — сведения',ext:'json',verify,load:async()=>fromBlob(new Blob([JSON.stringify(fields(t),null,2)],{type:'application/json'}))});}));}
    if(canLibrary)v.actions.append(btn(attached?'Сменить файл':'Подключить свой файл…',()=>{try{selectLibrary(true);}catch(e){leave();v.stop(e.message||String(e),true);}}));
    v.actions.append(btn('Закрыть',v.cancel));
    if(native&&!own&&localPath)try{const r=await getLocal(localPath,'HEAD',v.signal);
      if(v.signal.aborted||!v.detail.contains(choose))return;verify();if(r.ok)serverExt=extension(r.headers.get('x-ymm-local-format'));
      choose.disabled=!serverExt;setNote(choose,serverExt?'':'Нет файла');explainSources();
    }catch{if(!v.signal.aborted&&v.detail.contains(choose)){choose.disabled=true;setNote(choose,'Нет файла');explainSources();}}
  }
  function list(items,label,open,backup,albumId){
    items=(items||[]).filter(t=>t&&!t.ymmAlbumReference);
    if(items.length===1){open(items[0]);return;}
    const v=dialog('Сохранить трек из списка',label||'Ваши файлы');if(!v)return;
    const available=items.filter(t=>window.ymmLocalAudio?.contains?.(t.id)||(win()&&(t.serverReplacement||t.uploaded&&!t.sharedUpload)));
    function alternatives(){
      if(win()||window.ymmDirect&&window.ymmLocalAudio)v.actions.append(btn('Бэкап моих файлов…',()=>{v.cancel();backup();}));
      if(/^[1-9]\d{0,19}$/.test(String(albumId||''))){const a=el('a','Открыть альбом в Яндекс Музыке ↗');a.target='_blank';a.rel='noopener noreferrer';a.href='https://music.yandex.ru/album/'+albumId;v.detail.append(a);}
    }
    if(!available.length){v.stop('В этом списке нет ваших локальных файлов.');alternatives();return;}
    const select=el('select');select.setAttribute('aria-label','Выберите свой файл');
    available.forEach((t,i)=>{const option=el('option',normalizeName(t));option.value=String(i);select.append(option);});v.detail.append(select);
    v.status.textContent='Выберите свой файл. При сохранении можно выбрать папку.';
    v.actions.append(btn('Отмена',v.cancel),btn('Выбрать',()=>{const t=available[Number(select.value)];v.cancel();if(t)open(t);},true));alternatives();
  }
  function backup(local,getUid){
    if(!win())return false;
    const counts=local?.counts?.()||{},device=!!(counts.replacements||counts.covers||counts.renames||window.ymmDirect),uid=getUid();
    const v=dialog('Сохранить бэкап','ZIP с вашими загрузками и изменениями');if(!v)return true;
    function start(device){save(v,{kind:'backup',stem:'ymm-'+(device?'device-':'')+'backup-'+new Date().toISOString().slice(0,10),ext:'zip',verify:()=>{if(uid!==getUid())throw Error('Аккаунт изменился');},
      load:async signal=>{if(device){const b=await local.exportBackup({blobOnly:true});return fromBlob(b);}
        const r=await getLocal('/api/export?scope=mine','GET',signal);if(!r.ok||!/^application\/zip\b/i.test(r.headers.get('content-type')||''))throw Error('Не удалось подготовить ZIP этой локальной библиотеки');const missing=Number(r.headers.get('x-ymm-backup-missing'))||0;
        return Object.assign(fromResponse(r),{note:missing?'Не удалось включить локальные файлы: '+missing+'. Подробности в manifest.json.':'Архив содержит только ваши файлы и подтверждённые изменения.'});}
    });}
    if(device&&!window.ymmDirect){
      v.status.textContent='У вас есть файлы в хранилище устройства. Выберите, что положить в этот ZIP.';
      v.detail.append(btn('Файлы и правки на устройстве',()=>start(true),true),btn('Мои загрузки в библиотеке ПК',()=>start(false)));v.actions.append(btn('Закрыть',v.cancel));
    }else start(device);return true;
  }
  window.ymmLocalExport={track,list,backup};
})();
