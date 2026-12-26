"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const app = fs.readFileSync(path.join(__dirname, "../public/js/app.js"), "utf8");
const cut = (start, end) => app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
  let timerId = 0;
  const timers = new Map();
  const context = vm.createContext({
    AbortController,
    window: {},
    setTimeout(fn) { timers.set(++timerId, fn); return timerId; },
    clearTimeout(id) { timers.delete(id); },
  });
  const expire = () => {
    for (const [id, fn] of timers) {
      timers.delete(id);
      fn();
    }
  };
  return { context, expire };
}

test("a hung direct catalog call times out and releases the shared cache entry", async () => {
  const { context, expire } = fixture();
  let calls = 0;
  context.api = () => {
    calls++;
    if (calls === 1) return new Promise(() => {});
    return Promise.resolve({ ok: true, json: async () => ({ items: ["available"] }) });
  };
  context.publicTrackShareMetadata = new Map();
  vm.runInContext(cut("function rememberPublicShareMetadata(", "function yandexTrackShareUrl("), context);
  vm.runInContext(cut("function withRequestDeadline(", "async function jaction("), context);
  const a = context.jget("/api/album?id=5");
  const b = context.jget("/api/album?id=5");
  const assertions = Promise.all([assert.rejects(a, /слишком долго/), assert.rejects(b, /слишком долго/)]);
  await flush();
  assert.equal(calls, 1);
  expire();
  await assertions;
  assert.deepEqual(Array.from((await context.jget("/api/album?id=5")).items), ["available"]);
  assert.equal(calls, 2);
});

test("a stalled audio lookup can retry, never plays the old source, and ignores a late reply", async () => {
  const { context, expire } = fixture();
  const urls = [];
  const retried = [];
  const audio = { src: "https://fixture/old", removeAttribute() { this.src = ""; }, load() {} };
  Object.assign(context, {
    audio,
    playbackWanted: true,
    me:{uid:'fixture'},SET_PREFIX:'fixture.',localStorage:{getItem:()=>null},
    getSetting: () => 0,
    IS_IOS: true,
    cur_track: () => ({ id: "5" }),
    requestAudioPlay: () => urls.push(audio.src),
    scheduleAudioRecovery: reason => retried.push(reason),
  });
  let lateReply;
  let calls = 0;
  context.window.ymmDirect = true;
  context.window.ymmDirectStream = () => ++calls === 1
    ? new Promise(resolve => { lateReply = resolve; })
    : Promise.resolve("https://fixture/new");
  vm.runInContext(cut("function withRequestDeadline(", "function readApiJson("), context);
  vm.runInContext(cut("const directStreamCache=", "function upcomingId("), context);

  context.assignPlayerSource("5");
  assert.equal(audio.src, "");
  await flush();
  expire();
  await flush();
  assert.deepEqual(retried, ["source"]);
  context.assignPlayerSource("5", "?retry=1");
  await flush();
  lateReply("https://fixture/stale");
  await flush();
  assert.deepEqual(urls, ["https://fixture/new"]);
  assert.equal(context.streamUrl("5"), "https://fixture/new");
});

test("iOS refreshes the next signed link shortly before handoff, once per upcoming track", () => {
  const calls = [];
  let upcoming = "2";
  const current = { id: "1" };
  const ctx = vm.createContext({
    IS_IOS: true, window: { ymmDirectStream() {} }, navigator: { onLine: true },
    ensureDirectStream(id) { calls.push(id); return Promise.resolve(); },
    upcomingId: () => upcoming, cur_track: () => current,
  });
  vm.runInContext(cut("function prewarmPlayableSource(", "function preloadNext("), ctx);
  ctx.refreshUpcomingDirectStream({ duration: 180, currentTime: 121 });
  ctx.refreshUpcomingDirectStream({ duration: 180, currentTime: 164 });
  ctx.refreshUpcomingDirectStream({ duration: 180, currentTime: 166 });
  upcoming = "3";
  ctx.refreshUpcomingDirectStream({ duration: 180, currentTime: 167 });
  assert.deepEqual(calls, ["2", "3"]);
});

test("audio lookup starts before the outgoing fade completes", () => {
  const calls = [];
  let finishFade;
  const ctx = vm.createContext({
    queue: [{ id: "1" }, { id: "2" }],
    prewarmPlayableSource(id) { calls.push("prepare:" + id); },
    transitionPlayerTrack(start) { finishFade = start; },
    playAtNow(i) { calls.push("play:" + i); },
  });
  vm.runInContext(cut("function playAt(i){", "async function playAtNow("), ctx);
  ctx.playAt(1);
  assert.deepEqual(calls, ["prepare:2"]);
  finishFade();
  assert.deepEqual(calls, ["prepare:2", "play:1"]);
});
