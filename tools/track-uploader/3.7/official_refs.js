/* Metadata references only. The official catalog and audio files are never edited. */
(function(root,make){const api=make();if(typeof module==='object'&&module.exports)module.exports=api;else root.YMMOfficialRefs=api;})(globalThis,function(){
 'use strict';
 const isAlbum=id=>/^[1-9]\d{0,19}$/.test(String(id))&&!/^200000\d{4}$/.test(String(id));
 const isTrack=id=>/^[1-9]\d{0,19}$/.test(String(id))&&!/^600000001\d{6}$/.test(String(id));
 const str=(s,n)=>typeof s==='string'?s.trim().slice(0,n):'';
 const artists=arr=>(Array.isArray(arr)?arr:[]).slice(0,30).map(a=>str(a?.name,160)).filter(Boolean);
 const idOf=x=>String(x?.id??'');
 const position=(v,max,optional=false)=>{if(optional&&(v==null||v===''))return null;const n=Number(v);if(!Number.isSafeInteger(n)||n<1||n>max)throw Error('Проверь диск и место.');return n;};
 function track(raw){const t=raw?.track||raw,id=idOf(t),title=str(t?.title,320);if(!isTrack(id)||!title)return null;return {id,title,artists:artists(t.artists),available:t.available===true,availabilityKnown:typeof t.available==='boolean',cover:str(t.coverUri||t.cover?.uri||t.albums?.[0]?.coverUri,800),sourceAlbumId:isAlbum(idOf(t.albums?.[0]))?idOf(t.albums[0]):'',sourceAlbumTitle:str(t.albums?.[0]?.title,320)};}
 function album(raw){const a=raw?.album||raw,id=idOf(a),title=str(a?.title,320);if(!isAlbum(id)||!title)return null;const volumes=raw?.volumes||a.volumes;let trackIds=null,trackRows=null;
  if(Array.isArray(volumes)&&volumes.length&&volumes.length<=999&&volumes.every(v=>Array.isArray(v)&&v.every(r=>isTrack(idOf(r?.track||r))))){const rows=volumes.map(v=>v.map(r=>idOf(r?.track||r)));const count=Number(a.trackCount||0);if(!count||rows.flat().length>=count){trackIds=rows;trackRows=volumes.map(v=>v.map(r=>{const t=track(r);return t||{id:idOf(r?.track||r),title:'Трек '+idOf(r?.track||r),artists:[],available:false};}));}}
  return {id,title,artists:artists(a.artists),date:String(a.releaseDate||a.originalReleaseDate||a.year||'').slice(0,10),cover:str(a.coverUri||a.cover?.uri||a.ogImage,800),trackIds,trackRows,available:a.available!==false&&!a.upcoming&&!a.presave};}
 function rows(c,aid){if(!isAlbum(aid))throw Error('Неверный ID альбома.');const map=c.albumTrackRefs;if(map==null)return [];if(!map||typeof map!=='object'||Array.isArray(map))throw Error('Повреждён список ссылок.');if(!Object.hasOwn(map,aid))return [];const v=map[aid];if(!Array.isArray(v)||v.length>100)throw Error('Повреждён список ссылок альбома.');const seen=new Set();return v.map(r=>{const id=r?.trackId;if(typeof id!=='string'||!isTrack(id)||seen.has(id))throw Error('Повреждён или повторяется ID ссылки.');seen.add(id);return {trackId:id,discNumber:position(r.discNumber,999),trackNumber:position(r.trackNumber,9999,true)};});}
 function write(c,aid,list){if(list.length)(c.albumTrackRefs??={})[aid]=list;else if(c.albumTrackRefs)delete c.albumTrackRefs[aid];}
 function ownOnDisc(c,aid,disc){return Object.values(c.uploads||{}).filter(u=>String(u?.albumId)===aid&&Number(u.discNumber||1)===disc).length;}
 function put(c,target,song,disc,at,move=false){const aid=String(target?.id||''),id=String(song?.id||'');if(!isAlbum(aid)||!isTrack(id)||song.available!==true||target.available!==true||!Array.isArray(target.trackIds)||!target.trackIds.length)throw Error('Нужны подтверждённые доступные трек и полный треклист альбома.');
  if(target.trackIds.flat().includes(id))throw Error('Эта песня уже есть в оригинальном альбоме.');
  disc=position(disc,999);if(disc>target.trackIds.length)throw Error('В альбоме нет такого диска.');at=position(at,9999,true);let list=rows(c,aid),old=list.find(r=>r.trackId===id);
  if(move!==!!old)throw Error(move?'Ссылка уже удалена.':'Ссылка уже добавлена в YMM. Открой управление ссылками, чтобы изменить место.');
  if(!old&&list.length>=100)throw Error('В одном альбоме допускается до 100 ссылок.');
  if(at!=null&&at>target.trackIds[disc-1].length+ownOnDisc(c,aid,disc)+list.filter(r=>r.discNumber===disc&&r.trackId!==id).length+1)throw Error('Выбери позицию в пределах этого диска.');
  list=list.filter(r=>r.trackId!==id);if(old?.trackNumber!=null)for(const r of list)if(r.discNumber===old.discNumber&&r.trackNumber!=null&&r.trackNumber>old.trackNumber)r.trackNumber--;
  if(at!=null)for(const r of list)if(r.discNumber===disc&&r.trackNumber!=null&&r.trackNumber>=at)r.trackNumber=position(r.trackNumber+1,9999);
  list.push({trackId:id,discNumber:disc,trackNumber:at});write(c,aid,list);return list;
 }
 // Repositioning an already persisted reference is not adding a new track.
 // It can be done without contacting the catalog or knowing availability.
 // When there is no verified original tracklist, permit only a previously
 // observed disc; the user sees the stored position, not a fictional list.
 function reposition(c,aid,id,disc,at,verified=null){
  aid=String(aid);id=String(id);if(!isTrack(id))throw Error('Неверный ID ссылки.');const list=rows(c,aid),old=list.find(r=>r.trackId===id);if(!old)throw Error('Ссылка не найдена.');
  disc=position(disc,999);at=position(at,9999,true);
  if(verified?.id===aid&&Array.isArray(verified.trackIds)&&verified.trackIds.length){
   if(verified.trackIds.flat().includes(id))throw Error('Песня уже есть в оригинальном альбоме. Убери лишнюю ссылку.');
   if(disc>verified.trackIds.length)throw Error('В оригинальном альбоме нет такого диска.');
   if(at!=null&&at>verified.trackIds[disc-1].length+ownOnDisc(c,aid,disc)+list.filter(r=>r.discNumber===disc&&r.trackId!==id).length+1)throw Error('Выбери место в пределах диска.');
  }else{
   const known=new Set(list.map(r=>r.discNumber));for(const u of Object.values(c.uploads||{}))if(String(u.albumId)===aid&&Number.isSafeInteger(Number(u.discNumber||1)))known.add(Number(u.discNumber||1));
   if(!known.has(disc))throw Error('Без оригинального треклиста можно выбрать только ранее известный диск.');
  }
  if(old.discNumber===disc&&old.trackNumber===at)return list;
  const next=list.filter(r=>r.trackId!==id);if(old.trackNumber!=null)for(const r of next)if(r.discNumber===old.discNumber&&r.trackNumber!=null&&r.trackNumber>old.trackNumber)r.trackNumber--;
  if(at!=null)for(const r of next)if(r.discNumber===disc&&r.trackNumber!=null&&r.trackNumber>=at)r.trackNumber=position(r.trackNumber+1,9999);
  next.push({trackId:id,discNumber:disc,trackNumber:at});write(c,aid,next);return next;
 }
 function remove(c,aid,id){if(!isTrack(id))throw Error('Неверный ID трека.');const list=rows(c,aid),old=list.find(r=>r.trackId===id);if(!old)throw Error('Ссылка не найдена.');const next=list.filter(r=>r.trackId!==id);if(old.trackNumber!=null)for(const r of next)if(r.discNumber===old.discNumber&&r.trackNumber!=null&&r.trackNumber>old.trackNumber)r.trackNumber--;write(c,aid,next);return next;}
 return {isAlbum,isTrack,track,album,rows,put,remove,reposition,ownOnDisc};
});
