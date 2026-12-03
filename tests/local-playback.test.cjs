const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../public/js/app.js'), 'utf8');
const requests = [];
let current = { id: '1' }, cached = null, resolveFile, played = 0, released = 0;
const audio = { src: 'server/1', currentTime: 0, play() { played++; return Promise.resolve(); }, addEventListener() {} };
const local = { has: () => true, cached: () => cached, releaseExcept: () => released++, resolve: () => new Promise(resolve => { resolveFile = resolve; }) };
const context = { audioPlayPending:null,audioPlayEpoch:0,sourceAssignment:0,window: { ymmLocalAudio: local }, audio, audioInterrupted: false, playbackWanted: true, cur_track: () => current,
  ensurePlayerAudioFx() {}, keepAlive() {}, scheduleAudioRecovery() {}, pausePlayback() { context.playbackWanted = false; }, toast: value => requests.push(value) };
vm.createContext(context);
vm.runInContext(source.slice(source.indexOf('function requestAudioPlay(nativeReady){'), source.indexOf('function pausePlayback(){')), context);
(async () => {
  let pending = context.requestAudioPlay();
  context.playbackWanted = false; resolveFile('blob:1'); await pending;
  assert.equal(played, 0, 'pausing during DB lookup must not restart audio');
  context.playbackWanted = true;
  pending = context.requestAudioPlay(); current = { id: '2' }; resolveFile('blob:1'); await pending;
  assert.equal(played, 0, 'old lookup must not replace the next track');
  current = { id: '1' }; pending = context.requestAudioPlay(); cached = 'blob:1'; resolveFile(cached); await pending;
  assert.equal(audio.src, 'blob:1'); assert.equal(played, 1); assert.equal(released, 1);
  assert.equal(requests.length, 0);
  console.log('Local playback: pause/rapid switch/source selection PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });
