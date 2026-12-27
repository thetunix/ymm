"use strict";
// Общие загрузки, замены, переименования и обложки.
const fs = require("fs");
const path = require("path");
const cfg = require("../config");
const ya = require("../yandex");
const { send, readBody, readJsonObject } = require("../http");
const { db, save } = require("../store");
const { applyOverrides } = require("../overrides");
const { isAdmin } = require("../admin");
const { uploadedTrack } = require("../uploads");
const { log } = require("../log");

async function resolveArtists(token, raw, albumArtists = []) {
  const nameKey = name => String(name || "").trim().normalize("NFC").toLocaleLowerCase("ru");
  const names = new Map(raw.split(",").map(name => name.trim()).filter(Boolean).map(name => [nameKey(name), name]));
  if (!names.size) return albumArtists;
  return Promise.all(Array.from(names).slice(0, 10).map(async ([key, name]) => {
    const credited = albumArtists.find(artist => nameKey(artist.name) === key);
    if (credited) return credited;
    try {
      const result = await ya.search(token, name, "artist");
      const artist = result.find(item => item && item.id && nameKey(item.name) === key);
      if (artist) return { id: String(artist.id), name: artist.name, cover: artist.cover || null };
    } catch (_) {}
    return { name };
  }));
}

async function handle(ctx) {
  const { req, res, u, p, s } = ctx;

  if (p.startsWith("/api/local-export/") && await require("./localExport").handle(ctx)) return true;

  if (p === "/api/uploaded") {
    send(res, 200, { ok: true, items: Object.keys(db.uploads).map(uploadedTrack) });
    return true;
  }

  if (p === "/api/replacements") { send(res, 200, { ok: true, items: db.replacements }); return true; }

  if (p === "/api/likes") {
    const localIds = Object.keys(db.likes);
    const oldYandexIds = localIds.filter(id => /^\d+$/.test(id) && !db.uploads[id]);
    const migrated = [];
    // Older versions kept every like locally. Move those normal Yandex tracks
    // into the real account in bounded batches, while uploaded tracks stay local.
    if (oldYandexIds.length) {
      for (let i = 0; i < oldYandexIds.length; i += 100) {
        const batch = oldYandexIds.slice(i, i + 100);
        try {
          if (!await ya.likeTracks(s.token, s.uid, batch)) continue;
          migrated.push(...batch);
          for (const id of batch) delete db.likes[id];
        } catch (e) { log("likes migrate fail", e.message); }
      }
      if (migrated.length) save.likes();
    }
    let yandexIds = [];
    try { yandexIds = await ya.likedTrackIds(s.token, s.uid); }
    catch (e) { log("likes fetch fail", e.message); }
    send(res, 200, { ok: true, ids: Array.from(new Set([].concat(yandexIds, migrated, Object.keys(db.likes)))) });
    return true;
  }

  const mLike = p.match(/^\/api\/like\/(.+)$/);
  if (mLike && req.method === "POST") {
    const id = decodeURIComponent(mLike[1]);
    const snap = await readJsonObject(req);
    const isYandexTrack = /^\d+$/.test(id) && !db.uploads[id];
    if (isYandexTrack) {
      if (!await ya.likeTracks(s.token, s.uid, [id])) {
        send(res, 502, { ok: false, error: "Яндекс не подтвердил отметку трека" });
        return true;
      }
      if (db.likes[id]) { delete db.likes[id]; save.likes(); }
    } else {
      db.likes[id] = { addedAt: Date.now(), snapshot: snap };
      save.likes();
    }
    send(res, 200, { ok: true, synced: isYandexTrack ? "yandex" : "local" });
    return true;
  }
  if (mLike && req.method === "DELETE") {
    const id = decodeURIComponent(mLike[1]);
    const isYandexTrack = /^\d+$/.test(id) && !db.uploads[id];
    if (isYandexTrack) await ya.unlikeTracks(s.token, s.uid, [id]);
    if (db.likes[id]) { delete db.likes[id]; save.likes(); }
    send(res, 200, { ok: true, synced: isYandexTrack ? "yandex" : "local" });
    return true;
  }

  if (p === "/api/mytracks") {
    const ids = Array.from(new Set([].concat(Object.keys(db.replacements), Object.keys(db.renames), Object.keys(db.covers))));
    const real = ids.filter(id => !db.uploads[id]);
    let resolved = [];
    try { for (let i = 0; i < real.length; i += 200) resolved = resolved.concat(await ya.getTracks(s.token, real.slice(i, i + 200))); } catch (e) { log("mytracks resolve fail", e.message); }
    // Never hide saved replacements just because Yandex no longer returns track metadata.
    // The local replacement is still playable by ID, and rename/cover overrides remain useful.
    const byId = new Map((resolved || []).filter(Boolean).map(track => [String(track.id), track]));
    for (const id of real) {
      if (byId.has(String(id))) continue;
      const cover = db.covers[id] ? "/api/cover/" + encodeURIComponent(id) : null;
      byId.set(String(id), {
        id: String(id),
        title: db.renames[id] || (/^\d+$/.test(id) ? "Трек #" + id : db.replacements[id]?.title || id),
        catalogMetadataMissing: true,
        artist: "",
        artistList: [],
        album: "",
        albumId: null,
        durationMs: 0,
        cover,
        coverHd: cover,
        available: true
      });
    }
    const upl = Object.keys(db.uploads).map(uploadedTrack);
    const items = applyOverrides(Array.from(byId.values())).concat(upl);
    send(res, 200, { ok: true, items, counts: { replacements: Object.keys(db.replacements).length, renames: Object.keys(db.renames).length, covers: Object.keys(db.covers).length, uploads: Object.keys(db.uploads).length } });
    return true;
  }

  if (p === "/api/upload" && req.method === "POST") {
    if (!isAdmin(s)) { send(res, 403, { ok: false, error: "Общие треки может изменять только владелец сервера" }); return true; }
    const ext = "." + ((u.searchParams.get("ext") || "mp3").replace(/[^a-z0-9]/gi, "") || "mp3");
    const buf = await readBody(req, cfg.MAX_UPLOAD);
    const title = (u.searchParams.get("title") || "Bez nazvaniya").trim();
    const artistRaw = (u.searchParams.get("artist") || "").trim();
    const explicit = /^(1|true|yes)$/i.test(u.searchParams.get("explicit") || "");
    const durationMs = parseInt(u.searchParams.get("dur") || "0", 10) || 0;
    const albumId = (u.searchParams.get("albumId") || "").trim();
    if (albumId && !/^\d+$/.test(albumId)) { send(res, 400, { ok: false, error: "Некорректный альбом" }); return true; }
    const albumResult = albumId ? await ya.albumWithTracks(s.token, albumId) : null;
    const album = albumResult && albumResult.album;
    if (albumId && (!album || String(album.id) !== albumId)) { send(res, 404, { ok: false, error: "Альбом не найден" }); return true; }
    const artists = await resolveArtists(s.token, artistRaw, album && album.artistList || []);
    const artistName = artists.length ? artists.map(a => a.name).join(", ") : artistRaw;
    const id = "u" + Date.now() + Math.floor(Math.random() * 1000);
    const file = encodeURIComponent(id) + ext;
    fs.writeFileSync(path.join(cfg.AUDIO_DIR, file), buf);
    db.replacements[id] = { file, ext, title, addedBy: s.login, addedAt: Date.now(), enabled: true };
    const albumMeta = album ? { albumId, album: album.title, cover: album.cover, year: album.year, releaseDate: album.releaseDate, genre: album.genre, albumArtists: album.artists } : {};
    db.uploads[id] = { trackId: id, artistName, title, durationMs, artists, explicit, ...albumMeta };
    db.renames[id] = title;
    save.replacements(); save.uploads(); save.renames();
    log("UPLOAD", id, buf.length, title, "by", s.login);
    send(res, 200, { ok: true, id, title, durationMs, albumId: albumId || null });
    return true;
  }

  const mRep = p.match(/^\/api\/replace\/(.+)$/);
  if (mRep && req.method === "POST") {
    if (!isAdmin(s)) { send(res, 403, { ok: false, error: "Общие треки может изменять только владелец сервера" }); return true; }
    const id = decodeURIComponent(mRep[1]);
    const ext = "." + ((u.searchParams.get("ext") || "mp3").replace(/[^a-z0-9]/gi, "") || "mp3");
    const buf = await readBody(req, cfg.MAX_UPLOAD);
    const title = u.searchParams.get("title") || id;
    const file = encodeURIComponent(id) + ext;
    fs.writeFileSync(path.join(cfg.AUDIO_DIR, file), buf);
    db.replacements[id] = { file, ext, title, addedBy: s.login, addedAt: Date.now(), enabled: true };
    save.replacements();
    log("replace SET", id, buf.length, "by", s.login);
    send(res, 200, { ok: true, id, size: buf.length });
    return true;
  }
  if (mRep && req.method === "PATCH") {
    if (!isAdmin(s)) { send(res, 403, { ok: false, error: "admin only" }); return true; }
    const id = decodeURIComponent(mRep[1]);
    const rep = db.replacements[id];
    if (!rep) { send(res, 404, { ok: false, error: "replacement not found" }); return true; }
    if (db.uploads[id]) { send(res, 400, { ok: false, error: "uploaded tracks cannot disable their source" }); return true; }
    const body = await readJsonObject(req);
    if (typeof body.enabled !== "boolean") { send(res, 400, { ok: false, error: "Нужно поле enabled" }); return true; }
    rep.enabled = body.enabled;
    save.replacements();
    log("replace", rep.enabled ? "ENABLED" : "DISABLED", id, "by", s.login);
    send(res, 200, { ok: true, id, enabled: rep.enabled });
    return true;
  }
  if (mRep && req.method === "DELETE") {
    if (!isAdmin(s)) { send(res, 403, { ok: false, error: "admin only" }); return true; }
    const id = decodeURIComponent(mRep[1]); const rep = db.replacements[id];
    if (rep) { try { fs.unlinkSync(path.join(cfg.AUDIO_DIR, rep.file)); } catch (_) {} delete db.replacements[id]; save.replacements(); }
    if (db.uploads[id]) { delete db.uploads[id]; save.uploads(); }
    send(res, 200, { ok: true });
    return true;
  }

  const mRen = p.match(/^\/api\/rename\/(.+)$/);
  if (mRen && req.method === "POST") {
    if (!isAdmin(s)) { send(res, 403, { ok: false, error: "Общие треки может изменять только владелец сервера" }); return true; }
    const id = decodeURIComponent(mRen[1]);
    const body = await readJsonObject(req);
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) { send(res, 400, { ok: false, error: "Empty" }); return true; }
    db.renames[id] = title; save.renames();
    log("rename SET", id, "->", title);
    send(res, 200, { ok: true, title });
    return true;
  }
  if (mRen && req.method === "DELETE") {
    if (!isAdmin(s)) { send(res, 403, { ok: false, error: "admin only" }); return true; }
    const id = decodeURIComponent(mRen[1]); delete db.renames[id]; save.renames();
    send(res, 200, { ok: true });
    return true;
  }

  const mCov = p.match(/^\/api\/cover\/(.+)$/);
  if (mCov && req.method === "POST") {
    if (!isAdmin(s)) { send(res, 403, { ok: false, error: "Общие треки может изменять только владелец сервера" }); return true; }
    const id = decodeURIComponent(mCov[1]);
    const ext = "." + ((u.searchParams.get("ext") || "jpg").replace(/[^a-z0-9]/gi, "") || "jpg");
    const buf = await readBody(req, cfg.MAX_UPLOAD);
    const file = encodeURIComponent(id) + ext;
    fs.writeFileSync(path.join(cfg.COVERS_DIR, file), buf);
    db.covers[id] = { file, ext, addedBy: s.login }; save.covers();
    log("cover SET", id, buf.length);
    send(res, 200, { ok: true });
    return true;
  }
  if (mCov && req.method === "DELETE") {
    if (!isAdmin(s)) { send(res, 403, { ok: false, error: "admin only" }); return true; }
    const id = decodeURIComponent(mCov[1]); const c = db.covers[id];
    if (c) { try { fs.unlinkSync(path.join(cfg.COVERS_DIR, c.file)); } catch (_) {} delete db.covers[id]; save.covers(); }
    send(res, 200, { ok: true });
    return true;
  }

  return false;
}

module.exports = handle;
