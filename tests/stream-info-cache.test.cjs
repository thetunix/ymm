const assert = require('node:assert/strict');
const client = require('../src/yandex/client');
let calls = 0, fail = false;
client.api = async () => { calls++; await new Promise(resolve => setImmediate(resolve)); if (fail) throw Error('CDN lookup failed'); return { downloadInfo: { url: 'https://cdn.test/' + calls, codec: 'mp3' } }; };
const { getStreamInfo } = require('../src/yandex/catalog');
(async () => {
  const first = await Promise.all(Array.from({ length: 6 }, () => getStreamInfo('token-a', '1', { compat: true })));
  assert.equal(calls, 1, 'concurrent byte ranges share one upstream lookup');
  assert(first.every(info => info.url === first[0].url));
  await getStreamInfo('token-a', '1', { compat: true }); assert.equal(calls, 1);
  await getStreamInfo('token-b', '1', { compat: true }); assert.equal(calls, 2, 'account tokens stay isolated');
  await getStreamInfo('token-a', '1'); assert.equal(calls, 3, 'codec preferences stay isolated');
  await getStreamInfo('token-a', '1', { compat: true, download: true }); assert.equal(calls, 4, 'downloads stay isolated');
  await getStreamInfo('token-a', '1', { compat: true, fresh: true }); assert.equal(calls, 5, 'recovery refreshes signed URL');
  const now = Date.now; Date.now = () => now() + 31000;
  try { await getStreamInfo('token-a', '1', { compat: true }); assert.equal(calls, 6, 'URLs expire'); } finally { Date.now = now; }
  fail = true; await assert.rejects(getStreamInfo('token-a', 'bad'));
  fail = false; assert((await getStreamInfo('token-a', 'bad')).url, 'failure is not cached');
  console.log('PASS: stream URL coalescing, token/codec/download isolation, expiry, forced refresh and failure retry');
})().catch(error => { console.error(error); process.exitCode = 1; });
