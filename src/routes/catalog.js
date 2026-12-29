"use strict";
// Каталог (требует авторизации): поиск, библиотека, плейлисты, волна, артисты, альбомы, тексты.
const ya = require("../yandex");
const { createOfficialWheel } = require("../yandex/official-wave-wheel");
const officialWaveStations = createOfficialWheel(require("../yandex/client").api);
const { reportCatalogPlayback, playbackReportMetadata } = require("../yandex/playback-history");
const { send, readJsonObject } = require("../http");
const { applyOverrides } = require("../overrides");
const { uploadedTrack } = require("../uploads");
const { db, save } = require("../store");

const PAGE_SIZE = 20;
const PAGE_MAX = 50;
const PLAYLIST_CACHE_TTL = 60 * 1000;
const HISTORY_CACHE_TTL = 30 * 1000;
const playlistPageCache = new Map();
const historyPageCache = new Map();

function pageParams(u, fallback = PAGE_SIZE) {
  const offset = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, parseInt(u.searchParams.get("offset") || "0", 10) || 0));
  const limit = Math.max(1, Math.min(PAGE_MAX, parseInt(u.searchParams.get("limit") || String(fallback), 10) || fallback));
  return { offset, limit };
}

function pageResult(items, offset, limit, total) {
  const list = Array.isArray(items) ? items : [];
  const knownTotal = Number.isFinite(total) ? Math.max(0, total) : null;
  const nextOffset = offset + list.length;
  return {
    items: list,
    offset,
    limit,
    nextOffset,
    total: knownTotal,
    hasMore: knownTotal == null ? list.length >= limit : nextOffset < knownTotal,
  };
}

function cacheKey(s, suffix) {
  return String((s && (s.uid || s.sid || s.login)) || "anon") + ":" + String(suffix || "");
}

async function cachedPlaylistTracks(s, id) {
  const key = cacheKey(s, "playlist:" + id);
  const hit = playlistPageCache.get(key);
  if (hit && Date.now() - hit.at < PLAYLIST_CACHE_TTL) return hit.items;
  const pid = String(id || "").split(":");
  const items = await ya.playlistTracks(s.token, pid[0], pid[1]);
  playlistPageCache.set(key, { at: Date.now(), items });
  return items;
}

function invalidatePlaylist(s, id) {
  playlistPageCache.delete(cacheKey(s, "playlist:" + String(id || "")));
}

async function cachedHistoryTracks(s, wanted) {
  const count = Math.max(1, Math.min(200, Number(wanted) || PAGE_SIZE));
  const key = cacheKey(s, "history");
  const hit = historyPageCache.get(key);
  if (hit && Date.now() - hit.at < HISTORY_CACHE_TTL && hit.items.length >= count) return hit.items;
  const items = await ya.musicHistoryTracks(s.token, count);
  historyPageCache.set(key, { at: Date.now(), items });
  return items;
}

// свой текст песни храним отдельно для каждого пользователя
function customLyricsUid(s) {
  return String((s && (s.uid || s.login)) || "anon");
}

function uploadedForArtist(artistId) {
  const aid = String(artistId || "");
  return Object.keys(db.uploads).filter(id => {
    const artists = Array.isArray(db.uploads[id].artists) ? db.uploads[id].artists : [];
    return artists.some(a => a && a.id != null && String(a.id) === aid);
  }).map(uploadedTrack);
}

