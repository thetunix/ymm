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
const uncensored = require("../uncensored");
const shared = require("../../public/js/shared-library");

async function handle(ctx) {
  const { req, res, p, s, u } = ctx;
  // The UI can mark the entire list with one request, without exposing stream URLs.
  if (p === "/api/uncensored/ids" && req.method === "GET") {
    if (!s) { send(res, 401, { ok: false, error: "auth" }); return true; }
    try {
      const catalog = await uncensored.loadCatalog();
      send(res, 200, { ok: true, ids: Array.from(catalog.entries.keys()) });
    } catch (_) {
      send(res, 503, { ok: false, error: "catalog unavailable" });
    }
    return true;
  }
  if (p === "/api/uncensored/available" && req.method === "GET") {
    if (!s) { send(res, 401, { ok: false, error: "auth" }); return true; }
    const id = u.searchParams.get("id") || "";
    if (!/^\d{1,20}$/.test(id)) { send(res, 400, { ok: false, error: "invalid track" }); return true; }
    try {
      send(res, 200, { ok: true, available: Boolean(await uncensored.findTrack(id)) });
    } catch (error) {
      log("uncensored lookup failed", id, error && error.message);
      send(res, 503, { ok: false, error: "catalog unavailable" });
    }
    return true;
  }
  const mStream = p.match(/^\/api\/stream\/(.+)$/);
  if (!mStream) return false;

  const id = decodeURIComponent(mStream[1]);
  const rep = db.replacements[id];
  if (rep && rep.enabled !== false) { const f = path.join(cfg.AUDIO_DIR, rep.file); if (fs.existsSync(f)) { log("stream REPLACED", id); streamLocal(req, res, f, rep.ext || path.extname(rep.file)); return true; } }
  if (!s) { send(res, 401, { ok: false, error: "auth" }); return true; }

  // The personal opt-out applies to both library indexes. Shared uploads have
  // no official original: do not treat their only file as a replacement.
  const libraryAllowed = /^u\d{1,20}$/.test(id) || u?.searchParams.get("library") !== "0";
  const sharedUrl = libraryAllowed ? await shared.audio(id) : "";
  if (sharedUrl) {
    try { if (await streamRemote(req, res, sharedUrl, "mp3", { fallbackOnError: true })) return true; } catch (error) { log("shared audio unavailable", id, error.message); }
  }
  if (/^u\d{1,20}$/.test(id)) { send(res, 404, { ok: false, error: "shared audio unavailable" }); return true; }

  // Optional external catalog. Local user replacements above always have priority.
  // If an alternative file is missing or unavailable, continue with the normal Yandex stream.
  if (libraryAllowed && u && u.searchParams.get("uncensored") === "1" && /^\d{1,20}$/.test(id)) {
    try {
      const alternative = await uncensored.findTrack(id);
      if (alternative) {
        const served = await streamRemote(req, res, alternative.url, "mp3", { fallbackOnError: true });
        if (served) {
          log("stream UNCENSORED", id, alternative.source);
          return true;
        }
        log("stream UNCENSORED unavailable; fallback to Yandex", id, alternative.source);
      }
    } catch (error) {
      log("uncensored lookup failed; fallback to Yandex", id, error && error.message);
    }
  }

  const ua = req.headers["user-agent"] || "";
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && /Mobile/.test(ua));
  const fresh = new URL(req.url, 'http://localhost').searchParams.has('retry');
  const info = await ya.getStreamInfo(s.token, id, { compat: isIOS, fresh });
  log("stream yandex", id, info.codec, info.bitrate, isIOS ? "(ios-compat)" : "");
  await streamRemote(req, res, info.url, info.codec);
  return true;
}

module.exports = handle;

