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
  function normalizeTrack(t){
    if(!t)return null;
    const a=(t.artists||[]).map(x=>({id:String(x.id||''),name:x.name||''}));
    const alb=t.albums&&t.albums[0]||{};
    let cover=String((t.coverUri||alb.coverUri||'')).replace('%%','400x400');if(cover&&!/^https?:\/\//.test(cover))cover='https://'+cover;
    return {id:String(t.id||''),title:t.title||'',artist:a.map(x=>x.name).join(', '),artistList:a,album:alb.title||'',albumId:alb.id?String(alb.id):'',durationMs:Number(t.durationMs||0),cover:cover};
  }
  async function uid(){const r=await yandex('/account/status');if(!r.ok)throw new Error('Не удалось получить аккаунт');return String(r.body.result.account.uid);}
  function formRequest(values){return {method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(values).toString()};}
  window.ymmDirectStream=async function(id){
    const r=await window.ymmDirect.streamInfo(String(id));
    return r&&r.ok?r.url:'';
  };
  window.ymmDirectApi=async function(path,opts){
    if(path.indexOf('/api/lyrics/custom')===0){
      const q=new URLSearchParams(path.split('?')[1]||''),id=q.get('id')||'',key='ymm.direct.lyrics.v1',bag=JSON.parse(localStorage.getItem(key)||'{}'),method=(opts&&opts.method)||'GET';
      if(method==='GET')return response(200,{ok:true,text:id?(bag[id]||null):null,items:id?undefined:bag});
      if(method==='DELETE'){delete bag[id];localStorage.setItem(key,JSON.stringify(bag));return response(200,{ok:true,deleted:true});}
      if(method==='POST'||method==='PUT'){const body=JSON.parse((opts&&opts.body)||'{}');if(body.text)bag[id]=String(body.text);else delete bag[id];localStorage.setItem(key,JSON.stringify(bag));return response(200,{ok:true,saved:true});}
    }
    if(path.indexOf('/api/lyrics/variants?')===0){
      const q=new URLSearchParams(path.split('?')[1]||''),id=q.get('id')||'';
      const r=await yandex('/tracks/'+encodeURIComponent(id)+'/lyrics'),x=r.body&&r.body.result||{};
      return response(r.status,{ok:r.ok,items:Array.isArray(x)?x:[x]});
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
      const r=await yandex('/rotor/stations/list'),items=r.body&&r.body.result||[];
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
      const t=await token();const uid=(await yandex('/account/status')).body?.result?.account?.uid||'';
      const r=await yandex('/users/'+encodeURIComponent(uid)+'/likes/tracks');
      const rows=(r.body&&r.body.result&&r.body.result.library&&r.body.result.library.tracks)||[];
      const ids=rows.map(x=>String(x.id||'')).filter(Boolean);
      if(!ids.length)return response(r.status,{ok:r.ok,items:[]});
      const tr=await yandex('/tracks',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'track-ids='+encodeURIComponent(ids.slice(0,300).join(','))+'&with-positions=true'});
      return response(tr.status,{ok:tr.ok,items:(tr.body&&tr.body.result||[]).map(normalizeTrack).filter(Boolean)});
    }
    if(path==='/api/playlists' || path.indexOf('/api/playlists?')===0){
      const t=await token();const uid=(await yandex('/account/status')).body?.result?.account?.uid||'';
      const r=await yandex('/users/'+encodeURIComponent(uid)+'/playlists/list');
      const items=(r.body&&r.body.result||[]).map(p=>({id:String(p.uid)+':'+String(p.kind),uid:String(p.uid),kind:String(p.kind),title:p.title||'',trackCount:Number(p.trackCount||0),visibility:p.visibility||'private'}));
      return response(r.status,{ok:r.ok,items});
    }
    if(path.indexOf('/api/history?')===0){
      const q=new URLSearchParams(path.split('?')[1]||''),offset=Number(q.get('offset')||0),limit=Number(q.get('limit')||20);
      const r=await yandex('/users/'+encodeURIComponent((await yandex('/account/status')).body?.result?.account?.uid||'')+'/history');
      const rows=(r.body&&r.body.result&&r.body.result.history)||[],items=rows.slice(offset,offset+limit).map(x=>normalizeTrack(x.track||x)).filter(Boolean);
      return response(r.status,{ok:r.ok,items,offset,nextOffset:offset+items.length,total:rows.length,hasMore:offset+items.length<rows.length});
    }
    if(path.indexOf('/api/entity/dislike?')===0 && (opts&&opts.method)==='POST'){
      const q=new URLSearchParams(path.split('?')[1]||''),type=q.get('type')||'track',id=q.get('id')||'';
      const r=await yandex('/users/'+encodeURIComponent((await yandex('/account/status')).body?.result?.account?.uid||'' )+'/dislikes/'+encodeURIComponent(type)+'/'+encodeURIComponent(id),{method:'POST'});
      return response(r.status,{ok:r.ok});
    }
    if(path==='/api/pins'){
      const r=await yandex('/users/'+encodeURIComponent((await yandex('/account/status')).body?.result?.account?.uid||'')+'/pins');
      return response(r.status,{ok:r.ok,items:r.body&&r.body.result||[]});
    }
    if(path==='/api/wave' || path.indexOf('/api/wave?')===0){
      const q=new URLSearchParams(path.split('?')[1]||''),station=q.get('station')||'user:onyourwave',queue=q.get('queue')||'';
      const r=await yandex('/rotor/stations/'+encodeURIComponent(station)+'/tracks?queue='+encodeURIComponent(queue));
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
      const r=await yandex('/tracks/'+encodeURIComponent(id)+'/lyrics');
      return response(r.status,{ok:r.ok,lyrics:r.body&&r.body.result||null});
    }
    return fetch(path,opts||{});
  };
})();