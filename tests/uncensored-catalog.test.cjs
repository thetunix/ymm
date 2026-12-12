"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseLegacyCatalog,
  parseV2Catalog,
  parseSupplementalCatalog,
  parseCustomCatalog,
  loadCatalog,
  allowedAudioUrl
} = require("../src/uncensored");

test("legacy catalog accepts only allowlisted raw GitHub audio URLs with matching IDs", () => {
  const catalog = parseLegacyCatalog({
    tracks: {
      "123": "https://raw.githubusercontent.com/Hazzz895/FckCensorData/refs/heads/main/tracks/123",
      "124": "https://evil.example/audio/124",
      "125": "https://raw.githubusercontent.com/other/repo/main/tracks/125",
      "126": "https://raw.githubusercontent.com/Hazzz895/FckCensorData/refs/heads/main/tracks/123"
    }
  });
  assert.deepEqual([...catalog.keys()], ["123"]);
  assert.equal(catalog.get("123").source, "legacy");
});

test("v2 catalog expands sharded URL templates and keeps metadata", () => {
  const catalog = parseV2Catalog({
    sources: [{
      tracks: { "123": { title: "Песня", artists: "Исполнитель" } },
      tracksStorages: [{
        urlTemplate: "raw.githubusercontent.com/fcensor-data/FkCensorData_01/refs/heads/main/tracks/%%",
        trackIds: [123, { id: 456, durationMs: 1200 }]
      }]
    }]
  });
  assert.equal(catalog.size, 2);
  assert.equal(catalog.get("123").title, "Песня");
  assert.equal(catalog.get("123").artists, "Исполнитель");
  assert.equal(catalog.get("456").durationMs, 1200);
  assert.match(catalog.get("456").url, /FkCensorData_01\/refs\/heads\/main\/tracks\/456$/);
});

test("supplemental repositories are accepted only from the fixed allowlist", () => {
  const catalog = parseSupplementalCatalog([
    { repo: "artikl95-source/FckCensorData", id: "107367770", title: "Смокиш" },
    { repo: "attacker/repo", id: "123" }
  ]);
  assert.equal(catalog.size, 1);
  assert.equal(catalog.get("107367770").source, "supplemental");
  assert.equal(catalog.get("107367770").title, "Смокиш");
});

test("audio URL validator rejects non-HTTPS, query strings and unapproved paths", () => {
  assert.equal(allowedAudioUrl("http://raw.githubusercontent.com/Hazzz895/FckCensorData/main/tracks/123"), "");
  assert.equal(allowedAudioUrl("https://raw.githubusercontent.com/Hazzz895/FckCensorData/main/tracks/123?x=1"), "");
  assert.equal(allowedAudioUrl("https://raw.githubusercontent.com/attacker/repo/main/tracks/123"), "");
});

test("track availability checks only one authenticated catalog entry", async () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  const module = { exports: {} };
  const lookedUp = [];
  let result;
  vm.runInNewContext(fs.readFileSync(require.resolve("../src/routes/stream"), "utf8"), {
    module,
    require(name) {
      if (name === "../uncensored") return { async findTrack(id) {
        lookedUp.push(id);
        return id === "123" ? { url: "https://fixture.example/123" } : null;
      } };
      if (name === "../http") return { send: (_, status, body) => { result = [status, body.available]; } };
      return {};
    }
  });
  const path = "/api/uncensored/available";
  async function check(id, session) {
    await module.exports({ p: path, req: { method: "GET" }, res: {}, s: session,
      u: new URL("https://fixture.example" + path + "?id=" + encodeURIComponent(id)) });
    return result;
  }
  assert.deepEqual(await check("123", null), [401, undefined]);
  assert.deepEqual(await check("../123", {}), [400, undefined]);
  assert.deepEqual(await check("123", {}), [200, true]);
  assert.deepEqual(await check("124", {}), [200, false]);
  assert.deepEqual(lookedUp, ["123", "124"]);
});

test("custom catalog restricts audio to own repository and overrides upstream IDs", async () => {
  const custom = { tracks: { "123": { title: "Better recording", url: "https://evil.example/x" }, "456": {}, "../oops": {} } };
  const parsed = parseCustomCatalog(custom);
  assert.deepEqual([...parsed.keys()], ["123", "456"]);
  assert.equal(parsed.get("123").url, "https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/tracks/123");
  assert.equal(allowedAudioUrl(parsed.get("123").url), parsed.get("123").url);
  const oldFetch = global.fetch;
  global.fetch = async url => new Response(JSON.stringify(
    url.includes("custom_tracks.json") ? custom :
    url.includes("list_v2.json") ? { sources: [{ tracksStorages: [{
      urlTemplate: "raw.githubusercontent.com/fcensor-data/FkCensorData_01/refs/heads/main/tracks/%%",
      trackIds: ["123", "789"]
    }] }] } : { tracks: {} }
  ));
  try {
    const catalog = await loadCatalog(true);
    assert.equal(catalog.entries.get("123").source, "custom");
    assert.equal(catalog.entries.get("456").source, "custom");
    assert.equal(catalog.entries.get("789").source, "v2");
  } finally { global.fetch = oldFetch; }
});
