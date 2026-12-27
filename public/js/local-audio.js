/* Device-only replacements. Nothing in this module uploads files. */
function ymmCollectLocalCatalogIds(backup, legacyIds, includeUploads) {
  backup = backup || {};
  var all = new Set(Object.keys(backup.tracks || {})
    .concat(Object.keys(backup.renames || {}), Object.keys(backup.covers || {}), Object.keys(backup.uploads || {})));
  Array.from(legacyIds || []).forEach(function (id) { if (id != null && String(id)) all.add(String(id)); });
  return Array.from(all).filter(function (id) { return includeUploads || /^\d+$/.test(id); });
}
if (typeof module === 'object' && module.exports) module.exports = { collectCatalogIds: ymmCollectLocalCatalogIds };
(function () {
  'use strict';
  var db, account = '', generation = 0, ids = new Set(), present = new Set(), urls = new Map(), pending = new Map(), coverUrls = new Map(), revisions = new Map();
  var backup = {tracks:{},covers:{},renames:{},uploads:{},catalog:{}};
  function own(map,id) { return Object.prototype.hasOwnProperty.call(map,id) ? map[id] : undefined; }
  function key(id) { return account + ':' + String(id); }
  function transaction(mode, action, name) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(name || 'tracks', mode), result;
      var request = action(tx.objectStore(name || 'tracks'));
      if (request) request.onsuccess = function () { result = request.result; };
      tx.oncomplete = function () { resolve(result); };
      tx.onerror = tx.onabort = function () { reject(tx.error || new Error('Хранилище недоступно')); };
    });
  }
  async function init(uid) {
    account = String(uid || ''); generation++; pending.clear(); ids.clear(); present.clear(); revisions.clear();
    urls.forEach(function (url) { URL.revokeObjectURL(url); }); urls.clear();
    coverUrls.forEach(function (url) { URL.revokeObjectURL(url); }); coverUrls.clear();
    backup = {tracks:{},covers:{},renames:{},uploads:{},catalog:{}};
    if (!account || !window.indexedDB) return;
    if(db)db.close();
    db = await new Promise(function (resolve, reject) {
      var request = indexedDB.open('ymm-device-audio', 2);
      request.onupgradeneeded = function () { ['tracks','backupFiles','backupMeta'].forEach(function(name){if(!request.result.objectStoreNames.contains(name))request.result.createObjectStore(name);}); };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error); };
      request.onblocked = function () { reject(new Error('Закройте другие окна приложения')); };
    });
    var keys = await transaction('readonly', function (store) { return store.getAllKeys(); });
    keys.forEach(function (value) { if (String(value).startsWith(account + ':')) ids.add(String(value).slice(account.length + 1)); });
    backup = await transaction('readonly',function(store){return store.get(account);},'backupMeta') || backup;
    if(!backup.catalog)backup.catalog={};
    ids.forEach(id=>present.add(id));
    // A rename, a cover or leftover backup metadata is not a local audio file.
    // Read keys only (never load blobs just to render a switch).
    const prefix=account+':';
    const backed=Object.values(backup.tracks).some(r=>r?.fileKey)
      ?new Set(await transaction('readonly',s=>s.getAllKeys(typeof IDBKeyRange==='undefined'?undefined:IDBKeyRange.bound(prefix,prefix+'\uffff')),'backupFiles')):new Set();
    Object.entries(backup.tracks).forEach(([id,r])=>{
      if(r?.fileKey?.startsWith(prefix)&&backed.has(r.fileKey))present.add(id);
      if(present.has(id)&&r?.enabled!==false)ids.add(id);else ids.delete(id);
    });
    for(var id of Object.keys(backup.covers)){
      var cover = await transaction('readonly',function(store){return store.get(backup.covers[id]);},'backupFiles');
      if(cover)coverUrls.set(id,URL.createObjectURL(cover.blob));
    }
  }
  function revision(id) { return generation + ':' + (revisions.get(String(id)) || 0); }
  function invalidateAudio(id) {
    id = String(id);
    revisions.set(id, (revisions.get(id) || 0) + 1);
    pending.delete(id);
    if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
    urls.delete(id);
  }
  async function put(id, file) {
    if (!db || !account) throw new Error('Войдите в аккаунт перед импортом');
    if (!file || !file.size || file.size > 100 * 1024 * 1024) throw new Error('Выберите аудиофайл размером до 100 МБ');
    if (!/\.(mp3|m4a|aac|wav)$/i.test(file.name)) throw new Error('Поддерживаются MP3, M4A, AAC и WAV');
    const uid=account,version=generation,recordKey=key(id);
    await transaction('readwrite', function (store) { return store.put({ blob: file, name: file.name }, recordKey); });
    if(uid!==account||version!==generation)throw Error('Аккаунт изменился');
    const record=own(backup.tracks,String(id));
    if(record){const next={...backup,tracks:{...backup.tracks,[String(id)]:{...record,preferLegacy:true,enabled:true}}};await transaction('readwrite',store=>store.put(next,uid),'backupMeta');
      if(uid!==account||version!==generation)throw Error('Аккаунт изменился');backup=next;}
    invalidateAudio(id); ids.add(String(id)); present.add(String(id));
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
  }
  async function resolve(id) {
    id = String(id);
    if (!ids.has(id)) return null;
    if (urls.has(id)) return urls.get(id);
    if (pending.has(id)) return pending.get(id);
    var version=revision(id),recordKey=key(id),saved=own(backup.tracks,id);
    var loading = (async function () {
      var record;
      if(saved&&!saved.preferLegacy&&saved.enabled!==false)record=await transaction('readonly',function(store){return store.get(saved.fileKey);},'backupFiles');
      else record=await transaction('readonly', function (store) { return store.get(recordKey); });
      if(version!==revision(id))return null;
      if(!record && saved && saved.enabled!==false)record=await transaction('readonly',function(store){return store.get(saved.fileKey);},'backupFiles');
      if(version!==revision(id))return null;
      if (!record) { ids.delete(id); present.delete(id); return null; }
      var url = URL.createObjectURL(record.blob); urls.set(id, url); return url;
    })();
    pending.set(id, loading);
    try { return await loading; } finally { if(pending.get(id)===loading)pending.delete(id); }
  }
  function releaseExcept(current) {
    urls.forEach(function (url, id) { if (id !== String(current)) { URL.revokeObjectURL(url); urls.delete(id); } });
  }
  async function remove(id) {
    if(!db||!account)throw Error('Войдите в аккаунт');
    id=String(id);const uid=account,version=generation,recordKey=key(id);
    await transaction('readwrite',function(store){return store.delete(recordKey);});
    if(uid!==account||version!==generation)throw Error('Аккаунт изменился');
    const record=own(backup.tracks,id);
    if(record){const next={...backup,tracks:{...backup.tracks}};if(record.fileKey)next.tracks[id]={...record,enabled:false};else delete next.tracks[id];
      await transaction('readwrite',store=>store.put(next,uid),'backupMeta');
      if(uid!==account||version!==generation)throw Error('Аккаунт изменился');backup=next;
    }
    ids.delete(id);if(!own(backup.tracks,id)?.fileKey)present.delete(id);
    invalidateAudio(id);
  }
  async function download(id) {
    var saved=own(backup.tracks,String(id)),record;
    if(saved&&!saved.preferLegacy)record=await transaction('readonly',function(store){return store.get(saved.fileKey);},'backupFiles');
    else record=await transaction('readonly', function (store) { return store.get(key(id)); });
    if(!record&&saved)record=await transaction('readonly',function(store){return store.get(saved.fileKey);},'backupFiles');
    if (!record) throw new Error('Локальная замена не найдена');
    // A blob: download callback does not reliably contain the original File name.
    if (window.ymmAndroid?.saveLocalFile) return window.ymmAndroid.saveLocalFile(record.blob, record.name);
    var url = URL.createObjectURL(record.blob), a = document.createElement('a');
    a.href = url; a.download = record.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  function decorate(value,seen) {
    if(!value||typeof value!=='object')return value;
    seen=seen instanceof WeakSet?seen:new WeakSet();if(seen.has(value))return value;seen.add(value);
    if(Array.isArray(value)){value.forEach(function(item){decorate(item,seen);});return value;}
    // Albums/artists can share numeric IDs with tracks; only track shapes qualify.
    if(value.id!=null&&Object.prototype.hasOwnProperty.call(value,'durationMs')){
      var id=String(value.id);
      if(own(backup.uploads,id))value.uploaded=true;
      var catalog=own(backup.catalog,id);
      if(catalog&&value.localMetadataPlaceholder){Object.assign(value,catalog);value.localMetadataPlaceholder=false;}
      if(Object.prototype.hasOwnProperty.call(backup.renames,id)&&typeof backup.renames[id]==='string'){value.title=backup.renames[id];value.renamed=true;}
      if(coverUrls.has(id)){value.cover=value.coverHd=coverUrls.get(id);value.customCover=true;}
      if(present.has(id)){value.replaced=true;value.replacementEnabled=ids.has(id);value.localReplacement=true;}
      else if(value.localReplacement){
        // Queue snapshots outlive files and accounts. Keep only other proven sources.
        delete value.localReplacement;
        value.replaced=!!(value.serverReplacement||value.sharedReplacement);
        value.replacementEnabled=!!((value.serverReplacement&&value.serverReplacementEnabled!==false)||(value.sharedReplacement&&value.sharedReplacementEnabled!==false));
      }
    }
    Object.keys(value).forEach(function(name){if(value[name]&&typeof value[name]==='object')decorate(value[name],seen);});
    return value;
  }
  function trackMetadata(id) {
    var record=own(backup.tracks,id)||{},upload=own(backup.uploads,id),catalog=own(backup.catalog,id)||{},artists=upload&&upload.artists||[];
    return decorate(Object.assign({},catalog,{
      id:id,title:catalog.title||(upload&&upload.title)||record.title||id,
      artist:catalog.artist||(upload&&(upload.artistName||upload.artist))||artists.map(a=>a.name).join(', '),
      artistList:catalog.artistList||artists,artistId:catalog.artistId||artists[0]?.id||null,
      album:catalog.album||upload?.album||'',albumId:catalog.albumId||upload?.albumId||null,
      durationMs:Number(catalog.durationMs)||Number(upload?.durationMs)||0,
      cover:catalog.cover||upload?.cover||'',explicit:!!(catalog.explicit||upload?.explicit),
      uploaded:!!upload,localMetadataPlaceholder:!upload&&!catalog.title
    }));
  }
  function list() {
    return catalogIds(true).map(trackMetadata);
  }
  function appendUploads(data, path) {
    if(!data||data.ok===false||!path||!Object.keys(backup.uploads).length)return data;
    const url=new URL(path,location.href),id=url.searchParams.get('id');
    if(!id)return data;
    const entries=Object.entries(backup.uploads);
    const matchesArtist=upload=>Array.isArray(upload.artists)&&upload.artists.some(artist=>String(artist?.id||'')===id);
    const merge=(items,matches)=>{
      const tracks=items||[],seen=new Set(tracks.map(track=>String(track?.id||'')));
      return tracks.concat(entries.filter(([key,upload])=>!seen.has(key)&&upload&&matches(upload)).map(([key])=>trackMetadata(key)));
    };
    if(url.pathname==='/api/album'&&data.album){
      data.items=merge(data.items,upload=>String(upload.albumId||'')===id);
    }else if(url.pathname==='/api/artist'&&data.info){
      data.info.popularTracks=merge(data.info.popularTracks,matchesArtist);
    }else if(url.pathname==='/api/artist/tracks'&&Number(url.searchParams.get('page'))===0){
      data.items=merge(data.items,matchesArtist);
    }
    return data;
  }
  function catalogIds(includeUploads){return ymmCollectLocalCatalogIds({renames:backup.renames,covers:backup.covers,uploads:backup.uploads},present,includeUploads);}
  async function hydrate(fetchTracks){
    var version=generation,uid=account,wanted=catalogIds(false).filter(function(id){return !own(backup.catalog,id);}),changed=0;
    for(var i=0;i<wanted.length;i+=50){
      var tracks=await fetchTracks(wanted.slice(i,i+50));if(version!==generation||uid!==account)return;
      (tracks||[]).forEach(function(t){if(t&&t.id!=null&&wanted.includes(String(t.id))){Object.defineProperty(backup.catalog,String(t.id),{value:t,enumerable:true,writable:true,configurable:true});changed++;}});
      if(changed)await transaction('readwrite',function(store){return store.put(backup,uid);},'backupMeta');
    }
  }
  async function setEnabled(id,enabled){
    id=String(id);if(!present.has(id))throw new Error('Локальная замена не найдена');var record=own(backup.tracks,id);if(!record&&ids.has(id))record={preferLegacy:true,enabled:true,title:id};if(!record)throw new Error('Локальная замена не найдена');
    var next=Object.assign({},backup,{tracks:Object.assign({},backup.tracks)});next.tracks[id]=Object.assign({},record,{enabled:!!enabled});
    await transaction('readwrite',function(store){return store.put(next,account);},'backupMeta');backup=next;
    if(enabled)ids.add(id);else{
      // Keep an already materialized blob URL warm while the user flips the
      // replacement switch. The next enable is instant and does not need a
      // second IndexedDB read (or an API request); it is revoked on account
      // change/remove as before.
      ids.delete(id);
    }
  }
  async function putUpload(id,file,meta){
    if(!db||!account)throw new Error('Войдите в аккаунт');
    id=String(id);await transaction('readwrite',function(store){return store.put({blob:file,name:file.name||('track-'+id+'.mp3')},key(id));});
    var next=Object.assign({},backup,{tracks:Object.assign({},backup.tracks),uploads:Object.assign({},backup.uploads),catalog:Object.assign({},backup.catalog)});
    next.tracks[id]={title:String(meta&&meta.title||file.name||id),enabled:true,preferLegacy:true};next.uploads[id]=Object.assign({},meta||{}, {id:id,title:String(meta&&meta.title||file.name||id)});
    backup=next;ids.add(id);present.add(id);await transaction('readwrite',function(store){return store.put(backup,account);},'backupMeta');
  }
  async function deleteTrack(id){
    if(!db||!account)throw new Error('Войдите в аккаунт');
    const uid=account,version=generation,recordKey=key(id);
    id=String(id);const next={...backup,tracks:{...backup.tracks},uploads:{...backup.uploads},catalog:{...backup.catalog},renames:{...backup.renames},covers:{...backup.covers}};
    const files=[backup.tracks[id]&&backup.tracks[id].fileKey,backup.covers[id]].filter(f=>typeof f==='string'&&f.startsWith(uid+':'));
    for(const kind of ['tracks','uploads','catalog','renames','covers'])delete next[kind][id];
    await transaction('readwrite',s=>s.put(next,uid),'backupMeta');if(uid!==account||version!==generation)throw Error('Аккаунт изменился');backup=next;
    await transaction('readwrite',s=>s.delete(recordKey));
    for(const file of files)await transaction('readwrite',s=>s.delete(file),'backupFiles');
    if(uid!==account||version!==generation)throw Error('Аккаунт изменился');
    ids.delete(id);present.delete(id);if(urls.has(id))URL.revokeObjectURL(urls.get(id));urls.delete(id);if(coverUrls.has(id))URL.revokeObjectURL(coverUrls.get(id));coverUrls.delete(id);
  }
  async function setRename(id,title){
    if(!db||!account)throw new Error('Войдите в аккаунт');
    const uid=account,version=generation;
    id=String(id);var next=Object.assign({},backup,{renames:Object.assign({},backup.renames)});
    if(String(title||'').trim())next.renames[id]=String(title).trim();else delete next.renames[id];
    await transaction('readwrite',function(store){return store.put(next,uid);},'backupMeta');
    if(uid!==account||version!==generation)throw Error('Аккаунт изменился');backup=next;
  }
  async function removeRename(id){return setRename(id,'');}
  async function setCover(id,file){
    if(!db||!account)throw new Error('Войдите в аккаунт');
    if(!file||!file.size||file.size>20*1024*1024)throw new Error('Обложка слишком большая');
    const uid=account,version=generation;
    id=String(id);var old=backup.covers[id],fileKey=key('cover:'+id+':'+Date.now());
    await transaction('readwrite',function(store){return store.put({blob:file,name:file.name||'cover'},fileKey);},'backupFiles');
    try{
      if(uid!==account||version!==generation)throw Error('Аккаунт изменился');
      var next=Object.assign({},backup,{covers:Object.assign({},backup.covers)});next.covers[id]=fileKey;
      await transaction('readwrite',function(store){return store.put(next,uid);},'backupMeta');
    }catch(error){try{await transaction('readwrite',store=>store.delete(fileKey),'backupFiles');}catch(_){}throw error;}
    if(uid!==account||version!==generation)throw Error('Аккаунт изменился');
    backup=next;if(coverUrls.has(id))URL.revokeObjectURL(coverUrls.get(id));coverUrls.set(id,URL.createObjectURL(file));
    if(typeof old==='string'&&old!==fileKey&&old.startsWith(uid+':'))try{await transaction('readwrite',function(store){return store.delete(old);},'backupFiles');}catch(_){}
  }
  async function removeCover(id){
    if(!db||!account)throw new Error('Войдите в аккаунт');
    const uid=account,version=generation;
    id=String(id);var old=backup.covers[id],next=Object.assign({},backup,{covers:Object.assign({},backup.covers)});delete next.covers[id];
    await transaction('readwrite',function(store){return store.put(next,uid);},'backupMeta');
    if(uid!==account||version!==generation)throw Error('Аккаунт изменился');backup=next;
    if(coverUrls.has(id))URL.revokeObjectURL(coverUrls.get(id));coverUrls.delete(id);
    if(typeof old==='string'&&old.startsWith(uid+':'))try{await transaction('readwrite',function(store){return store.delete(old);},'backupFiles');}catch(_){}
  }
  async function importBackup(file,onProgress) {
    if(!db||!account)throw new Error('Войдите в аккаунт перед импортом');
    if(importBackup.busy)throw new Error('Дождитесь окончания текущего импорта');
    importBackup.busy=true;
    var staged=[],next,oldAccount=account,token=key('backup-'+Date.now()+'-'+Math.random().toString(36).slice(2)),count={tracks:0,covers:0,renames:0,uploads:0};
    try{
      if(!window.ymmDeviceBackup)throw new Error('Перезапустите приложение для обновления импорта');
      var archive=await window.ymmDeviceBackup.open(file),man=archive.manifest,plan=[];
      ['renames','uploads'].forEach(function(kind){if(man[kind]!=null&&(typeof man[kind]!=='object'||Array.isArray(man[kind])))throw new Error('Неверные '+kind+' в бэкапе');});
      next={tracks:Object.assign(Object.create(null),backup.tracks),covers:Object.assign(Object.create(null),backup.covers),renames:Object.assign(Object.create(null),backup.renames),uploads:Object.assign(Object.create(null),backup.uploads),catalog:Object.assign(Object.create(null),backup.catalog)};
      (man.tracks||[]).forEach(function(track){if(!track||track.trackId==null)throw new Error('Трек без ID в бэкапе');plan.push({kind:'tracks',id:String(track.trackId),meta:track,entry:archive.entry(track.archivePath),limit:128*1024*1024});});
      (man.covers||[]).forEach(function(cover){if(!cover||cover.trackId==null)throw new Error('Обложка без ID в бэкапе');plan.push({kind:'covers',id:String(cover.trackId),meta:cover,entry:archive.entry(cover.archivePath),limit:20*1024*1024});});
      var total=0,done=0,unique=new Set();
      plan.forEach(function(item){if(!item.id||['__proto__','prototype','constructor'].includes(item.id))throw new Error('Недопустимый ID в бэкапе');var identity=item.kind+':'+item.id;if(unique.has(identity))throw new Error('Повторяющийся ID '+item.id+' в бэкапе');unique.add(identity);if(!item.entry)throw new Error('В бэкапе отсутствует '+item.meta.archivePath);if(item.entry.size>item.limit)throw new Error('Слишком большой файл '+item.meta.archivePath);total+=item.entry.size;});
      if(navigator.storage&&navigator.storage.estimate){var space=await navigator.storage.estimate();if(space.quota&&space.quota-(space.usage||0)<total+16*1024*1024)throw new Error('Недостаточно места в хранилище приложения для распакованного бэкапа');}
      if(onProgress)onProgress(0);
      for(var index=0;index<plan.length;index++){
        if(account!==oldAccount)throw new Error('Аккаунт изменился во время импорта');
        var item=plan[index],blob=await archive.read(item.entry,item.limit,function(bytes){done+=bytes;if(onProgress)onProgress(Math.min(99,Math.floor(done/Math.max(1,total)*100)));});
        var name=item.entry.name.split('/').pop(),ext=name.split('.').pop().toLowerCase(),mime=item.kind==='covers'?({png:'image/png',webp:'image/webp',gif:'image/gif',jpg:'image/jpeg',jpeg:'image/jpeg'}[ext]):({mp3:'audio/mpeg',m4a:'audio/mp4',aac:'audio/aac',wav:'audio/wav',ogg:'audio/ogg',flac:'audio/flac',opus:'audio/ogg'}[ext]);
        if(!mime)throw new Error('Неподдерживаемый файл '+name);
        var fileKey=token+':'+item.kind+':'+item.id;
        await transaction('readwrite',function(store){return store.put({blob:blob.slice(0,blob.size,mime),name:name,crc:item.entry.crc},fileKey);},'backupFiles');staged.push(fileKey);
        if(item.kind==='tracks')next.tracks[item.id]={fileKey:fileKey,title:String(item.meta.originalName||item.id),enabled:item.meta.enabled!==false};else next.covers[item.id]=fileKey;
        count[item.kind]++;
      }
      Object.entries(man.renames||{}).forEach(function(pair){if(typeof pair[1]==='string'){Object.defineProperty(next.renames,pair[0],{value:pair[1],enumerable:true,writable:true,configurable:true});count.renames++;}});
      Object.entries(man.uploads||{}).forEach(function(pair){if(pair[1]&&typeof pair[1]==='object'){Object.defineProperty(next.uploads,pair[0],{value:pair[1],enumerable:true,writable:true,configurable:true});count.uploads++;}});
      if(account!==oldAccount)throw new Error('Аккаунт изменился во время импорта');
      await transaction('readwrite',function(store){return store.put(next,oldAccount);},'backupMeta');
      // Commit the metadata pointer only after every file succeeds. Existing
      // replacements remain available if decoding, CRC or storage fails.
      staged=[];await init(oldAccount);
      if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(function(){});
      if(onProgress)onProgress(100);
      return {ok:true,counts:count,local:true};
    }catch(error){
      for(var i=0;i<staged.length;i++)try{await transaction('readwrite',function(store){return store.delete(staged[i]);},'backupFiles');}catch(_){}
      if(error.name==='QuotaExceededError')throw new Error('Недостаточно места в хранилище приложения. Исходный бэкап не изменён');
      throw error;
    }finally{importBackup.busy=false;}
  }
  async function exportBackup(){
    if(!db||!account)throw new Error('Войдите в аккаунт');
    var entries=[],man={type:'ymm-backup',version:1,app:'YMMDevice',createdAt:new Date().toISOString(),tracks:[],covers:[],renames:backup.renames,uploads:backup.uploads},all=new Set(Object.keys(backup.tracks));
    ids.forEach(function(id){all.add(id);});
    for(var id of all){
      var saved=own(backup.tracks,id),record;
      if(saved&&!saved.preferLegacy)record=await transaction('readonly',function(store){return store.get(saved.fileKey);},'backupFiles');
      else record=await transaction('readonly',function(store){return store.get(key(id));});
      if(!record&&saved)record=await transaction('readonly',function(store){return store.get(saved.fileKey);},'backupFiles');
      if(!record)throw new Error('Не найден файл локальной замены '+id);
      var arc='audio/'+encodeURIComponent(id)+'.'+record.name.split('.').pop();
      entries.push({name:arc,blob:record.blob,crc:record.crc});man.tracks.push({trackId:id,archivePath:arc,originalName:backup.tracks[id]?backup.tracks[id].title:record.name,enabled:ids.has(id)});
    }
    for(var id of Object.keys(backup.covers)){
      var record=await transaction('readonly',function(store){return store.get(backup.covers[id]);},'backupFiles');
      if(!record)throw new Error('Не найдена локальная обложка '+id);
      var arc='covers/'+encodeURIComponent(id)+'.'+record.name.split('.').pop();entries.push({name:arc,blob:record.blob,crc:record.crc});man.covers.push({trackId:id,archivePath:arc});
    }
    entries.unshift({name:'manifest.json',blob:new Blob([JSON.stringify(man,null,2)])});
    var blob=await window.ymmDeviceBackup.write(entries),url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download='ymm-device-backup-'+new Date().toISOString().slice(0,10)+'.zip';document.body.appendChild(link);link.click();link.remove();setTimeout(function(){URL.revokeObjectURL(url);},60000);
    return blob;
  }
  if (typeof window !== 'undefined') window.ymmLocalAudio = { init: init, put: put, resolve: resolve, remove: remove, download: download, importBackup:importBackup, exportBackup:exportBackup, decorate:decorate, appendUploads:appendUploads, list:list,hydrate:hydrate,setEnabled:setEnabled,putUpload:putUpload,deleteTrack:deleteTrack,setRename:setRename,removeRename:removeRename,setCover:setCover,removeCover:removeCover,contains:function(id){return present.has(String(id));}, hasUpload:function(id){return !!own(backup.uploads,String(id));}, revision:revision,
    counts:function(){return {replacements:present.size,covers:Object.keys(backup.covers).length,renames:Object.keys(backup.renames).length};},
    has: function (id) { return ids.has(String(id)); }, cached: function (id) { return urls.get(String(id)); }, releaseExcept: releaseExcept };
})();
