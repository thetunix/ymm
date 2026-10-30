"use strict";
// Хранилище: JSON-персистентность + общее состояние в памяти.
// db.* — это те самые общие данные (замены/переименования/обложки/загрузки) и сессии.
const fs = require("fs");
const cfg = require("./config");
const { log } = require("./log");

for (const d of [cfg.DATA_DIR, cfg.AUDIO_DIR, cfg.COVERS_DIR]) {
  try { fs.mkdirSync(d, { recursive: true }); } catch (_) {}
}

function loadJson(f, def) { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (_) { return def; } }
function saveJson(f, v) { try { fs.writeFileSync(f, JSON.stringify(v, null, 2)); } catch (e) { log("save fail", f, e.message); } }

const db = {
  // sessions: { sid: { token, uid, login, name, plus, createdAt } }
  sessions: loadJson(cfg.SESS_FILE, {}),
  // СОВМЕСТНЫЕ данные (видны всем):
  replacements: loadJson(cfg.REPL_FILE, {}), // { trackId: { file, ext, title, addedBy, addedAt, enabled? } }
  renames: loadJson(cfg.RENAME_FILE, {}),    // { trackId: "Новое название" }
  covers: loadJson(cfg.COVERS_FILE, {}),     // { trackId: { file, ext } }
  uploads: loadJson(cfg.UPLOADS_FILE, {}),   // { trackId: { title, artistName, durationMs, artists, ... } }
  likes: loadJson(cfg.LIKES_FILE, {}),       // { trackId: { addedAt, snapshot } } — локальные лайки (загруженные и любые треки)
  // Мета (владелец/админ) и очередь модерации
  meta: loadJson(cfg.META_FILE, {}),         // { ownerUid, ownerLogin }
  pending: loadJson(cfg.PENDING_FILE, {}),   // { pid: { kind, trackId, file, ext, title, artistName, artists, durationMs, addedBy, addedAt } }
  // personal per-user data: own lyrics { uid: { trackId: { text, updatedAt } } }
  customLyrics: loadJson(cfg.CUSTOM_LYRICS_FILE, {}),
};

const save = {
  sessions: () => saveJson(cfg.SESS_FILE, db.sessions),
  replacements: () => saveJson(cfg.REPL_FILE, db.replacements),
  renames: () => saveJson(cfg.RENAME_FILE, db.renames),
  covers: () => saveJson(cfg.COVERS_FILE, db.covers),
  uploads: () => saveJson(cfg.UPLOADS_FILE, db.uploads),
  likes: () => saveJson(cfg.LIKES_FILE, db.likes),
  meta: () => saveJson(cfg.META_FILE, db.meta),
  pending: () => saveJson(cfg.PENDING_FILE, db.pending),
  customLyrics: () => saveJson(cfg.CUSTOM_LYRICS_FILE, db.customLyrics),
};

module.exports = { db, save, loadJson, saveJson };
