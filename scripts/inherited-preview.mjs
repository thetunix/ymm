// Mirror YMM's public ID/album membership without exposing media URLs.
const virtualTrack=id=>/^600000001\d{6}$/.test(String(id));
const virtualAlbum=id=>/^200000\d{4}$/.test(String(id));
const numericId=id=>(typeof id==='string'||Number.isSafeInteger(id))&&/^\d{1,20}$/.test(String(id));
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{};
const text=(v,n=320)=>typeof v==='string'?v.slice(0,n):'';
const marker=/^(?:https:\/\/)?raw\.githubusercontent\.com\/fcensor-data\/FkCensorData_(?:0[1-9]|[1-9]\d)\/(?:refs\/heads\/)?main\/tracks\/%%$/;
function cover(uri){
 const v=text(uri,800).replace(/^https:\/\//,'');
 if(/^raw\.githubusercontent\.com\/(?:fcensor-data\/FkCensorData|thetunix\/FkCensorDataYMM)\/(?:refs\/heads\/)?main\/covers\/\d{1,20}\.(?:png|jpe?g|webp)$/.test(v))return 'https://'+v;
 if(/^avatars\.yandex\.net\/get-music-content\/[\w.-]+\/[\w.-]+\/(?:%%|\d{2,4}x\d{2,4})$/.test(v))return 'https://'+v.replace('%%','600x600');
 return '';
}
const credits=rows=>(Array.isArray(rows)?rows:[]).slice(0,30).filter(a=>numericId(a?.id)&&text(a?.name).trim()).map(a=>({id:String(a.id),name:text(a.name).trim()}));
export function inheritedPreviewRecords(owner,raw){
 const tracks=new Map(),refs=new Map(),albums=new Set(),existing=new Set(Object.keys(obj(owner?.tracks))),ownerAlbums=new Set(Object.keys(obj(owner?.albums)));
 for(const src of (Array.isArray(raw?.sources)?raw.sources:[]).slice(0,100)){
  const metadata=obj(src?.tracks),accepted=new Set();
  for(const store of (Array.isArray(src?.tracksStorages)?src.tracksStorages:[]).slice(0,256)){
   if(!marker.test(text(store?.urlTemplate,300)))continue;
   function add(key,storageId){
    if(!virtualTrack(key)||String(key)!==String(storageId)||!numericId(key)||accepted.size>=30000)return;
    const sourceId=String(key),id='u'+sourceId,m=metadata[sourceId];
    if(!m||!text(m.title).trim()||existing.has(id))return;
    const artistList=credits(m.artists);if(!artistList.length)return;
    tracks.set(id,{id,title:text(m.title).trim(),artistList,cover:cover(m.coverUri),albumId:null});existing.add(id);accepted.add(id);
   }
   for(const entry of (Array.isArray(store.trackIds)?store.trackIds:[]).slice(0,30000)){const id=typeof entry==='object'?entry?.id:entry;add(id,id);}
   for(const [id,target] of Object.entries(obj(store.tracks)).slice(0,30000))add(id,typeof target==='object'?target?.id:target);
  }
  for(const [key,album] of Object.entries(obj(src?.albums)).slice(0,30000)){
   if(!numericId(key)||!Array.isArray(album?.volumes))continue;
   const synthetic=virtualAlbum(key),id=synthetic?'a'+key:key,art=cover(album.coverUri),title=text(album.title);
   if(synthetic&&(ownerAlbums.has(id)||albums.has(id)||!title||!credits(album.artists).length))continue;
   const trackIds=[],seen=new Set();
   for(const volume of album.volumes.slice(0,100)){
    if(!Array.isArray(volume))continue;
    for(const row of volume.slice(0,3000)){
     const n=row?.id;if(!numericId(n))continue;
     const key=virtualTrack(n)?'u'+n:String(n);
     if(seen.has(key)||virtualTrack(n)&&!accepted.has(key))continue;
     seen.add(key);trackIds.push(key);
     const t=accepted.has(key)&&tracks.get(key);if(!t||t.albumId)continue;
     t.albumId=id;if(!t.cover)t.cover=art;
    }
   }
   if(synthetic&&!ownerAlbums.has(id)&&!albums.has(id)&&trackIds.some(k=>accepted.has(k))){
    albums.add(id);
    for(const key of trackIds.filter(k=>/^[1-9]\d{0,19}$/.test(k))){
     const m=metadata[key],artistList=credits(m?.artists);
     refs.set(key,{title:text(m?.title).trim(),artist:artistList.map(a=>a.name).join(', '),artistList,cover:cover(m?.coverUri)});
    }
   }
  }
 }
 return {tracks,refs,albums};
}
