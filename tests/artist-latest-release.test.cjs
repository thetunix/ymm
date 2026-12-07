"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const app = fs.readFileSync(path.join(__dirname, "../public/js/app.js"), "utf8");
const releaseCode = app.slice(app.indexOf("function albumReleaseStamp("), app.indexOf("function albumKindLabel("));
const catalogCode = app.slice(app.indexOf("function ownArtistAlbums("), app.indexOf("/* ---- release card / familiar v2"));

function latestContext(jget) {
  const context = vm.createContext({ jget });
  vm.runInContext(releaseCode + catalogCode, context);
  return context;
}

const jealous = { id: "1", title: "Jealous", artistId: "14", releaseDate: "2026-04-10" };
const summer = { id: "2", title: "летник", releaseDate: "2026-07-03T00:00:00+03:00" };

test("a newer release on the next page beats the first page and the brief artist response", async () => {
  const pages = [];
  const ctx = latestContext(async url => {
    const page = new URL(url, "http://localhost").searchParams.get("page");
    pages.push(page);
    if (page === "0") return { items: [jealous], hasMore: true };
    return { items: [summer], hasMore: false };
  });
  const result = await ctx.loadArtistReleaseAlbums("14", "madk1d", [jealous]);
  assert.deepEqual(pages, ["0", "1"]);
  assert.equal(ctx.latestArtistAlbum(result).title, "летник");
  assert.match(ctx.albumReleaseLabel(summer), /^3 июля 2026/);
});

test("brief release survives an unavailable catalog, and repeated pages stop pagination", async () => {
  let calls = 0;
  const ctx = latestContext(async () => {
    calls++;
    return { items: [summer], hasMore: true };
  });
  const result = await ctx.loadArtistReleaseAlbums("14", "madk1d", [jealous]);
  assert.equal(calls, 2);
  assert.equal(result.length, 2);
  const offline = latestContext(async () => { throw Error("offline"); });
  assert.equal(offline.latestArtistAlbum(await offline.loadArtistReleaseAlbums("14", "madk1d", [jealous])), jealous);
});
