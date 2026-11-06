"use strict";
// Авто-импорт бэкапа при старте. Если лежит SEED_BACKUP (по умолч. data/seed-backup.zip),
// импортируем его один раз на файл (маркер data/seed.done хранит размер+mtime).
const fs = require("fs");
const path = require("path");
const cfg = require("./config");
const { log } = require("./log");
const { importBackup } = require("./backupImport");

function runSeedIfNeeded() {
  try {
    const f = cfg.SEED_BACKUP;
    if (!f || !fs.existsSync(f)) return;
    const st = fs.statSync(f);
    const sig = st.size + ":" + Math.round(st.mtimeMs);
    const marker = path.join(cfg.DATA_DIR, "seed.done");
    let prev = ""; try { prev = fs.readFileSync(marker, "utf8"); } catch (_) {}
    if (prev === sig) return; // этот файл уже импортирован
    const buf = fs.readFileSync(f);
    const counts = importBackup(buf, "seed");
    try { fs.writeFileSync(marker, sig); } catch (_) {}
    log("SEED imported", "tracks=" + counts.tracks, "covers=" + counts.covers, "renames=" + counts.renames, "uploads=" + counts.uploads, "from", f);
  } catch (e) { log("SEED fail", e.message); }
}

module.exports = { runSeedIfNeeded };
