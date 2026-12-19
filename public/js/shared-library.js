/* Shared, read-only YMM library. Only the fixed owner repository is trusted. */
(function(root,factory){
  const value=factory();
  if(typeof module==='object'&&module.exports)module.exports=value;
  else root.ymmSharedLibrary=value;
})(typeof window==='undefined'?globalThis:window,function(){
  'use strict';
  const base='https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/';
  const valid=id=>/^u?\d{1,20}$/.test(String(id));
  const obj=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{};
  const text=(v,n=320)=>typeof v==='string'?v.slice(0,n):'';
  const empty=()=>({trackMetadata:new Map(),albumRenames:new Map(),artistRenames:new Map(),albumCovers:new Map(),albums:new Map(),tracks:new Map(),uploads:new Map(),renames:new Map(),covers:new Map()});
  let cache=null, expires=0, pending=null;
  const custom=id=>/^a\d{1,20}$/.test(String(id));
  const position=n=>Number.isSafeInteger(n)&&n>0?n:null;
  const stamp=a=>Date.parse(a.releaseDate)||Date.parse(String(a.year||''))||0;
  const newest=(a,b)=>stamp(b)-stamp(a);
  const own=(a,id)=>a.artistList.some(v=>v.id===id);
  function releases(c,id){
    return [...c.albums.values()].filter(a=>own(a,id)).map(({trackIds,...a})=>a);
  }
  function albumCover(raw,id,ext){
    const v=raw.albumCoverVersions?.[id];
    return base+'covers/albums/'+id+ext+(Number.isSafeInteger(v)&&v>0?'?v='+v:'');
  }
  function applyMetadata(t,c){
    if(Array.isArray(t.artistList)&&t.artistList.some(a=>c.artistRenames.has(String(a?.id)))){
      t.artistList=t.artistList.map(a=>({...a,name:c.artistRenames.get(String(a?.id))||a?.name}));
      t.artists=t.artistList.map(a=>a.name);
      t.artist=t.artists.join(', ');
      if(t.entityType==='album')t.subtitle=t.artist;
    }else if(!t.artistList?.length&&t.artistId&&c.artistRenames.has(String(t.artistId))){
      t.artist=c.artistRenames.get(String(t.artistId));
    }
    const track=t.durationMs!=null;
    const alias=c.albumRenames.get(String(track?t.albumId:t.id));
    if(alias){
      if(track)t.album=alias;
      else if(t.type==='album'||t.entityType==='album'||t.trackCount!=null||t.sharedAlbum||t.title&&t.artistList)t.title=alias;
    }
    const cover=c.albumCovers.get(String(track?t.albumId:t.id));
    if(cover&&(track?!t.customCover&&!c.covers.has(String(t.id)):
      (t.trackCount!=null||t.entityType==='album'||(t.title&&t.artistList))))t.cover=t.coverHd=cover;
  }
  function parseAlbums(c,raw){
    for(const [id,m] of Object.entries(obj(raw?.albums)).slice(0,30000)){
      if(!custom(id)||!text(m?.title).trim())continue;
      const artistList=(Array.isArray(m.artists)?m.artists:[]).slice(0,30)
        .filter(a=>/^\d{1,20}$/.test(String(a?.id))&&text(a.name).trim())
        .map(a=>({id:String(a.id),name:text(a.name)}));
      const artists=artistList.map(a=>a.name);
      const date=text(m.releaseDate);
      const releaseDate=/^\d{4}-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&
        new Date(date).toISOString().startsWith(date)?date:'';
      const cover=/^\.(png|jpe?g|webp)$/.test(text(m.cover))?albumCover(raw,id,m.cover):'';
      const trackIds=[...new Set((Array.isArray(m.trackIds)?m.trackIds:[]).filter(v=>
        (typeof v==='string'||Number.isSafeInteger(v))&&valid(v)).map(String))];
      c.albums.set(id,{id,title:text(m.title),artistList,artists,artist:artists.join(', '),artistId:artistList[0]?.id,
        type:['album','single','ep','compilation'].includes(m.type)?m.type:'album',releaseDate,
        year:releaseDate.slice(0,4),cover,coverHd:cover,explicit:!!m.explicit,trackIds,sharedAlbum:true});
    }
    const fallback=new Map();
    for(const t of c.uploads.values()){
      if(!c.albums.has(t.albumId))continue;
      if(!fallback.has(t.albumId))fallback.set(t.albumId,[]);
      fallback.get(t.albumId).push(t);
    }
    for(const a of c.albums.values()){
      const extra=(fallback.get(a.id)||[]).sort(byPosition);
      a.trackIds=[...new Set(a.trackIds.concat(extra.map(t=>t.id)))];
      for(const key of a.trackIds){
        const t=c.uploads.get(key);
        if(!t||(t.albumId&&t.albumId!==a.id))continue;
        t.albumId=a.id;t.album=a.title;t.releaseDate=a.releaseDate;t.year=a.year;
        if(!t.cover)t.cover=t.coverHd=a.cover;
      }
    }
  }
  const byPosition=(a,b)=>(a.discNumber||1)-(b.discNumber||1)||(a.trackNumber||Infinity)-(b.trackNumber||Infinity);
  function attachUploads(existing,extra,album){
    const keys=new Set(extra.map(t=>t.id));
    const rows=existing.filter(t=>!keys.has(String(t.id))||!t.sharedUpload);
    // Keep unnumbered legacy uploads at the end. Never reorder original tracks.
    const positions=new Map();
    for(const t of extra.sort(byPosition)){
      if(rows.some(row=>!row.sharedUpload&&String(row.id)===t.id))continue;
      const row={...t,album:album.title||t.album,cover:t.cover||album.cover,coverHd:t.coverHd||album.coverHd||album.cover};
      if(!t.trackNumber&&!t.discNumber){rows.push(row);continue;}
      const disc=t.discNumber||1;
      const start=rows.findIndex(x=>(x.discNumber||1)>=disc);
      const end=rows.findIndex(x=>(x.discNumber||1)>disc);
      const index=Math.max(positions.get(disc)||0,(t.trackNumber||Infinity)-1);
      const at=start<0?rows.length:Math.min(start+index,end<0?rows.length:end);
      rows.splice(at,0,row);
      positions.set(disc,at-(start<0?at:start)+1);
    }
    return rows;
  }
  async function trackList(c,ids,fetchTracks,local){
    const keys=ids.filter(k=>/^\d+$/.test(k));
    const rows=keys.length?await fetchTracks(keys):[];
    const index=new Map(rows.map(t=>[String(t.id),t]));
    return ids.map(k=>local(k)||c.uploads.get(k)||index.get(k)).filter(Boolean).map(t=>({...t}));
  }
  async function albumView(c,id,fetchTracks){
    const a=c.albums.get(id);
    if(!a)return {ok:false,error:'Альбом не найден'};
    const numeric=a.trackIds.filter(k=>/^\d+$/.test(k)), originals=new Map();
    for(let i=0;i<numeric.length;i+=50){
      const ids=numeric.slice(i,i+50);
      for(const t of await fetchTracks(ids))if(t)originals.set(String(t.id),t);
    }
    const items=[];
    for(const key of a.trackIds){
      const t=c.uploads.get(key)||originals.get(key);
      if(!t)continue;
      const copy={...t,albumId:id,album:a.title};
      if(!t.sharedUpload)copy.originalAlbumId=t.albumId||'';
      if(!t.cover||(t.sharedUpload&&!c.covers.has(key)))copy.cover=copy.coverHd=a.cover||t.cover;
      if(t.sharedUpload){
        copy.releaseDate=a.releaseDate;copy.year=a.year;
        copy.albumArtists=a.artists;copy.albumArtist=a.artist;
      }
      items.push(copy);
    }
    const {trackIds,...album}=a;
    album.trackCount=items.length;
    album.totalDurationMs=items.reduce((sum,t)=>sum+(Number(t.durationMs)||0),0);
    return decorate({ok:true,album,items},'/api/album?id='+id,c);
  }

  // Upstream sorts by year. Read through the boundary year before slicing,
  // so releases with different dates in that year stay on stable pages.
  async function discography(c,id,page,limit,read){
    const extra=releases(c,id);
    if(!extra.length)return null;
    const all=new Map(extra.map(a=>[a.id,a])),offset=page*limit,end=offset+limit;
    const seenPages=new Set();
    let more=true,total=0;
    for(let n=0;more;n++){
      const data=await read(n);
      if(!data?.ok)throw Error('Дискография недоступна');
      const rows=data.items||[];
      const signature=rows.map(a=>a?.id).join(',');
      if(signature&&seenPages.has(signature)){more=false;break;}
      seenPages.add(signature);
      for(const a of rows)if(a?.id)all.set(String(a.id),a);
      more=!!data.hasMore;total=data.total||0;
      if(all.size>end&&rows.length){
        const boundary=[...all.values()].sort(newest)[end-1];
        if(String(rows.at(-1).year||'')<String(boundary.year||''))break;
      }
      if(n>=999)throw Error('Слишком много страниц дискографии');
    }
    const sorted=[...all.values()].sort(newest);
    return {ok:true,items:sorted.slice(offset,end),offset,nextOffset:Math.min(end,sorted.length),
      limit,hasMore:more||sorted.length>end,total:more&&total?total+extra.length:sorted.length};
  }
  function parse(raw){
    const c=empty();
    for(const [id,m] of Object.entries(obj(raw?.tracks)).slice(0,30000)){
      if(!valid(id)||!m||typeof m!=='object'||Array.isArray(m))continue;
      c.tracks.set(id,{id,title:text(m.title),artist:text(m.artist||m.artists),durationMs:Math.max(0,Math.min(86400000,Number(m.durationMs)||0)),enabled:m.enabled!==false,url:base+'tracks/'+id});
    }
    for(const [id,name] of Object.entries(obj(raw?.renames)).slice(0,30000)){
      if(valid(id)&&text(name).trim())c.renames.set(id,text(name));
    }
    const version=v=>Number.isSafeInteger(v)&&v>0?'?v='+v:'';
    for(const [id,extension] of Object.entries(obj(raw?.covers)).slice(0,30000)){
      if(valid(id)&&typeof extension==='string'&&/^\.(?:png|jpe?g|webp)$/.test(extension))c.covers.set(id,base+'covers/'+id+extension+version(raw.trackCoverVersions?.[id]));
    }
    for(const [id,m] of Object.entries(obj(raw?.trackMetadata)).slice(0,30000)){
      if(!/^\d{1,20}$/.test(id)||!m)continue;
      const fields={};
      if(typeof m.explicit==='boolean')fields.explicit=m.explicit;
      const artists=(Array.isArray(m.artists)?m.artists:[]).slice(0,30)
        .filter(a=>/^\d{1,20}$/.test(a?.id)&&text(a.name).trim())
        .map(a=>({id:String(a.id),name:text(a.name)}));
      if(artists.length)Object.assign(fields,{artistList:artists,artistId:artists[0].id,
        artists:artists.map(a=>a.name),artist:artists.map(a=>a.name).join(', ')});
      c.trackMetadata.set(id,fields);
    }
    for(const [id,m] of Object.entries(obj(raw?.uploads)).slice(0,30000)){
      if(!/^u\d{1,20}$/.test(id)||!m||typeof m!=='object'||!c.tracks.get(id)?.enabled)continue;
      const artists=(Array.isArray(m.artists)?m.artists:[]).slice(0,30).filter(a=>a&&typeof a==='object').map(a=>({id:/^\d{1,20}$/.test(String(a.id))?String(a.id):'',name:text(a.name)}));
      const cover=c.covers.get(id)||'';
      c.uploads.set(id,{id,title:c.renames.get(id)||text(m.title)||c.tracks.get(id).title||id,artist:text(m.artistName||m.artist)||artists.map(a=>a.name).join(', '),artistList:artists,artistId:artists[0]?.id||null,album:text(m.album)||'Загруженное',trackNumber:position(m.trackNumber),discNumber:position(m.discNumber),albumId:/^a?\d{1,20}$/.test(String(m.albumId))?String(m.albumId):null,durationMs:Math.max(0,Math.min(86400000,Number(m.durationMs)||c.tracks.get(id).durationMs||0)),explicit:!!m.explicit,cover,coverHd:cover,available:true,uploaded:true,sharedUpload:true});
    }
    for(const [id,title] of Object.entries(obj(raw?.albumRenames))){
      if(/^a?\d{1,20}$/.test(id)&&text(title).trim())c.albumRenames.set(id,text(title).trim());
    }
    for(const [id,name] of Object.entries(obj(raw?.artistRenames))){
      if(/^\d{1,20}$/.test(id)&&text(name,160).trim())c.artistRenames.set(id,text(name,160).trim());
    }
    for(const [id,ext] of Object.entries(obj(raw?.albumCovers))){
      if(/^\d{1,20}$/.test(id)&&typeof ext==='string'&&/^\.(png|jpe?g|webp)$/.test(ext))
        c.albumCovers.set(id,albumCover(raw,id,ext));
    }
    parseAlbums(c,raw);
    for(const row of [...c.albums.values(),...c.uploads.values()])applyMetadata(row,c);
    return c;
  }
  async function load(){
    if(cache&&Date.now()<expires)return cache;
    if(pending)return pending;
    pending=(async()=>{
      try{
        const response=await fetch(base+'custom_tracks.json?v='+Math.floor(Date.now()/30000),{redirect:'error',signal:AbortSignal.timeout(12000),cache:'no-cache',headers:{Accept:'application/json'}});
        if(!response.ok)throw Error('HTTP '+response.status);
        if(Number(response.headers.get('content-length')||0)>2097152)throw Error('catalog size');
        const body=await response.text();
        if(body.length>2097152)throw Error('catalog size');
        cache=parse(JSON.parse(body));expires=Date.now()+30000;
      }catch(_){cache=cache||empty();expires=Date.now()+30000;}
      return cache;
    })().finally(()=>{pending=null;});
    return pending;
  }
  async function audio(id){
    if(!valid(id))return '';
    const c=await load(),track=c.tracks.get(String(id));
    return track?.enabled?track.url:'';
  }
  // Numeric parent covers are only fetched for visible shared uploads. Use
  // the existing album request cache, without catalog-wide prefetches.
  async function fillParentCovers(rows,read){
    const groups=new Map();
    for(const t of rows){
      if(!groups.has(t.albumId))groups.set(t.albumId,[]);
      groups.get(t.albumId).push(t);
    }
    const pending=groups.entries();
    async function worker(){
      for(const [id,tracks] of pending){
        try{
          const parent=await read(id);
          if(!parent?.cover)continue;
          for(const t of tracks){
            t.cover=parent.cover;t.coverHd=parent.coverHd||parent.cover;
            if(parent.title)t.album=parent.title;
          }
        }catch(_){/* Missing parent metadata must not block playback. */}
      }
    }
    await Promise.all(Array.from({length:Math.min(groups.size,4)},worker));
  }
  function decorate(data,path,c,missingCovers){
    if(!data||typeof data!=='object')return data;
    const url=new URL(path,'http://localhost'),p=url.pathname,id=url.searchParams.get('id')||'';
    const items=[...c.uploads.values()];
    const merge=(existing,extra)=>{const a=Array.isArray(existing)?existing:[],seen=new Set(a.map(t=>String(t?.id)));return a.concat(extra.filter(t=>!seen.has(String(t.id))).map(t=>({...t})));};
    const prepend=(existing,extra)=>{const a=Array.isArray(existing)?existing:[],keys=new Set(extra.map(t=>String(t.id)));return extra.map(t=>({...t})).concat(a.filter(t=>!keys.has(String(t?.id))));};
    const getUpload=key=>c.uploads.get(key);
    const normalize=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/ё/g,'е');
    const words=v=>normalize(v).split(/\s+/).filter(Boolean);
    const search=(list=items)=>{
      const q=words(url.searchParams.get('q'));
      return q.length?list.filter(t=>{
        const hay=normalize([t.title,t.artist,...t.artistList.map(a=>a.name)].join(' '));
        return q.every(word=>hay.includes(word));
      }):[];
    };
    if((p==='/api/track'||p==='/api/track/info')&&getUpload(id)&&!data.track){data={ok:true,track:{...getUpload(id)},credits:[]};}
    if(data.ok!==false){
      if(p==='/api/uploaded')data.items=merge(data.items,items);
      if(p==='/api/mytracks'){
        const replacements=[...c.tracks.values()].filter(t=>/^\d+$/.test(t.id)).map(t=>({
          id:t.id,title:'Трек #'+t.id,artist:'',durationMs:t.durationMs,available:t.enabled,
          sharedReplacement:true,replaced:true,replacementEnabled:t.enabled,catalogMetadataMissing:true
        }));
        data.items=merge(data.items,replacements);
      }
      const matches=()=>{
        const rows=search([...c.albums.values()]).sort(newest).map(({trackIds,...a})=>a);
        const existing=new Set((data.albums||data.items||[]).map(a=>String(a.id)));
        const query=words(url.searchParams.get('q'));
        for(const [id,title] of c.albumRenames){
          if(custom(id)||existing.has(id)||!query.length||!query.every(w=>normalize(title).includes(w)))continue;
          rows.push({id,title,entityType:'album',aliasHit:true});
        }
        return rows;
      };
      const albumRows=p==='/api/searchall'?data.albums:p==='/api/artist'?data.info?.albums:
        p==='/api/artist/albums'||(p==='/api/search'&&url.searchParams.get('type')==='album')?data.items:
        p==='/api/album'?[data.album]:[];
      for(const row of albumRows||[])if(row&&c.albumRenames.has(String(row.id)))row.title=c.albumRenames.get(String(row.id));
      if(p==='/api/searchall')data.albums=prepend(data.albums,matches());
      if(p==='/api/search'&&url.searchParams.get('type')==='album'&&!Number(url.searchParams.get('page')))data.items=prepend(data.items,matches());
      if(p==='/api/artist'&&data.info){
        const extra=releases(c,id);
        if(extra.length)data.info.albums=prepend(data.info.albums,extra).sort(newest);
      }
      if(p==='/api/searchall')data.tracks=prepend(data.tracks,search());
      if(p==='/api/search'&&(!url.searchParams.get('type')||url.searchParams.get('type')==='track')&&Number(url.searchParams.get('page')||0)===0)data.items=prepend(data.items,search());
      if(p==='/api/tracks')data.items=merge(data.items,(url.searchParams.get('ids')||'').split(',').map(getUpload).filter(Boolean));
      if(p==='/api/album'&&data.album&&!custom(id))data.items=attachUploads(data.items||[],items.filter(t=>t.albumId===id),data.album);
      const artistItems=()=>items.filter(t=>t.artistList.some(a=>a.id===id)).reverse();
      if(p==='/api/artist'&&data.info)data.info.popularTracks=prepend(data.info.popularTracks,artistItems());
      if(p==='/api/artist/tracks'&&Number(url.searchParams.get('page')||0)===0){
        const original=Array.isArray(data.items)?data.items:[],extra=artistItems();
        if(extra.length&&data.nextOffset==null)data.nextOffset=original.length;
        data.items=prepend(original,extra);
      }
    }
    const artistRows=[data.info?.artist,...(data.info?.similar||[]),...(Array.isArray(data.artists)?data.artists:[])];
    if(p==='/api/collection/artists'||p==='/api/search'&&url.searchParams.get('type')==='artist')artistRows.push(...(data.items||[]));
    for(const a of artistRows)if(a&&c.artistRenames.has(String(a.id)))a.name=c.artistRenames.get(String(a.id));
    if((p==='/api/searchall'||(p==='/api/search'&&url.searchParams.get('type')==='artist'))&&!Number(url.searchParams.get('page'))){
      const q=words(url.searchParams.get('q')),key=p==='/api/searchall'?'artists':'items';
      const hits=[...c.artistRenames].filter(([,name])=>q.length&&q.every(w=>normalize(name).includes(w)))
        .map(([id,name])=>({id,name})).filter(a=>!data[key]?.some(x=>String(x.id)===a.id));
      if(hits.length)data[key]=prepend(data[key],hits);
    }
    const seen=new WeakSet();
    function visit(t){
      if(!t||typeof t!=='object'||seen.has(t))return;seen.add(t);
      if(t.id!=null&&Object.prototype.hasOwnProperty.call(t,'durationMs')){
        const key=String(t.id),up=c.uploads.get(key),rep=c.tracks.get(key);
        if(!t.uploaded&&c.trackMetadata.has(key))Object.assign(t,c.trackMetadata.get(key));
        if(up&&!t.uploaded)Object.assign(t,up);
        if(!t.renamed&&c.renames.has(key)){t.title=c.renames.get(key);t.renamed=true;}
        if(!t.customCover&&c.covers.has(key)){t.cover=t.coverHd=c.covers.get(key);t.customCover=true;}
        if(missingCovers&&p!=='/api/album'&&t.sharedUpload&&!t.cover&&/^\d+$/.test(t.albumId))missingCovers.push(t);
        if(rep?.enabled&&!t.uploaded){t.sharedReplacement=true;if(!t.replaced){t.replaced=true;t.replacementEnabled=true;}t.available=true;}
      }
      applyMetadata(t,c);
      for(const value of Object.values(t))if(value&&typeof value==='object')visit(value);
    }
    visit(data);return data;
  }
  const relevant=path=>/^\/api\/(?:track(?:\/info)?|tracks|search(?:all)?|artist(?:\/(?:tracks|albums))?|album|pins|uploaded|mytracks|collection\/(?:albums|artists)|library|playlist|wave|history|feed|chart|similar)(?:\?|$)/.test(path);
  function cachedChanges(id){
    if(!cache)return null;
    return {uploaded:cache.uploads.has(id),audio:!!cache.tracks.get(id)?.enabled,
      renamed:cache.renames.has(id),cover:cache.covers.has(id)};
  }
  return {custom,fillParentCovers,trackList,albumView,discography,parse,load,audio,decorate,relevant,cachedChanges};
});
