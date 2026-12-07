"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const app = fs.readFileSync(path.join(__dirname, "../public/js/app.js"), "utf8");

test("artist latest release is loaded from the full direct-albums catalog", () => {
  assert.match(app, /async function loadArtistReleaseAlbums\(id,name,fallback\)/);
  assert.match(app, /\/api\/artist\/albums\?id='\+encodeURIComponent\(id\)\+'&page=0&limit=100/);
  assert.match(app, /if\(full\.length\)return full;/);
  assert.match(app, /return ownArtistAlbums\(fallback\|\|\[\],id,name\);/);
});

test("desktop and mobile artist pages share the corrected release list", () => {
  assert.match(app, /rememberArtist\(a\);d\.info\.albums=await loadArtistReleaseAlbums\(id,a\.name,d\.info\.albums\);/);
  assert.match(app, /function renderArtistMobilePage\(c,d,id\)/);
  assert.match(app, /fillArtistRelease\(albums\)/);
});
