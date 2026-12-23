const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../public/js/app.js'), 'utf8');
function load(c, first, next) {
  const start = app.indexOf(first);
  const end = app.indexOf(next, start + first.length);
  assert.ok(start !== -1 && end > start);
  vm.runInContext(app.slice(start, end), c);
}
function resumeCtx(qi = 0, count = 3) {
  const store = new Map(), audio = new EventTarget();
  audio.duration = 180; audio.currentTime = 0;
  let c = vm.createContext({
    queue: Array.from({ length: count }, (_, id) => ({ id: String(id) })), qi, audio,
    getSetting: () => true, waveMode: false, queuePlaylistId: '', queueHistoryGroup: '', queueArtistId: '',
    localStorage: {setItem: (k,v) => store.set(k,v), getItem: k => store.get(k) ?? null},
    cur_track: () => c.queue[c.qi], sourceAssignment: 0,
    assignPlayerSource: () => { c.sourceAssignment++; }, updateNow() {}, markPlaying() {}, preloadNext() {}
  });
  load(c, 'function saveLast()', 'function toggleLyrics()');
  return c;
}
test('restoring a queue of over 400 tracks keeps the selected track and includes follow-up tracks', () => {
  for (const index of [0, 399, 400, 700, 998, 999]) {
    const c = resumeCtx(index, 1000);
    c.saveLast(); c.qi = -1; c.queue = [];
    c.restoreLast();
    assert.equal(c.cur_track()?.id, String(index));
    assert.equal(c.queue.length, 400);
    if (index < 999) assert.equal(c.queue[c.qi + 1]?.id, String(index + 1));
  }
});
test('position recorded for another track never seeks the new track', () => {
  const c = resumeCtx(1);
  c.saveLast();
  c.localStorage.setItem('lastTime', JSON.stringify({trackId:'0',seconds:42}));
  c.restoreLast();
  c.audio.dispatchEvent(new Event('loadedmetadata'));
  assert.equal(c.audio.currentTime, 0);
});
test('restore only seeks the audio assignment it was registered for', () => {
  const c = resumeCtx();
  // Legacy snapshot and timestamp remain compatible.
  c.localStorage.setItem('lastState', JSON.stringify({ queue:c.queue, qi:0 }));
  c.localStorage.setItem('lastTime','32');
  c.restoreLast();
  c.audio.dispatchEvent(new Event('loadedmetadata'));
  assert.equal(c.audio.currentTime, 32);
  c.audio.currentTime = 0;
  c.restoreLast(); c.qi++; c.assignPlayerSource(c.cur_track().id);
  c.audio.dispatchEvent(new Event('loadedmetadata'));
  assert.equal(c.audio.currentTime, 0);
});
function waveCtx() {
  let resolve;
  const calls = [];
  const c = vm.createContext({
    queue:[{id:'one'}], qi:0, waveMode:false, waveGeneration:0, audioPlayEpoch:0,
    waveStation:'old', waveBatchId:'old-batch', repeat:0, failedTrackIds:new Set(), queueNatural:[],
    cur_track: () => c.queue[c.qi], waveFetch: () => new Promise(r=>{resolve=r;}),
    playAt: i=>calls.push(c.queue[i].id), toast() {}
  });
  load(c, 'async function startWaveContinuation()', 'function prev()');
  return {c, calls, deliver: () => resolve({items:[{id:'wave'}],station:'fresh',batchId:'new-batch'})};
}
test('late Wave must not take over a replaced queue, a pause, or a newly enqueued next track', async () => {
  for(const action of ['replace','pause','append','unchanged']) {
    const {c,calls,deliver}=waveCtx(), pending=c.startWaveContinuation();
    if(action==='replace'){ c.queue=[{id:'new'}]; c.waveGeneration++; }
    if(action==='pause') c.audioPlayEpoch++;
    if(action==='append') c.queue.push({id:'manual'});
    deliver(); await pending;
    const valid=action==='unchanged';
    assert.deepEqual(calls,valid?['wave']:[],action);
    assert.equal(c.waveMode,valid,action);
    assert.equal(c.waveStation,valid?'fresh':'old',action);
    assert.equal(c.waveBatchId,valid?'new-batch':'old-batch',action);
  }
});
test('a pending Wave end or its retry never advances playback after an explicit pause', async () => {
  for(const scenario of ['pending','retry']) {
    let finish, timer, calls=0;
    const c = vm.createContext({
      queue:[{id:'one'}], qi:0, waveMode:true, waveGeneration:1, waveEndPromise:null,
      waveEndAttempts:0, waveEndTimer:0, audioPlayEpoch:0, clearTimeout(){},
      setTimeout: fn=>{timer=fn; return 73;}, feedWave:()=>new Promise(r=>{finish=r;}),
      playAt:()=>calls++
    });
    load(c, 'function continueWaveAtEnd()', '/* ============ PLAYER');
    const pending = c.continueWaveAtEnd();
    if(scenario==='pending'){ c.audioPlayEpoch++; c.queue.push({id:'two'}); }
    finish([]); await pending;
    if(scenario==='retry'){
      assert.ok(timer);
      c.audioPlayEpoch++;
      let retries=0;
      c.continueWaveAtEnd=()=>retries++;
      timer(); assert.equal(retries,0);
    }
    assert.equal(calls,0);
  }
});
test('seeking while paused publishes a valid MediaSession position', () => {
  let published;
  const c=vm.createContext({
    window:{}, navigator:{mediaSession:{setPositionState(s){
      if(s.playbackRate===0) throw new TypeError('Invalid playbackRate');
      published=s;
    }}}, audio:{duration:100, currentTime:45, paused:true, playbackRate:1.5}
  });
  load(c,'function updatePos()', '// WebKit can lose');
  c.updatePos();
  assert.equal(published?.position,45);
  assert.equal(published?.playbackRate,1.5);
});
