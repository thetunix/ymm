const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const app = fs.readFileSync(require('node:path').join(__dirname, '../public/js/app.js'), 'utf8');
function cut(start, end) { return app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start))); }
const tick = () => new Promise(resolve => setImmediate(resolve));

(async () => {
  let eqEnabled = true, resumes = 0, detached = 0, plays = 0;
  const timers = new Map(); let timerId = 0;
  const gain = { value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} };
  class FakeAudio {
    constructor() { this.src = '/api/stream/1'; this.currentTime = 37; this.volume = .8; this.playbackRate = 1; this.paused = false; }
    pause() { this.paused = true; }
    play() { plays++; this.paused = false; return Promise.resolve(); }
    removeAttribute() {} load() {} remove() {}
    addEventListener(type, fn) { if (type === 'loadedmetadata') this.restore = fn; }
  }
  class FakeContext {
    constructor() { this.state = 'running'; this.currentTime = 0; }
    createGain() { return { gain, connect() {} }; }
    createMediaElementSource() { return { connect() {} }; }
    resume() { resumes++; return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
  }
  const c = {
    audioPlayPending:null,audioPlayEpoch:0,sourceAssignment:0,
    window: { AudioContext: FakeContext, ymmEqualizer: { enabled: () => eqEnabled, attach() {}, detach() { detached++; } } },
    Audio: FakeAudio, audio: new FakeAudio(), playbackWanted: true, audioInterrupted: false,
    getSetting: () => 0, attachAudio() {}, document: { addEventListener() {} }, setPP() {},
    setTimeout(fn) { timers.set(++timerId, fn); return timerId; }, clearTimeout(id) { timers.delete(id); },
    requestAudioPlay() { plays++; c.audio.paused = false; }, repeat: 0
  };
  vm.createContext(c);
  vm.runInContext(cut('/* Player feedback:', '// Capture sees buttons'), c);
  c.ensurePlayerAudioFx(); const ctx = c.playerFxContext;
  ctx.state = 'interrupted'; ctx.onstatechange();
  assert(c.audio.paused, 'silent output freezes the media position');
  assert(c.playbackWanted, 'interruption retains playback intent');
  assert.equal(resumes, 1, 'context recovery starts without a foreground event');
  ctx.state = 'running'; ctx.onstatechange();
  assert(!c.audio.paused); assert.equal(timers.size, 0, 'successful resume cancels rebuild');
  c.playbackWanted = false; c.audio.pause(); ctx.state = 'suspended'; ctx.onstatechange();
  ctx.state = 'running'; ctx.onstatechange(); assert(c.audio.paused, 'user pause survives context recovery');
  c.playbackWanted = true; c.audioInterrupted = true; ctx.state = 'interrupted'; ctx.onstatechange();
  assert.equal(resumes, 1, 'do not resume during a system interruption');
  c.audioInterrupted = false; c.ensurePlayerAudioFx();
  eqEnabled = false; c.rebuildPlayerAudio(); c.audio.restore();
  assert.equal(c.audio.currentTime, 37); assert.equal(c.audio.volume, .8);
  assert.equal(c.playerFxContext, null); assert.equal(detached, 1);
  assert.equal(c.ensurePlayerAudioFx(), false, 'bypass uses native media output');
  c.rebuildPlayerAudio(); c.audio.src = '/api/stream/2'; c.audio.currentTime = 0; c.audio.restore();
  assert.equal(c.audio.currentTime, 0, 'late metadata cannot seek the next track to the previous position');

  // Use the actual play handler with an unresponsive native bridge.
  let activationReply;
  Object.assign(c, { cur_track: () => ({ id: '1' }), keepAlive() {}, pausePlayback() { c.playbackWanted = false; },
    scheduleAudioRecovery() { throw Error('unexpected stream recovery'); }, toast() {} });
  c.window.ymmIOS = { activateAudio() {} };
  c.window.ymmEqualizer.activate = () => new Promise(resolve => { activationReply = resolve; });
  vm.runInContext(cut('function requestAudioPlay(', 'function pausePlayback('), c);
  const before = plays; c.requestAudioPlay();
  assert.equal(plays, before + 1, 'play starts before native acknowledgement');
  c.playbackWanted = false; c.audio.pause(); activationReply(true); await tick();
  assert(c.audio.paused, 'late native reply cannot undo user pause');
  c.playbackWanted = true; c.audio.play = () => Promise.reject({ name: 'AbortError' });
  await c.requestAudioPlay(true); assert(c.playbackWanted, 'source-switch abort is not a failed track');
  let rejectOld;
  c.audio.play = () => new Promise((resolve, reject) => { rejectOld = reject; });
  const pending = c.requestAudioPlay(true); c.audio = new FakeAudio();
  rejectOld({ name: 'NotAllowedError' }); await pending;
  assert(c.playbackWanted, 'old media element failure cannot pause its replacement');
  console.log('PASS: interrupted output, resume, user pause, native bypass, position, delayed activation and stale play failures');
})().catch(error => { console.error(error); process.exitCode = 1; });


