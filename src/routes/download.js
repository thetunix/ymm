"use strict";

const fs = require("fs");
const path = require("path");
const cfg = require("../config");
const ya = require("../yandex");
const { send } = require("../http");
const { db } = require("../store");
const { applyOverrides } = require("../overrides");
const { log } = require("../log");
const { tagAudio } = require("../audioTags");

const MAX_COVER = 24 * 1024 * 1024;

function httpError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function fetchBuffer(url, maxBytes) {
  const upstream = await fetch(url);
  if (!upstream.ok) throw httpError("Upstream returned HTTP " + upstream.status, upstream.status);
  const declared = Number(upstream.headers.get("content-length") || 0);
  if (declared && declared > maxBytes) throw httpError("File is too large", 413);
  if (!upstream.body) return Buffer.alloc(0);
  const reader = upstream.body.getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    const chunk = Buffer.from(part.value);
    length += chunk.length;
    if (length > maxBytes) {
      try { await reader.cancel(); } catch (_) {}
      throw httpError("File is too large", 413);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

function inside(root, filename) {
  const base = path.resolve(root);
  const file = path.resolve(base, String(filename || ""));
  return file.startsWith(base + path.sep) ? file : null;
}

function uploadedMetadata(id) {
  const up = db.uploads[id] || {};
  const artistObjects = Array.isArray(up.artists) ? up.artists : [];
  const artists = artistObjects.map(a => a && a.name).filter(Boolean);
  if (!artists.length && up.artistName) artists.push(up.artistName);
  return {
    id: String(id),
    title: db.renames[id] || up.title || (db.replacements[id] && db.replacements[id].title) || String(id),
    artists,
    artist: artists.join(", "),
    album: up.album || "Загруженное",
    albumArtists: up.albumArtists || artists,
    albumArtist: (up.albumArtists || artists).join(", "),
    year: up.year || "",
    releaseDate: up.releaseDate || "",
    trackNumber: up.trackNumber || 0,
    trackTotal: up.trackTotal || 0,
    discNumber: up.discNumber || 0,
    discTotal: up.discTotal || 0,
    genre: up.genre || "",
    label: up.label || "",
    copyright: up.copyright || "",
    isrc: up.isrc || "",
    composers: up.composers || [],
    bpm: up.bpm || "",
    durationMs: up.durationMs || 0,
    explicit: !!up.explicit,
    coverHd: up.cover || (artistObjects[0] && artistObjects[0].cover) || "",
    cover: up.cover || (artistObjects[0] && artistObjects[0].cover) || "",
    sourceUrl: "",
  };
}

async function yandexMetadata(session, id) {
  const items = await ya.getTracks(session.token, [id]);
  let track = items && items[0];
  if (!track) throw httpError("Track was not found", 404);

  // The track endpoint sometimes omits album-level fields. Complete them from
  // the album model so track/disc numbers and release metadata are preserved.
  if (track.albumId && (!track.trackNumber || !track.releaseDate || !track.year || !track.label)) {
    try {
      const full = await ya.albumWithTracks(session.token, track.albumId);
      if (full) {
        const albumTrack = (full.tracks || []).find(x => String(x.id) === String(id));
        if (albumTrack) track = Object.assign({}, track, albumTrack);
        const album = full.album || {};
        if (!track.year) track.year = album.year || "";
        if (!track.releaseDate) track.releaseDate = album.releaseDate || "";
        if (!track.genre) track.genre = album.genre || "";
        if (!track.label) track.label = album.label || "";
        if (!track.copyright) track.copyright = album.copyright || "";
        if (!track.trackTotal) track.trackTotal = album.trackCount || 0;
        if (!track.discTotal) track.discTotal = album.discCount || 0;
        if ((!track.albumArtists || !track.albumArtists.length) && album.artists) {
          track.albumArtists = album.artists;
          track.albumArtist = album.artists.join(", ");
        }
      }
    } catch (e) {
      log("download album metadata skipped", id, e.message);
    }
  }
  track.sourceUrl = track.albumId
    ? "https://music.yandex.ru/album/" + encodeURIComponent(track.albumId) + "/track/" + encodeURIComponent(id)
    : "https://music.yandex.ru/track/" + encodeURIComponent(id);
  return applyOverrides([track])[0];
}

async function resolveMetadata(session, id) {
  if (db.uploads[id]) return uploadedMetadata(id);
  if (/^\d+$/.test(id)) {
    try { return await yandexMetadata(session, id); }
    catch (e) {
      const snapshot = db.likes[id] && db.likes[id].snapshot;
      if (snapshot && snapshot.title) {
        log("download metadata fallback", id, e.message);
        return applyOverrides([Object.assign({ id }, snapshot)])[0];
      }
      throw e;
    }
  }
  const rep = db.replacements[id] || {};
  return {
    id,
    title: db.renames[id] || rep.title || id,
    artists: rep.artistName ? [rep.artistName] : [],
    artist: rep.artistName || "",
    album: "Загруженное",
    albumArtists: rep.artistName ? [rep.artistName] : [],
    durationMs: 0,
    explicit: false,
    sourceUrl: "",
  };
}

async function resolveCover(id, metadata) {
  const custom = db.covers[id];
  if (custom) {
    const filename = inside(cfg.COVERS_DIR, custom.file);
    if (filename && fs.existsSync(filename)) return fs.promises.readFile(filename);
  }
  const url = metadata.coverHd || metadata.cover || "";
  if (!/^https:\/\//i.test(url)) return null;
  try { return await fetchBuffer(url, MAX_COVER); }
  catch (e) { log("download cover skipped", id, e.message); return null; }
}

async function resolveAudio(session, id) {
  const replacement = db.replacements[id];
  if (replacement && replacement.enabled !== false) {
    const filename = inside(cfg.AUDIO_DIR, replacement.file);
    if (!filename || !fs.existsSync(filename)) throw httpError("Local audio file was not found", 404);
    return { buffer: await fs.promises.readFile(filename), hint: replacement.ext || path.extname(filename), local: true };
  }
  if (!/^\d+$/.test(id)) throw httpError("Audio file was not found", 404);
  const info = await ya.getStreamInfo(session.token, id, { download: true });
  const buffer = await fetchBuffer(info.url, cfg.MAX_UPLOAD);
  return { buffer, hint: info.codec || "mp3", local: false };
}

function safeBaseName(metadata) {
  const artist = String(metadata.artist || (metadata.artists || []).join(", ") || "").trim();
  const title = String(metadata.title || "Трек").trim();
  let name = (artist ? artist + " — " : "") + title;
  name = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/g, "").trim();
  name = Array.from(name || "Трек").slice(0, 170).join("");
  return name || "Трек";
}

function disposition(filename) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_") || "track";
  const encoded = encodeURIComponent(filename).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  return "attachment; filename=\"" + ascii + "\"; filename*=UTF-8''" + encoded;
}

async function handle(ctx) {
  const { req, res, p, s } = ctx;
  const match = p.match(/^\/api\/download\/(.+)$/);
  if (!match) return false;
  if (req.method !== "GET") {
    send(res, 405, { ok: false, error: "method" }, { Allow: "GET" });
    return true;
  }

  const id = decodeURIComponent(match[1]);
  const metadata = await resolveMetadata(s, id);
  const [audio, cover] = await Promise.all([resolveAudio(s, id), resolveCover(id, metadata)]);
  const tagged = tagAudio(audio.buffer, audio.hint, metadata, cover);
  const filename = safeBaseName(metadata) + tagged.extension;
  log("download", id, tagged.format, tagged.buffer.length, tagged.tagged ? "tagged" : "source-tags", audio.local ? "local" : "yandex");
  send(res, 200, tagged.buffer, {
    "Content-Type": tagged.mime,
    "Content-Length": String(tagged.buffer.length),
    "Content-Disposition": disposition(filename),
    "X-Content-Type-Options": "nosniff",
    "X-YMM-Metadata": tagged.tagged ? "embedded" : "source-preserved",
  });
  return true;
}

module.exports = handle;
