"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { collectCatalogIds } = require("../public/js/local-audio.js");

test("legacy IndexedDB audio replacements are included in the My replacements catalog", () => {
  const backup = {
    tracks: { "100": { fileKey: "backup:100" } },
    renames: { "200": "Renamed only" },
    covers: { "300": { fileKey: "cover:300" } },
    uploads: { "u400": { title: "Uploaded" } }
  };
  const legacyIds = new Set(["42", "100", "u500", "42"]);

  assert.deepEqual(
    collectCatalogIds(backup, legacyIds, true),
    ["100", "200", "300", "u400", "42", "u500"]
  );
  assert.deepEqual(
    collectCatalogIds(backup, legacyIds, false),
    ["100", "200", "300", "42"]
  );
});

test("local catalog tolerates missing backup metadata", () => {
  assert.deepEqual(collectCatalogIds(null, new Set(["42"]), true), ["42"]);
});
