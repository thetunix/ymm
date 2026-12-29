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
  function transaction(mode, action, name, database=db) {
    return new Promise(function (resolve, reject) {
      var error, tx = database.transaction(name || 'tracks', mode), result;
      tx.oncomplete = function () { resolve(result); };
      tx.onerror = tx.onabort = function (event) { reject(error || event?.target?.error || tx.error || new Error('Хранилище недоступно')); };
      try {
        var request = action(tx.objectStore(name || 'tracks'));
        if (request) {
          request.onsuccess = function () { result = request.result; };
          request.onerror = function () { error = request.error; };
        }
      } catch (e) { try{tx.abort();}catch(_){} reject(e); }
    });
  }
  function context(){return {uid:account,version:generation,database:db};}
  function ownedBackupKey(c,key){return typeof key==='string'&&key.startsWith(c.uid+':');}
  function ensureCurrent(c){if(c.uid!==account||c.version!==generation||c.database!==db)throw Error('Аккаунт изменился');}
  function recordBlob(record){
    if(!record)return null;
    if(record.blob instanceof Blob&&record.blob.size)return record.blob;
    const bytes=record.bytes;
    if(bytes&&(Object.prototype.toString.call(bytes)==='[object ArrayBuffer]'||ArrayBuffer.isView(bytes))&&bytes.byteLength)return new Blob([bytes],{type:typeof record.type==='string'?record.type:''});
    return null;
  }
  function needsByteStorage(){const ua=String(navigator.userAgent||'');return /AppleWebKit/i.test(ua)&&!/(?:Chrome|Chromium|Edg|OPR)\//i.test(ua);}
  async function writeFileRecord(file,name,fileKey,storeName,c,limit,extra={}){
    ensureCurrent(c);
    if(!file||!file.size||file.size>limit)throw Error('Файл недопустимого размера');
    // Safari/WKWebView can reject Blob/File while accepting ordinary IDB
    // structured clone. Use a single bounded ArrayBuffer for new writes there;
    // keep the existing Blob path on Chromium and read both formats forever.
    if(!needsByteStorage()){
      try{await transaction('readwrite',store=>store.put({...extra,blob:file,name},fileKey),storeName,c.database);ensureCurrent(c);return;}
      catch(error){ensureCurrent(c);if(!['DataCloneError','UnknownError','AbortError'].includes(error?.name))throw error;}
    }
    const bytes=await file.arrayBuffer();ensureCurrent(c);
    if(bytes.byteLength!==file.size||bytes.byteLength>limit)throw Error('Не удалось прочитать файл');
    await transaction('readwrite',store=>store.put({...extra,bytes,type:file.type||'',name},fileKey),storeName,c.database);
    ensureCurrent(c);
  }
  async function init(uid) {
    account = String(uid || ''); generation++; pending.clear(); ids.clear(); present.clear(); revisions.clear();
    urls.forEach(function (url) { URL.revokeObjectURL(url); }); urls.clear();
    coverUrls.forEach(function (url) { URL.revokeObjectURL(url); }); coverUrls.clear();
    backup = {tracks:{},covers:{},renames:{},uploads:{},catalog:{}};
    if(db)db.close();db=null;
    if (!account || !window.indexedDB) return;
    const expectedAccount=account,expectedGeneration=generation;
    const opened = await new Promise(function (resolve, reject) {
      var request = indexedDB.open('ymm-device-audio', 2);
      request.onupgradeneeded = function () { ['tracks','backupFiles','backupMeta'].forEach(function(name){if(!request.result.objectStoreNames.contains(name))request.result.createObjectStore(name);}); };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error); };
      request.onblocked = function () { reject(new Error('Закройте другие окна приложения')); };
    });
    if(account!==expectedAccount||generation!==expectedGeneration){opened.close();return;}
    db=opened;const c=context(),prefix=c.uid+':';
    const keys = await transaction('readonly',store=>store.getAllKeys(),'tracks',c.database);ensureCurrent(c);
    keys.forEach(function (value) { if (String(value).startsWith(prefix)) ids.add(String(value).slice(prefix.length)); });
    const stored=await transaction('readonly',store=>store.get(c.uid),'backupMeta',c.database);ensureCurrent(c);
    backup=stored||backup;if(!backup.catalog)backup.catalog={};
    ids.forEach(id=>present.add(id));
    const backed=Object.values(backup.tracks).some(r=>r?.fileKey)
      ?new Set(await transaction('readonly',s=>s.getAllKeys(typeof IDBKeyRange==='undefined'?undefined:IDBKeyRange.bound(prefix,prefix+'\uffff')),'backupFiles',c.database)):new Set();ensureCurrent(c);
    Object.entries(backup.tracks).forEach(([id,r])=>{
      if(r?.fileKey?.startsWith(prefix)&&backed.has(r.fileKey))present.add(id);
      if(present.has(id)&&r?.enabled!==false)ids.add(id);else ids.delete(id);
    });
    for(const id of Object.keys(backup.covers)){
      const fileKey=backup.covers[id];if(typeof fileKey!=='string'||!fileKey.startsWith(prefix))continue;
      const cover=await transaction('readonly',store=>store.get(fileKey),'backupFiles',c.database);ensureCurrent(c);
      const blob=recordBlob(cover);if(blob)coverUrls.set(id,URL.createObjectURL(blob));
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
    const c=context(),uid=c.uid,version=c.version,recordKey=key(id);
    await writeFileRecord(file,file.name,recordKey,'tracks',c,100*1024*1024);
    ensureCurrent(c);
    const record=own(backup.tracks,String(id));
    if(record){const next={...backup,tracks:{...backup.tracks,[String(id)]:{...record,preferLegacy:true,enabled:true}}};await transaction('readwrite',store=>store.put(next,uid),'backupMeta',c.database);
      if(uid!==account||version!==generation)throw Error('Аккаунт изменился');backup=next;}
    invalidateAudio(id); ids.add(String(id)); present.add(String(id));
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
  }
  async function resolve(id) {
    id = String(id);
    if (!ids.has(id)) return null;
    if (urls.has(id)) return urls.get(id);
    if (pending.has(id)) return pending.get(id);
    var version=revision(id),recordKey=key(id),saved=own(backup.tracks,id),c=context();
    var loading = (async function () {
      var record;
      if(saved&&!saved.preferLegacy&&saved.enabled!==false&&ownedBackupKey(c,saved.fileKey))record=await transaction('readonly',function(store){return store.get(saved.fileKey);},'backupFiles',c.database);
      else record=await transaction('readonly', function (store) { return store.get(recordKey); },'tracks',c.database);
      if(version!==revision(id))return null;
      if(!record && saved && saved.enabled!==false&&ownedBackupKey(c,saved.fileKey))record=await transaction('readonly',function(store){return store.get(saved.fileKey);},'backupFiles',c.database);
      if(version!==revision(id))return null;
      const blob=recordBlob(record);if (!blob) { ids.delete(id); present.delete(id); return null; }
      var url = URL.createObjectURL(blob); urls.set(id, url); return url;
    })();
    pending.set(id, loading);
    try { return await loading; } finally { if(pending.get(id)===loading)pending.delete(id); }
  }
  function releaseExcept(current) {
    urls.forEach(function (url, id) { if (id !== String(current)) { URL.revokeObjectURL(url); urls.delete(id); } });
  }
  async function remove(id) {
    if(!db||!account)throw Error('Войдите в аккаунт');
    id=String(id);const c=context(),uid=c.uid,version=c.version,recordKey=key(id);
    await transaction('readwrite',function(store){return store.delete(recordKey);},'tracks',c.database);
    if(uid!==account||version!==generation)throw Error('Аккаунт изменился');
    const record=own(backup.tracks,id);
    if(record){const next={...backup,tracks:{...backup.tracks}};if(record.fileKey)next.tracks[id]={...record,enabled:false};else delete next.tracks[id];
      await transaction('readwrite',store=>store.put(next,uid),'backupMeta',c.database);
      if(uid!==account||version!==generation)throw Error('Аккаунт изменился');backup=next;
    }
    ids.delete(id);if(!own(backup.tracks,id)?.fileKey)present.delete(id);
    invalidateAudio(id);
  }
  async function exportFile(id) {
    if(!db||!account||!present.has(String(id)))throw new Error('Локальный файл не найден');
    var saved=own(backup.tracks,String(id)),record,c=context(),recordKey=key(id);
    if(saved&&!saved.preferLegacy&&ownedBackupKey(c,saved.fileKey))record=await transaction('readonly',function(store){return store.get(saved.fileKey);},'backupFiles',c.database);
    else record=await transaction('readonly', function (store) { return store.get(recordKey); },'tracks',c.database);
    if(!record&&saved&&ownedBackupKey(c,saved.fileKey))record=await transaction('readonly',function(store){return store.get(saved.fileKey);},'backupFiles',c.database);
    ensureCurrent(c);const blob=recordBlob(record);if (!blob) throw new Error('Локальная замена не найдена');
    return {blob,name:record.name||''};
  }
  async function download(id) {
    const {blob,name}=await exportFile(id),record={name};
    // A blob: download callback does not reliably contain the original File name.
    if (window.ymmAndroid?.saveLocalFile) return window.ymmAndroid.saveLocalFile(blob, record.name);
    var url = URL.createObjectURL(blob), a = document.createElement('a');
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
    const c=context();id=String(id);if(!present.has(id))throw new Error('Локальная замена не найдена');var record=own(backup.tracks,id);if(!record&&ids.has(id))record={preferLegacy:true,enabled:true,title:id};if(!record)throw new Error('Локальная замена не найдена');
    var next=Object.assign({},backup,{tracks:Object.assign({},backup.tracks)});next.tracks[id]=Object.assign({},record,{enabled:!!enabled});
    await transaction('readwrite',function(store){return store.put(next,c.uid);},'backupMeta',c.database);ensureCurrent(c);backup=next;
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
    const c=context();id=String(id);const name=file?.name||('track-'+id+'.mp3');
    await writeFileRecord(file,name,key(id),'tracks',c,100*1024*1024);ensureCurrent(c);
    const next={...backup,tracks:{...backup.tracks},uploads:{...backup.uploads},catalog:{...backup.catalog}};
    next.tracks[id]={title:String(meta&&meta.title||name||id),enabled:true,preferLegacy:true};next.uploads[id]={...meta,id,title:String(meta&&meta.title||name||id)};
    await transaction('readwrite',store=>store.put(next,c.uid),'backupMeta',c.database);ensureCurrent(c);
    backup=next;invalidateAudio(id);ids.add(id);present.add(id);
  }
  async function deleteTrack(id){
    if(!db||!account)throw new Error('Войдите в аккаунт');
    const c=context(),uid=c.uid,version=c.version,recordKey=key(id);
    id=String(id);const next={...backup,tracks:{...backup.tracks},uploads:{...backup.uploads},catalog:{...backup.catalog},renames:{...backup.renames},covers:{...backup.covers}};
    const files=[backup.tracks[id]&&backup.tracks[id].fileKey,backup.covers[id]].filter(f=>typeof f==='string'&&f.startsWith(uid+':'));
    for(const kind of ['tracks','uploads','catalog','renames','covers'])delete next[kind][id];
    await transaction('readwrite',s=>s.put(next,uid),'backupMeta',c.database);if(uid!==account||version!==generation)throw Error('Аккаунт изменился');backup=next;
    await transaction('readwrite',s=>s.delete(recordKey),'tracks',c.database);
    for(const file of files)await transaction('readwrite',s=>s.delete(file),'backupFiles',c.database);
    if(uid!==account||version!==generation)throw Error('Аккаунт изменился');
    ids.delete(id);present.delete(id);if(urls.has(id))URL.revokeObjectURL(urls.get(id));urls.delete(id);if(coverUrls.has(id))URL.revokeObjectURL(coverUrls.get(id));coverUrls.delete(id);
  }
  async function setRename(id,title){
    if(!db||!account)throw new Error('Войдите в аккаунт');
    const c=context(),uid=c.uid,version=c.version;
    id=String(id);var next=Object.assign({},backup,{renames:Object.assign({},backup.renames)});
    if(String(title||'').trim())next.renames[id]=String(title).trim();else delete next.renames[id];
    await transaction('readwrite',function(store){return store.put(next,uid);},'backupMeta',c.database);
    if(uid!==account||version!==generation)throw Error('Аккаунт изменился');backup=next;
  }
  async function removeRename(id){return setRename(id,'');}
  async function setCover(id,file){
    if(!db||!account)throw new Error('Войдите в аккаунт');
    if(!file||!file.size||file.size>20*1024*1024)throw new Error('Обложка слишком большая');
    const c=context(),uid=c.uid,version=c.version;
    id=String(id);var old=backup.covers[id],fileKey=key('cover:'+id+':'+Date.now()+'-'+Math.random().toString(36).slice(2));
    await writeFileRecord(file,file.name||'cover',fileKey,'backupFiles',c,20*1024*1024);
    try{
      if(uid!==account||version!==generation)throw Error('Аккаунт изменился');
      var next=Object.assign({},backup,{covers:Object.assign({},backup.covers)});next.covers[id]=fileKey;
      await transaction('readwrite',function(store){return store.put(next,uid);},'backupMeta',c.database);
    }catch(error){try{await transaction('readwrite',store=>store.delete(fileKey),'backupFiles',c.database);}catch(_){}throw error;}
    if(uid!==account||version!==generation)throw Error('Аккаунт изменился');
    backup=next;if(coverUrls.has(id))URL.revokeObjectURL(coverUrls.get(id));coverUrls.set(id,URL.createObjectURL(file));
    if(typeof old==='string'&&old!==fileKey&&old.startsWith(uid+':'))try{await transaction('readwrite',function(store){return store.delete(old);},'backupFiles',c.database);}catch(_){}
  }
  async function removeCover(id){
    if(!db||!account)throw new Error('Войдите в аккаунт');
    const c=context(),uid=c.uid,version=c.version;
    id=String(id);var old=backup.covers[id],next=Object.assign({},backup,{covers:Object.assign({},backup.covers)});delete next.covers[id];
    await transaction('readwrite',function(store){return store.put(next,uid);},'backupMeta',c.database);
    if(uid!==account||version!==generation)throw Error('Аккаунт изменился');backup=next;
    if(coverUrls.has(id))URL.revokeObjectURL(coverUrls.get(id));coverUrls.delete(id);
    if(typeof old==='string'&&old.startsWith(uid+':'))try{await transaction('readwrite',function(store){return store.delete(old);},'backupFiles',c.database);}catch(_){}
  }
  // Import stages new files under fresh keys. Merge only the archive's edits
  // with the latest metadata; retire the replaced blobs in the same commit.
  function commitImport(c, changes) {
    return new Promise(function(resolve,reject){
      const tx=c.database.transaction(['backupMeta','backupFiles'],'readwrite');
      const meta=tx.objectStore('backupMeta'), files=tx.objectStore('backupFiles'), read=meta.get(c.uid);
      let failure;
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(failure||tx.error||new Error('Не удалось сохранить бэкап'));
      read.onsuccess=()=>{
        try {
          ensureCurrent(c);
          const previous=read.result||{}, merged={...previous}, retired=new Set();
          for(const kind of ['tracks','covers','renames','uploads','catalog']){
            const current=previous[kind]||{};
            merged[kind]=Object.assign(Object.create(null),current,changes[kind]);
            if(kind==='tracks'||kind==='covers')
              for(const id of Object.keys(changes[kind])){
                const old=kind==='tracks'?own(current,id)?.fileKey:own(current,id);
                if(ownedBackupKey(c,old))retired.add(old);
              }
          }
          // Old manifests may have more than one pointer to the same blob.
          for(const record of Object.values(merged.tracks))retired.delete(record?.fileKey);
          for(const key of Object.values(merged.covers))retired.delete(key);
          meta.put(merged,c.uid);
          for(const key of retired)files.delete(key);
        } catch(e){failure=e;tx.abort();}
      };
    });
  }
  async function importBackup(file,onProgress) {
    if(!db||!account)throw new Error('Войдите в аккаунт перед импортом');
    if(importBackup.busy)throw new Error('Дождитесь окончания текущего импорта');
    importBackup.busy=true;
    var c=context(),staged=[],next,oldAccount=c.uid,token=key('backup-'+Date.now()+'-'+Math.random().toString(36).slice(2)),count={tracks:0,covers:0,renames:0,uploads:0};
    try{
      if(!window.ymmDeviceBackup)throw new Error('Перезапустите приложение для обновления импорта');
      var archive=await window.ymmDeviceBackup.open(file),man=archive.manifest,plan=[];ensureCurrent(c);
      ['renames','uploads'].forEach(function(kind){if(man[kind]!=null&&(typeof man[kind]!=='object'||Array.isArray(man[kind])))throw new Error('Неверные '+kind+' в бэкапе');});
      next={tracks:Object.create(null),covers:Object.create(null),renames:Object.create(null),uploads:Object.create(null),catalog:Object.create(null)};
      (man.tracks||[]).forEach(function(track){if(!track||track.trackId==null)throw new Error('Трек без ID в бэкапе');plan.push({kind:'tracks',id:String(track.trackId),meta:track,entry:archive.entry(track.archivePath),limit:128*1024*1024});});
      (man.covers||[]).forEach(function(cover){if(!cover||cover.trackId==null)throw new Error('Обложка без ID в бэкапе');plan.push({kind:'covers',id:String(cover.trackId),meta:cover,entry:archive.entry(cover.archivePath),limit:20*1024*1024});});
      var total=0,done=0,unique=new Set();
      plan.forEach(function(item){if(!item.id||['__proto__','prototype','constructor'].includes(item.id))throw new Error('Недопустимый ID в бэкапе');var identity=item.kind+':'+item.id;if(unique.has(identity))throw new Error('Повторяющийся ID '+item.id+' в бэкапе');unique.add(identity);if(!item.entry)throw new Error('В бэкапе отсутствует '+item.meta.archivePath);if(item.entry.size>item.limit)throw new Error('Слишком большой файл '+item.meta.archivePath);total+=item.entry.size;});
      if(navigator.storage&&navigator.storage.estimate){var space=await navigator.storage.estimate();if(space.quota&&space.quota-(space.usage||0)<total+16*1024*1024)throw new Error('Недостаточно места в хранилище приложения для распакованного бэкапа');}
      if(onProgress)onProgress(0);
      for(var index=0;index<plan.length;index++){
        ensureCurrent(c);
        var item=plan[index],blob=await archive.read(item.entry,item.limit,function(bytes){done+=bytes;if(onProgress)onProgress(Math.min(99,Math.floor(done/Math.max(1,total)*100)));});
        var name=item.entry.name.split('/').pop(),ext=name.split('.').pop().toLowerCase(),mime=item.kind==='covers'?({png:'image/png',webp:'image/webp',gif:'image/gif',jpg:'image/jpeg',jpeg:'image/jpeg'}[ext]):({mp3:'audio/mpeg',m4a:'audio/mp4',aac:'audio/aac',wav:'audio/wav',ogg:'audio/ogg',flac:'audio/flac',opus:'audio/ogg'}[ext]);
        if(!mime)throw new Error('Неподдерживаемый файл '+name);
        var fileKey=token+':'+item.kind+':'+item.id;staged.push(fileKey);
        await writeFileRecord(blob.slice(0,blob.size,mime),name,fileKey,'backupFiles',c,item.limit,{crc:item.entry.crc});
        if(item.kind==='tracks')next.tracks[item.id]={fileKey:fileKey,title:String(item.meta.originalName||item.id),enabled:item.meta.enabled!==false};else next.covers[item.id]=fileKey;
        count[item.kind]++;
      }
      Object.entries(man.renames||{}).forEach(function(pair){if(typeof pair[1]==='string'){Object.defineProperty(next.renames,pair[0],{value:pair[1],enumerable:true,writable:true,configurable:true});count.renames++;}});
      Object.entries(man.uploads||{}).forEach(function(pair){if(pair[1]&&typeof pair[1]==='object'){Object.defineProperty(next.uploads,pair[0],{value:pair[1],enumerable:true,writable:true,configurable:true});count.uploads++;}});
      ensureCurrent(c);
      await commitImport(c,next);
      staged=[];ensureCurrent(c);
      // Commit the metadata pointer only after every file succeeds. Existing
      // replacements remain available if decoding, CRC or storage fails.
      await init(oldAccount);if(account!==oldAccount||generation!==c.version+1)throw Error('Аккаунт изменился');
      if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(function(){});
      if(onProgress)onProgress(100);
      return {ok:true,counts:count,local:true};
    }catch(error){
      for(var i=0;i<staged.length;i++)try{await transaction('readwrite',function(store){return store.delete(staged[i]);},'backupFiles',c.database);}catch(_){}
      if(error.name==='QuotaExceededError')throw new Error('Недостаточно места в хранилище приложения. Исходный бэкап не изменён');
      throw error;
    }finally{importBackup.busy=false;}
  }
  async function exportBackup(options){
    if(!db||!account)throw new Error('Войдите в аккаунт');
    var c=context(),entries=[],man={type:'ymm-backup',version:1,app:'YMMDevice',createdAt:new Date().toISOString(),tracks:[],covers:[],renames:backup.renames,uploads:backup.uploads},all=new Set(Object.keys(backup.tracks));
    ids.forEach(function(id){all.add(id);});
    for(var id of all){
      var saved=own(backup.tracks,id),record;
      if(saved&&!saved.preferLegacy&&ownedBackupKey(c,saved.fileKey))record=await transaction('readonly',function(store){return store.get(saved.fileKey);},'backupFiles',c.database);
      else record=await transaction('readonly',function(store){return store.get(c.uid+':'+id);},'tracks',c.database);
      if(!record&&saved&&ownedBackupKey(c,saved.fileKey))record=await transaction('readonly',function(store){return store.get(saved.fileKey);},'backupFiles',c.database);
      ensureCurrent(c);const blob=recordBlob(record);if(!blob)throw new Error('Не найден файл локальной замены '+id);
      var arc='audio/'+encodeURIComponent(id)+'.'+record.name.split('.').pop();
      entries.push({name:arc,blob,crc:record.crc});man.tracks.push({trackId:id,archivePath:arc,originalName:backup.tracks[id]?backup.tracks[id].title:record.name,enabled:ids.has(id)});
    }
    for(var id of Object.keys(backup.covers)){
      const coverKey=backup.covers[id];if(!ownedBackupKey(c,coverKey))throw Error('Не найдена локальная обложка '+id);
      var record=await transaction('readonly',function(store){return store.get(coverKey);},'backupFiles',c.database);
      ensureCurrent(c);const blob=recordBlob(record);if(!blob)throw new Error('Не найдена локальная обложка '+id);
      var arc='covers/'+encodeURIComponent(id)+'.'+record.name.split('.').pop();entries.push({name:arc,blob,crc:record.crc});man.covers.push({trackId:id,archivePath:arc});
    }
    entries.unshift({name:'manifest.json',blob:new Blob([JSON.stringify(man,null,2)])});
    var blob=await window.ymmDeviceBackup.write(entries);ensureCurrent(c);if(options?.blobOnly)return blob;var url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download='ymm-device-backup-'+new Date().toISOString().slice(0,10)+'.zip';document.body.appendChild(link);link.click();link.remove();setTimeout(function(){URL.revokeObjectURL(url);},60000);
    return blob;
  }
  if (typeof window !== 'undefined') window.ymmLocalAudio = { init: init, put: put, resolve: resolve, remove: remove, download: download, exportFile:exportFile, importBackup:importBackup, exportBackup:exportBackup, decorate:decorate, appendUploads:appendUploads, list:list,hydrate:hydrate,setEnabled:setEnabled,putUpload:putUpload,deleteTrack:deleteTrack,setRename:setRename,removeRename:removeRename,setCover:setCover,removeCover:removeCover,contains:function(id){return present.has(String(id));}, hasUpload:function(id){return !!own(backup.uploads,String(id));}, revision:revision,
    counts:function(){return {replacements:present.size,covers:Object.keys(backup.covers).length,renames:Object.keys(backup.renames).length};},
    has: function (id) { return ids.has(String(id)); }, cached: function (id) { return urls.get(String(id)); }, releaseExcept: releaseExcept };
})();
