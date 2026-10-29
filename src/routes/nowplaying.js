"use strict";
// Мост "сейчас играет" для обоев Wallpaper Engine.
// Публичный роут (без авторизации): страница сайта сообщает сюда текущий трек,
// обои раз в секунду читают состояние. Хранится только в памяти процесса.
const { send, readBody } = require("../http");

let state = { ok: true, ts: 0, playing: false, paused: true, position: 0, track: null, lyrics: [], lyricsSource: "", isSynced: false };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

async function handle(ctx) {
  const { req, res, p } = ctx;
  if (p !== "/api/np") return false;

  if (req.method === "OPTIONS") { send(res, 204, "", CORS); return true; }

  if (req.method === "POST") {
    try {
      const raw = await readBody(req, 400000);
      const body = JSON.parse(raw.toString("utf8") || "{}");
      const track = body.track || null;
      state = {
        ok: true,
        ts: Date.now(),
        playing: !!track,
        paused: !!body.paused,
        position: Number(body.position) || 0,
        track: track && {
          id: String(track.id || ""),
          title: String(track.title || ""),
          artist: String(track.artist || ""),
          cover: String(track.cover || ""),
          durationSec: Number(track.durationSec) || 0,
          explicit: !!track.explicit,
          liked: !!track.liked
        },
        lyrics: Array.isArray(body.lyrics) ? body.lyrics.slice(0, 800) : [],
        lyricsSource: String(body.lyricsSource || ""),
        isSynced: !!body.isSynced
      };
      send(res, 200, { ok: true }, CORS);
    } catch (e) { send(res, 400, { ok: false, error: "bad body" }, CORS); }
    return true;
  }

  // GET — то, что читают обои
  const age = state.ts ? Date.now() - state.ts : null;
  send(res, 200, Object.assign({}, state, { age, stale: age == null || age > 8000 }), CORS);
  return true;
}

module.exports = handle;
