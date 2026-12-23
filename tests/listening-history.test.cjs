const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createOutbox } = require('../public/js/listening-history.js');

const settle = () => new Promise(resolve => setImmediate(resolve));
const event = (played) => ({ playId: 'play-1', played, timestamp: new Date().toISOString() });

function fixture(send, events = new Map()) {
  let accepted = 0;
  const outbox = createOutbox({
    storage: {
      getItem: key => events.get(key),
      setItem: (key, value) => events.set(key, value),
      removeItem: key => events.delete(key)
    },
    send,
    onAccepted: () => accepted++,
    setTimer: callback => callback,
    clearTimer: () => {}
  });
  return { outbox, events, accepted: () => accepted };
}

test('retries the latest checkpoint of the same play after a network error', async () => {
  const calls = [];
  const { outbox, events, accepted } = fixture(async listen => {
    calls.push(listen);
    if (calls.length === 1) throw Error('offline');
    return { ok: true };
  });
  outbox.enqueue('42', event(25));
  await settle();
  outbox.enqueue('42', event(56));
  assert.equal(JSON.parse(events.get('ymm.history.pending.42'))[0].played, 56);
  outbox.retryNow();
  await settle();
  assert.deepEqual(calls.map(listen => [listen.playId, listen.played]), [['play-1', 25], ['play-1', 56]]);
  assert.equal(accepted(), 1);
  assert.equal(events.size, 0);
});

test('stored listens resume only for their own account', async () => {
  const events = new Map([['ymm.history.pending.42', JSON.stringify([event(50)])]]);
  const calls = [];
  const { outbox } = fixture(async listen => {
    calls.push(listen);
    return { ok: true };
  }, events);
  outbox.useAccount('42');
  outbox.useAccount('43');
  await settle();
  assert.equal(calls.length, 0);
  assert(events.has('ymm.history.pending.42'));
  outbox.useAccount('42');
  await settle();
  assert.equal(calls[0].played, 50);
  assert.equal(events.size, 0);
});

test('a failed listen defers to the next queued play and remains eligible for retry', async () => {
  const submitted = [];
  let failed = false;
  const { outbox, events } = fixture(async listen => {
    submitted.push(listen.playId);
    if (listen.playId === 'play-1' && !failed) {
      failed = true;
      throw Error('temporary error');
    }
    return { ok: true };
  });
  outbox.enqueue('42', event(25));
  outbox.enqueue('42', { ...event(42), playId: 'play-2' });
  await settle();
  assert.deepEqual(JSON.parse(events.get('ymm.history.pending.42')).map(listen => listen.playId), ['play-2', 'play-1']);
  outbox.retryNow();
  await settle();
  assert.deepEqual(submitted, ['play-1', 'play-2', 'play-1']);
  assert.equal(events.size, 0);
});

test('periodic and final checkpoints preserve the play ID and use ordinary requests', () => {
  const vm = require('node:vm');
  const app = require('node:fs').readFileSync(require.resolve('../public/js/app.js'), 'utf8').replace(/\r\n/g, '\n');
  const requests = [];
  let now = 0;
  const audio = { currentTime: 0, duration: 100, playbackRate: 1, src: 'file', paused: false, ended: false };
  const ctx = vm.createContext({
    audio, me: { uid: '42' }, performance: { now: () => now },
    playbackEvent: null, waveMode: false, queuePlaylistId: '', queueHistoryGroup: '',
    window: { crypto: { randomUUID: () => 'f3e43a0d-4051-40ce-a8c0-390b5d17fa82' },
      ymmListeningHistory: { record() {}, enqueue(uid, payload, keepalive) { requests.push({ ...payload, keepalive }); } } }
  });
  vm.runInContext(app.slice(app.indexOf('function playbackEventId('), app.indexOf("window.addEventListener('pagehide',function(){\n  if(playbackEvent")), ctx);
  ctx.beginPlaybackEvent({ id: '123', albumId: '456', durationMs: 100000 });
  ctx.samplePlayback(audio);
  now = 44000; audio.currentTime = 44;
  ctx.samplePlayback(audio);
  ctx.checkpointPlayback(false, false, 45);
  assert.equal(requests.length, 0);
  now = 45000; audio.currentTime = 45;
  ctx.samplePlayback(audio);
  ctx.checkpointPlayback(false, false, 45);
  now = 100000; audio.currentTime = 100; audio.paused = true; audio.ended = true;
  ctx.finishPlaybackEvent(false);
  assert.deepEqual(requests.map(({ played, keepalive }) => [played, keepalive]), [[45, false], [100, false]]);
  assert.equal(requests[0].playId, requests[1].playId);
  assert.equal(requests[1].position, 100);
  assert.equal(requests[1].changedTrack, false);
});
