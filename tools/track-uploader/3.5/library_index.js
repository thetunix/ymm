/* YMM Uploader 3.2 — read-only identity/index model. Only owner custom_tracks.json is editable. */
(function(root,make){const api=make();if(typeof module==='object'&&module.exports)module.exports=api;else root.YMMLibIndex=api;})(globalThis,function(){
 'use strict';
 const norm=s=>String(s??'').normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
 const clean=(s,n=320)=>typeof s==='string'?s.trim().slice(0,n):'';
 const num=x=>(typeof x==='string'||Number.isSafeInteger(x))&&/^[1-9]\d{0,19}$/.test(String(x));
 const tid=x=>(typeof x==='string'||Number.isSafeInteger(x))&&/^u?[1-9]\d{0,19}$/.test(String(x));
 const aid=x=>/^a[1-9]\d{0,19}$/.test(String(x));
 const virtual=x=>/^600000001\d{6}$/.test(String(x)),virtualAlbum=x=>/^200000\d{4}$/.test(String(x));
 const entries=o=>o&&typeof o==='object'&&!Array.isArray(o)?Object.entries(o):[];
 const allowed=/^(?:https:\/\/)?raw\.githubusercontent\.com\/fcensor-data\/FkCensorData_(?:0[1-9]|[1-9]\d)\/(?:refs\/heads\/)?main\/tracks\/%%$/;
 const empty=()=>({artists:[],tracks:[],albumIds:[]});
 function uniqArtists(value){const out=new Map();for(const a of Array.isArray(value)?value.slice(0,30):[]){if(num(a?.id)&&clean(a?.name,160))out.set(String(a.id),{id:String(a.id),name:clean(a.name,160)});}return [...out.values()];}
 function fork(raw){if(!Array.isArray(raw?.sources))throw Error('Не удалось прочитать унаследованный каталог.');
  const artists=new Map(),tracks=new Map(),albumIds=new Set();const remember=v=>{const list=uniqArtists(v);for(const a of list)if(!artists.has(a.id))artists.set(a.id,a);return list;};
  for(const s of raw.sources.slice(0,100)){
   const allowedIds=new Set();for(const st of (Array.isArray(s?.tracksStorages)?s.tracksStorages:[]).slice(0,256))if(allowed.test(st?.urlTemplate||'')){
    for(const entry of (Array.isArray(st.trackIds)?st.trackIds:[]).slice(0,30000)){const id=typeof entry==='object'?entry?.id:entry;if(num(id)&&virtual(id))allowedIds.add(String(id));}
    for(const [id,target] of entries(st.tracks).slice(0,30000)){if(virtual(id)&&String(typeof target==='object'?target?.id:target)===id)allowedIds.add(id);}
   }
   for(const [key,a] of entries(s?.artists).slice(0,30000))remember([{id:key,name:a?.name}]);
   for(const [key,a] of entries(s?.albums).slice(0,30000)){remember(a?.artists);if(virtualAlbum(key))albumIds.add('a'+key);}
   for(const [key,t] of entries(s?.tracks).slice(0,30000)){
    const list=remember(t?.artists),title=clean(t?.title);if(!num(key)||!title||virtual(key)&&(!list.length||!allowedIds.has(key)))continue;
    const id=virtual(key)?'u'+key:key;if(!tracks.has(id))tracks.set(id,{id,title,artistIds:list.map(a=>a.id)});
   }
  }
  return {artists:[...artists.values()],tracks:[...tracks.values()],albumIds:[...albumIds]};
 }
 function valid(f){return !!f&&Array.isArray(f.artists)&&f.artists.length<=30000&&f.artists.every(a=>num(a?.id)&&!!clean(a?.name)&&a.name.length<=160)&&Array.isArray(f.tracks)&&f.tracks.length<=30000&&f.tracks.every(t=>tid(t?.id)&&!!clean(t?.title)&&t.title.length<=320&&Array.isArray(t.artistIds)&&t.artistIds.length<=30&&t.artistIds.every(num))&&Array.isArray(f.albumIds)&&f.albumIds.length<=30000&&f.albumIds.every(aid);}
 function combine(c,f){f=f||empty();c=c||{};const artists=new Map(),tracks=new Map(),albumIds=new Set(f.albumIds);
  function record(a,source){if(!num(a?.id)||!clean(a.name,160))return;const id=String(a.id),name=clean(a.name,160),prior=artists.get(id)||{id,name,aliases:[],sources:[]};if(!prior.aliases.includes(name))prior.aliases.push(name);if(!prior.sources.includes(source))prior.sources.push(source);if(source==='owner')prior.name=name;artists.set(id,prior);}
  for(const a of f.artists)record(a,'fork');for(const t of f.tracks)tracks.set(t.id,{...t,source:t.id.startsWith('u')?'fork':'ym'});
  for(const [id,a] of entries(c.albums)){if(aid(id))albumIds.add(id);for(const x of uniqArtists(a?.artists))record(x,'owner');}
  for(const v of [c.tracks,c.trackMetadata,c.uploads])for(const [id,m] of entries(v)){for(const a of uniqArtists(m?.artists))record(a,'owner');}
  for(const [id,name] of entries(c.artistRenames)){if(num(id)&&clean(name,160))record({id,name},'owner');}
  for(const [id,m] of entries(c.tracks)){
   if(!tid(id)||!m||typeof m!=='object'||Array.isArray(m))continue;
   if(id.startsWith('u')&&(!c.uploads?.[id]||m.enabled===false)){tracks.delete(id);continue;}
   const u=c.uploads?.[id]||c.trackMetadata?.[id]||{},fallback=tracks.get(id),title=clean(c.renames?.[id])||clean(u.title)||clean(m.title)||fallback?.title;
   if(!title)continue;const list=uniqArtists(u.artists||m.artists);
   tracks.set(id,{id,title,artistIds:list.length?list.map(a=>a.id):fallback?.artistIds||[],artistText:clean(u.artistName||m.artist,320),source:id.startsWith('u')?'owner':'ym'});
  }
  for(const [id,title] of entries(c.renames)){if(num(id)&&!virtual(id)&&clean(title)&&!tracks.has(id))tracks.set(id,{id,title:clean(title),artistIds:uniqArtists(c.trackMetadata?.[id]?.artists).map(a=>a.id),source:'ym'});}
  return {artists,tracks,albumIds};
 }
 const ID_FACE='5330511';function findArtists(idx,q,max=35){const v=norm(q);if(!v)return [];const words=v.split(/\s+/);return [...idx.artists.values()].filter(a=>{const hay=norm([a.id,a.name,...a.aliases,...(a.id===ID_FACE?['Фейс','Фэйс']:[])].join(' '));return words.every(x=>hay.includes(x));}).sort((a,b)=>Number(norm(b.name)===v||b.id===v)-Number(norm(a.name)===v||a.id===v)||a.name.localeCompare(b.name,'ru')||a.id.localeCompare(b.id)).slice(0,max);}
 function trackArtists(idx,t){return (t.artistIds||[]).map(id=>idx.artists.get(id)?.name).filter(Boolean).join(', ')||t.artistText||'';}
 function findTracks(idx,q,byArtist='',max=35){const words=norm(q).split(/\s+/).filter(Boolean);if(!words.length&&!byArtist)return [];return [...idx.tracks.values()].filter(t=>(!byArtist||t.artistIds.includes(byArtist))&&words.every(w=>norm([t.id,t.title,trackArtists(idx,t)].join(' ')).includes(w))).sort((a,b)=>Number(norm(b.title)===norm(q))-Number(norm(a.title)===norm(q))||a.title.localeCompare(b.title,'ru')).slice(0,max);}
 function refKey(value,idx,existing=[]){const v=String(value||'').trim();let id=tid(v)?v:'';if(!id){let url;try{url=new URL(/^https?:\/\//i.test(v)?v:'https://'+v);}catch{throw Error('Вставь ID или ссылку на трек Яндекс Музыки.');}if(!/^https?:$/.test(url.protocol)||url.username||url.password||!/^music\.yandex\.(ru|com|by|kz|uz|am|kg|az|ge|md|tj|tm)$/i.test(url.hostname))throw Error('Поддерживается только ссылка Яндекс Музыки или ID из библиотеки.');id=url.pathname.match(/^\/(?:album\/\d{1,20}\/)?track\/(\d{1,20})\/?$/)?.[1]||'';}
  if(!tid(id))throw Error('Укажи ID трека, а не альбома или исполнителя.');if(virtual(id))id='u'+id;
  if(id.startsWith('u')&&!idx?.tracks.has(id)&&!existing.includes(id))throw Error('Такой загрузки нет в актуальном каталоге: '+id);return id;
 }
 return {norm,num,tid,aid,empty,valid,fork,combine,uniqArtists,findArtists,findTracks,trackArtists,refKey,virtual,virtualAlbum};
});
