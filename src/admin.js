"use strict";
// Права на изменение общей библиотеки сервера.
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
module.exports = { ensureOwner, isAdmin };
