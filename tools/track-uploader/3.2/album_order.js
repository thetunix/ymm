/* YMM Track Uploader 3.1: order in the user's manifest, never in the Yandex catalog. */
(function(root,make){const api=make();if(typeof module==='object'&&module.exports)module.exports=api;else root.YMMOrder=api;})(globalThis,function(){
  'use strict';
  function positive(value,fallback){
    if(value==null||value==='')return fallback;
    const n=Number(value);if(!Number.isSafeInteger(n)||n<1||n>99999)throw Error('Номер диска и место должны быть целыми числами от 1 до 99999.');
    return n;
  }
  function key(v){if(!(typeof v==='string'||Number.isSafeInteger(v))||!/^u?\d{1,20}$/.test(String(v)))throw Error('Неизвестный формат ID в списке: порядок не изменён.');return String(v);}
  function album(c,id){if(!/^a\d{1,20}$/.test(id)||!c.albums?.[id])throw Error('Выбери свой альбом.');return c.albums[id];}
  function rows(c,aid){
    const a=album(c,aid);if(a.trackIds!=null&&!Array.isArray(a.trackIds))throw Error('Повреждён список треков.');
    const seen=new Set(),out=[];
    function add(id){id=key(id);if(seen.has(id))return;seen.add(id);
      const u=c.uploads?.[id],disc=positive(a.trackDiscs?.[id]??(String(u?.albumId)===aid?u.discNumber:undefined),1);
      out.push({id,disc});}
    for(const id of a.trackIds||[])add(id);
    // Older releases may only have uploads[].albumId. Keep the same fallback
    // order as the player instead of dropping those tracks on first save.
    const extra=Object.entries(c.uploads||{}).filter(([id,u])=>String(u?.albumId)===aid&&!seen.has(id))
      .sort(([,a],[,b])=>(a.discNumber||1)-(b.discNumber||1)||(a.trackNumber||Infinity)-(b.trackNumber||Infinity));
    for(const [id] of extra)add(id);
    return out.sort((a,b)=>a.disc-b.disc);
  }
  function place(list,id,disc,at,move=false){
    id=key(id);disc=positive(disc,1);const found=list.some(x=>x.id===id);
    if(move!==found)throw Error(move?'Трека больше нет в альбоме.':'Этот трек уже есть в альбоме.');
    const rest=list.filter(x=>x.id!==id),before=rest.filter(x=>x.disc<disc),own=rest.filter(x=>x.disc===disc),after=rest.filter(x=>x.disc>disc);
    at=positive(at,own.length+1);if(at>own.length+1)throw Error('На диске '+disc+' можно выбрать место от 1 до '+(own.length+1)+'.');
    return before.concat(own.slice(0,at-1),{id,disc},own.slice(at-1),after);
  }
  function position(list,id){const t=list.find(x=>x.id===id);if(!t)return null;return {disc:t.disc,at:list.filter(x=>x.disc===t.disc).findIndex(x=>x.id===id)+1};}
  function store(c,aid,list){
    const a=album(c,aid),ids=[],discs={},used=new Set(),n=new Map();
    for(const r of list){const id=key(r.id),disc=positive(r.disc,1);if(used.has(id))throw Error('Повторяющийся ID в порядке альбома.');used.add(id);ids.push(id);
      const at=(n.get(disc)||0)+1;n.set(disc,at);const u=c.uploads?.[id];
      if(String(u?.albumId)===aid){u.trackNumber=at;if(disc>1||u.discNumber!=null)u.discNumber=disc;}
      else if(disc!==1)discs[id]=disc;
    }
    a.trackIds=ids;if(Object.keys(discs).length)a.trackDiscs=discs;else delete a.trackDiscs;
  }
  // An original Yandex album has no editable trackIds. Only shift our own
  // attached uploads; never reorder, rewrite or upload official recordings.
  function originalPosition(c,aid,id,disc,at,old){
    const t=c.uploads[id];if(!t||!/^\d{1,20}$/.test(aid))throw Error('Нет привязанной загрузки.');
    disc=positive(disc,1);at=positive(at,null);
    const prev=old?{disc:positive(old.disc,1),at:positive(old.at,null)}:null;
    for(const [k,u] of Object.entries(c.uploads)){
      if(k===id||String(u.albumId)!==aid||!u.trackNumber)continue;
      let v=u.trackNumber,d=positive(u.discNumber,1);
      if(prev?.at&&d===prev.disc&&v>prev.at)v--;
      if(at&&d===disc&&v>=at)v++;
      u.trackNumber=v;
    }
    if(at)t.trackNumber=at;else delete t.trackNumber;if(disc!==1||t.discNumber!=null)t.discNumber=disc;
  }
  return {rows,place,position,store,originalPosition,positive};
});

