"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseLegacyCatalog,
  parseV2Catalog,
  parseSupplementalCatalog,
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
