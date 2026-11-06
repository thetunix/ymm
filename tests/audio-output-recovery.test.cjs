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
