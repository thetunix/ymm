"use strict";
// Obshie zameny / pereimenovaniya / oblozhki / zagruzki. Dlya ne-adminov izmeneniya uhodyat v moderaciyu.
const fs = require("fs");
const path = require("path");
const cfg = require("../config");
const ya = require("../yandex");
const { send, readBody } = require("../http");
const { db, save } = require("../store");
const { applyOverrides } = require("../overrides");
const { isAdmin, addPending } = require("../admin");
const { log } = require("../log");

async function resolveArtists(token, raw) {
  const names = String(raw || "").split(",").map(x => x.trim()).filter(Boolean);
  const out = [];
  for (const nm of names) {
    let found = null;
    try { const r = await ya.searchAll(token, nm); if (r && r.artists && r.artists[0] && r.artists[0].id) found = r.artists[0]; } catch (_) {}
    out.push(found ? { id: String(found.id), name: nm, cover: found.cover || null } : { name: nm });
  }
  return out;
}
function uplItem(id) {
  const up = db.uploads[id] || {};
  const artists = Array.isArray(up.artists) ? up.artists : [];
  const artist = artists.length ? artists.map(a => a.name).join(", ") : (up.artistName || "Zagruzhennoe");
  const cover = db.covers[id] ? "/api/cover/" + encodeURIComponent(id) : (up.cover || (artists[0] && artists[0].cover) || null);
  const replacement = db.replacements[id];
  return { id: String(id), title: db.renames[id] || up.title || id, artist, artistList: artists, artistId: (artists[0] && artists[0].id) || null, artistCover: (artists[0] && artists[0].cover) || null, album: "Zagruzhennoe", cover, coverHd: cover, durationMs: up.durationMs || 0, explicit: !!up.explicit, available: !!replacement && replacement.enabled !== false, replaced: !!replacement, replacementEnabled: !!replacement && replacement.enabled !== false, renamed: !!db.renames[id], customCover: !!db.covers[id], uploaded: true };
}
function pfName(ext) { return "pending_" + Date.now() + Math.floor(Math.random() * 1e6) + ext; }

