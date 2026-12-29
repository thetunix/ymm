/* Bind native equalizer and queue changes after the shared player has loaded. */
(function(){
 'use strict';
 const native=window.ymmAndroid;
 let lastEqRequest='';
 window.ensurePlayerAudioFx=function(force){
  try{if(window.ymmEqualizer){
   const p=window.ymmEqualizer.profile(),payload={enabled:p.enabled,bands:p.bands.slice(),limiter:p.limiter!==false},key=JSON.stringify(payload);
   if(force!==true&&key===lastEqRequest)return false;
   lastEqRequest=key;
   native.call('player:eq',payload).then(result=>{if(!result.ok&&lastEqRequest===key)lastEqRequest='';}).catch(()=>{if(lastEqRequest===key)lastEqRequest='';});
  }}catch(_){lastEqRequest='';}return false;
 };
 // Native media effects own audio; Web Audio must not re-route the DOM adapter.
 window.rebuildPlayerAudio=function(){window.ensurePlayerAudioFx();};
 const oldRepeat=window.toggleRepeat;window.toggleRepeat=function(){
  oldRepeat();
  // A lock-screen resume uses the existing Media3 queue, not playNative.
  // Change repeat immediately even while paused; never restart playback to update it.
  native.call('player:repeat',{repeat}).then(r=>{if(!r.ok)throw Error(r.error);}).catch(()=>{
   if(typeof toast==='function')toast('Не удалось передать режим повтора плееру');
  });
 };
 const oldPreload=window.preloadNext;window.preloadNext=function(){try{const id=upcomingId();if(id&&window.ymmLocalAudio&&window.ymmLocalAudio.has(id))native.nativeLocal(id).catch(()=>{});}catch(_){};};
 const oldDownload=window.downloadTrackList;window.downloadTrackList=async function(items,label){if(typeof toast==='function')toast('Подготовка скачивания…');for(const t of items||[]){try{const r=await window.ymmDirect.streamInfo(String(t.id));if(!r.ok)throw Error(r.error);const link=document.createElement('a');link.href=r.url;link.download='';document.body.appendChild(link);link.click();link.remove();}catch(e){toast(e.message);break;}}};
 document.documentElement.classList.add('ymm-android');
 window.addEventListener('ymm-audio-session',event=>{if(event.detail?.type==='route')window.ensurePlayerAudioFx(true);});
 window.ensurePlayerAudioFx();
})();
