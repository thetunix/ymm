/* iOS only. Native AVQueuePlayer owns playback; this DOM element is just a UI adapter. */
(function(){
  'use strict';
  if(!window.ymmIOS?.nativePlayer||!window.ymmDirect?.player)return;
  const call=(action,payload={})=>window.ymmDirect.player(action,payload);
  let primary=null,generation=0,initialized=false,nativeDiagnostics=[],localEpoch=0,catalogReady=null,eqKey='',lastQueueKey='',queueSync=0,lastRevision=0,queuePending=0;
  const localDone=new Set(),localPending=new Map();
  function safeCall(action,payload){return call(action,payload).catch(()=>({ok:false}));}
  function fire(action,payload){safeCall(action,payload);}
  function event(element,type){element.dispatchEvent(new Event(type));}
  function describe(t){
    // Strip blob artwork and extra JS-only state from the bridge payload.
    return {id:String(t.id),title:String(t.title||''),artist:String(t.artist||''),album:String(t.album||''),cover:typeof t.cover==='string'&&!t.cover.startsWith('blob:')?t.cover:'',durationMs:Number(t.durationMs)||0,
      artistCover:String(t.artistCover||''),coverHd:String(t.coverHd||''),artistList:Array.isArray(t.artistList)?t.artistList:[],explicit:!!t.explicit,albumId:t.albumId||null,artistId:t.artistId||null,
      _waveStation:t._waveStation||'',_waveBatch:t._waveBatch||'',nativeLocal:!!window.ymmLocalAudio?.has(t.id)};
  }
  function queuePayload(){
    return {tracks:queue.map(describe),index:qi,repeat:repeat,wave:waveMode?String(waveStation||'user:onyourwave'):'',batch:waveBatchId||'',alternatives:!!getSetting('uncensoredTracks'),generation};
  }
  function key(p){return JSON.stringify([p.index,p.repeat,p.wave,p.alternatives,p.tracks.map(t=>[t.id,t.nativeLocal])]);}
  async function ensureCatalog(){
    if(!getSetting('uncensoredTracks')||!window.ymmDirectNativeCatalog)return;
    if(catalogReady)return catalogReady;
    const pending=(async()=>{
      const rows=await window.ymmDirectNativeCatalog();
      for(let i=0;i<rows.length;i+=400){
        const r=await call('catalog',{entries:Object.fromEntries(rows.slice(i,i+400))});
        if(!r.ok)throw Error('Не удалось передать каталог');
      }
    })();
    catalogReady=pending;
    try{await pending;}catch(e){if(catalogReady===pending)catalogReady=null;}
  }
  function encode(bytes){
    let binary='';
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode.apply(null,bytes.subarray(i,i+8192));
    return btoa(binary);
  }
  async function localFile(id){
    id=String(id);const local=window.ymmLocalAudio;
    if(!local?.has(id)||localDone.has(id))return;
    if(localPending.has(id))return localPending.get(id);
    const epoch=localEpoch;
    const promise=(async()=>{
      const url=local.cached(id)||await local.resolve(id);
      if(!url)throw Error('Локальный файл не найден');
      const response=await fetch(url),blob=await response.blob();
      if(!blob.size||blob.size>100*1024*1024)throw Error('Недопустимый размер файла');
      const ext=blob.type.includes('wav')?'wav':blob.type.includes('mp4')||blob.type.includes('m4a')?'m4a':blob.type.includes('aac')?'aac':'mp3';
      const begin=await call('localBegin',{trackId:id,ext});
      if(!begin.ok)throw Error('Не удалось создать файл');
      try{
        for(let i=0;i<blob.size;i+=196608){
          if(epoch!==localEpoch)throw Error('Файл изменился');
          const bytes=new Uint8Array(await blob.slice(i,i+196608).arrayBuffer());
          const r=await call('localChunk',{trackId:id,base64:encode(bytes)});
          if(!r.ok)throw Error('Не удалось передать файл');
        }
        const end=await call('localEnd',{trackId:id,file:begin.file});
        if(!end.ok)throw Error('Не удалось сохранить файл');
        if(epoch===localEpoch)localDone.add(id);
      }catch(error){fire('localCancel',{trackId:id});throw error;}
    })().finally(()=>{if(localPending.get(id)===promise)localPending.delete(id);});
    localPending.set(id,promise);return promise;
  }
  async function preloadLocal(){
    if(!primary||document.visibilityState==='hidden')return;
    // Local audio is copied in bounded chunks, not a single base64 message.
    for(const t of queue.slice(Math.max(0,qi),qi+12)){
      if(window.ymmLocalAudio?.has(t.id))try{await localFile(t.id);}catch(_){}
    }
  }
  function syncEq(){
    try{
      const p=window.ymmEqualizer?.profile();
      if(!p)return;
      const signature=JSON.stringify([p.enabled,p.bands]);
      if(signature!==eqKey){eqKey=signature;fire('eq',{enabled:p.enabled,bands:p.bands});}
    }catch(_){}
  }
  async function playNative(state,intent){
    if(!initialized||qi<0||!queue[qi])return;
    const id=String(queue[qi].id),stamp=++generation;
    state.gen=stamp;state.pending=true;state.error=null;
    try{
      const p=queuePayload();
      await Promise.all([ensureCatalog(),localFile(id)]);
      if(state.intent!==intent||state.gen!==stamp||String(queue[qi]?.id)!==id)return;
      syncEq();
      const latest=queuePayload();
      latest.position=state.time;latest.force=state.force;
      state.force=false;lastQueueKey=key(latest);
      const r=await call('play',latest);
      if(!r.ok)throw Error(r.error||'Нативный плеер не запустился');
      preloadLocal();
    }finally{if(state.gen===stamp)state.pending=false;}
  }
  function createAudio(){
    const element=document.createElement('audio');
    const state={src:'',time:0,duration:0,paused:true,playing:false,ended:false,volume:1,rate:1,muted:false,error:null,gen:0,intent:0,ready:0,pending:false,force:false};
    primary={element,state};
    const prop=(name,get,set)=>Object.defineProperty(element,name,{configurable:true,get,set});
    prop('src',()=>state.src,value=>{
      const next=String(value);
      if(next!==state.src){state.src=next;state.time=0;state.duration=0;state.ended=false;state.error=null;state.ready=0;state.playing=false;}
    });
    prop('currentSrc',()=>state.src);
    prop('currentTime',()=>state.time,value=>{
      state.time=Math.max(0,Number(value)||0);
      if(initialized&&state.gen&&!state.pending)fire('seek',{position:state.time});
      event(element,'seeking');
    });
    prop('duration',()=>state.duration);
    prop('paused',()=>state.paused);
    prop('ended',()=>state.ended);
    prop('error',()=>state.error);
    prop('readyState',()=>state.ready);
    prop('networkState',()=>state.src?1:0);
    prop('volume',()=>state.volume,value=>{state.volume=Math.max(0,Math.min(1,Number(value)||0));fire('volume',{volume:state.muted?0:state.volume});});
    prop('muted',()=>state.muted,value=>{state.muted=!!value;fire('volume',{volume:state.muted?0:state.volume});});
    prop('playbackRate',()=>state.rate,value=>{state.rate=Number(value)||1;fire('rate',{rate:state.rate});});
    const originalGet=element.getAttribute.bind(element),originalRemove=element.removeAttribute.bind(element);
    element.getAttribute=name=>name==='src'?(state.src||null):originalGet(name);
    element.removeAttribute=name=>{if(name==='src'){state.src='';state.ready=0;state.force=true;}else originalRemove(name);};
    element.load=()=>{state.error=null;state.ended=false;event(element,'emptied');};
    element.pause=()=>{state.intent++;state.paused=true;state.playing=false;state.pending=false;fire('pause');event(element,'pause');};
    element.play=()=>playNative(state,++state.intent);
    return element;
  }
  function receive(data,restore=false){
    if(!primary||!initialized||!data?.id)return;
    const {element,state}=primary;
    if(!restore&&data.generation!==state.gen)return;
    if(restore&&state.pending)return;
    const revision=Number(data.revision)||0;
    if(revision&&revision<=lastRevision)return;
    if(revision)lastRevision=revision;
    if(Array.isArray(data.nativeDiagnostics))nativeDiagnostics=data.nativeDiagnostics.slice(-30);
    if(restore){
      generation=Math.max(generation,Number(data.generation)||0);state.gen=generation;
      if(!queuePending&&Number.isInteger(data.repeat)&&data.repeat>=0&&data.repeat<=2){
        repeat=data.repeat;
        document.querySelectorAll?.('#brep,#frep,#fmrep').forEach(b=>{
          const label=repeat===0?'Повтор выключен':repeat===1?'Повтор всех треков':'Повтор одного трека';
          b.classList.toggle('on',repeat>0);b.setAttribute('aria-pressed',repeat>0?'true':'false');b.setAttribute('aria-label',label);b.setAttribute('title',label);
        });
      }
    }
    const previous=typeof cur_track==='function'?cur_track():null;
    const changing=String(previous?.id||'')!==String(data.id)||qi!==data.index;
    if(changing&&previous&&typeof finishPlaybackEvent==='function')finishPlaybackEvent();
    if(Array.isArray(data.tracks)){
      // Preserve detailed metadata and any local decoration already in the UI.
      const old=new Map(queue.map(t=>[String(t.id),t]));
      queue=data.tracks.map(t=>{const previous=old.get(String(t.id))||{},merged=Object.assign({},t,previous);for(const field of ['artistId','artistCover','coverHd'])if(!merged[field]&&t[field])merged[field]=t[field];if(!merged.artistList?.length&&t.artistList?.length)merged.artistList=t.artistList;return merged;});
      if(typeof queueNatural!=='undefined')queueNatural=queue.slice();
    }
    if(!queue[data.index]||String(queue[data.index].id)!==String(data.id))return;
    qi=data.index;
    waveMode=!!data.wave;
    if(data.wave)waveStation=data.wave;
    if(data.batch)waveBatchId=data.batch;
    const wasPlaying=state.playing,wasPaused=state.paused,oldDuration=state.duration;
    state.src='ymm-native:track/'+encodeURIComponent(data.id);
    state.time=Number(data.position)||0;state.duration=Number(data.duration)||0;
    state.paused=!data.wanted||!!data.interrupted;state.playing=!!data.playing;
    state.ended=!!data.ended;state.ready=data.ready?4:1;state.error=data.error?{code:2,message:data.error}:null;
    playbackWanted=!!data.wanted;audioInterrupted=!!data.interrupted;
    if(changing||restore){
      try{applyLySourceForTrack(data.id);updateNow();fillFullMobile();markPlaying();saveLast();}catch(_){}
      try{if($('sheet').classList.contains('queue-mode'))renderQueuePanel();}catch(_){}
    }
    if(changing||oldDuration!==state.duration){event(element,'loadedmetadata');event(element,'durationchange');}
    if(data.playing&&(changing||!wasPlaying)){event(element,'play');event(element,'playing');}
    if(state.paused&&!wasPaused)event(element,'pause');
    if(state.error&&state.error.message!==state.lastError){state.lastError=state.error.message;try{toast(state.lastError,'error');}catch(_){}}
    if(!state.error)state.lastError='';
    event(element,'timeupdate');
    if(data.tracks&&!queuePending)lastQueueKey=key(queuePayload());
    if(changing&&data.wanted&&document.visibilityState==='visible')preloadLocal();
  }
  async function restore(){
    initialized=true;
    if(getSetting('uncensoredTracks'))ensureCatalog().catch(()=>{});
    const r=await call('state').catch(()=>null);
    if(!r?.state?.id)return false;
    receive(r.state,true);syncEq();preloadLocal();return true;
  }
  function refresh(){if(initialized&&primary&&!primary.state.pending){const stamp=generation;call('state').then(r=>{if(r.ok&&generation===stamp&&!primary.state.pending&&Number(r.state?.generation)>=stamp)receive(r.state,true);}).catch(()=>{});}}
  function syncQueue(){
    if(!initialized||!primary||primary.state.pending||!primary.state.gen||qi<0)return;
    const p=queuePayload(),k=key(p);
    if(k===lastQueueKey)return;
    lastQueueKey=k;const stamp=++queueSync;queuePending=stamp;
    safeCall('queue',p).then(r=>{if(stamp===queueSync&&!r.ok)lastQueueKey='';}).finally(()=>{if(queuePending===stamp)queuePending=0;});
    preloadLocal();
  }
  function invalidateLocal(id){
    localEpoch++;localDone.delete(String(id));fire('localInvalidate',{trackId:String(id)});if(primary)primary.state.force=true;
  }
  function reloadSource(){
    if(!primary||!cur_track())return;
    primary.state.force=true;
    if(playbackWanted)requestAudioPlay(true);
  }
  window.ymmNativePlayer={createAudio,receive,restore,refresh,diagnostics:()=>nativeDiagnostics.slice(),syncQueue,syncEq,invalidateLocal,reloadSource,next(){fire('next');},previous(){fire('previous');},
    stop(){localEpoch++;localDone.clear();localPending.clear();catalogReady=null;fire('stop');}};
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refresh();});
  window.addEventListener('pageshow',refresh);
  window.addEventListener('ymm-equalizer-changed',syncEq);
})();
