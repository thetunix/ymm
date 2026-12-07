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
