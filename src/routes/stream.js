"use strict";
// Поток трека: заменённый отдаётся с сервера, остальные — напрямую из Яндекса.
const fs = require("fs");
const path = require("path");
const cfg = require("../config");
const ya = require("../yandex");
const { send } = require("../http");
const { db } = require("../store");
const { log } = require("../log");
const { streamLocal, streamRemote } = require("../stream");

async function handle(ctx) {
  const { req, res, p, s } = ctx;
  const mStream = p.match(/^\/api\/stream\/(.+)$/);
  if (!mStream) return false;

  const id = decodeURIComponent(mStream[1]);
  const rep = db.replacements[id];
  if (rep && rep.enabled !== false) { const f = path.join(cfg.AUDIO_DIR, rep.file); if (fs.existsSync(f)) { log("stream REPLACED", id); streamLocal(req, res, f, rep.ext || path.extname(rep.file)); return true; } }
  if (!s) { send(res, 401, { ok: false, error: "auth" }); return true; }
  const ua = req.headers["user-agent"] || "";
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && /Mobile/.test(ua));
  const fresh = new URL(req.url, 'http://localhost').searchParams.has('retry');
  const info = await ya.getStreamInfo(s.token, id, { compat: isIOS, fresh });
  log("stream yandex", id, info.codec, info.bitrate, isIOS ? "(ios-compat)" : "");
  await streamRemote(req, res, info.url, info.codec);
  return true;
}

module.exports = handle;

