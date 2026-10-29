"use strict";
// Вся конфигурация из переменных окружения + пути к данным — в одном месте.
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DATA_DIR = process.env.YMM_DATA_DIR || path.join(ROOT, "data");

module.exports = {
  ROOT,
  PUBLIC_DIR: path.join(ROOT, "public"),
  PORT: parseInt(process.env.YMM_PORT || "8770", 10),
  HOST: process.env.YMM_HOST || "0.0.0.0",
  DATA_DIR,
  AUDIO_DIR: path.join(DATA_DIR, "audio"),
  COVERS_DIR: path.join(DATA_DIR, "covers"),
  SESS_FILE: path.join(DATA_DIR, "sessions.json"),
  REPL_FILE: path.join(DATA_DIR, "replacements.json"),
  RENAME_FILE: path.join(DATA_DIR, "renames.json"),
  COVERS_FILE: path.join(DATA_DIR, "covers.json"),
  UPLOADS_FILE: path.join(DATA_DIR, "uploads.json"),
  LIKES_FILE: path.join(DATA_DIR, "likes.json"),
  META_FILE: path.join(DATA_DIR, "meta.json"),
  PENDING_FILE: path.join(DATA_DIR, "pending.json"),
  CUSTOM_LYRICS_FILE: path.join(DATA_DIR, "custom-lyrics.json"),
  MAX_UPLOAD: parseInt(process.env.YMM_MAX_UPLOAD_MB || "512", 10) * 1024 * 1024,
  MAX_IMPORT: parseInt(process.env.YMM_MAX_IMPORT_MB || "3072", 10) * 1024 * 1024,
  DEBUG: process.env.YMM_DEBUG !== "0",
  // OAuth через Яндекс (Authorization Code). Пусто => доступен только вход по токену.
  OAUTH_CLIENT_ID: process.env.YMM_OAUTH_CLIENT_ID || "",
  OAUTH_CLIENT_SECRET: process.env.YMM_OAUTH_CLIENT_SECRET || "",
  OAUTH_REDIRECT_URI: process.env.YMM_OAUTH_REDIRECT_URI || "",
  OAUTH_ENABLED: !!(process.env.YMM_OAUTH_CLIENT_ID && process.env.YMM_OAUTH_CLIENT_SECRET),
  // Вход именно в Яндекс Музыку через Device Flow. Публичные OAuth-реквизиты принадлежат
  // официальному Android-клиенту и совпадают с используемыми yandex-music-api.
  MUSIC_DEVICE_AUTH_ENABLED: process.env.YMM_MUSIC_DEVICE_AUTH !== "0",
  MUSIC_OAUTH_CLIENT_ID: process.env.YMM_MUSIC_OAUTH_CLIENT_ID || "23cabbbdc6cd418abb4b39c32c41195d",
  MUSIC_OAUTH_CLIENT_SECRET: process.env.YMM_MUSIC_OAUTH_CLIENT_SECRET || "53bc75238f0c4d08a118e51fe9203300",
  // Логин администратора (владельца). Если пусто — админом станет первый вошедший.
  ADMIN_LOGIN: process.env.YMM_ADMIN_LOGIN || "",
  // ZIP-бэкап, который авто-импортируется при старте (один раз на файл).
  SEED_BACKUP: process.env.YMM_SEED_BACKUP || path.join(DATA_DIR, "seed-backup.zip"),
};