async function handle(ctx) {
  const { req, res, u, p, s } = ctx;

  if (p === "/api/uploaded") {
    send(res, 200, { ok: true, items: Object.keys(db.uploads).map(uplItem) });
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
          await ya.likeTracks(s.token, s.uid, batch);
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
    let snap = {};
    try { snap = JSON.parse((await readBody(req)).toString() || "{}"); } catch (_) {}
    const isYandexTrack = /^\d+$/.test(id) && !db.uploads[id];
    if (isYandexTrack) {
      await ya.likeTracks(s.token, s.uid, [id]);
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
      const replacement = db.replacements[id];
      const cover = db.covers[id] ? "/api/cover/" + encodeURIComponent(id) : null;
      byId.set(String(id), {
        id: String(id),
        title: db.renames[id] || (replacement && replacement.title) || id,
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
    const upl = Object.keys(db.uploads).map(uplItem);
    const items = applyOverrides(Array.from(byId.values())).concat(upl);
    send(res, 200, { ok: true, items, counts: { replacements: Object.keys(db.replacements).length, renames: Object.keys(db.renames).length, covers: Object.keys(db.covers).length, uploads: Object.keys(db.uploads).length } });
    return true;
  }

  if (p === "/api/upload" && req.method === "POST") {
    const ext = "." + ((u.searchParams.get("ext") || "mp3").replace(/[^a-z0-9]/gi, "") || "mp3");
    const buf = await readBody(req, cfg.MAX_UPLOAD);
    const title = (u.searchParams.get("title") || "Bez nazvaniya").trim();
    const artistRaw = (u.searchParams.get("artist") || "").trim();
    const explicit = /^(1|true|yes)$/i.test(u.searchParams.get("explicit") || "");
    const durationMs = parseInt(u.searchParams.get("dur") || "0", 10) || 0;
    const artists = await resolveArtists(s.token, artistRaw);
    const artistName = artists.length ? artists.map(a => a.name).join(", ") : artistRaw;
    const id = "u" + Date.now() + Math.floor(Math.random() * 1000);
    if (isAdmin(s)) {
      const file = encodeURIComponent(id) + ext;
      fs.writeFileSync(path.join(cfg.AUDIO_DIR, file), buf);
      db.replacements[id] = { file, ext, title, addedBy: s.login, addedAt: Date.now(), enabled: true };
      db.uploads[id] = { trackId: id, artistName, title, durationMs, artists, explicit };
      db.renames[id] = title;
      save.replacements(); save.uploads(); save.renames();
      log("UPLOAD", id, buf.length, title, "by", s.login);
      send(res, 200, { ok: true, id, title, durationMs });
    } else {
      const file = pfName(ext);
      fs.writeFileSync(path.join(cfg.AUDIO_DIR, file), buf);
      const pid = addPending({ kind: "upload", trackId: id, file, ext, title, artistName, artists, durationMs, explicit, addedBy: s.login });
      log("UPLOAD pending", pid, buf.length, title, "by", s.login);
      send(res, 200, { ok: true, pending: true, id: pid });
    }
    return true;
  }

  const mRep = p.match(/^\/api\/replace\/(.+)$/);
  if (mRep && req.method === "POST") {
    const id = decodeURIComponent(mRep[1]);
    const ext = "." + ((u.searchParams.get("ext") || "mp3").replace(/[^a-z0-9]/gi, "") || "mp3");
    const buf = await readBody(req, cfg.MAX_UPLOAD);
    const title = u.searchParams.get("title") || id;
    const artistName = u.searchParams.get("artist") || "";
    if (isAdmin(s)) {
      const file = encodeURIComponent(id) + ext;
      fs.writeFileSync(path.join(cfg.AUDIO_DIR, file), buf);
      db.replacements[id] = { file, ext, title, addedBy: s.login, addedAt: Date.now(), enabled: true };
      save.replacements();
      log("replace SET", id, buf.length, "by", s.login);
      send(res, 200, { ok: true, id, size: buf.length });
    } else {
      const file = pfName(ext);
      fs.writeFileSync(path.join(cfg.AUDIO_DIR, file), buf);
      const pid = addPending({ kind: "replace", trackId: id, file, ext, title, artistName, addedBy: s.login });
      log("replace pending", pid, id, buf.length, "by", s.login);
      send(res, 200, { ok: true, pending: true, id: pid });
    }
    return true;
  }
  if (mRep && req.method === "PATCH") {
    if (!isAdmin(s)) { send(res, 403, { ok: false, error: "admin only" }); return true; }
    const id = decodeURIComponent(mRep[1]);
    const rep = db.replacements[id];
    if (!rep) { send(res, 404, { ok: false, error: "replacement not found" }); return true; }
    if (db.uploads[id]) { send(res, 400, { ok: false, error: "uploaded tracks cannot disable their source" }); return true; }
    let body = {};
    try { body = JSON.parse((await readBody(req)).toString() || "{}"); }
    catch (_) { send(res, 400, { ok: false, error: "invalid json" }); return true; }
    rep.enabled = body.enabled !== false;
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
    const id = decodeURIComponent(mRen[1]);
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    const title = (body.title || "").trim();
    if (!title) { send(res, 400, { ok: false, error: "Empty" }); return true; }
    if (isAdmin(s)) {
      db.renames[id] = title; save.renames();
      log("rename SET", id, "->", title);
      send(res, 200, { ok: true, title });
    } else {
      const pid = addPending({ kind: "rename", trackId: id, title, artistName: body.artist || "", addedBy: s.login });
      log("rename pending", pid, id, "->", title);
      send(res, 200, { ok: true, pending: true, id: pid });
    }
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
    const id = decodeURIComponent(mCov[1]);
    const ext = "." + ((u.searchParams.get("ext") || "jpg").replace(/[^a-z0-9]/gi, "") || "jpg");
    const buf = await readBody(req, cfg.MAX_UPLOAD);
    const title = u.searchParams.get("title") || id;
    const artistName = u.searchParams.get("artist") || "";
    if (isAdmin(s)) {
      const file = encodeURIComponent(id) + ext;
      fs.writeFileSync(path.join(cfg.COVERS_DIR, file), buf);
      db.covers[id] = { file, ext }; save.covers();
      log("cover SET", id, buf.length);
      send(res, 200, { ok: true });
    } else {
      const file = pfName(ext);
      fs.writeFileSync(path.join(cfg.COVERS_DIR, file), buf);
      const pid = addPending({ kind: "cover", trackId: id, file, ext, title, artistName, addedBy: s.login });
      log("cover pending", pid, id, buf.length, "by", s.login);
      send(res, 200, { ok: true, pending: true, id: pid });
    }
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
