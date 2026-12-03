const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('public/js/app.js','utf8');
let played=0,lookups=0;
const c={window:{ymmDirect:{},ymmDirectStream(){},ymmLocalAudio:null},audioPlayEpoch:0,queue:[{id:'1'},{id:'2'}],qi:0,waveEndTimer:0,waveEndAttempts:0,audioSkipPendingId:'',waveMode:false,queuePager:null,preloadFailedTrackIds:new Set(),AUDIO_RECOVERY_LIMIT:2,audioRecoverTimer:0,audioWaitTimer:0,directStreamCache:new Map([['2','https://cdn.test/prepared']]),audio:{pause(){},load(){}},clearTimeout(){},updateHomeShaderColor(){},applyLySourceForTrack(){},fillFullMobile(){},assignPlayerSource(){},requestAudioPlay(){played++;},updateNow(){},markPlaying(){},saveLast(){},preloadNext(){},$:()=>({classList:{contains:()=>false}}),ensureDirectStream(){lookups++;return Promise.resolve('new');},toast(){},String};
vm.createContext(c);vm.runInContext(source.slice(source.indexOf('async function playAtNow('),source.indexOf('let queueDragIndex=')),c);
const pending=c.playAtNow(1);assert.equal(played,1,'prepared next track starts before yielding to any network/bridge promise');assert.equal(lookups,0,'no new link lookup at the end of the current track');
c.window.ymmLocalAudio={has:()=>true,cached:()=> 'blob:prepared',resolve(){throw Error('must use prepared local source');}};c.playAtNow(0);assert.equal(played,2,'prepared local track also starts without IndexedDB wait');
console.log('PASS: next remote/local track starts synchronously from prepared source');
