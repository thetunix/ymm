"use strict";
// Импорт/экспорт бэкапа (ymm-backup.zip), совместимо с оригинальным модом.
const fs = require("fs");
const path = require("path");
const cfg = require("../config");
const { send, readBody } = require("../http");
const { db, save } = require("../store");
const { log } = require("../log");
const { zipWrite } = require("../zip");
const { importBackup } = require("../backupImport");
const { isAdmin } = require("../admin");

async function handle(ctx) {
  const { req, res, p, s } = ctx;

  // ---- ИМПОРТ ----
  if (p === "/api/import" && req.method === "POST") {
    if (!isAdmin(s)) { send(res, 403, { ok: false, error: "Импортировать общую библиотеку может только владелец сервера" }); return true; }
    const buf = await readBody(req, cfg.MAX_IMPORT);
    let counts; try { counts = importBackup(buf, s.login); } catch (e) { send(res, 400, { ok: false, error: e.message }); return true; }
    log("IMPORT tracks=" + counts.tracks, "covers=" + counts.covers, "renames=" + counts.renames, "uploads=" + counts.uploads, "by", s.login);
    send(res, 200, { ok: true, counts });
    return true;
  }

  // ---- ЭКСПОРТ (совместим с модом) ----
  if (p === "/api/export") {
    const entries = [];
    const man = { type: "ymm-backup", version: 1, app: "YandexMusicWeb", createdAt: new Date().toISOString(), renames: db.renames, uploads: db.uploads, replacerEnabled: true, tracks: [], covers: [], missing: [] };
    for (const [id, r] of Object.entries(db.replacements)) {
      const f = path.join(cfg.AUDIO_DIR, r.file);
      if (fs.existsSync(f)) { const arc = "audio/" + encodeURIComponent(id) + (r.ext || path.extname(r.file)); entries.push({ name: arc, data: fs.readFileSync(f) }); man.tracks.push({ trackId: id, archivePath: arc, originalName: r.title || id, enabled: r.enabled !== false }); }
    }
    for (const [id, c] of Object.entries(db.covers)) {
      const f = path.join(cfg.COVERS_DIR, c.file);
      if (fs.existsSync(f)) { const arc = "covers/" + encodeURIComponent(id) + (c.ext || path.extname(c.file)); entries.push({ name: arc, data: fs.readFileSync(f) }); man.covers.push({ trackId: id, archivePath: arc }); }
    }
    entries.unshift({ name: "manifest.json", data: Buffer.from(JSON.stringify(man, null, 2), "utf8") });
    const zipBuf = zipWrite(entries);
    const stamp = new Date().toISOString().slice(0, 10);
    send(res, 200, zipBuf, { "Content-Type": "application/zip", "Content-Disposition": "attachment; filename=\"ymm-backup-" + stamp + ".zip\"" });
    return true;
  }

  return false;
}

module.exports = handle;
