"use strict";
// Общая логика импорта ymm-backup.zip (используется и в /api/import, и при seed-импорте на старте).
const fs = require("fs");
const path = require("path");
const cfg = require("./config");
const { db, save } = require("./store");
const { log } = require("./log");
const { unzip } = require("./zip");

// buf: Buffer c ZIP; addedBy: кто добавил (логин или "seed"). Возвращает счётчики.
function importBackup(buf, addedBy) {
  const files = unzip(buf);
  // Desktop archive tools sometimes keep a containing directory and/or a
  // UTF-8 BOM. Resolve one manifest, but never guess between multiple backups.
  let manifestPath = "manifest.json";
  if (!files.has(manifestPath)) {
    const candidates = [...files.keys()].filter(name => /(?:^|\/)manifest\.json$/i.test(name.replace(/\\/g, "/")));
    if (candidates.length > 1) throw new Error("В архиве несколько бэкапов. Выберите один ZIP");
    if (candidates.length === 1) manifestPath = candidates[0];
  }
  const manRaw = files.get(manifestPath);
  if (!manRaw) throw new Error("В архиве нет manifest.json");
  let man; try { man = JSON.parse(manRaw.toString("utf8").replace(/^\uFEFF/, "")); } catch (e) { throw new Error("Повреждён manifest.json"); }
  if (!man || man.type !== "ymm-backup") throw new Error("Неверный формат бэкапа");
  if (man.tracks != null && !Array.isArray(man.tracks) || man.covers != null && !Array.isArray(man.covers)) throw new Error("Повреждён список треков или обложек в manifest.json");
  const prefix = manifestPath.slice(0, manifestPath.lastIndexOf("/") + 1);
  const entryData = archivePath => files.get(archivePath) || files.get(prefix + archivePath);
  // Check every declared entry before touching existing files: a missing last
  // cover or malformed row must not leave the first replacement overwritten.
  for (const map of [man.renames, man.uploads]) {
    if (map != null && (typeof map !== "object" || Array.isArray(map))) throw new Error("Повреждены метаданные бэкапа");
  }
  function prepare(rows, kind) {
    const ids = new Set();
    return (rows || []).map(meta => {
      if (!meta || !["number", "string"].includes(typeof meta.trackId) || !String(meta.trackId).trim() ||
          typeof meta.archivePath !== "string" || !meta.archivePath) throw new Error("Некорректная запись: " + kind);
      const id = String(meta.trackId);
      if (ids.has(id)) throw new Error("Повторяющийся ID: " + id);
      ids.add(id);
      const bytes = entryData(meta.archivePath);
      if (!bytes) throw new Error("В бэкапе отсутствует " + meta.archivePath);
      const ext = path.extname(meta.archivePath) || (kind === "audio" ? ".mp3" : ".jpg");
      return { meta, bytes, ext, id, file: encodeURIComponent(id) + ext };
    });
  }
  const tracks = prepare(man.tracks, "audio"), covers = prepare(man.covers, "covers");
  let ac = 0, cc = 0, rc = 0, uc = 0;
  for (const {meta, id, bytes, file, ext} of tracks) {
    try { fs.writeFileSync(path.join(cfg.AUDIO_DIR, file), bytes); }
    catch (e) { log("import audio fail", e.message); continue; }
    db.replacements[id] = { file, ext, title: (man.renames && man.renames[id]) || meta.originalName || id, addedBy, addedAt: Date.now(), enabled: meta.enabled !== false };
    ac++;
  }
  for (const {id, bytes, file, ext} of covers) {
    try { fs.writeFileSync(path.join(cfg.COVERS_DIR, file), bytes); }
    catch (e) { log("import cover fail", e.message); continue; }
    db.covers[id] = { file, ext, addedBy };
    cc++;
  }
  for (const [id, title] of Object.entries(man.renames || {})) { db.renames[String(id)] = title; rc++; }
  for (const [id, entry] of Object.entries(man.uploads || {})) { db.uploads[String(id)] = entry; uc++; }
  save.replacements(); save.covers(); save.renames(); save.uploads();
  return { tracks: ac, covers: cc, renames: rc, uploads: uc };
}

module.exports = { importBackup };
