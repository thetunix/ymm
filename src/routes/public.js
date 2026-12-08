"use strict";
// Публичные роуты (без авторизации): health, обложка (GET), прокси картинок.
const fs = require("fs");
const path = require("path");
const cfg = require("../config");
const { send, imgType } = require("../http");
const { db } = require("../store");
const { version } = require("../../package.json");

let vibeShaderSource = null;

async function handle(ctx) {
  const { req, res, u, p } = ctx;

  if (p === "/api/health") {
    send(res, 200, { ok: true, version, sessions: Object.keys(db.sessions).length, replacements: Object.keys(db.replacements).length, renames: Object.keys(db.renames).length, covers: Object.keys(db.covers).length, uploads: Object.keys(db.uploads).length });
    return true;
  }

  // Serve the existing wave visualizer from the shared static resources.
  if (p === "/api/vibe-shader" && req.method === "GET") {
    try {
      if (!vibeShaderSource) vibeShaderSource = JSON.parse(fs.readFileSync(path.join(cfg.PUBLIC_DIR, "js/vibe-shader.json"), "utf8")).source;
      send(res, 200, { ok: true, source: vibeShaderSource }, { "Cache-Control": "no-cache" });
    } catch (e) { send(res, 500, { ok: false, error: e.message }); }
    return true;
  }

  // ---- обложка (публично, локальный файл) ----
  const mCovGet = p.match(/^\/api\/cover\/(.+)$/);
  if (mCovGet && req.method === "GET") {
    const id = decodeURIComponent(mCovGet[1]); const c = db.covers[id];
    if (c) { const f = path.join(cfg.COVERS_DIR, c.file); if (fs.existsSync(f)) { send(res, 200, fs.readFileSync(f), { "Content-Type": imgType(c.ext), "Cache-Control": "no-cache" }); return true; } }
    send(res, 404, "no cover");
    return true;
  }

  if (p === "/api/img" && req.method === "GET") {
    const raw = u.searchParams.get("u") || "";
    if (!/^https:\/\/[a-z0-9.-]*yandex\.(net|ru)\//i.test(raw)) { send(res, 400, "bad url"); return true; }
    try {
      const up = await fetch(raw);
      if (!up.ok) { send(res, 502, "upstream"); return true; }
      const buf = Buffer.from(await up.arrayBuffer());
      send(res, 200, buf, { "Content-Type": up.headers.get("content-type") || "image/jpeg", "Cache-Control": "public, max-age=86400", "Access-Control-Allow-Origin": "*" });
    } catch (e) { send(res, 502, "img fail"); }
    return true;
  }

  return false;
}

module.exports = handle;
