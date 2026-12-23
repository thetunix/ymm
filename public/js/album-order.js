/* Personal album edits. This module has no network access and never changes the source catalog. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ymmAlbumOrder=api;})(typeof window==='undefined'?globalThis:window,function(){
  'use strict';
  const limit=8000,trackId=x=>/^(?:u?\d{1,20}|local-[a-zA-Z0-9_-]{1,96})$/.test(String(x));
  const short=(x,n=240)=>typeof x==='string'?x.slice(0,n):'';
  function key(uid,album){
    if(!/^\d{1,24}$/.test(String(uid))||!/^a?\d{1,20}$/.test(String(album)))return '';
    return 'ymm.album-order.v1.'+uid+'.'+album;
  }
  function clean(t){
    if(!t||!trackId(t.id))return null;
    const id=String(t.id),artists=(Array.isArray(t.artistList)?t.artistList:[]).slice(0,20).map(a=>({
      id:/^\d{1,20}$/.test(String(a?.id))?String(a.id):'',name:short(a?.name,100)}));
    const safeAlbum=x=>/^a?\d{1,20}$/.test(String(x))?String(x):'';
    const art=short(t.cover,600),cover=/^(?:\/img\/[\w.-]+|https:\/\/avatars\.yandex\.net\/[\w./%-]+|https:\/\/raw\.githubusercontent\.com\/(?:thetunix\/FkCensorDataYMM|fcensor-data\/FkCensorData)\/(?:refs\/heads\/)?main\/covers\/[\w./-]+(?:\?v=\d+)?)$/.test(art)?art:'';
    return {id,title:short(t.title)||id,artist:short(t.artist),artistList:artists,artistId:artists[0]?.id||'',
      albumId:safeAlbum(t.albumId),originalAlbumId:safeAlbum(t.originalAlbumId||t.albumId),cover,coverHd:cover,
      durationMs:Math.min(86400000,Math.max(0,Number(t.durationMs)||0)),explicit:!!t.explicit,available:t.available!==false,
      uploaded:!!t.uploaded||id.startsWith('u')||id.startsWith('local-'),sharedUpload:!!t.sharedUpload,inheritedUpload:!!t.inheritedUpload};
  }
  function read(storage,uid,id){
    const k=key(uid,id);let raw=null;
    try{if(k)raw=storage.getItem(k);const o=JSON.parse(raw||'{}');
      return {raw,ids:Array.isArray(o.ids)?[...new Set(o.ids.filter(trackId).slice(0,limit).map(String))]:[],
        added:Array.isArray(o.added)?o.added.slice(0,limit).map(clean).filter(Boolean):[]};
    }catch(_){return {raw,ids:[],added:[]};}
  }
  function project(rows,state,album){
    const byId=new Map(),rest=[];
    for(const t of rows||[]){const id=String(t.id);if(!byId.has(id)){rest.push(id);byId.set(id,t);}}
    for(const t of state.added||[]){if(!byId.has(t.id)){byId.set(t.id,{...t,albumId:String(album.id),album:album.title||'',cover:t.cover||album.cover||''});rest.push(t.id);}}
    const ordered=[...new Set([...(state.ids||[]),...rest])];return ordered.map(id=>byId.get(id)).filter(Boolean);
  }
  function save(storage,uid,id,expected,rows,added){
    const k=key(uid,id);if(!k||rows.length>limit)throw Error('Не удалось сохранить порядок этого альбома');
    if(storage.getItem(k)!==expected)throw Error('Порядок уже изменился в другой вкладке. Откройте редактор заново.');
    const ids=[...new Set(rows.map(t=>String(t.id)))];if(ids.some(id=>!trackId(id)))throw Error('Неизвестный идентификатор трека');
    const keep=new Set(ids),extra=(added||[]).map(clean).filter(t=>t&&keep.has(t.id));
    storage.setItem(k,JSON.stringify({ids,added:extra}));return {ids,added:extra};
  }
  function move(list,from,to){if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||from>=list.length||to<0||to>=list.length||from===to)return false;
    list.splice(to,0,list.splice(from,1)[0]);return true;}
  return {key,clean,read,project,save,move,limit};
});
