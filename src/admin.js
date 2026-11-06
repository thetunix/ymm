"use strict";
// Права администратора (владельца сервера) + очередь модерации загрузок/замен.
const fs = require("fs");
const path = require("path");
const cfg = require("./config");
const { db, save } = require("./store");
const { log } = require("./log");

// Первый вошедший становится владельцем (если не задан YMM_ADMIN_LOGIN).
function ensureOwner(s) {
  if (!s) return;
  if (!db.meta.ownerUid) {
    db.meta.ownerUid = String(s.uid || "");
    db.meta.ownerLogin = s.login || "";
    save.meta();
    log("OWNER claimed by", s.login, s.uid);
  }
}
function isAdmin(s) {
  if (!s) return false;
  if (cfg.ADMIN_LOGIN && s.login && String(s.login).toLowerCase() === cfg.ADMIN_LOGIN.toLowerCase()) return true;
  if (db.meta.ownerUid && String(s.uid) === String(db.meta.ownerUid)) return true;
  return false;
}
function newPid() { return "p" + Date.now() + Math.floor(Math.random() * 1000); }

function addPending(entry) {
  const id = newPid();
  db.pending[id] = Object.assign({ pid: id, addedAt: Date.now() }, entry);
  save.pending();
  return id;
}
function listPending() {
  return Object.values(db.pending).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}
function rejectPending(id) {
  const e = db.pending[id]; if (!e) return false;
  try { if (e.file) { const dir = e.kind === "cover" ? cfg.COVERS_DIR : cfg.AUDIO_DIR; fs.unlinkSync(path.join(dir, e.file)); } } catch (_) {}
  delete db.pending[id]; save.pending();
  log("pending REJECT", id, e.kind, e.trackId);
  return true;
}
function approvePending(id) {
  const e = db.pending[id]; if (!e) return false;
  const tid = String(e.trackId);
  try {
    if (e.kind === "cover") {
      const dest = encodeURIComponent(tid) + e.ext;
      const old = db.covers[tid]; if (old && old.file && old.file !== dest) { try { fs.unlinkSync(path.join(cfg.COVERS_DIR, old.file)); } catch (_) {} }
      fs.renameSync(path.join(cfg.COVERS_DIR, e.file), path.join(cfg.COVERS_DIR, dest));
      db.covers[tid] = { file: dest, ext: e.ext }; save.covers();
    } else if (e.kind === "rename") {
      db.renames[tid] = e.title; save.renames();
    } else { // upload | replace
      const dest = encodeURIComponent(tid) + e.ext;
      const old = db.replacements[tid]; if (old && old.file && old.file !== dest) { try { fs.unlinkSync(path.join(cfg.AUDIO_DIR, old.file)); } catch (_) {} }
      fs.renameSync(path.join(cfg.AUDIO_DIR, e.file), path.join(cfg.AUDIO_DIR, dest));
      db.replacements[tid] = { file: dest, ext: e.ext, title: e.title || tid, addedBy: e.addedBy, addedAt: Date.now(), enabled: true };
      save.replacements();
      if (e.kind === "upload") {
        db.uploads[tid] = { trackId: tid, artistName: e.artistName || "", title: e.title || tid, durationMs: e.durationMs || 0, artists: e.artists || [], explicit: !!e.explicit };
        db.renames[tid] = e.title || tid;
        save.uploads(); save.renames();
      }
    }
  } catch (err) { log("approve fail", e.kind, err.message); return false; }
  delete db.pending[id]; save.pending();
  log("pending APPROVE", id, e.kind, tid);
  return true;
}

module.exports = { ensureOwner, isAdmin, addPending, listPending, rejectPending, approvePending };