// Background login and natural iOS track handoff regressions.
(async () => {
  const cases = [
    ['upstream 401, valid YMM session', [[401,{upstream:401}],[200,{ok:true}]], 'visible', 0],
    ['locked screen', [[401,{upstream:401}]], 'hidden', 0],
    ['confirmed missing session', [[401,{ok:false}],[401,{ok:false}],[401,{ok:false}]], 'visible', 1],
    ['transient session error', [[401,{ok:false}],[401,{ok:false}],[200,{ok:true}]], 'visible', 0],
    ['upstream gateway error', [[401,{ok:false}],[401,{upstream:401,ok:false}]], 'visible', 0],
  ];
  for (const [name, replies, visibilityState, expected] of cases) {
    let redirects=0, requests=0;
    const c={
      fetch:async()=>{requests++;const reply=replies.shift();assert(reply,name+' unexpected request');return {status:reply[0],json:async()=>reply[1]};},
      document:{visibilityState,addEventListener(){}},
      location:{replace(path){assert.equal(path,'/login');redirects++;}}
    };
    vm.createContext(c);
    vm.runInContext(cut('// A 401 from an upstream','function xhrUp('),c);
    await assert.rejects(c.api('/api/wave'),/401/);
    if(visibilityState==='visible')await c.checkSessionAfter401();
    assert.equal(redirects,expected,name);
    if(visibilityState==='hidden')assert.equal(requests,1,'no session probes during locked playback');
  }
  const calls=[];
  const c={
    window:{},audioPlayEpoch:0,queue:[{id:'1'},{id:'2'}],qi:0,finishPlaybackEvent(){},replacementRequest:0,clearTimeout(){},
    waveEndTimer:0,waveEndAttempts:0,audioSkipPendingId:'',IS_IOS:true,audioInterrupted:false,
    audio:{ended:true,autoplay:false,pause(){calls.push('pause');},load(){calls.push('load');}},
    playbackWanted:false,audioRecoverCount:0,preloadFailedTrackIds:new Set(),AUDIO_RECOVERY_LIMIT:2,
    audioRecoverTimer:0,audioWaitTimer:0,desktopPlayer:false,nextA:null,
    assignPlayerSource(id){calls.push('src:'+id);c.audio.ended=false;},
    requestAudioPlay(){calls.push('play');},saveLast(){calls.push('save');},
    updateHomeShaderColor(){throw Error('artwork rendering failed');},applyLySourceForTrack(){},fillFullMobile(){},
    updateNow(){},markPlaying(){},waveMode:false,queuePager:null,prefetchQueuePage(){},preloadNext(){},
    $(){return {classList:{contains:()=>false}};},renderQueuePanel(){}
  };
  vm.createContext(c);vm.runInContext(cut('async function playAtNow(i)','let queueDragIndex='),c);
  await c.playAtNow(1);
  assert.deepEqual(calls,['src:2','play','save'],'iOS EOF starts audio before rendering and avoids extra pause/load');
  assert.equal(c.audio.autoplay,true);assert.equal(c.qi,1);
  console.log('PASS: confirmed session invalidation, background auth protection and iOS EOF handoff');
})().catch(error=>{console.error(error);process.exitCode=1;});
