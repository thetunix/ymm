(function(){
  if(!window.ymmDirect)return;
  function response(status,body){return {status:status,body:body,ok:status>=200&&status<300,json:async()=>body,text:async()=>JSON.stringify(body)};}
  async function token(){const r=await window.ymmDirect.getToken();return r&&r.token||'';}
  async function yandex(path,options){
    const t=await token();
    if(!t) return response(401,{ok:false,error:'auth'});
    const r=await window.ymmDirect.request('https://api.music.yandex.net'+path,{method:(options&&options.method)||'GET',headers:Object.assign({'X-Yandex-Music-Client':'YandexMusicDesktopAppWindows/5.13.2','Accept':'*/*'},(options&&options.headers)||{}),body:options&&options.body});
    let body={};try{body=JSON.parse(r.body||'{}');}catch(_){}
    return response(r.status,body);
  }
"use strict";
// Нормализация сырых объектов API → компактные треки/альбомы для фронта.
function cover(uri, size) {
  if (!uri) return null;
  if (typeof uri === "object") uri = uri.uri || uri.url;
  if (typeof uri !== "string" || !uri.trim()) return null;
  const value = String(uri).replace("%%", (size || "400x400"));
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("//")) return "https:" + value;
  return "https://" + value.replace(/^\/+/, "");
}

function normTrack(t) {
  if (!t) return null;
  const id = String(t.id || t.trackId || "");
  const album = t.albums && t.albums[0] ? t.albums[0] : {};
  const position = t.trackPosition || album.trackPosition || {};
  const primaryArtist = t.artists && t.artists[0];
  const artistCover = primaryArtist && primaryArtist.cover && primaryArtist.cover.uri
    ? cover(primaryArtist.cover.uri, "400x400")
    : null;
  const artists = (t.artists || []).map(a => a.name).filter(Boolean);
  const albumArtists = (album.artists || []).map(a => a.name).filter(Boolean);
  const releaseDate = t.releaseDate || album.releaseDate || "";
  const labels = [].concat(t.labels || album.labels || []).map(x => typeof x === "string" ? x : x && x.name).filter(Boolean);
  return {
    id,
    title: String(t.title || "") + (t.version ? " (" + t.version + ")" : ""),
    version: t.version || "",
    artists,
    artist: artists.join(", "),
    artistId: t.artists && t.artists[0] ? String(t.artists[0].id) : null,
    artistList: (t.artists || []).map(a => ({ id: String(a.id), name: a.name, cover: a.cover && a.cover.uri ? cover(a.cover.uri, "400x400") : null })),
    artistCover,
    album: album.title || "",
    albumId: album.id != null ? String(album.id) : null,
    albumArtists,
    albumArtist: albumArtists.join(", "),
    year: t.year || album.year || (releaseDate ? String(releaseDate).slice(0, 4) : ""),
    releaseDate,
    trackNumber: position.index || t.trackNumber || 0,
    trackTotal: album.trackCount || t.trackTotal || 0,
    discNumber: position.volume || t.discNumber || 0,
    discTotal: album.volumeCount || (Array.isArray(album.volumes) ? album.volumes.length : 0),
    genre: t.genre || album.genre || "",
    label: labels.join(", "),
    copyright: t.copyright || album.copyright || "",
    isrc: t.isrc || t.isrcCode || "",
    composers: (t.composers || []).map(x => typeof x === "string" ? x : x && x.name).filter(Boolean),
    bpm: t.bpm || "",
    cover: cover(t.coverUri || album.coverUri),
    coverHd: cover(t.coverUri || album.coverUri, "1000x1000"),
    durationMs: t.durationMs || 0,
    available: t.available !== false,
    explicit: t.contentWarning === "explicit" || t.explicit === true,
    sourceUrl: id ? "https://music.yandex.ru/track/" + encodeURIComponent(id) : "",
  };
}

function normAlbumType(a) {
  const raw = String((a && (a.type || a.releaseType || a.kind || a.metaType)) || "").toLowerCase();
  const count = Number((a && a.trackCount) || 0);
  if (raw.includes("single") || raw.includes("сингл")) return "single";
  if (raw === "ep" || raw.includes("extended")) return "ep";
  // Yandex sometimes marks a one-track single as a generic album/music entity.
  if (count === 1) return "single";
  if ((raw === "" || raw === "music") && count > 0 && count <= 3) return "single";
  if (raw.includes("podcast")) return "podcast";
  if (raw.includes("compilation")) return "compilation";
  return "album";
}

function normAlbum(a) {
  if (!a) return null;
  const primaryArtist = a.artists && a.artists[0];
  const labels = [].concat(a.labels || []).map(x => typeof x === "string" ? x : x && x.name).filter(Boolean);
  return {
    id: String(a.id), title: a.title,
    version: a.version || "",
    explicit: !!(a.explicit === true || (a.contentWarning && String(a.contentWarning).toLowerCase().indexOf("explicit") >= 0)),
    year: a.year || (a.releaseDate ? String(a.releaseDate).slice(0, 4) : ""),
    releaseDate: a.releaseDate || "",
    artist: (a.artists || []).map(x => x.name).join(", "),
    artists: (a.artists || []).map(x => x.name).filter(Boolean),
    artistId: primaryArtist ? String(primaryArtist.id) : null,
    artistCover: primaryArtist && primaryArtist.cover && primaryArtist.cover.uri ? cover(primaryArtist.cover.uri, "100x100") : null,
    cover: cover(a.coverUri), trackCount: a.trackCount || 0,
    discCount: a.volumeCount || (Array.isArray(a.volumes) ? a.volumes.length : 0),
    genre: a.genre || "", label: labels.join(", "), copyright: a.copyright || "",
    type: normAlbumType(a),
  };
}



  const normalizeTrack=normTrack;
  function parseLrc(lrc) {
  const out = [];
  if (!lrc) return out;
  const re = /\[(\d+):(\d+)(?:[.:](\d+))?\]/g;
  for (const line of String(lrc).split(/\r?\n/)) {
    let m, times = []; re.lastIndex = 0;
    while ((m = re.exec(line)) !== null) {
      const frac = m[3] ? parseFloat("0." + m[3]) : 0;
      times.push(parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + frac);
    }
    const text = line.replace(re, "").trim();
    if (times.length) { for (const t of times) out.push({ t, text }); }
    else if (text && !/^\[[a-zA-Z#]+:.*\]$/.test(line.trim())) out.push({ t: null, text });
  }
  out.sort((a, b) => (a.t == null ? 1e9 : a.t) - (b.t == null ? 1e9 : b.t));
  return out;
}

function hasTiming(lines) {
  return Array.isArray(lines) && lines.some(line => line && line.t != null && Number.isFinite(Number(line.t)));
}

function isPlaceholderLyrics(lines) {
  if (!Array.isArray(lines) || !lines.length) return true;
  const text = lines.map(line => String(line && line.text || "")).join("").replace(/\s+/g, "");
  return !text || /^[.…⋯·•]+$/u.test(text);
}

function lyricsResult(source, raw, plain) {
  const lines = parseLrc(raw || plain || "");
  if (!lines.length || isPlaceholderLyrics(lines)) return null;
  return { source, synced: lines, plain: plain || raw || null, isSynced: hasTiming(lines) };
}


  async function directLyrics(trackId){
    if(!/^\d+$/.test(String(trackId)))return null;
    const signed=await window.ymmDirect.lyricsSignature(String(trackId));
    if(!signed.ok)throw Error('Не удалось подписать запрос текста');
    const q=new URLSearchParams({format:'LRC',timeStamp:String(signed.timestamp),sign:signed.sign});
    const r=await yandex('/tracks/'+encodeURIComponent(trackId)+'/lyrics?'+q,{headers:{'X-Yandex-Music-Client':'YandexMusicAndroid/24023621','User-Agent':'Yandex-Music-API'}});
    if(!r.ok)throw Error('Текст Яндекса недоступен (HTTP '+r.status+')');
    const url=r.body?.result?.downloadUrl;if(!url)return null;
    const data=await window.ymmDirect.request(url,{});
    if(!data.ok)throw Error('Не удалось скачать текст Яндекса');
    return lyricsResult('yandex',data.body,data.body);
  }

  async function uid(){const r=await yandex('/account/status');if(!r.ok)throw new Error('Не удалось получить аккаунт');return String(r.body.result.account.uid);}
  function formRequest(values){return {method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(values).toString()};}
  window.ymmDirectStream=async function(id){
    const r=await window.ymmDirect.streamInfo(String(id));
    return r&&r.ok?r.url:'';
  };
  window.ymmDirectApi=async function(path,opts){
    if(path.startsWith('/api/artist/familiar?')){
      const id=new URLSearchParams(path.split('?')[1]).get('id');
      const library=await window.ymmDirectApi('/api/library',{}),d=await library.json();
      return response(library.status,{ok:library.ok,collection:(d.items||[]).filter(t=>(t.artistList||[]).some(a=>String(a.id)===id)),wave:[]});
    }
    if(path==='/api/mytracks'||path==='/api/uploaded'){
      const local=window.ymmLocalAudio,items=local?local.list():[];
      return response(200,{ok:true,items:path==='/api/uploaded'?items.filter(t=>t.uploaded):items,counts:local?local.counts():{}});
    }
    if(path.indexOf('/api/wave/feedback?')===0){
      const q=new URLSearchParams(path.split('?')[1]),station=q.get('station')||'user:onyourwave';
      const r=await yandex('/rotor/station/'+encodeURIComponent(station)+'/feedback?batch-id='+encodeURIComponent(q.get('batch')||''),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:q.get('type'),trackId:q.get('track'),totalPlayedSeconds:Number(q.get('seconds')||0),timestamp:new Date().toISOString(),from:'web-radio-user'})});
      return response(r.status,{ok:r.ok});
    }

    if(path.indexOf('/api/lyrics/custom')===0){
      const q=new URLSearchParams(path.split('?')[1]||''),id=q.get('id')||'',key='ymm.direct.lyrics.v1',bag=JSON.parse(localStorage.getItem(key)||'{}'),method=(opts&&opts.method)||'GET';
      if(method==='GET')return response(200,{ok:true,text:id?(bag[id]||null):null,items:id?undefined:bag});
      if(method==='DELETE'){delete bag[id];localStorage.setItem(key,JSON.stringify(bag));return response(200,{ok:true,deleted:true});}
      if(method==='POST'||method==='PUT'){const body=JSON.parse((opts&&opts.body)||'{}');if(body.text)bag[id]=String(body.text);else delete bag[id];localStorage.setItem(key,JSON.stringify(bag));return response(200,{ok:true,saved:true});}
    }
    if(path.startsWith('/api/lyrics/variants?')){
      const q=new URLSearchParams(path.split('?')[1]);let ly=null;try{ly=await directLyrics(q.get('id'));}catch(_){}
      return response(200,{ok:true,items:ly?[Object.assign({key:'yandex',title:q.get('title')||'',artist:q.get('artist')||'',album:q.get('album')||'',lineCount:ly.synced.length},ly)]:[]});
    }
    if(path==='/api/logout' && (opts&&opts.method)==='POST'){
      const r=await window.ymmDirect.clearToken();return response(r.ok?200:500,{ok:!!r.ok});
    }
    if(path==='/api/likes'){
      const uid=(await yandex('/account/status')).body?.result?.account?.uid||'',r=await yandex('/users/'+encodeURIComponent(uid)+'/likes/tracks');
      const rows=r.body&&r.body.result&&r.body.result.library&&r.body.result.library.tracks||[];
      return response(r.status,{ok:r.ok,ids:rows.map(x=>String(x.id||'')).filter(Boolean)});
    }
    if(path==='/api/me'){
      const r=await yandex('/account/status');const a=r.ok&&r.body&&r.body.result&&r.body.result.account||{};
      return response(r.status,{ok:r.ok,me:{uid:String(a.uid||''),login:a.login||'',name:a.fullName||a.displayName||a.login||'',plus:!!(r.body.result&&r.body.result.plus&&r.body.result.plus.hasPlus),avatar:'',admin:false}});
    }
    if(path.indexOf('/api/searchall?')===0){
      const q=new URLSearchParams(path.split('?')[1]||'').get('q')||'';
      const r=await yandex('/search?text='+encodeURIComponent(q)+'&type=all&page=0&nocorrect=false');
      const x=r.body&&r.body.result||{};return response(r.status,{ok:r.ok,tracks:((x.tracks&&x.tracks.results)||[]).map(normalizeTrack).filter(Boolean),artists:((x.artists&&x.artists.results)||[]),albums:((x.albums&&x.albums.results)||[])});
    }
    if(path.indexOf('/api/tracks?')===0){
      const ids=new URLSearchParams(path.split('?')[1]||'').get('ids')||'';
      const r=await yandex('/tracks',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'track-ids='+encodeURIComponent(ids)+'&with-positions=true'});
      const arr=r.body&&r.body.result||[];return response(r.status,{ok:r.ok,items:arr.map(normalizeTrack).filter(Boolean)});
    }
    if(path.indexOf('/api/playlist/create')===0 && (opts&&opts.method)==='POST'){
      const body=JSON.parse((opts&&opts.body)||'{}'),uid=(await yandex('/account/status')).body?.result?.account?.uid||'';
      const r=await yandex('/users/'+encodeURIComponent(uid)+'/playlists/create',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'title='+encodeURIComponent(body.title||'')+'&visibility='+encodeURIComponent(body.visibility||'private')});
      return response(r.status,{ok:r.ok,item:r.body&&r.body.result||null});
    }
    if(path.indexOf('/api/playlist/name')===0 && opts.method==='POST'){
      const body=JSON.parse(opts.body||'{}'),owner=await uid(),kind=String(body.kind||'').split(':').pop();
      const r=await yandex('/users/'+owner+'/playlists/'+encodeURIComponent(kind)+'/name',formRequest({value:body.title||''}));
      return response(r.status,{ok:r.ok});
    }
    if(path.indexOf('/api/playlist/delete')===0 && opts.method==='POST'){
      const body=JSON.parse(opts.body||'{}'),owner=await uid(),kind=String(body.kind||'').split(':').pop();
      const r=await yandex('/users/'+owner+'/playlists/'+encodeURIComponent(kind)+'/delete',{method:'POST'});
      return response(r.status,{ok:r.ok});
    }
    if(path.indexOf('/api/playlist/add?')===0 && opts.method==='POST'){
      const q=new URLSearchParams(path.split('?')[1]),owner=await uid(),kind=String(q.get('kind')||'').split(':').pop(),base='/users/'+owner+'/playlists/'+encodeURIComponent(kind);
      const pl=await yandex(base);if(!pl.ok)return response(pl.status,{ok:false,error:'Не удалось получить плейлист'});
      const diff=JSON.stringify([{op:'insert',at:0,tracks:[{id:q.get('track'),albumId:q.get('album')||''}]}]);
      const r=await yandex(base+'/change-relative',formRequest({diff,revision:pl.body.result.revision}));
      return response(r.status,{ok:r.ok});
    }
    if(path.indexOf('/api/playlist?')===0){
      const q=new URLSearchParams(path.split('?')[1]||''),id=q.get('id')||'',parts=id.split(':');
      if(parts.length<2)return response(400,{ok:false,error:'bad_playlist'});
      const r=await yandex('/users/'+encodeURIComponent(parts[0])+'/playlists/'+encodeURIComponent(parts[1]));
      const x=r.body&&r.body.result||{},items=(x.tracks||[]).map(x=>normalizeTrack(x.track||x)).filter(Boolean);
      return response(r.status,{ok:r.ok,items,playlist:x});
    }
    if(path==='/api/library/entities'){
      const uid=(await yandex('/account/status')).body?.result?.account?.uid||'';
      const [a,b,p]=await Promise.all([yandex('/users/'+uid+'/likes/albums'),yandex('/users/'+uid+'/likes/artists'),yandex('/users/'+uid+'/likes/playlists')]);
      const ids=x=>((x.body&&x.body.result)||[]).map(v=>String(v.id||v.kind||'')).filter(Boolean);
      return response(200,{ok:true,albums:ids(a),artists:ids(b),playlists:ids(p)});
    }
    if(path==='/api/stations'){
      const r=await yandex('/rotor/stations/list?language=ru'),raw=r.body?.result;
      const items=(Array.isArray(raw)?raw:(raw?.stations||[])).map(e=>{const s=e.station||e,id=s.id||{},icon=s.icon||{};return {id:id.type+':'+id.tag,type:id.type,tag:id.tag,name:s.name||id.tag,parent:s.parentId?s.parentId.type+':'+s.parentId.tag:'',color:icon.backgroundColor||'',image:cover(s.fullImageUrl||icon.imageUrl)};}).filter(s=>s.type&&s.tag);
      return response(r.status,{ok:r.ok,items});
    }
    if(path.indexOf('/api/entity/like?')===0||path.indexOf('/api/entity/dislike?')===0){
      const q=new URLSearchParams(path.split('?')[1]),type=q.get('type')||'',id=q.get('id')||'',owner=await uid(),dislike=path.startsWith('/api/entity/dislike');
      if(!['track','album','artist','playlist'].includes(type))return response(400,{ok:false,error:'bad_entity'});
      const action=opts&&opts.method==='DELETE'?'remove':'add-multiple';
      const r=await yandex('/users/'+owner+'/'+(dislike?'dislikes':'likes')+'/'+type+'s/'+action,formRequest({[type+'-ids']:id}));
      return response(r.status,{ok:r.ok,liked:action!=='remove',disliked:action!=='remove'});
    }
    if(path.indexOf('/api/like/')===0){
      const id=decodeURIComponent(path.split('/api/like/')[1].split('?')[0]||''),uid=(await yandex('/account/status')).body?.result?.account?.uid||'',remove=(opts&&opts.method)==='DELETE';
      const r=await yandex('/users/'+encodeURIComponent(uid)+'/likes/tracks/'+(remove?'remove':'add-multiple'),{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'track-ids='+encodeURIComponent(id)});
      return response(r.status,{ok:r.ok});
    }
    if(path==='/api/entity/like' || path.indexOf('/api/entity/like?')===0){
      const q=new URLSearchParams(path.split('?')[1]||''),type=q.get('type')||'',id=q.get('id')||'';
      const method=(opts&&opts.method)||'GET';const uid=(await yandex('/account/status')).body?.result?.account?.uid||'';
      if(type==='track' && id && method==='POST'){
        const r=await yandex('/users/'+encodeURIComponent(uid)+'/likes/tracks/add-multiple',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'track-ids='+encodeURIComponent(id)});
        return response(r.status,{ok:r.ok});
      }
      return response(400,{ok:false,error:'unsupported_entity'});
    }
    if(path.indexOf('/api/chart?')===0){
      const q=new URLSearchParams(path.split('?')[1]||''),id=q.get('id')||'russia';
      const r=await yandex('/landing3/chart/'+encodeURIComponent(id)),x=r.body&&r.body.result||{},chart=x.chart||{};
      return response(r.status,{ok:r.ok,chart:{id,title:chart.title||'Чарт',description:x.title||'',items:(chart.tracks||[]).map(z=>normalizeTrack(z.track||z)).filter(Boolean)}});
    }
    if(path.indexOf('/api/similar?')===0){
      const id=new URLSearchParams(path.split('?')[1]||'').get('id')||'';
      const r=await yandex('/tracks/'+encodeURIComponent(id)+'/similar'),x=r.body&&r.body.result||{};
      return response(r.status,{ok:r.ok,items:(x.similarTracks||x.tracks||[]).map(normalizeTrack).filter(Boolean)});
    }
    if(path==='/api/feed'){
      const r=await yandex('/feed'),x=r.body&&r.body.result||{};
      return response(r.status,{ok:r.ok,blocks:(x.blocks||[]).map(b=>({id:String(b.id||''),type:b.type||'',title:b.title||'',description:b.description||'',items:(b.entities||[]).map(e=>normalizeTrack(e.data&&e.data.track||e.data)).filter(Boolean)}))});
    }
    if(path.indexOf('/api/track/info?')===0){
      const q=new URLSearchParams(path.split('?')[1]||''),id=q.get('id')||'';
      const r=await yandex('/tracks',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'track-ids='+encodeURIComponent(id)+'&with-positions=true'});
      const t=(r.body&&r.body.result||[])[0];return response(r.status,{ok:r.ok,track:normalizeTrack(t),credits:[]});
    }
    if(path==='/api/search/landing'){
      const r=await yandex('/landing3?blocks=personal-playlists,chart'),x=r.body&&r.body.result||{};
      return response(r.status,{ok:r.ok,blocks:(x.blocks||[]).map(b=>({id:String(b.id||''),type:b.type||'',title:b.title||'',description:b.description||'',items:(b.entities||[]).map(e=>normalizeTrack(e.data&&e.data.track||e.data)).filter(Boolean)}))});
    }
    if(path.indexOf('/api/search?')===0){
      const q=new URLSearchParams(path.split('?')[1]||'').get('q')||'';
      const r=await yandex('/search?text='+encodeURIComponent(q)+'&type=track&page=0&nocorrect=false');
      const x=r.body&&r.body.result||{};return response(r.status,{ok:r.ok,items:((x.tracks&&x.tracks.results)||[]).map(normalizeTrack).filter(Boolean)});
    }
    if(path==='/api/library' || path.indexOf('/api/library?')===0){
      const owner=await uid(),r=await yandex('/users/'+owner+'/likes/tracks');
      if(!r.ok)return response(r.status,{ok:false,error:'Не удалось получить библиотеку'});
      const ids=(r.body.result?.library?.tracks||[]).map(t=>String(t.id));
      const q=new URLSearchParams(path.split('?')[1]||''),offset=Math.max(0,Number(q.get('offset')||0)),limit=q.has('limit')?Math.max(1,Math.min(300,Number(q.get('limit'))||20)):ids.length;
      const selected=ids.slice(offset,offset+limit),items=[];
      for(let i=0;i<selected.length;i+=50){const tr=await yandex('/tracks',formRequest({'track-ids':selected.slice(i,i+50).join(','),'with-positions':'true'}));if(!tr.ok)return response(tr.status,{ok:false,error:'Не удалось получить треки'});items.push(...(tr.body.result||[]).map(normTrack).filter(Boolean));}
      return response(200,{ok:true,items,total:ids.length,offset,limit,nextOffset:offset+selected.length,hasMore:offset+selected.length<ids.length});
    }
    if(path==='/api/playlists'||path.startsWith('/api/playlists?')){
      const owner=await uid(),r=await yandex('/users/'+owner+'/playlists/list');
      const all=(r.body?.result||[]).map(p=>({id:String(p.uid)+':'+String(p.kind),uid:String(p.uid),kind:String(p.kind),title:p.title||'',trackCount:Number(p.trackCount||0),visibility:p.visibility||'private',cover:cover(p.cover)}));
      const q=new URLSearchParams(path.split('?')[1]||''),offset=Math.max(0,Number(q.get('offset')||0)),limit=q.has('limit')?Math.max(1,Number(q.get('limit'))||20):all.length,items=all.slice(offset,offset+limit);
      return response(r.status,{ok:r.ok,items,total:all.length,offset,limit,nextOffset:offset+items.length,hasMore:offset+items.length<all.length});
    }
    if(path.indexOf('/api/history?')===0){
      const q=new URLSearchParams(path.split('?')[1]),offset=Math.max(0,Number(q.get('offset')||0)),limit=Math.max(1,Math.min(50,Number(q.get('limit')||20)));
      const r=await yandex('/music-history?fullModelsCount=20');if(!r.ok)return response(r.status,{ok:false,error:'Не удалось получить историю'});
      const tabs=r.body.result?.historyTabs||[],dates=tabs.map(t=>({date:String(t.date),count:(t.items||[]).reduce((n,g)=>n+(g.tracks||[]).length,0)}));
      const selected=tabs.find(t=>String(t.date)===q.get('date'))||tabs[0],refs=[];
      (selected?.items||[]).forEach((g,gi)=>(g.tracks||[]).forEach(t=>{if(t.type==='track'&&t.data)refs.push({data:t.data,group:gi});}));
      const page=refs.slice(offset,offset+limit),missing=page.filter(t=>!t.data.fullModel).map(t=>String(t.data.itemId?.trackId||'')).filter(Boolean),byId=new Map();
      if(missing.length){const tr=await yandex('/tracks',formRequest({'track-ids':missing.join(',')}));if(!tr.ok)return response(tr.status,{ok:false});(tr.body.result||[]).forEach(t=>byId.set(String(t.id),t));}
      const items=page.map(t=>{const raw=t.data.fullModel||byId.get(String(t.data.itemId?.trackId));return raw?Object.assign(normTrack(raw),{historyDate:String(selected.date),historyGroup:String(selected.date)+':'+t.group}):null;}).filter(Boolean);
      return response(200,{ok:true,items,dates,date:String(selected?.date||''),offset,limit,total:refs.length,nextOffset:offset+page.length,hasMore:offset+page.length<refs.length});
    }
    if(path.indexOf('/api/entity/dislike?')===0 && (opts&&opts.method)==='POST'){
      const q=new URLSearchParams(path.split('?')[1]||''),type=q.get('type')||'track',id=q.get('id')||'';
      const r=await yandex('/users/'+encodeURIComponent((await yandex('/account/status')).body?.result?.account?.uid||'' )+'/dislikes/'+encodeURIComponent(type)+'/'+encodeURIComponent(id),{method:'POST'});
      return response(r.status,{ok:r.ok});
    }
    if(path==='/api/pins'){
      const r=await yandex('/pins');
      const items=(r.body?.result?.pins||[]).map(pin=>{const d=pin.data||{},type=String(pin.type||'').replace(/_item$/,'');return {type,id:type==='playlist'?String(d.uid)+':'+String(d.kind):String(d.id||d.seeds||''),uid:String(d.uid||''),kind:String(d.kind||''),title:d.title||d.name||'',cover:cover(d.cover)};});
      return response(r.status,{ok:r.ok,items});
    }
    if(path==='/api/pin'){
      const d=JSON.parse(opts.body||'{}'),type=d.type;
      if(!['playlist','album','artist','wave'].includes(type))return response(400,{ok:false,error:'bad_pin'});
      const body=type==='playlist'?{uid:d.uid,kind:d.kind}:type==='wave'?{seeds:d.id}:{id:d.id};
      const r=await yandex('/pin/'+type,{method:opts.method==='DELETE'?'DELETE':'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      return response(r.status,{ok:r.ok,pinned:opts.method!=='DELETE'});
    }
    if(path==='/api/wave' || path.indexOf('/api/wave?')===0){
      const q=new URLSearchParams(path.split('?')[1]||''),station=q.get('station')||'user:onyourwave',queue=q.get('queue')||'';
      const r=await yandex('/rotor/station/'+encodeURIComponent(station)+'/tracks?settings2=true&queue='+encodeURIComponent(queue.split(',').filter(Boolean).pop()||''));
      const x=r.body&&r.body.result||{};return response(r.status,{ok:r.ok,items:(x.sequence||x.tracks||[]).map(z=>normalizeTrack(z.track||z)).filter(Boolean),station,batchId:x.batchId||''});
    }
    if(path.indexOf('/api/artist/tracks?')===0){
      const q=new URLSearchParams(path.split('?')[1]||''),id=q.get('id')||'',page=Number(q.get('page')||0),limit=Number(q.get('limit')||20);
      const r=await yandex('/artists/'+encodeURIComponent(id)+'/tracks?page='+page+'&pageSize='+limit);
      const x=r.body&&r.body.result||{};return response(r.status,{ok:r.ok,items:(x.tracks||[]).map(normalizeTrack).filter(Boolean),offset:page*limit,limit});
    }
    if(path.indexOf('/api/artist/albums?')===0){
      const q=new URLSearchParams(path.split('?')[1]||''),id=q.get('id')||'',page=Number(q.get('page')||0),limit=Number(q.get('limit')||20);
      const r=await yandex('/artists/'+encodeURIComponent(id)+'/albums?page='+page+'&pageSize='+limit);
      const x=r.body&&r.body.result||{};return response(r.status,{ok:r.ok,items:x.albums||[],offset:page*limit,limit});
    }
    if(path.indexOf('/api/track?')===0){
      const id=new URLSearchParams(path.split('?')[1]||'').get('id')||'';
      const r=await yandex('/tracks',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'track-ids='+encodeURIComponent(id)+'&with-positions=true'});
      const arr=r.body&&r.body.result||[];return response(r.status,{ok:r.ok,track:normalizeTrack(arr[0])});
    }
    if(path.indexOf('/api/album?')===0){
      const id=new URLSearchParams(path.split('?')[1]||'').get('id')||'';
      const r=await yandex('/albums/'+encodeURIComponent(id)+'/with-tracks');
      const a=r.body&&r.body.result||{};return response(r.status,{ok:r.ok,album:a,items:(a.volumes||[]).flat().map(normalizeTrack).filter(Boolean)});
    }
    if(path.indexOf('/api/artist?')===0){
      const id=new URLSearchParams(path.split('?')[1]||'').get('id')||'';
      const r=await yandex('/artists/'+encodeURIComponent(id)+'/brief-info');
      const x=r.body&&r.body.result||{};return response(r.status,{ok:r.ok,info:{artist:x.artist||{},description:(x.artist&&x.artist.description)||'',popularTracks:(x.popularTracks||[]).map(normalizeTrack).filter(Boolean),albums:x.albums||[],similar:x.similarArtists||[]}});
    }
    if(path.indexOf('/api/lyrics?')===0){
      const q=new URLSearchParams(path.split('?')[1]||'');const id=q.get('id')||'';
      const source=q.get('source')||'auto';
      if(!['auto','yandex'].includes(source))return response(409,{ok:false,error:'Внешние источники текстов пока не включены в IPA'});
      let lyrics=null;try{lyrics=await directLyrics(id);}catch(e){return response(502,{ok:false,error:e.message});}
      return response(200,{ok:true,lyrics});
    }
    return response(501,{ok:false,error:'Этот маршрут ещё не перенесён на устройство: '+String(path).split('?')[0]});
  };
  const shellFetch=window.fetch.bind(window);
  window.fetch=function(input,options){
    const url=new URL(typeof input==='string'?input:input.url,location.href);
    if(url.origin===location.origin&&url.pathname.startsWith('/api/'))return window.ymmDirectApi(url.pathname+url.search,options||{});
    return shellFetch(input,options);
  };
})();