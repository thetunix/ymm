/* Android-only transport. Loaded before the shared application and login UI. */
(function(){
 'use strict';
 const sessionId=Math.random().toString(36).slice(2)+Date.now().toString(36);
 const pending=new Map();let requestId=0,primary=null,generation=0,lastKey='',lastQueueIds='',syncing=false,transportRevision=0;
 function call(command,data){return new Promise((resolve,reject)=>{const id=sessionId+':'+String(++requestId),timer=setTimeout(()=>{pending.delete(id);reject(Error('Устройство не ответило. Открой приложение ещё раз.'));},command==='copyShareLink'?3000:120000);pending.set(id,value=>{clearTimeout(timer);resolve(value);});window.ymmNativeAndroid.postMessage(JSON.stringify({id,command,data:data||{}}));});}
 function resolve(id,value){const done=pending.get(String(id));if(done){pending.delete(String(id));done(value);}}
 async function bytes(url){return blobBytes(await(await fetch(url)).blob());}
 async function blobBytes(blob){if(blob.size>100*1024*1024)throw Error('Локальный файл больше 100 МБ');return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Не удалось прочитать файл'));reader.readAsDataURL(blob);});}
 const localFiles=new Map(),saving=new Map();
 async function nativeLocal(id){
  id=String(id);
  const local=window.ymmLocalAudio;
  if(!local||!local.has(id))return '';
  const revision=local.revision(id),previous=localFiles.get(id);
  if(previous?.revision===revision)return previous.uri;
  const inflight=saving.get(id);
  if(inflight){
   await inflight;
   return nativeLocal(id);
  }
  const slot=previous?.slot===0?1:0;
  const task=(async()=>{
   const url=local.cached(id)||await local.resolve(id);
   if(!url)throw Error('Локальный файл не найден');
   const saved=await call('saveAudio',{trackId:id+':'+slot,base64:await bytes(url)});
   if(!saved.ok)throw Error(saved.error);
   localFiles.set(id,{revision,slot,uri:saved.uri});
   return saved.uri;
  })().finally(()=>saving.delete(id));
  saving.set(id,task);
  await task;
  return local.revision(id)===revision&&local.has(id)?localFiles.get(id).uri:nativeLocal(id);
 }
 async function playNative(state,intent,wanted=true,observedTransport=transportRevision){
  const gen=++generation;state.gen=gen;
  const list=typeof queue!=='undefined'&&queue.length?queue.slice():[];if(!list.length)return;
  const alternativeCatalog=typeof directAlternative==='function'&&typeof getSetting==='function'&&getSetting('uncensoredTracks');
  const tracks=await Promise.all(list.map(async t=>{
   const localUri=window.ymmLocalAudio?.has(t.id)?await nativeLocal(t.id):'';
   return {id:String(t.id),title:t.title||'',artist:t.artist||'',album:t.album||'',cover:t.cover||'',localUri,
    alternative:(alternativeCatalog||/^u\d+$/.test(t.id))&&!localUri&&typeof directAlternative==='function'?await directAlternative(t.id):''};
  }));
  if(state.intent!==intent||state.gen!==gen)return;
  if(list.map(t=>String(t.id)).join('|')!==queue.map(t=>String(t.id)).join('|'))return playNative(state,intent,wanted,observedTransport);
  const playlistId=typeof queuePlaylistId==='string'&&!(typeof waveMode!=='undefined'&&waveMode)?queuePlaylistId:'';
  const historyGroup=playlistId&&typeof queueHistoryGroup==='string'?queueHistoryGroup:'';
  const index=typeof qi==='number'?qi:0,key=tracks.map(t=>t.id+'@'+t.localUri+'@'+t.alternative).join('|')+(playlistId?'#'+playlistId+'#'+historyGroup:'');lastKey=key;lastQueueIds=list.map(t=>String(t.id)).join('|');
  const r=await call('player:play',{tracks,index,key,playlistId,historyGroup,generation:gen,wanted,transportRevision:observedTransport,repeat:typeof repeat==='number'?repeat:0,position:Math.round(state.time*1000)});if(!r.ok)throw Error(r.error||'Не удалось запустить плеер');
 }
 // Preferences can change while a track is buffered natively, whether it is
 // current, upcoming, playing or paused. Drop old media items before any async
 // lookup so no stale URI is left playable by a background media controller.
 async function invalidatePlaybackSources(id){
  if(!primary||typeof queue==='undefined'||!queue.length||
      (id!=null&&!queue.some(t=>String(t.id)===String(id))))return;
  const {element,state}=primary;
  if(!state.gen&&!lastKey)return;
  const wanted=typeof playbackWanted!=='undefined'?!!playbackWanted:!state.paused;
  const intent=++state.intent,gen=++generation,observedTransport=transportRevision;state.gen=gen;
  lastKey=null;lastQueueIds='';
  try{
   const stopped=await call('player:invalidate',{generation:gen});
   if(!stopped.ok)throw Error(stopped.error||'Не удалось отключить старый источник');
   if(state.intent!==intent||state.gen!==gen)return;
   await playNative(state,intent,wanted,observedTransport);
  }catch(error){
   if(state.intent!==intent)return;
   const canceled=++state.intent;state.gen=++generation;lastKey=null;lastQueueIds='';
   state.paused=true;state.ready=0;state.error={code:2,message:error.message};
   if(typeof playbackWanted!=='undefined')playbackWanted=false;
   try{const stop=await call('player:invalidate',{generation:state.gen});if(!stop.ok)throw Error(stop.error);}catch(_){if(state.intent===canceled)try{await call('player:pause',{});}catch(_){}}
   if(state.intent!==canceled)return;
   element.dispatchEvent(new Event('pause'));
   throw error;
  }
 }
 function createAudio(){
  // A real DOM node keeps all existing player event handlers and selectors.
  const element=document.createElement('audio'),state={src:'',time:0,duration:0,paused:true,playing:false,ended:false,volume:1,rate:1,error:null,gen:0,intent:0,ready:0};primary={element,state};
  const prop=(name,get,set)=>Object.defineProperty(element,name,{configurable:true,get,set});
  prop('src',()=>state.src,value=>{if(state.src!==String(value)){state.src=String(value);state.time=0;state.duration=0;state.playing=false;state.ended=false;state.error=null;state.ready=0;}element.setAttribute('data-native-source','prepared');});
  prop('currentSrc',()=>state.src);
  prop('currentTime',()=>state.time,value=>{state.time=Math.max(0,Number(value)||0);if(!syncing)call('player:seek',{position:Math.round(state.time*1000)});element.dispatchEvent(new Event('seeking'));});
  prop('duration',()=>state.duration);prop('paused',()=>state.paused);prop('ended',()=>state.ended);prop('error',()=>state.error);prop('readyState',()=>state.ready);prop('networkState',()=>state.src?1:0);
  prop('volume',()=>state.volume,value=>{state.volume=Math.max(0,Math.min(1,Number(value)));call('player:volume',{volume:state.volume});});
  prop('playbackRate',()=>state.rate,value=>{state.rate=Number(value)||1;call('player:rate',{rate:state.rate});});
  const originalGet=element.getAttribute.bind(element),originalRemove=element.removeAttribute.bind(element);
  element.getAttribute=name=>name==='src'?(state.src||null):originalGet(name);
  element.removeAttribute=name=>{if(name==='src'){state.src='';state.ready=0;}else originalRemove(name);};
  element.setNativeStartPosition=position=>{state.gen=0;state.time=Math.max(0,Number(position)||0);};
  element.load=()=>{state.error=null;state.ended=false;element.dispatchEvent(new Event('emptied'));};
  element.pause=()=>{state.intent++;state.paused=true;state.playing=false;call('player:pause',{});element.dispatchEvent(new Event('pause'));};
  element.play=()=>playNative(state,++state.intent);
  return element;
 }
 function event(type,data,error){
  if(type==='equalizer-status'){
   window.ymmAndroid.equalizerStatus=data;
   window.dispatchEvent(new CustomEvent('ymm-android-equalizer-status',{detail:data}));
   return;
  }
  // Track the transport revision even during initial WebView setup, before
  // createAudio installs the primary element. Queue revisions are separate.
  const newerTransport=type==='player-state'&&Number.isSafeInteger(data.transportRevision)&&data.transportRevision>transportRevision;
  if(newerTransport)transportRevision=data.transportRevision;
  if(!primary)return;const {element,state}=primary;
  if(type==='player-error'){if(data.generation!==state.gen||data.key!==lastKey)return;state.error={code:2,message:error||'Ошибка плеера'};element.dispatchEvent(new Event('error'));return;}
  if(type!=='player-state')return;
  const matchingSource=data.generation===state.gen&&data.key===lastKey;
  if(!matchingSource){
   // A system pause belongs to the transport, not to the asynchronously
   // prepared source. Don't adopt stale position/metadata or report playing.
   if(newerTransport&&data.remoteWanted===false){
    if(typeof playbackWanted!=='undefined')playbackWanted=false;
    const wasPaused=state.paused;state.paused=true;state.playing=false;
    if(!wasPaused)element.dispatchEvent(new Event('pause'));
   }
   return;
  }
  syncing=true;
  try{
   if(typeof queue!=='undefined'&&queue[data.index]&&String(queue[data.index].id)===data.id&&typeof qi==='number'&&qi!==data.index){qi=data.index;if(typeof applyLySourceForTrack==='function')applyLySourceForTrack(data.id);if(typeof updateNow==='function')updateNow();if(typeof saveLast==='function')saveLast();if(typeof waveMode!=='undefined'&&waveMode&&queue.length-qi<=8&&typeof feedWave==='function')feedWave();}
   const wasPaused=state.paused,wasPlaying=state.playing,oldDuration=state.duration;state.time=data.position||0;state.duration=data.duration||0;state.paused=!data.wanted;state.playing=!!data.playing;state.ended=!!data.ended;state.ready=data.ready?4:1;state.error=null;
   if(typeof playbackWanted!=='undefined')playbackWanted=!!data.wanted;
   if(oldDuration!==state.duration){element.dispatchEvent(new Event('loadedmetadata'));element.dispatchEvent(new Event('durationchange'));}
   // READY may arrive while playback is suppressed (e.g. transient loss of audio focus).
   // Intent and audible playback are independent; send each event on its own edge.
   if(!state.paused&&wasPaused)element.dispatchEvent(new Event('play'));
   if(state.playing&&!wasPlaying)element.dispatchEvent(new Event('playing'));
   if(!data.wanted&&!wasPaused)element.dispatchEvent(new Event('pause'));
   element.dispatchEvent(new Event('timeupdate'));
   if(!data.ended&&data.wanted&&!state.syncPending&&typeof queue!=='undefined'&&queue.map(t=>String(t.id)).join('|')!==lastQueueIds){
    state.syncPending=true;const intent=state.intent,gen=state.gen;Promise.resolve().then(()=>{if(state.intent===intent&&state.gen===gen&&!state.paused)return element.play();}).catch(e=>{if(typeof toast==='function')toast(e.message);}).finally(()=>{state.syncPending=false;});
   }
   if(data.ended&&!state.endedSent){state.endedSent=true;element.dispatchEvent(new Event('ended'));}else if(!data.ended)state.endedSent=false;
  }finally{syncing=false;}
 }
 // Android's system Back first dismisses the foremost web overlay. Native
 // history/background handling runs only when nothing in this page consumed it.
 function handleBack(){
  const dialogs=document.querySelectorAll('dialog[open]');
  if(dialogs.length){
   const dialog=document.activeElement?.closest?.('dialog[open]')||dialogs[dialogs.length-1];
   const cancel=dialog.querySelector('.confirm-cancel,.ao-cancel');
   if(cancel)cancel.click();
   else if(typeof dialog.requestClose==='function')dialog.requestClose();
   else if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();
   return true;
  }
  for(const [selector,method] of [
   ['#artistPhotoPreview','artistPhotoClose'],['#uploadTrackDialog.on','closeOwnUpload'],
   ['#logoutConfirm.on','closeLogoutConfirm'],['#sheet.on','closeSheet'],
   ['#full.on #lp.on','dismissLyricsSettings'],['#full.on','closeFull'],
   ['#profileMenu.open','setProfileMenu'],['#waveSettings.on','closeWaveSettings'],
  ]){
   if(document.querySelector(selector)&&typeof window[method]==='function'){
    if(method==='setProfileMenu')window[method](false);else window[method]();
    return true;
   }
  }
  return !!window.ymmPlaylistSelection?.back?.();
 }
 async function saveBlob(blob,name){
  const payload={base64:await blobBytes(blob),mime:blob.type};
  if(name)payload.name=String(name);
  const r=await call('saveExport',payload);
  if(!r.ok)throw Error(r.error||'Не удалось сохранить файл');
  if(typeof toast==='function')toast((name?'Файл сохранён':'Экспорт сохранён')+(r.destination?': '+r.destination:' в загрузках'));
 }
 async function exportBlob(url){
  try{await saveBlob(await(await fetch(url)).blob());}
  catch(error){if(typeof toast==='function')toast(error.message||'Не удалось сохранить экспорт');}
 }
 function onDeepLink(callback){
  const listener=event=>callback(event.detail);
  window.addEventListener('ymm-deep-link',listener);
  call('deepLinkListen',{}).catch(()=>{});
  return ()=>window.removeEventListener('ymm-deep-link',listener);
 }
 function deepLinkConsumed(trackId){call('deepLinkConsumed',{trackId:String(trackId||'')}).catch(()=>{});}
 window.ymmAndroid={copyShareLink:url=>call('copyShareLink',{url}),call,resolve,event,createAudio,nativeLocal,invalidatePlaybackSources,handleBack,exportBlob,saveLocalFile:saveBlob,onDeepLink,deepLinkConsumed};
 window.ymmDirect=Object.freeze({
  getToken:async()=>{const r=await call('getToken');if(!r.ok)throw Error(r.error);return r;},setToken:token=>call('setToken',{token}),clearToken:()=>call('clearToken'),request:(url,options)=>call('request',{url,options:options||{}}),streamInfo:trackId=>call('streamInfo',{trackId:String(trackId)}),lyricsSignature:trackId=>call('lyricsSignature',{trackId:String(trackId)})
 });
 // Compatibility properties used by the shared device labels and version badge.
 window.ymmIOS=Object.freeze({nativeGlass:false,albumHeader:false,audioRoutes:true,audioSessionOwner:'webkit',appVersion:'0.9.40 (Android Next 2)',audioRoute:()=>call('route'),haptic:()=>call('haptic').catch(()=>{})});
})();
