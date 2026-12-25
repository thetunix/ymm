'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../public/js/app.js'),'utf8');
function part(a,b){const i=src.indexOf(a),j=src.indexOf(b,i);assert(i>=0&&j>i);return src.slice(i,j);}
test('hidden timeupdate preserves audio work but skips DOM and throttles native position publication',()=>{
  let now=100000;
  const audio=new EventTarget();
  Object.assign(audio,{_dom:1,duration:180,currentTime:0,playbackRate:1,paused:false,ended:false});
  const counts={sample:0,checkpoint:0,prefetch:0,fx:0,progress:0,lyrics:0,position:0};
  const calls=[],visListeners=[];
  const ctx=vm.createContext({
    audio,window:{ymmIOS:{}},navigator:{mediaSession:{setPositionState(state){counts.position++;calls.push({...state});}}},
    document:{hidden:true,addEventListener(type,fn){assert.equal(type,'visibilitychange');visListeners.push(fn);}},
    Date:{now:()=>now},_saveT:0,lyLastTarget:{},cur_track:()=>({id:'local-fixture'}),
    getSetting:()=>false,lastAudioProgress:0,lastAudioProgressAt:0,audioStablePosition:0,audioRecoverCount:0,audioWaitTimer:0,clearTimeout(){},
    samplePlayback(){counts.sample++;},checkpointPlayback(){counts.checkpoint++;},refreshUpcomingDirectStream(){counts.prefetch++;},playerAudioTick(){counts.fx++;},
    refreshPlaybackProgress(){counts.progress++;},syncLyrics(ct,force){counts.lyrics++;if(force)assert.equal(ct,audio.currentTime);}
  });
  vm.runInContext(part('function updatePos()','// WebKit can lose')+part('function attachAudio(a){','/* setPositionState'),ctx);
  vm.runInContext(part('function keepAlive(){','function keepStop(){}'),ctx);
  ctx.attachAudio(audio);
  for(let i=0;i<240;i++){now+=250;audio.currentTime+=.25;audio.dispatchEvent(new Event('timeupdate'));}
  assert.deepEqual(counts,{sample:240,checkpoint:240,prefetch:240,fx:240,progress:0,lyrics:0,position:60});
  assert.equal(audio.currentTime,60);
  audio.currentTime=83;audio.dispatchEvent(new Event('seeked'));assert.equal(calls.at(-1).position,83);
  audio.playbackRate=1.5;audio.dispatchEvent(new Event('ratechange'));assert.equal(calls.at(-1).playbackRate,1.5);
  ctx.document.hidden=false;visListeners.forEach(fn=>fn());
  assert.equal(counts.progress,1);assert.equal(counts.lyrics,1);assert.equal(ctx.lyLastTarget,null);
  audio.currentTime+=.25;now+=250;audio.dispatchEvent(new Event('timeupdate'));
  assert.equal(counts.progress,2);assert.equal(counts.lyrics,2);
});
test('full mobile dock timer exists only when the full player is visible and open',()=>{
  const flags=new Set(['on']),bodyFlags=new Set(),timers=new Map();let sequence=0,layoutReads=0,mobile=true;
  const list=s=>({contains:k=>s.has(k),remove:k=>s.delete(k),toggle(k,v){if(v)s.add(k);else s.delete(k);}});
  const full={classList:list(flags),querySelector(){return {getBoundingClientRect(){layoutReads++;return {bottom:0};}};}},
    ctx=vm.createContext({
      $:()=>full,document:{hidden:false,body:{classList:list(bodyFlags)}},
      fmobIsMobile:()=>mobile,lyricsShown:()=>false,
      setInterval(fn){timers.set(++sequence,fn);return sequence;},clearInterval(id){timers.delete(id);}
    });
  vm.runInContext(part('var _fmobDockBound=false','var mobileAuraFrame='),ctx);
  ctx.fmobDockPolling();assert.equal(timers.size,0);
  bodyFlags.add('full-open');ctx.fmobDockPolling();ctx.fmobDockPolling();assert.equal(timers.size,1);
  [...timers.values()][0]();assert.equal(bodyFlags.has('fmob-dock'),true);
  ctx.document.hidden=true;ctx.fmobDockPolling();assert.equal(timers.size,0);
  const old=layoutReads;ctx.fmobDockSync();assert.equal(layoutReads,old);
  ctx.document.hidden=false;ctx.fmobDockPolling();assert.equal(timers.size,1);
  mobile=false;ctx.fmobDockPolling();assert.equal(timers.size,0);assert.equal(bodyFlags.has('fmob-dock'),false);
  mobile=true;ctx.fmobDockPolling();assert.equal(timers.size,1);
  bodyFlags.delete('full-open');ctx.fmobDockPolling();assert.equal(timers.size,0);
});
