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
