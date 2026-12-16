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
  const empty=()=>({tracks:new Map(),uploads:new Map(),renames:new Map(),covers:new Map()});
  let cache=null, expires=0, pending=null;
  function parse(raw){
    const c=empty();
    for(const [id,m] of Object.entries(obj(raw?.tracks)).slice(0,30000)){
      if(!valid(id)||!m||typeof m!=='object'||Array.isArray(m))continue;
      c.tracks.set(id,{id,title:text(m.title),artist:text(m.artist||m.artists),durationMs:Math.max(0,Math.min(86400000,Number(m.durationMs)||0)),enabled:m.enabled!==false,url:base+'tracks/'+id});
    }
    for(const [id,name] of Object.entries(obj(raw?.renames)).slice(0,30000)){
      if(valid(id)&&text(name).trim())c.renames.set(id,text(name));
    }
    for(const [id,extension] of Object.entries(obj(raw?.covers)).slice(0,30000)){
      if(valid(id)&&typeof extension==='string'&&/^\.(?:png|jpe?g|webp)$/.test(extension))c.covers.set(id,base+'covers/'+id+extension);
    }
    for(const [id,m] of Object.entries(obj(raw?.uploads)).slice(0,30000)){
      if(!/^u\d{1,20}$/.test(id)||!m||typeof m!=='object'||!c.tracks.get(id)?.enabled)continue;
      const artists=(Array.isArray(m.artists)?m.artists:[]).slice(0,30).filter(a=>a&&typeof a==='object').map(a=>({id:/^\d{1,20}$/.test(String(a.id))?String(a.id):'',name:text(a.name)}));
      const cover=c.covers.get(id)||'';
      c.uploads.set(id,{id,title:c.renames.get(id)||text(m.title)||c.tracks.get(id).title||id,artist:text(m.artistName||m.artist)||artists.map(a=>a.name).join(', '),artistList:artists,artistId:artists[0]?.id||null,album:text(m.album)||'Загруженное',albumId:/^\d{1,20}$/.test(String(m.albumId))?String(m.albumId):null,durationMs:Math.max(0,Math.min(86400000,Number(m.durationMs)||c.tracks.get(id).durationMs||0)),explicit:!!m.explicit,cover,coverHd:cover,available:true,uploaded:true,sharedUpload:true});
    }
    return c;
  }
  async function load(){
    if(cache&&Date.now()<expires)return cache;
    if(pending)return pending;
    pending=(async()=>{
      try{
        const response=await fetch(base+'custom_tracks.json',{redirect:'error',signal:AbortSignal.timeout(12000),cache:'no-cache',headers:{Accept:'application/json'}});
        if(!response.ok)throw Error('HTTP '+response.status);
        if(Number(response.headers.get('content-length')||0)>2097152)throw Error('catalog size');
        const body=await response.text();
        if(body.length>2097152)throw Error('catalog size');
        cache=parse(JSON.parse(body));expires=Date.now()+300000;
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
  function decorate(data,path,c){
    if(!data||typeof data!=='object')return data;
    const url=new URL(path,'http://localhost'),p=url.pathname,id=url.searchParams.get('id')||'';
    const items=[...c.uploads.values()];
    const merge=(existing,extra)=>{const a=Array.isArray(existing)?existing:[],seen=new Set(a.map(t=>String(t?.id)));return a.concat(extra.filter(t=>!seen.has(String(t.id))).map(t=>({...t})));};
    const prepend=(existing,extra)=>{const a=Array.isArray(existing)?existing:[],keys=new Set(extra.map(t=>String(t.id)));return extra.map(t=>({...t})).concat(a.filter(t=>!keys.has(String(t?.id))));};
    const getUpload=key=>c.uploads.get(key);
    const normalize=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/ё/g,'е');
    const words=v=>normalize(v).split(/\s+/).filter(Boolean);
    const search=()=>{
      const q=words(url.searchParams.get('q'));
      return q.length?items.filter(t=>{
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
      if(p==='/api/searchall')data.tracks=prepend(data.tracks,search());
      if(p==='/api/search'&&(!url.searchParams.get('type')||url.searchParams.get('type')==='track')&&Number(url.searchParams.get('page')||0)===0)data.items=prepend(data.items,search());
      if(p==='/api/tracks')data.items=merge(data.items,(url.searchParams.get('ids')||'').split(',').map(getUpload).filter(Boolean));
      if(p==='/api/album'&&data.album)data.items=merge(data.items,items.filter(t=>t.albumId===id));
      const artistItems=()=>items.filter(t=>t.artistList.some(a=>a.id===id)).reverse();
      if(p==='/api/artist'&&data.info)data.info.popularTracks=prepend(data.info.popularTracks,artistItems());
      if(p==='/api/artist/tracks'&&Number(url.searchParams.get('page')||0)===0){
        const original=Array.isArray(data.items)?data.items:[],extra=artistItems();
        if(extra.length&&data.nextOffset==null)data.nextOffset=original.length;
        data.items=prepend(original,extra);
      }
    }
    const seen=new WeakSet();
    function visit(t){
      if(!t||typeof t!=='object'||seen.has(t))return;seen.add(t);
      if(t.id!=null&&Object.prototype.hasOwnProperty.call(t,'durationMs')){
        const key=String(t.id),up=c.uploads.get(key),rep=c.tracks.get(key);
        if(up&&!t.uploaded)Object.assign(t,up);
        if(!t.renamed&&c.renames.has(key)){t.title=c.renames.get(key);t.renamed=true;}
        if(!t.customCover&&c.covers.has(key)){t.cover=t.coverHd=c.covers.get(key);t.customCover=true;}
        if(rep?.enabled&&!t.uploaded){t.sharedReplacement=true;if(!t.replaced){t.replaced=true;t.replacementEnabled=true;}t.available=true;}
      }
      for(const value of Object.values(t))if(value&&typeof value==='object')visit(value);
    }
    visit(data);return data;
  }
  const relevant=path=>/^\/api\/(?:track(?:\/info)?|tracks|search(?:all)?|artist(?:\/tracks)?|album|uploaded|mytracks|library|playlist|wave|history|feed|chart|similar)(?:\?|$)/.test(path);
  function cachedChanges(id){
    if(!cache)return null;
    return {uploaded:cache.uploads.has(id),audio:!!cache.tracks.get(id)?.enabled,
      renamed:cache.renames.has(id),cover:cache.covers.has(id)};
  }
  return {parse,load,audio,decorate,relevant,cachedChanges};
});