function mergeUnique(first, second) {
  const seen = new Set();
  return [].concat(first || [], second || []).filter(t => {
    if (!t) return false;
    const id = String(t.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

async function jsonBody(req, limit = 64 * 1024) {
  return readJsonObject(req, limit);
}

async function handle(ctx) {
  const { req, res, u, p, s } = ctx;

  if (p === "/api/presaves") {
    // Reject cross-site form posts; account identity comes exclusively from the authenticated session.
    if (req.method !== "GET" && req.headers?.["sec-fetch-site"] === "cross-site") { send(res,403,{ok:false,error:"Запрос с другого сайта запрещён."}); return true; }
    const reply=await ya.presavesRequest(s?.token,s?.uid,req.method,u.searchParams);
    send(res,reply.status,reply.body,{"Cache-Control":"private, no-store"}); return true;
  }

  if (p === "/api/search") { const type = u.searchParams.get("type") || "track"; const items = await ya.search(s.token, u.searchParams.get("q") || "", type, Math.max(0, parseInt(u.searchParams.get("page"), 10) || 0)); send(res, 200, { ok: true, type, items: type === "track" ? applyOverrides(items) : items }); return true; }
  if (["/api/track", "/api/track/info", "/api/tracks", "/api/album"].includes(p)) {
    const shared = require("../../public/js/shared-library");
    const id = u.searchParams.get("id") || "";
    const numeric = async ids => applyOverrides(await ya.getTracks(s.token, ids));
    if (p === "/api/album" && shared.custom(id)) {
      const view = await shared.albumView(await shared.load(), id, numeric);
      send(res, view.ok ? 200 : 404, view);
      return true;
    }
    if (p === "/api/tracks" && u.searchParams.get("canonical")==="1" && (u.searchParams.get("ids")||"").includes("u")) {
      send(res,400,{ok:false,error:"canonical track ids required"});return true;
    }
    if (p === "/api/tracks" && (u.searchParams.get("ids") || "").includes("u")) {
      const ids = [...new Set(u.searchParams.get("ids").split(","))];
      if (ids.length > 50 || ids.some(k => !/^u?\d{1,20}$/.test(k))) {
        send(res, 400, {ok:false, error:"bad track ids"});
        return true;
      }
      const items = await shared.trackList(await shared.load(), ids, numeric, k => db.uploads[k] && uploadedTrack(k));
      send(res, 200, {ok:true, items});
      return true;
    }
    if (p.startsWith("/api/track") && /^u\d+$/.test(id) && !db.uploads[id]) {
      const track = (await shared.load()).uploads.get(id);
      send(res, track ? 200 : 404, track ? {ok:true, track, credits:[]} : {ok:false});
      return true;
    }
  }
  if (p === "/api/track") {
    const id = String(u.searchParams.get("id") || "").trim();
    if (!/^[A-Za-z0-9_.:-]+$/.test(id)) { send(res, 400, { ok: false, error: "bad track id" }); return true; }
    if (db.uploads[id]) { send(res, 200, { ok: true, track: uploadedTrack(id) }); return true; }
    const items = applyOverrides(await ya.getTracks(s.token, [id]));
    const track = items.find(item => item && String(item.id) === id) || items[0] || null;
    if (!track) { send(res, 404, { ok: false, error: "track not found" }); return true; }
    send(res, 200, { ok: true, track });
    return true;
  }
  if (p === "/api/tracks") {
    const ids=Array.from(new Set(String(u.searchParams.get("ids")||"").split(",").filter(Boolean)));
    if(!ids.length||ids.length>50||ids.some(id=>!/^\d+$/.test(id))){send(res,400,{ok:false,error:"bad track ids"});return true;}
    const items=await ya.getTracks(s.token,ids);
    send(res,200,{ok:true,items:u.searchParams.get("canonical")==="1"?items:applyOverrides(items)});return true;
  }
  if (p === "/api/track/info") {
    const id = String(u.searchParams.get("id") || "").trim();
    if (!/^[A-Za-z0-9_.:-]+$/.test(id)) { send(res, 400, { ok: false, error: "bad track id" }); return true; }
    let track = null;
    let credits = [];
    if (db.uploads[id]) {
      track = uploadedTrack(id);
      credits = [
        { title: "Лейбл", value: track.label || "" },
        { title: "Исполнитель", value: track.artist || "" },
        { title: "Автор музыки", value: (track.composers || []).join(", ") },
        { title: "Автор текста", value: (track.lyricists || []).join(", ") },
        { title: "Источник фонограммы", value: track.phonogramSource || track.copyright || track.label || "" },
      ].filter(item => item.value);
    } else {
      const items = applyOverrides(await ya.getTracks(s.token, [id]));
      track = items.find(item => item && String(item.id) === id) || items[0] || null;
      if (track) {
        try { credits = await ya.trackCredits(s.token, id); }
        catch (_) { credits = []; }
      }
    }
    if (!track) { send(res, 404, { ok: false, error: "track not found" }); return true; }
    send(res, 200, { ok: true, track, credits });
    return true;
  }
  if (p === "/api/library") {
    if (u.searchParams.has("limit") || u.searchParams.has("offset")) {
      const { offset, limit } = pageParams(u);
      const yandexIds = await ya.likedTrackIds(s.token, s.uid);
      const yandexSet = new Set(yandexIds.map(String));
      const local = Object.keys(db.likes)
        .filter(id => !yandexSet.has(String(id)))
        .sort((a, b) => (db.likes[b].addedAt || 0) - (db.likes[a].addedAt || 0))
        .map(id => ({ local: true, id: String(id) }));
      const refs = local.concat(yandexIds.map(id => ({ local: false, id: String(id) })));
      const windowRefs = refs.slice(offset, offset + limit);
      const wantedIds = windowRefs.filter(x => !x.local).map(x => x.id);
      const fetched = wantedIds.length ? await ya.getTracks(s.token, wantedIds) : [];
      const byId = new Map(fetched.map(t => [String(t.id), t]));
      const items = windowRefs.map(ref => {
        if (!ref.local) return byId.get(ref.id) || null;
        return Object.assign({ id: ref.id }, (db.likes[ref.id] && db.likes[ref.id].snapshot) || {});
      }).filter(Boolean);
      const page = pageResult(applyOverrides(items), offset, limit, refs.length);
      // nextOffset follows the source window even if Yandex omitted an unavailable track.
      page.nextOffset = Math.min(refs.length, offset + windowRefs.length);
      page.hasMore = page.nextOffset < refs.length;
      send(res, 200, Object.assign({ ok: true }, page));
      return true;
    }
    const yandex = applyOverrides(await ya.likedTracks(s.token, s.uid));
    const present = new Set(yandex.map(t => String(t.id)));
    const local = Object.keys(db.likes)
      .filter(id => !present.has(String(id)))
      .sort((a, b) => (db.likes[b].addedAt || 0) - (db.likes[a].addedAt || 0))
      .map(id => applyOverrides([Object.assign({ id: String(id) }, db.likes[id].snapshot || {})])[0]);
    send(res, 200, { ok: true, items: local.concat(yandex) });
    return true;
  }
  if (/^\/api\/collection\/(albums|artists|playlists|recap|mobile)$/.test(p)) {
    const items = await ya.collectionShelf(s.token, s.uid, p.split("/").pop());
    send(res, 200, { ok: true, items });
    return true;
  }
  if (p === "/api/playlists") {
    const items = await ya.userPlaylists(s.token, s.uid);
    if (u.searchParams.has("limit") || u.searchParams.has("offset")) {
      const { offset, limit } = pageParams(u);
      send(res, 200, Object.assign({ ok: true }, pageResult(items.slice(offset, offset + limit), offset, limit, items.length)));
    } else send(res, 200, { ok: true, items });
    return true;
  }
  if (p === "/api/playlist/create" && req.method === "POST") {
    const body = await jsonBody(req); const title = String(body.title || "").trim().slice(0, 100);
    if (!title) { send(res, 400, { ok: false, error: "Нужно название плейлиста" }); return true; }
    try { const item = await ya.createPlaylist(s.token, s.uid, title, body.visibility); if (item) invalidatePlaylist(s, String(s.uid) + ":" + String(item.kind || "")); send(res, item ? 201 : 502, { ok: !!item, item }); }
    catch (e) { send(res, e.status || 502, { ok: false, error: e.message || "Не удалось создать плейлист" }); }
    return true;
  }
  if (p === "/api/playlist/name" && req.method === "POST") {
    const body = await jsonBody(req); const kind = String(body.kind || ""); const title = String(body.title || "").trim().slice(0, 100);
    if (!kind || !title) { send(res, 400, { ok: false, error: "Нужны плейлист и название" }); return true; }
    try { const ok = await ya.renamePlaylist(s.token, s.uid, kind, title); send(res, ok ? 200 : 502, { ok }); }
    catch (e) { send(res, e.status || 502, { ok: false, error: e.message || "Не удалось переименовать плейлист" }); }
    return true;
  }
  if (p === "/api/playlist/delete" && req.method === "POST") {
    const body = await jsonBody(req); const kind = String(body.kind || "");
    if (!kind) { send(res, 400, { ok: false, error: "Нужен плейлист" }); return true; }
    try { const ok = await ya.deletePlaylist(s.token, s.uid, kind); if (ok) invalidatePlaylist(s, String(s.uid) + ":" + kind); send(res, ok ? 200 : 502, { ok }); }
    catch (e) { send(res, e.status || 502, { ok: false, error: e.message || "Не удалось удалить плейлист" }); }
    return true;
  }
  if (p === "/api/playlist") {
    const id = u.searchParams.get("id") || "";
    const paged = u.searchParams.has("limit") || u.searchParams.has("offset");
    const items = await cachedPlaylistTracks(s, id);
    if (paged) {
      const { offset, limit } = pageParams(u);
      send(res, 200, Object.assign({ ok: true }, pageResult(applyOverrides(items.slice(offset, offset + limit)), offset, limit, items.length)));
    } else send(res, 200, { ok: true, items: applyOverrides(items) });
    return true;
  }
  if (p === "/api/library/dislikes") {
    const { offset, limit } = pageParams(u);
    const page = await ya.dislikedTracksPage(s.token, s.uid, offset, limit);
    send(res, 200, { ok: true, ...page, items: applyOverrides(page.items) }); return true;
  }
  if (p === "/api/library/entities") {
    const settled = await Promise.allSettled([
      ya.likedEntityIds(s.token, s.uid, "album"),
      ya.likedEntityIds(s.token, s.uid, "artist"),
      ya.likedEntityIds(s.token, s.uid, "playlist"),
    ]);
    const value = i => settled[i].status === "fulfilled" ? settled[i].value : [];
    send(res, 200, { ok: true, albums: value(0), artists: value(1), playlists: value(2) }); return true;
  }
  if (p === "/api/entity/like" && (req.method === "POST" || req.method === "DELETE")) {
    const type = String(u.searchParams.get("type") || ""); const id = String(u.searchParams.get("id") || "");
    if (!id || !new Set(["album", "artist", "playlist"]).has(type)) { send(res, 400, { ok: false, error: "Неверная сущность" }); return true; }
    try { const liked = req.method === "POST"; const ok = await ya.setEntityLike(s.token, s.uid, type, id, liked); send(res, ok ? 200 : 502, { ok, liked }); }
    catch (e) { send(res, e.status || 502, { ok: false, error: e.message || "Не удалось изменить отметку" }); }
    return true;
  }
  if (p === "/api/entity/dislike" && (req.method === "POST" || req.method === "DELETE")) {
    const type = String(u.searchParams.get("type") || ""); const id = String(u.searchParams.get("id") || "");
    if (!id || !new Set(["track", "artist"]).has(type)) { send(res, 400, { ok: false, error: "Неверная сущность" }); return true; }
    try { const disliked = req.method === "POST"; const ok = await ya.setEntityDislike(s.token, s.uid, type, id, disliked); send(res, ok ? 200 : 502, { ok, disliked }); }
    catch (e) { send(res, e.status || 502, { ok: false, error: e.message || "Не удалось изменить рекомендации" }); }
    return true;
  }
  if (p === "/api/pins" && req.method === "GET") {
    try { const items = await ya.pins(s.token); send(res, 200, { ok: true, items }); }
    catch (e) { send(res, e.status || 502, { ok: false, error: e.message || "Не удалось получить закрепления" }); }
    return true;
  }
  if (p === "/api/pin" && (req.method === "POST" || req.method === "DELETE")) {
    const body = await jsonBody(req); const type = String(body.type || "");
    if (!new Set(["playlist", "album", "artist", "wave"]).has(type)) { send(res, 400, { ok: false, error: "Неверный тип закрепления" }); return true; }
    try { const pinned = req.method === "POST"; const ok = await ya.setPin(s.token, type, body, pinned); send(res, ok ? 200 : 502, { ok, pinned }); }
    catch (e) { send(res, e.status || 502, { ok: false, error: e.message || "Не удалось изменить закрепление" }); }
    return true;
  }
  if (p === "/api/feed") { const blocks = await ya.feedBlocks(s.token, u.searchParams.get("refresh") === "1"); for (const block of blocks) block.items = block.items.map(item => item.entityType === "track" ? applyOverrides([item])[0] : item); send(res, 200, { ok: true, blocks }); return true; }
  if (p === "/api/stations") {
    const items = ["desktop-wheel","wave-wheel"].includes(u.searchParams.get("view")) ? await officialWaveStations(Object.hasOwn(db.sessions,s.sid) ? db.sessions[s.sid] : s,u.searchParams.get("station")) : await ya.rotorStations(s.token);
    send(res, 200, { ok: true, items }, { "Cache-Control":"private, no-store" }); return true;
  }
  if (p === "/api/wave") {
    const rawStation = (u.searchParams.get("station") || "user:onyourwave").trim();
    const station = /^[A-Za-z0-9:_.-]+$/.test(rawStation) ? rawStation : "user:onyourwave";
    const queue = (u.searchParams.get("queue") || "").split(",").map(x => x.trim()).filter(x => /^[A-Za-z0-9:_.-]+$/.test(x)).slice(-60).join(",");
    let result = { items: [], batchId: "" };
    let used = station;
    try { result = await ya.waveTracks(s.token, station, queue); }
    catch (e) { send(res, e.status === 401 ? 401 : 502, { ok: false, error: e.message || "Не удалось загрузить Мою волну" }); return true; }
    // Не подменяем тематическую волну обычной: источник всегда остаётся выбранной Rotor-станцией.
    send(res, 200, { ok: true, items: applyOverrides(result.items || []), station: used, batchId: result.batchId || "" });
    return true;
  }
  if (p === "/api/wave/feedback") {
    const rawStation = (u.searchParams.get("station") || "user:onyourwave").trim();
    const station = /^[A-Za-z0-9:_.-]+$/.test(rawStation) ? rawStation : "user:onyourwave";
    const type = u.searchParams.get("type") || "";
    const track = u.searchParams.get("track") || "";
    const batch = u.searchParams.get("batch") || "";
    const seconds = Number(u.searchParams.get("seconds") || 0);
    let ok = false; try { ok = await ya.waveFeedback(s.token, station, type, track, batch, seconds); } catch (e) { ok = false; }
    send(res, 200, { ok }); return true;
  }
  if (p === "/api/history/playback" && req.method === "POST") {
    if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] || "")) {
      send(res, 415, { ok: false, error: "expected JSON" });
      return true;
    }
    const body = await jsonBody(req, 4096) || {};
    const trackId = String(body.trackId || "");
    const albumId = String(body.albumId || "");
    const playId = String(body.playId || "");
    const timestamp = Date.parse(body.timestamp);
    const { duration, played, position } = body;
    if (!s.uid || !/^\d{1,20}$/.test(trackId) || (albumId && !/^\d{1,20}$/.test(albumId)) ||
        !/^[a-f0-9-]{36}$/i.test(playId) || !Number.isFinite(timestamp) ||
        ![duration, played, position].every(n => Number.isFinite(n) && n >= 0 && n <= 86400) ||
        duration === 0 || played === 0 || position > duration) {
      send(res, 400, { ok: false, error: "invalid playback event" });
      return true;
    }
    let ok;
    try { ok = await reportCatalogPlayback(ya, s.token, s.uid, {
      trackId, albumId, playId, duration, played, position,
      timestamp: new Date(timestamp).toISOString(),
      fromWave: body.fromWave === true, local: body.local === true, ...playbackReportMetadata(body),
    }); } catch (error) {
      send(res, error.status === 404 ? 404 : 502, { ok: false, upstreamStatus: Number(error.status) || undefined });
      return true;
    }
    if (ok) historyPageCache.delete(cacheKey(s, "history"));
    send(res, ok ? 200 : 502, { ok });
    return true;
  }
  if (p === "/api/history") {
    const { offset, limit } = pageParams(u);
    const result = await ya.musicHistoryPage(s.token, u.searchParams.get("date") || "", offset, limit);
    const items = applyOverrides(result.items);
    const page = pageResult(items, offset, limit, result.total);
    page.nextOffset = result.nextOffset;
    page.hasMore = result.nextOffset < result.total;
    send(res, 200, Object.assign({ ok: true, dates: result.dates, date: result.date }, page));
    return true;
  }
  if (p === "/api/searchall") { const r = await ya.searchAll(s.token, u.searchParams.get("q") || ""); send(res, 200, { ok: true, tracks: applyOverrides(r.tracks), artists: r.artists, albums: r.albums }); return true; }
  if (p === "/api/search/landing") { const blocks = await ya.searchLanding(s.token); for (const block of blocks) block.items = block.items.map(item => item.entityType === "track" ? applyOverrides([item])[0] : item); send(res, 200, { ok: true, blocks }); return true; }
  if (p === "/api/chart") { const chart = await ya.chartTracks(s.token, u.searchParams.get("id") || "russia"); chart.items = applyOverrides(chart.items); send(res, 200, { ok: true, chart }); return true; }
  if (p === "/api/similar") { const id = u.searchParams.get("id"); const items = await ya.similarTracks(s.token, id); send(res, 200, { ok: true, items: applyOverrides(items) }); return true; }
  if (p === "/api/playlist/add-tracks") {
    if (req.method !== "POST") { send(res, 405, { ok:false, error:"Требуется POST" }); return true; }
    try {
      const body = await readJsonObject(req, 128 * 1024);
      const result = await ya.addTracksToPlaylist(s.token, s.uid, body);
      invalidatePlaylist(s, String(s.uid) + ":" + body.kind);
      send(res, 200, { ok:true, ...result });
    } catch (e) { send(res, e.httpStatus || e.status || 502, { ok:false, error:e.status === 409 ? "Плейлист изменился. Повторите добавление" : e.message || "Не удалось добавить треки" }); }
    return true;
  }
  if (p === "/api/playlist/add" && req.method === "POST") { const kind = u.searchParams.get("kind"); const id = u.searchParams.get("track"); const album = u.searchParams.get("album") || ""; if (!kind || !id) { send(res, 400, { ok: false, error: "Нужны плейлист и трек" }); return true; } try { const ok = await ya.addToPlaylist(s.token, s.uid, kind, id, album); if (ok) invalidatePlaylist(s, String(s.uid) + ":" + kind); send(res, ok ? 200 : 502, { ok }); } catch (e) { send(res, e.status || 502, { ok: false, error: e.message || "Не удалось добавить трек" }); } return true; }
  if (p === "/api/playlist/remove" && req.method === "POST") {
    const kind = u.searchParams.get("kind"), index = u.searchParams.get("index");
    const id = String(s.uid) + ":" + kind;
    try {
      const expected = { owner: u.searchParams.get("owner"), track: u.searchParams.get("track"), revision: u.searchParams.get("revision") };
      const ok = await ya.removeFromPlaylist(s.token, s.uid, kind, index, expected);
      if (ok) invalidatePlaylist(s, id);
      send(res, ok ? 200 : 502, { ok });
    } catch (e) {
      if (e.status === 409) invalidatePlaylist(s, id);
      send(res, e.status || 502, { ok:false, error:e.message || "Не удалось убрать трек из плейлиста" });
    }
    return true;
  }
  if (p === "/api/artist/familiar") {
    const id = String(u.searchParams.get("id") || "");
    if (!id) { send(res, 400, { ok: false, error: "no id" }); return true; }
    // Fetch independent sources concurrently: the card must not wait for 20 serial artist pages.
    const jobs = [
      ya.likedTrackIds(s.token, s.uid),
      ya.musicHistoryTracks(s.token, 20),
      ya.artistInfo(s.token, id),
      ya.artistTracks(s.token, id, 0),
    ];
    const settled = await Promise.allSettled(jobs);
    const value = (index, fallback) => settled[index] && settled[index].status === "fulfilled" ? settled[index].value : fallback;
    const likedIds = value(0, []), history = value(1, []), brief = value(2, null);
    let artistItems = mergeUnique(uploadedForArtist(id), (brief && brief.popularTracks) || []);
    artistItems = mergeUnique(artistItems, value(3, []));
    const belongs = t => {
      if (!t) return false;
      if (t.artistId != null && String(t.artistId) === id) return true;
      return (t.artistList || []).some(a => a && a.id != null && String(a.id) === id);
    };
    const localLiked = Object.keys(db.likes || {}).map(trackId => {
      const record = db.likes[trackId] || {};
      return Object.assign({ id: String(trackId) }, record.snapshot || {});
    }).filter(belongs);
    artistItems = mergeUnique(localLiked, artistItems);
    const liked = new Set([].concat(likedIds || [], Object.keys(db.likes || {})).map(String));
    const collection = artistItems.filter(t => t && liked.has(String(t.id)));
    const wave = (history || []).filter(belongs);
    send(res, 200, { ok: true, collection: applyOverrides(collection), wave: applyOverrides(wave) });
    return true;
  }
  if (p === "/api/artist") { const id = u.searchParams.get("id"); const info = await ya.artistInfo(s.token, id); if (!info) { send(res, 404, { ok: false }); return true; } info.popularTracks = applyOverrides(mergeUnique(uploadedForArtist(id), info.popularTracks)); send(res, 200, { ok: true, info }); return true; }
  if (p === "/api/artist/tracks") { const id = u.searchParams.get("id"); const page = Math.max(0, parseInt(u.searchParams.get("page") || "0", 10) || 0); const limit = Math.max(1, Math.min(50, parseInt(u.searchParams.get("limit") || "20", 10) || 20)); const items = await ya.artistTracks(s.token, id, page, limit); const merged = page === 0 ? mergeUnique(uploadedForArtist(id), items) : items; send(res, 200, { ok: true, items: applyOverrides(merged), offset: page * limit, nextOffset: (page + 1) * limit, limit, total: null, hasMore: items.length >= limit }); return true; }
  if (p === "/api/artist/albums") { const id = u.searchParams.get("id"); const page = Math.max(0, parseInt(u.searchParams.get("page") || "0", 10) || 0); const limit = Math.max(1, Math.min(50, parseInt(u.searchParams.get("limit") || "20", 10) || 20)); const result = await ya.artistAlbums(s.token, id, page, limit); send(res, 200, { ok: true, items: result.items, offset: page * limit, nextOffset: (page + 1) * limit, limit, total: result.total || null, hasMore: result.hasMore }); return true; }
  if (p === "/api/album") {
    const id = u.searchParams.get("id");
    const result = await ya.albumWithTracks(s.token, id);
    if (!result || !result.album) { send(res, 404, { ok: false }); return true; }
    if (result.album.upcoming) {send(res,200,{ok:true,album:result.album,items:[]});return true;}
    const uploads = Object.keys(db.uploads).filter(key => String(db.uploads[key].albumId || "") === id).map(uploadedTrack);
    const items = mergeUnique(applyOverrides(result.tracks), uploads);
    send(res, 200, { ok: true, album: result.album, items });
    return true;
  }
  if (p === "/api/lyrics") {
    const dur = parseFloat(u.searchParams.get("dur") || "0"), controller = new AbortController();
    const disconnect = () => { if (!res.writableEnded) controller.abort(); };
    res.once?.("close", disconnect);
    try {
      const lyrics = await ya.getLyrics(s.token, u.searchParams.get("id"), {
        artist:u.searchParams.get("artist") || "", title:u.searchParams.get("title") || "",
        album:u.searchParams.get("album") || "", durationSec:dur > 1000 ? dur / 1000 : dur, signal:controller.signal
      }, u.searchParams.get("source") || "auto");
      if (!controller.signal.aborted) send(res,200,{ok:true,lyrics});
    } finally { res.off?.("close",disconnect); }
    return true;
  }

  if (p === "/api/lyrics/variants") {
    const dur = parseFloat(u.searchParams.get("dur") || "0");
    const items = await ya.getLyricsVariants(s.token, u.searchParams.get("id"), {
      artist: u.searchParams.get("artist") || "",
      title: u.searchParams.get("title") || "",
      album: u.searchParams.get("album") || "",
      durationSec: dur > 1000 ? dur / 1000 : dur,
    });
    send(res, 200, { ok: true, items });
    return true;
  }

  if (p === "/api/lyrics/custom") {
    const uid = customLyricsUid(s);
    if (!db.customLyrics[uid]) db.customLyrics[uid] = {};
    const bag = db.customLyrics[uid];
    const id = String(u.searchParams.get("id") || "");
    const method = String((req && req.method) || "GET").toUpperCase();
    if (method === "GET") {
      if (!id) {
        const items = {};
        for (const key of Object.keys(bag)) if (bag[key] && bag[key].text) items[key] = bag[key].text;
        send(res, 200, { ok: true, items });
        return true;
      }
      send(res, 200, { ok: true, text: (bag[id] && bag[id].text) || null });
      return true;
    }
    if (!id) { send(res, 400, { ok: false, error: "no id" }); return true; }
    if (method === "DELETE") {
      delete bag[id];
      save.customLyrics();
      send(res, 200, { ok: true, deleted: true });
      return true;
    }
    if (method === "POST" || method === "PUT") {
      const body = await readJsonObject(req, 512 * 1024);
      if (typeof body.text !== "string") {
        send(res, 400, { ok: false, error: "Нужно текстовое поле text" });
        return true;
      }
      const text = body.text;
      if (!text.trim()) {
        delete bag[id];
        save.customLyrics();
        send(res, 200, { ok: true, deleted: true });
        return true;
      }
      bag[id] = { text: text.slice(0, 60000), updatedAt: Date.now() };
      save.customLyrics();
      send(res, 200, { ok: true, saved: true });
      return true;
    }
    send(res, 405, { ok: false, error: "method" });
    return true;
  }

  return false;
}

module.exports = handle;
