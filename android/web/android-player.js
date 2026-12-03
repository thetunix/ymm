/* Bind native equalizer and queue changes after the shared player has loaded. */
(function(){
 'use strict';
 const native=window.ymmAndroid;
 window.ensurePlayerAudioFx=function(){try{if(window.ymmEqualizer){const p=window.ymmEqualizer.profile();native.call('player:eq',{enabled:p.enabled,bands:p.bands});}}catch(_){}return false;};
 // Native media effects own audio; Web Audio must not re-route the DOM adapter.
 window.rebuildPlayerAudio=function(){ensurePlayerAudioFx();};
 const oldRepeat=window.toggleRepeat;window.toggleRepeat=function(){oldRepeat();if(typeof playbackWanted!=='undefined'&&playbackWanted)requestAudioPlay();};
 const oldPreload=window.preloadNext;window.preloadNext=function(){try{const id=upcomingId();if(id&&window.ymmLocalAudio&&window.ymmLocalAudio.has(id))native.nativeLocal(id).catch(()=>{});}catch(_){};};
 const oldDownload=window.downloadTrackList;window.downloadTrackList=async function(items,label){if(typeof toast==='function')toast('Подготовка скачивания…');for(const t of items||[]){try{const r=await window.ymmDirect.streamInfo(String(t.id));if(!r.ok)throw Error(r.error);const link=document.createElement('a');link.href=r.url;link.download='';document.body.appendChild(link);link.click();link.remove();}catch(e){toast(e.message);break;}}};
 document.documentElement.classList.add('ymm-android');
 ensurePlayerAudioFx();
})();
