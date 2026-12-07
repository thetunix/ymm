const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync('public/js/app.js','utf8');
function cut(start,end){return app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)));}
(async()=>{
 const calls=[],params=[];
 const client=require('../src/yandex/client');client.api=async(token,path,opts)=>{params.push({path,opts});return {sequence:[{track:{id:'123',title:'Test',artists:[]}}]};};
 delete require.cache[require.resolve('../src/yandex/catalog')];const catalog=require('../src/yandex/catalog');
 await catalog.waveTracks('mock','user:onyourwave','123,456,789');assert.equal(params[0].opts.params.queue,'789');
 await catalog.waveFeedback('mock','user:onyourwave','trackStarted','123','batch',0);assert.equal(params[1].opts.params['batch-id'],'batch');assert.equal(params[1].opts.json.type,'trackStarted');assert.equal(params[1].opts.form,undefined);
 const c={console,Promise,Date,Number,Math,String,Set,window:{ymmLocalAudio:{has:()=>true}},navigator:{onLine:false},playbackWanted:true,audioInterrupted:false,cur_track:()=>({id:'local'}),audio:{error:null},audioRecoverTimer:0,audioRecoverCount:0,AUDIO_RECOVERY_LIMIT:2,setTimeout:(fn,delay)=>{calls.push(delay);return 1},clearTimeout:()=>{},pausePlayback:()=>calls.push('pause'),toast:()=>{},abandonUnavailableTrack:()=>calls.push('skip'),recoverAudioStream:()=>{},};vm.createContext(c);
 vm.runInContext(cut('function scheduleAudioRecovery(reason){','var recoveryRestore=null;'),c);
 c.scheduleAudioRecovery('pause');assert.equal(calls[0],1200,'local recovery works offline');
 calls.length=0;c.audioRecoverTimer=0;c.audioInterrupted=true;c.scheduleAudioRecovery('pause');assert.equal(calls.length,0,'no retries during call');
 c.audioInterrupted=false;c.setPP=()=>{};c.window.ymmLocalAudio.has=()=>false;c.scheduleAudioRecovery('network');assert.equal(calls.length,0,'remote stream waits for network');
 c.setPP=()=>{};c.navigator.onLine=true;c.audioRecoverCount=2;c.scheduleAudioRecovery('network');assert(!calls.includes('skip'),'temporary failure does not discard track');
 const wave={console,Promise,Date,Number,Math,String,localStorage:{setItem(){}},WAVE_HISTORY_KEY:'h',waveHistory:{'user:onyourwave':['1','2','3','4','5']},waveMode:false,waveStation:'user:onyourwave',queue:[],cur_track:()=>({id:'2'}),jgetTimed:async url=>{params.push(url);return {items:[1,2,3,4,5].map(id=>({id:String(id)})),station:'user:onyourwave',batchId:'b'}}};vm.createContext(wave);vm.runInContext(cut('function waveIds(station){','function waveFeedback(type,t,seconds)'),wave);
 const result=await wave.waveFetch('user:onyourwave',5);assert.equal(result.items.length,5,'prior listening history does not erase fresh batch');assert(!params.at(-1).includes('&queue='));
 wave.waveMode=true;wave.queue=[{id:'2'}];params.length=0;await wave.waveFetch('user:onyourwave',1);assert(params[0].includes('&queue=2')&&!params[0].includes('%2C'),'continuation uses one cursor');
 params.length=0;await wave.waveFetch('user:onyourwave',5,'',true);assert(!params[0].includes('&queue='),'fresh home wave restarts without stale queue');
 console.log('PASS: offline local recovery, interruption guard, transient retries, Rotor cursor, JSON feedback/batch, fresh history and continuation (mocked APIs).');
})().catch(e=>{console.error(e);process.exitCode=1});
