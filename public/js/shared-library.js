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
  const empty=()=>({albumTrackRefs:new Map(),artistCards:new Map(),albumTrackDiscs:new Map(),trackMetadata:new Map(),albumRenames:new Map(),artistRenames:new Map(),albumCovers:new Map(),albums:new Map(),tracks:new Map(),uploads:new Map(),renames:new Map(),covers:new Map()});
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
    // Album IDs and artist IDs occupy separate namespaces. Artist rows can
    // have a trackCount too; it does not make an artist an album.
    if(t.entityType==='artist'||(t.name&&!t.title&&t.durationMs==null))return;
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
      const discs=new Map(),assignments=obj(m.trackDiscs);
      for(const key of trackIds){const disc=position(assignments[key]);if(disc)discs.set(key,disc);}
      if(discs.size)c.albumTrackDiscs.set(id,discs);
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
  const refDisc=t=>t.ymmAlbumReference?t.ymmReferenceDisc:(t.discNumber||1);
  const refPosition=t=>t.ymmAlbumReference?(t.ymmReferencePosition||Infinity):(t.trackNumber||Infinity);
  function attachUploads(existing,extra,album,refs=[]){
    const keys=new Set(extra.map(t=>t.id));
    const rows=existing.filter(t=>!keys.has(String(t.id))||!t.sharedUpload);
    // Keep unnumbered legacy uploads at the end. Never reorder original tracks.
    const positions=new Map();
    for(const t of refs.length?refs.concat(extra).sort((a,b)=>refDisc(a)-refDisc(b)||refPosition(a)-refPosition(b)):extra.sort(byPosition)){
      if(rows.some(row=>!row.sharedUpload&&String(row.id)===t.id))continue;
      // A reference is the original catalog track, not a recording owned by
      // the destination album. Leave its source album, artists and artwork intact.
      const row=t.ymmAlbumReference?{...t}:{...t,album:album.title||t.album,cover:t.cover||album.cover,coverHd:t.coverHd||album.coverHd||album.cover};
      if(!t.ymmAlbumReference&&!t.trackNumber&&!t.discNumber){rows.push(row);continue;}
      const disc=refDisc(t);
      const start=rows.findIndex(x=>refDisc(x)>=disc);
      const end=rows.findIndex(x=>refDisc(x)>disc);
      const index=Math.max(positions.get(disc)||0,refPosition(t)-1);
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
    const items=[],counts=new Map(),discs=c.albumTrackDiscs.get(id);
    for(const key of a.trackIds){
      const t=c.uploads.get(key)||originals.get(key);
      if(!t)continue;
      const copy={...t,albumId:id,album:a.title};
      if(!a.inheritedAlbum){
        // The uploader's trackIds order is authoritative, even if the linked
        // Yandex track was number 17 on disc 3 of its original album.
        const disc=discs?.get(key)||(t.sharedUpload&&t.albumId===id&&position(t.discNumber))||1;
        copy.discNumber=disc;copy.trackNumber=(counts.get(disc)||0)+1;
        counts.set(disc,copy.trackNumber);
      }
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
      let data;
      try{data=await read(n);}catch(error){if(!c.artistCards.has(id))throw error;}
      if(!data?.ok){
        if(!c.artistCards.has(id)||data?.authRequired||data?.error==='auth')throw Error('Дискография недоступна');
        more=false;break;
      }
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
  // These are the catalog's own ID ranges in the fork's list_v2, not IDs
  // from Yandex. Store uploads as u… and releases as a… just like YMM's
  // other uploads. In particular, do not send them as likes or listening
  // history to Yandex. Original numeric IDs used for replacements stay put.
  const virtualTrack=id=>/^600000001\d{6}$/.test(String(id));
  const virtualAlbum=id=>/^200000\d{4}$/.test(String(id));
  const numericId=id=>(typeof id==='string'||Number.isSafeInteger(id))&&/^\d{1,20}$/.test(String(id));
  const forkStorage=/^(?:https:\/\/)?(raw\.githubusercontent\.com\/fcensor-data\/FkCensorData_(?:0[1-9]|[1-9]\d)\/(?:refs\/heads\/)?main\/tracks\/)%%$/;
  const officialAlbum=id=>/^[1-9]\d{0,19}$/.test(String(id))&&!virtualAlbum(id);
  const officialTrack=id=>/^[1-9]\d{0,19}$/.test(String(id))&&!virtualTrack(id);
  function parseAlbumReferences(c,raw){
    // Only numeric catalog IDs and positions. No titles, media, URLs or
    // availability assertions from the public owner manifest are trusted.
    for(const [aid,list] of Object.entries(obj(raw?.albumTrackRefs)).slice(0,10000)){
      if(!officialAlbum(aid)||!Array.isArray(list))continue;
      const seen=new Set(),refs=[];
      for(const row of list.slice(0,100)){
        const id=typeof row?.trackId==='string'?row.trackId:'',disc=row?.discNumber,at=row?.trackNumber;
        if(!officialTrack(id)||seen.has(id)||!Number.isSafeInteger(disc)||disc<1||disc>999||
          !(at==null||Number.isSafeInteger(at)&&at>=1&&at<=9999))continue;
        seen.add(id);refs.push({trackId:id,discNumber:disc,trackNumber:at??null});
      }
      if(refs.length)c.albumTrackRefs.set(aid,refs);
    }
  }
  async function resolveAlbumReferences(data,aid,c,fetchTracks){
    aid=String(aid);const refs=c.albumTrackRefs?.get(aid)||[];
    if(!refs.length||!data?.ok||String(data.album?.id)!==aid||data.album.upcoming||data.album.incomplete||data.album.available===false||!Array.isArray(data.items))return data;
    const present=new Set(data.items.map(t=>String(t?.id))),wanted=refs.filter(r=>!present.has(r.trackId));
    if(!wanted.length)return data;
    const originals=new Map();
    // Only the visible album, at most two batches of 50. Obtain the catalog's
    // current availability via the same authenticated metadata API, not from
    // a manifest, local audio, or an alternate source.
    for(let i=0;i<wanted.length;i+=50){
      const ids=wanted.slice(i,i+50).map(r=>r.trackId),allowed=new Set(ids);
      try{for(const t of await fetchTracks(ids)||[]){
        if(!t||!allowed.has(String(t.id))||t.catalogAvailable!==true||t.available!==true||!t.title||t.uploaded||t.sharedUpload)continue;
        originals.set(String(t.id),t);
      }}catch(_){/* An unavailable reference must not block the genuine release. */}
    }
    const resolved=wanted.flatMap(r=>{const t=originals.get(r.trackId);return t?[{...t,ymmAlbumReference:true,ymmReferenceAlbumId:aid,ymmReferenceDisc:r.discNumber,ymmReferencePosition:r.trackNumber}]:[];});
    if(resolved.length){
      const isAttached=t=>!!(t?.uploaded||t?.sharedUpload)&&String(t.albumId)===aid&&/^u\d+$/.test(String(t.id));
      const own=data.items.filter(isAttached),official=data.items.filter(t=>!isAttached(t));
      data.items=attachUploads(official,own,data.album,resolved);
    }
    data.album={...data.album,ymmReferenceCount:resolved.length,ymmReferenceUnavailableCount:wanted.length-resolved.length};
    return data;
  }
  function forkCover(uri){
    const value=text(uri,800).replace(/^https:\/\//,'');
    if(/^raw\.githubusercontent\.com\/(?:fcensor-data\/FkCensorData|thetunix\/FkCensorDataYMM)\/(?:refs\/heads\/)?main\/covers\/\d{1,20}\.(?:png|jpe?g|webp)$/.test(value))return 'https://'+value;
    if(/^avatars\.yandex\.net\/get-music-content\/[\w.-]+\/[\w.-]+\/(?:%%|\d{2,4}x\d{2,4})$/.test(value))return 'https://'+value.replace('%%','600x600');
    return '';
  }
  function forkArtists(rows){
    return (Array.isArray(rows)?rows:[]).slice(0,30)
      .filter(a=>numericId(a?.id)&&text(a?.name).trim()).map(a=>({id:String(a.id),name:text(a.name).trim()}));
  }
  function addInherited(c,raw){
    for(const src of (Array.isArray(raw?.sources)?raw.sources:[]).slice(0,100)){
      const metadata=obj(src?.tracks),accepted=new Set();
      for(const store of (Array.isArray(src?.tracksStorages)?src.tracksStorages:[]).slice(0,256)){
        const template=forkStorage.exec(text(store?.urlTemplate,300));
        if(!template)continue;
        function add(key,storageId,entry){
          if(!virtualTrack(key)||String(key)!==String(storageId)||!numericId(key)||accepted.size>=30000)return;
          const sourceId=String(key),id='u'+sourceId,m=metadata[sourceId];
          if(!m||!text(m.title).trim()||c.tracks.has(id))return;
          const artistList=forkArtists(m.artists);
          if(!artistList.length)return;
          const durationMs=Math.max(0,Math.min(86400000,Number(entry?.durationMs)||Number(m.durationMs)||0));
          const title=text(m.title).trim(),artists=artistList.map(a=>a.name),artist=artists.join(', '),cover=forkCover(m.coverUri);
          const track={id,sourceId,title,artist,artists,artistList,artistId:artistList[0].id,
            album:'Загруженное',albumId:null,trackNumber:null,discNumber:null,durationMs,
            cover,coverHd:cover,available:true,uploaded:true,sharedUpload:true,inheritedUpload:true};
          if(typeof m.explicit==='boolean'||m.contentWarning==='explicit')track.explicit=m.explicit===true||m.contentWarning==='explicit';
          c.tracks.set(id,{id,title,artist,durationMs,enabled:true,url:'https://'+template[1]+sourceId});
          c.uploads.set(id,track);accepted.add(id);
        }
        for(const entry of (Array.isArray(store.trackIds)?store.trackIds:[]).slice(0,30000)){
          const id=typeof entry==='object'?entry?.id:entry;add(id,id,entry);
        }
        for(const [id,target] of Object.entries(obj(store.tracks)).slice(0,30000))add(id,typeof target==='object'?target?.id:target,target);
      }
      for(const [key,album] of Object.entries(obj(src?.albums)).slice(0,30000)){
        if(!numericId(key)||!Array.isArray(album?.volumes))continue;
        const synthetic=virtualAlbum(key),id=synthetic?'a'+key:key,cover=forkCover(album.coverUri),title=text(album.title);
        const artistList=forkArtists(album.artists),artists=artistList.map(a=>a.name);
        // Prefer an existing owner album. Never hijack an ordinary numeric
        // Yandex release or synthesize missing audio from metadata alone.
        if(synthetic&&(c.albums.has(id)||!title||!artistList.length))continue;
        const date=text(album.releaseDate).slice(0,10),releaseDate=/^\d{4}-\d{2}-\d{2}$/.test(date)?date:'';
        const trackIds=[],seen=new Set();
        for(const [disc,volume] of album.volumes.slice(0,100).entries()){
          if(!Array.isArray(volume))continue;
          for(const [index,row] of volume.slice(0,3000).entries()){
            const n=row?.id;if(!numericId(n))continue;
            const key=virtualTrack(n)?'u'+n:String(n);
            if(seen.has(key)||virtualTrack(n)&&!accepted.has(key))continue;
            seen.add(key);trackIds.push(key);
            const t=accepted.has(key)&&c.uploads.get(key);
            if(!t||t.albumId)continue;
            t.albumId=id;t.album=title||t.album;t.discNumber=disc+1;t.trackNumber=index+1;
            t.year=releaseDate.slice(0,4);t.releaseDate=releaseDate;
            if(!t.cover)t.cover=t.coverHd=cover;
          }
        }
        if(synthetic&&!c.albums.has(id)&&trackIds.some(k=>accepted.has(k)))c.albums.set(id,{id,sourceId:key,title,artistList,artists,artist:artists.join(', '),
          artistId:artistList[0]?.id,cover,coverHd:cover,releaseDate,year:releaseDate.slice(0,4),trackIds,trackCount:trackIds.length,
          type:text(album.type)||'album',sharedAlbum:true,inheritedAlbum:true});
      }
      const profiles=obj(src?.artists);
      for(const key of accepted){
        const t=c.uploads.get(key);
        for(const a of t.artistList){
          let card=c.artistCards.get(a.id);
          if(!card){
            const profile=obj(profiles[a.id]),featured=Object.hasOwn(profiles,a.id);
            const popular=Array.isArray(profile.__fckCensor?.popular)?profile.__fckCensor.popular:[];
            card={id:a.id,name:a.name,cover:'',trackCount:0,featured,
              order:new Map(popular.slice(0,3000).map((id,i)=>['u'+id,i]))};
            c.artistCards.set(a.id,card);
          }
          card.trackCount++;
        }
      }
    }
  }
  // Explicit owner credits are valid identities too, even when the upstream
  // artist page is archived. Don't invent IDs from names or treat a file count
  // as an audience. Leave the existing featured cards/verified portraits alone.
  function indexOwnerCredits(c){
    function register(row,isTrack){
      const seen=new Set();
      for(const a of row.artistList||[]){
        if(!numericId(a?.id)||!a.name?.trim()||seen.has(a.id))continue;
        seen.add(a.id);
        let card=c.artistCards.get(a.id);
        if(!card){
          card={id:a.id,name:a.name,cover:'',trackCount:0,featured:false,order:new Map()};
          c.artistCards.set(a.id,card);
        }
        if(isTrack)card.trackCount++;
      }
    }
    for(const t of c.uploads.values())if(!t.inheritedUpload)register(t,true);
    for(const al of c.albums.values())if(!al.inheritedAlbum)register(al,false);
  }
  // Credits establish identity only. A release jacket (also copied to tracks in
  // parseAlbums) is never an artist portrait. Read explicitly artist-scoped
  // metadata separately so adding/reordering albums cannot change the image.
  function indexArtistPortraits(c,raw,inherited){
    const sources=Array.isArray(inherited?.sources)?inherited.sources.slice(0,100):[];
    for(const profiles of [raw?.artists,...sources.map(s=>s?.artists)]){
      for(const [id,p] of Object.entries(obj(profiles)).slice(0,30000)){
        const card=c.artistCards.get(id);if(!card||card.cover||!p)continue;
        card.cover=forkCover(p.coverUri||p.cover?.uri);
      }
    }
  }
  const artistRow=({id,name,cover,trackCount})=>({id,name,cover,trackCount,entityType:'artist'});
  function parse(raw,inherited){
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
    parseAlbumReferences(c,raw);
    parseAlbums(c,raw);
    addInherited(c,inherited);
    indexOwnerCredits(c);
    indexArtistPortraits(c,raw,inherited);
    for(const row of [...c.albums.values(),...c.uploads.values()])applyMetadata(row,c);
    return c;
  }
  // The fork's large inherited index changes far less often than owner edits.
  // Refresh independently; a failed fetch must never wipe the other catalog.
  const ownedFile={name:'custom_tracks.json',ttl:30000,next:0,raw:null,checkedAt:0};
  const inheritedFile={name:'list_v2.json',ttl:6*60*60*1000,next:0,raw:null};
  // Two public JSON manifests only. Never persist an API response, token,
  // user data or audio here. Storage may be disabled or full in a WebView.
  const snapshotKey=file=>'ymm.public-library.v1.'+file.name;
  function decode(file,body){
    if(typeof body!=='string'||!body.length||body.length>2097152)throw Error('catalog size');
    const raw=JSON.parse(body);
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||file===inheritedFile&&!Array.isArray(raw.sources))throw Error('invalid catalog');
    return raw;
  }
  function restore(file,now){
    if(file.restored)return;file.restored=true;
    try{
      const data=window.localStorage.getItem(snapshotKey(file));
      if(!data||data.length>2097152+32)return;
      const cut=data.indexOf('\n'),at=Number(data.slice(0,cut));
      if(cut<1||cut>24||!Number.isSafeInteger(at)||at<=0)return;
      const body=data.slice(cut+1);
      file.raw=decode(file,body);file.checkedAt=at<=now?at:0;file.next=at<=now?at+file.ttl:0;
    }catch(_){/* A bad or unavailable snapshot must not block a live read. */}
  }
  async function refresh(file){
    const now=Date.now();restore(file,now);if(now<file.next)return;
    try{
      const response=await fetch(base+file.name+'?v='+Math.floor(now/file.ttl),{redirect:'error',signal:AbortSignal.timeout(12000),cache:'no-cache',credentials:'omit',headers:{Accept:'application/json'}});
      if(!response.ok||Number(response.headers.get('content-length')||0)>2097152)throw Error('catalog unavailable');
      const body=await response.text(),raw=decode(file,body),at=Date.now();
      file.raw=raw;file.checkedAt=at;file.next=at+file.ttl;
      try{window.localStorage.setItem(snapshotKey(file),at+'\n'+body);}catch(_){/* Keep in-memory cache. */}
    }catch(_){file.next=Date.now()+Math.min(60000,file.ttl);}
  }
  async function load(){
    if(cache&&Date.now()<expires)return cache;
    if(pending)return pending;
    pending=Promise.all([refresh(ownedFile),refresh(inheritedFile)]).then(()=>{
      cache=parse(ownedFile.raw,inheritedFile.raw);expires=Math.min(ownedFile.next,inheritedFile.next);
      return cache;
    }).finally(()=>{pending=null;});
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
  // Dated, public artist-profile observations. Not a live API and never reused as
  // Yandex popularity, listening history, availability or audio source. No Spotify
  // requests, credentials or user identifiers are sent when visiting an artist.
  const faceSnapshot={
    artistId:'5330511',name:'FACE',source:'Spotify',checkedOn:'2026-12-23',
    url:'https://open.spotify.com/artist/2z20q6EEfm6w6PiIKsgtb3',listeners:1584305,
    // Public Popular section in its displayed order (not sorted by lifetime streams).
    // Each recording was cross-checked against the fork's artist, title and duration.
    top:[
      ['u600000001000064','ЛАБИРИНТ',169,74015805],
      ['u600000001000046','ПОДРУГА ПОДРУГ',164,41655574],
      ['u600000001000085','Forever Young',191,22924779],
      ['u600000001000091','ЮМОРИСТ',143,58242094], // Original Motion Picture Soundtrack
      ['u600000001000049','СПАСАТЕЛЬНЫЙ КРУГ',153,48684720]
    ]
  };
  function decorateArtistSnapshot(info,id,c){
    const s=faceSnapshot,a=info.artist;
    if(id!==s.artistId||String(a?.id)!==id||a.name?.trim().toUpperCase()!==s.name)return;
    const upstream=(info.popularTracks||[]).some(t=>t&&numericId(t.id)&&!virtualTrack(t.id)&&
      !t.uploaded&&!t.replaced&&!t.sharedReplacement&&t.available!==false&&t.title);
    const source={source:s.source,url:s.url,checkedOn:s.checkedOn};
    const listeners=typeof a.listeners==='number'||typeof a.listeners==='string'?Number(a.listeners):NaN;
    // FACE's empty/archived upstream page sometimes reports exactly 1. Do not
    // erase that raw value or interpret a real audience of one on other profiles.
    delete a.audienceSnapshot;delete info.libraryChart;
    if(!Number.isSafeInteger(listeners)||listeners<1||(listeners===1&&!upstream))a.audienceSnapshot={...source,count:s.listeners};
    if(upstream)return;
    const tracks=[];
    for(const [key,title,seconds,streams] of s.top){
      const t=c.uploads.get(key),record=c.tracks.get(key);
      if(!t?.inheritedUpload||t.available===false||!record?.enabled||record.title!==title||
        !t.artistList?.some(x=>x.id===id&&x.name?.toUpperCase()===s.name)||!t.durationMs||Math.abs(t.durationMs/1000-seconds)>2)continue;
      tracks.push({...t,spotifyPlays:streams});
    }
    info.libraryChart={...source,tracks};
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
    const card=c.artistCards.get(id),firstPage=!Number(url.searchParams.get('page')||0);
    const artistHits=()=>{
      const q=words(url.searchParams.get('q'));
      return q.length?[...c.artistCards.values()].filter(a=>q.every(w=>normalize(c.artistRenames.get(a.id)||a.name).includes(w))).map(artistRow):[];
    };
    const artistSearch=p==='/api/searchall'||(p==='/api/search'&&url.searchParams.get('type')==='artist');
    if(!data.authRequired&&!/^(?:auth|unauthorized|forbidden)$/i.test(String(data.error||''))){
      if(card&&p==='/api/artist'){
        if(!data.info?.artist?.name){
          if(data.ok===false)data={ok:true,info:data.info};
          data.info=data.info||{};
          const partial=data.info.artist||{};
          data.info.artist={...artistRow(card),photos:[],...partial,id:card.id,name:card.name,cover:partial.cover||card.cover};
        }
        else if(!data.info.artist.cover&&card.cover)data.info.artist.cover=card.cover;
      }
      if(card&&data.ok===false&&['/api/artist/tracks','/api/artist/albums'].includes(p))
        data={ok:true,items:[],hasMore:false,nextOffset:0};
      if(data.ok===false&&firstPage&&artistSearch&&artistHits().length)data={ok:true};
    }
    if(data.ok!==false){
      if(p==='/api/uploaded'){
        data.items=merge(data.items,items);
        data.artists=[...c.artistCards.values()].filter(a=>a.featured).map(artistRow);
      }
      if(artistSearch&&firstPage){
        const key=p==='/api/searchall'?'artists':'items',old=new Map((data[key]||[]).map(a=>[String(a.id),a]));
        const hits=artistHits().map(a=>{
          const upstream=old.get(a.id);
          // If only the library supplied a photo, visible cards may still
          // resolve the canonical profile by this exact artist ID.
          return {...a,...upstream,cover:upstream?.cover||a.cover,...(!upstream?.cover&&a.cover?{libraryPortrait:true}:{})};
        });
        if(hits.length)data[key]=prepend(data[key],hits);
      }
      if(p==='/api/mytracks'){
        const replacements=[...c.tracks.values()].filter(t=>/^\d+$/.test(t.id)).map(t=>({
          id:t.id,title:'Трек #'+t.id,artist:'',durationMs:t.durationMs,available:t.enabled,
          sharedReplacement:true,sharedReplacementEnabled:t.enabled,replaced:true,replacementEnabled:t.enabled,catalogMetadataMissing:true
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
      const artistItems=()=>{
        const rows=items.filter(t=>t.artistList.some(a=>a.id===id));
        const recent=rows.filter(t=>!t.inheritedUpload).reverse();
        const inherited=rows.filter(t=>t.inheritedUpload);
        if(card?.order.size)inherited.sort((a,b)=>(card.order.get(a.id)??Infinity)-(card.order.get(b.id)??Infinity));
        return recent.concat(inherited);
      };
      if(p==='/api/artist'&&data.info){
        decorateArtistSnapshot(data.info,id,c);
        data.info.popularTracks=prepend(data.info.popularTracks,artistItems());
      }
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
        if(missingCovers&&p!=='/api/album'&&(!t.inheritedUpload||p==='/api/track'||p==='/api/track/info')&&t.sharedUpload&&!t.cover&&/^\d+$/.test(t.albumId))missingCovers.push(t);
        if(rep?.enabled&&!t.uploaded){t.sharedReplacement=true;t.sharedReplacementEnabled=true;if(!t.replaced){t.replaced=true;t.replacementEnabled=true;}t.available=true;}
      }
      applyMetadata(t,c);
      for(const value of Object.values(t))if(value&&typeof value==='object')visit(value);
    }
    visit(data);return data;
  }
  const relevant=path=>/^\/api\/(?:track(?:\/info)?|tracks|search(?:all)?|artist(?:\/(?:tracks|albums))?|album|pins|uploaded|mytracks|collection\/(?:albums|artists)|library|playlist|wave|history|feed|chart|similar)(?:\?|$)/.test(path);
  function cachedChanges(id){
    if(!cache)return null;
    return {uploaded:cache.uploads.has(id),replacement:cache.tracks.has(id),audio:!!cache.tracks.get(id)?.enabled,
      renamed:cache.renames.has(id),cover:cache.covers.has(id)};
  }
  // Conservative static-share eligibility. Unknown cache means that the
  // app cannot establish that the prebuilt page still matches current art.
  function cachedShareOverrides(t){
    if(!cache||!ownedFile.raw||!ownedFile.checkedAt||Date.now()-ownedFile.checkedAt>ownedFile.ttl)return null;
    const id=String(t?.id||'');
    const albums=[t?.albumId,t?.originalAlbumId,...(Array.isArray(t?.albums)?t.albums.map(a=>a?.id):[])].map(String);
    const artists=[t?.artistId,...(Array.isArray(t?.artistList)?t.artistList.map(a=>a?.id):[])].map(String);
    return cache.uploads.has(id)||cache.renames.has(id)||cache.covers.has(id)||
      !!cache.trackMetadata.get(id)?.artist||albums.some(a=>cache.albumCovers.has(a))||
      artists.some(a=>cache.artistRenames.has(a));
  }
  return {custom,fillParentCovers,trackList,albumView,discography,parse,load,audio,decorate,relevant,cachedChanges,cachedShareOverrides,resolveAlbumReferences};
});
