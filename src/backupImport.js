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
  let ac = 0, cc = 0, rc = 0, uc = 0;
  for (const t of man.tracks || []) {
    const d = entryData(t.archivePath); if (!d) continue;
    const ext = path.extname(t.archivePath) || ".mp3";
    const file = encodeURIComponent(String(t.trackId)) + ext;
    try { fs.writeFileSync(path.join(cfg.AUDIO_DIR, file), d); db.replacements[String(t.trackId)] = { file, ext, title: (man.renames && man.renames[t.trackId]) || t.originalName || String(t.trackId), addedBy: addedBy, addedAt: Date.now(), enabled: t.enabled !== false }; ac++; } catch (e) { log("import audio fail", e.message); }
  }
  for (const c of man.covers || []) {
    const d = entryData(c.archivePath); if (!d) continue;
    const ext = path.extname(c.archivePath) || ".jpg";
    const file = encodeURIComponent(String(c.trackId)) + ext;
    try { fs.writeFileSync(path.join(cfg.COVERS_DIR, file), d); db.covers[String(c.trackId)] = { file, ext, addedBy }; cc++; } catch (e) { log("import cover fail", e.message); }
  }
  for (const [id, title] of Object.entries(man.renames || {})) { db.renames[String(id)] = title; rc++; }
  for (const [id, entry] of Object.entries(man.uploads || {})) { db.uploads[String(id)] = entry; uc++; }
  save.replacements(); save.covers(); save.renames(); save.uploads();
  return { tracks: ac, covers: cc, renames: rc, uploads: uc };
}

module.exports = { importBackup };
