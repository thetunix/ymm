const assert = require("node:assert/strict");
const client = require("../src/yandex/client");
let calls = [];
client.api = async (_token, path, options) => {
  calls.push({ path, ids: options.form["track-ids"] });
  await new Promise(resolve => setImmediate(resolve));
  return options.form["track-ids"].split(",").map(id => ({
    id, title: "Track " + id, artists: [{ id: "artist-1", name: "Artist" }],
    albums: [{ id: "album-1", title: "Album" }], durationMs: 180000,
  }));
};
const { getTracks } = require("../src/yandex/catalog");
(async () => {
  const first = await getTracks("token-a", ["1", "2"]);
  assert.deepEqual(first.map(x => x.id), ["1", "2"]);
  assert.equal(calls.length, 1);
  const cached = await getTracks("token-a", ["1", "2"]);
  assert.equal(calls.length, 1, "same account reuses cached metadata");
  assert.deepEqual(cached.map(x => x.title), ["Track 1", "Track 2"]);
  const overlap = await getTracks("token-a", ["2", "3"]);
  assert.equal(calls.length, 2, "overlapping page fetches only missing IDs");
  assert.equal(calls[1].ids, "3");
  await getTracks("token-b", ["1"]);
  assert.equal(calls.length, 3, "metadata cache is isolated by account token");
  console.log("PASS: track metadata cache, overlap reuse and token isolation");
})().catch(error => { console.error(error); process.exitCode = 1; });
