/* YMM Uploader 3.3 — relink existing owner's IDs without copying any media. */
(function(root,make){if(typeof module==='object'&&module.exports)module.exports=make(require('./album_order'));else root.YMMAlbumLink=make(root.YMMOrder);})(globalThis,function(order){
 'use strict';
 const idOK=id=>/^[1-9]\d{0,19}$/.test(String(id))&&!/^200000\d{4}$/.test(String(id));
 function normalize(raw){
  const a=raw?.album||raw,id=String(a?.id||''),title=typeof a?.title==='string'?a.title.trim().slice(0,320):'';
  if(!idOK(id)||!title)return null;
  const artists=(Array.isArray(a.artists)?a.artists:[]).slice(0,30).map(a=>a?.name).filter(a=>typeof a==='string'&&a.trim()).map(a=>a.trim().slice(0,160));
  const date=String(a.releaseDate||a.originalReleaseDate||a.year||'').slice(0,10),cover=a.coverUri||a.cover?.uri||a.ogImage||'';
  return {id,title,artists,date,cover:typeof cover==='string'?cover:'',discs:Array.isArray(a.volumes)?a.volumes.map(v=>Array.isArray(v)?v.length:null):null};
 }
 function relink(c,id,dest,disc,at){
  const t=c.uploads?.[id];if(!/^u\d{1,20}$/.test(id)||!t||!c.tracks?.[id])throw Error('Можно привязать только уже загруженный трек владельца библиотеки.');
  if(!idOK(dest?.id)||typeof dest.title!=='string'||!dest.title.trim())throw Error('Выбери подтверждённый альбом Яндекс Музыки.');
  const aid=String(dest.id),old=String(t.albumId||''),previous={disc:t.discNumber,at:t.trackNumber};
  disc=order.positive(disc,1);at=order.positive(at,null);
  // Declared original discs, when available, are the only valid targets.
  if(dest.discs?.length){if(disc>dest.discs.length)throw Error('В этом альбоме только '+dest.discs.length+' диск(а).');
   const n=dest.discs[disc-1];if(n!=null&&at!=null){const uploads=Object.entries(c.uploads).filter(([k,u])=>k!==id&&String(u.albumId)===aid&&order.positive(u.discNumber,1)===disc).length;
    if(at>n+uploads+1)throw Error('Максимальное место на диске: '+(n+uploads+1)+'.');}}
  const oldCustom=old.startsWith('a')&&c.albums?.[old];
  const remainder=oldCustom?order.rows(c,old).filter(r=>r.id!==id):null;
  if(old===aid&&order.positive(previous.disc,1)===disc&&order.positive(previous.at,null)===at){t.album=dest.title.trim();return t;}
  // Close the previous slot among owner uploads only; canonical album order is
  // not in this catalog. Other custom albums may intentionally reference the
  // same track — preserve those references, and never delete any blobs.
  if(old&&old!==aid&&/^\d+$/.test(old)&&previous.at){
   for(const [k,u] of Object.entries(c.uploads))if(k!==id&&String(u.albumId)===old&&order.positive(u.discNumber,1)===order.positive(previous.disc,1)&&u.trackNumber>previous.at)u.trackNumber--;
  }
  t.albumId=aid;t.album=dest.title.trim();
  if(remainder)order.store(c,old,remainder);
  order.originalPosition(c,aid,id,disc,at,old===aid?previous:null);
  return t;
 }
 return {normalize,relink};
});
