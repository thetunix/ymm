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
  for(const [id,fn] of [...timers]){timers.delete(id);fn();}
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


  c.window.ymmDirect={};eqEnabled=true;c.ensurePlayerAudioFx();
  assert.equal(c.audio.crossOrigin,'anonymous','direct CDN audio must opt into CORS before attaching EQ');
  let lookups=0;
  const preload={window:{ymmDirectStream:async id=>{lookups++;return 'https://cdn.test/'+id;}},IS_IOS:true,repeat:0,qi:0,queue:[{id:'1'},{id:'2'}],nextA:null,nextId:null,Map,Date,Promise,String,Audio:class {constructor(){throw Error('iOS prefetch must not create another audio element');}}};
  vm.createContext(preload);
  vm.runInContext(cut('const directStreamCache=', 'async function prefetchQueuePage('),preload);
  preload.preloadNext();preload.preloadNext();await tick();
  assert.equal(lookups,1,'next-track URL is prepared once without a second player');
  console.log('PASS: interrupted output, user pause, EQ bypass and position restoration');
})().catch(error => { console.error(error); process.exitCode = 1; });
