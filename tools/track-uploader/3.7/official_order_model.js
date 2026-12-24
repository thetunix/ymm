/* Preview the YMM runtime's insertion ordering without changing original tracks. */
(function(root,make){if(typeof module==='object'&&module.exports)module.exports=make(require('./official_refs'));else root.YMMOfficialOrderModel=make(root.YMMOfficialRefs);})(globalThis,function(R){
 'use strict';
 const positive=n=>Number.isSafeInteger(Number(n))&&Number(n)>0?Number(n):null;
 const disc=t=>t.discNumber||1,pos=t=>t.trackNumber||Infinity;
 function project(c,a,verified){
  if(!a.trackIds){
   const own=Object.entries(c.uploads||{}).filter(([id,u])=>/^u\d+$/.test(id)&&c.tracks?.[id]&&String(u.albumId)===a.id).map(([id,u])=>({id,kind:'upload',title:c.renames?.[id]||u.title||c.tracks[id].title||id,artists:(u.artists||[]).map(a=>a.name).filter(Boolean),discNumber:positive(u.discNumber)||1,trackNumber:positive(u.trackNumber)}));
   const refs=R.rows(c,a.id).map(r=>({id:r.trackId,title:verified.get(r.trackId)?.title||'Трек '+r.trackId,artists:verified.get(r.trackId)?.artists||[],kind:'ref',discNumber:r.discNumber,trackNumber:r.trackNumber}));
   return {rows:refs.concat(own).sort((a,b)=>disc(a)-disc(b)||pos(a)-pos(b)).map(t=>({...t,displayDisc:disc(t),displayPosition:t.trackNumber||null})),hidden:[],offline:true};
  }
  const originals=(a.trackRows||a.trackIds.map(v=>v.map(id=>({id,title:'Трек '+id,artists:[]})))).flatMap((v,i)=>v.map(t=>({...t,kind:'original',discNumber:i+1}))),present=new Set(originals.map(t=>t.id)),hidden=[];
  const refs=R.rows(c,a.id).flatMap(r=>{const t=verified.get(r.trackId);if(present.has(r.trackId)||!t||t.available!==true){hidden.push({id:r.trackId,title:t?.title||'Трек '+r.trackId,artists:t?.artists||[],...r,kind:'ref',reason:present.has(r.trackId)?'Уже есть в оригинальном альбоме':t?'Недоступно в Яндекс Музыке':'Доступность не подтверждена'});return [];}
    return [{...t,kind:'ref',discNumber:r.discNumber,trackNumber:r.trackNumber}];});
  const own=Object.entries(c.uploads||{}).filter(([id,u])=>/^u\d+$/.test(id)&&c.tracks?.[id]&&c.tracks[id].enabled!==false&&String(u.albumId)===a.id).map(([id,u])=>({id,kind:'upload',title:c.renames?.[id]||u.title||c.tracks[id].title||id,artists:(u.artists||[]).map(a=>a.name).filter(Boolean),discNumber:positive(u.discNumber),trackNumber:positive(u.trackNumber)}));
  const rows=originals.slice(),positions=new Map();for(const t of refs.concat(own).sort((a,b)=>disc(a)-disc(b)||pos(a)-pos(b))){if(t.kind==='upload'&&!t.discNumber&&!t.trackNumber){rows.push(t);continue;}const d=disc(t),start=rows.findIndex(x=>disc(x)>=d),end=rows.findIndex(x=>disc(x)>d),index=Math.max(positions.get(d)||0,pos(t)-1),at=start<0?rows.length:Math.min(start+index,end<0?rows.length:end);rows.splice(at,0,t);positions.set(d,at-(start<0?at:start)+1);}
  const counts=new Map();return {rows:rows.map(t=>{const d=disc(t),at=(counts.get(d)||0)+1;counts.set(d,at);return {...t,displayDisc:d,displayPosition:at};}),hidden};
 }
 return {project};
});
