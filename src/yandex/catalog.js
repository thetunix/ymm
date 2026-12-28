"use strict";
// Каталог: аккаунт, поиск, треки, плейлисты, артисты, альбомы, Моя волна, поток.
const crypto = require("crypto");
const { api, SIGN_KEY } = require("./client");
const { cover, waveCutout, normTrack, normAlbum, normUpcomingAlbum } = require("./normalize");

// Several views are mounted in quick succession on startup. Coalesce the
// identical lightweight account requests so they do not compete with the
// first visible page for the same upstream connection.
const LIKED_IDS_TTL = 60 * 1000;
const PLAYLIST_LIST_TTL = 60 * 1000;
const MUSIC_HISTORY_TTL = 90 * 1000;
const TRACK_META_TTL = 5 * 60 * 1000;
const FEED_TTL = 30 * 1000;
const CHART_TTL = 90 * 1000;
const STATIONS_TTL = 10 * 60 * 1000;
const likedIdsCache = new Map();
const playlistListCache = new Map();
const musicHistoryCache = new Map();
const trackMetaCache = new Map();
const feedBlocksCache = new Map();

const chartTracksCache = new Map();
const rotorStationsCache = new Map();

function cloneJson(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}
function tokenCacheKey(token) {
  return crypto.createHash("sha256").update(String(token || "")).digest("hex");
}
function cachedValue(cache, key, ttl, loader) {
  const hit = cache.get(key), now = Date.now();
  if (hit && hit.value !== undefined && hit.expires > now) return Promise.resolve(cloneJson(hit.value));
  if (hit && hit.pending) return hit.pending.then(cloneJson);
  const entry = { value: undefined, expires: 0, pending: null };
  entry.pending = Promise.resolve().then(loader).then(value => {
    entry.value = cloneJson(value);
    entry.expires = Date.now() + ttl;
    entry.pending = null;
    return cloneJson(entry.value);
  }, error => {
    if (cache.get(key) === entry) cache.delete(key);
    throw error;
  });
  cache.set(key, entry);
  while (cache.size > 64) cache.delete(cache.keys().next().value);
  return entry.pending;
}

function accountCacheKey(uid) { return String(uid == null ? "" : uid); }
function clearLikedIdsCache(uid) { likedIdsCache.delete(accountCacheKey(uid)); }
function clearPlaylistListCache(uid) { playlistListCache.delete(accountCacheKey(uid)); }

async function cachedAccountList(cache, key, ttl, loader) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.value && now - hit.at < ttl) return hit.value.slice();
  if (hit && hit.pending) return (await hit.pending).slice();
  const entry = { at: now, value: null, pending: null };
  entry.pending = Promise.resolve().then(loader).then(value => {
    entry.value = Array.isArray(value) ? value : [];
    entry.at = Date.now();
    entry.pending = null;
    return entry.value;
  }, error => {
    cache.delete(key);
    throw error;
  });
  cache.set(key, entry);
  return (await entry.pending).slice();
}

/* ---------- аккаунт ---------- */
async function accountStatus(token) {
  const r = await api(token, "/account/status");
  const a = r && r.account || {};
  return { uid: a.uid, login: a.login, name: a.fullName || a.displayName || a.login, plus: !!(r && r.plus && r.plus.hasPlus) };
}

/* ---------- поиск ---------- */
async function search(token, text, type = "track", page = 0) {
  const r = await api(token, "/search", { params: { text, type, page, "nocorrect": "false" } });
  if (!r) return [];
  if (type === "track") return ((r.tracks && r.tracks.results) || []).map(normTrack).filter(Boolean);
  if (type === "album") return ((r.albums && r.albums.results) || []).map(normAlbum).filter(Boolean);
  if (type === "artist") return ((r.artists && r.artists.results) || []).map(a => ({ id: String(a.id), name: a.name, cover: cover(a.cover && a.cover.uri) }));
  if (type === "playlist") return ((r.playlists && r.playlists.results) || []).map(p => ({ id: p.uid + ":" + p.kind, title: p.title, cover: cover(p.cover && p.cover.uri) }));
  return [];
}

// комбинированный поиск: треки + артисты + альбомы (для нормального экрана поиска)
async function searchAll(token, text) {
  const r = await api(token, "/search", { params: { text, type: "all", page: 0, "nocorrect": "false" } });
  if (!r) return { tracks: [], artists: [], albums: [] };
  return {
    tracks: ((r.tracks && r.tracks.results) || []).slice(0, 30).map(normTrack).filter(Boolean),
    artists: ((r.artists && r.artists.results) || []).slice(0, 12).map(a => ({ id: String(a.id), name: a.name, cover: cover(a.cover && a.cover.uri) })),
    albums: ((r.albums && r.albums.results) || []).slice(0, 12).map(normAlbum).filter(Boolean),
  };
}

/* ---------- витрина поиска / чарт ---------- */
function normPlaylistCard(p) {
  if (!p) return null;
  const uid = p.uid != null ? String(p.uid) : "";
  const kind = p.kind != null ? String(p.kind) : "";
  if (!uid || !kind) return null;
  return {
    entityType: "playlist",
    id: uid + ":" + kind,
    title: p.title || "Плейлист",
    subtitle: p.description || (p.owner && p.owner.name) || "Яндекс Музыка",
    trackCount: Number(p.trackCount || 0),
    likesCount: Number(p.likesCount || 0),
    cover: cover((p.cover && (p.cover.uri || p.cover.items && p.cover.items[0])) || (p.coverWithoutText && p.coverWithoutText.uri)),
  };
}

// Only cache public editorial metadata, never an account token or track files.
// The two formerly broken cards have rotating CDN keys; resolve their artwork
// from the playlist instead of treating a captured image URL as permanent.
const editorialArtworkCache = new Map();
async function refreshEditorialArtwork(token, card) {
  const hit = editorialArtworkCache.get(card.id);
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) {
    Object.assign(card, await hit.pending);
    return;
  }
  const [uid, kind] = card.id.split(":");
  const entry = { at: Date.now(), pending: null };
  entry.pending = api(token, "/users/" + uid + "/playlists/" + kind, { timeout: 3000 })
    .then(raw => {
      const normalized = normPlaylistCard(raw);
      return normalized && normalized.cover
        ? { cover: normalized.cover, likesCount: normalized.likesCount }
        : {};
    }).catch(() => {
      editorialArtworkCache.delete(card.id);
      return {};
    });
  editorialArtworkCache.set(card.id, entry);
  Object.assign(card, await entry.pending);
}

function musicPromotionUrl(value) {
  try {
    const url = new URL(value || "/", "https://music.yandex.ru");
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  } catch (_) {}
  return "";
}

function normLandingEntity(entity) {
  if (!entity) return null;
  const raw = entity.data || {};

  if (entity.type === "chart-item") {
    const track = normTrack(raw.track);
    if (!track) return null;
    return Object.assign(track, {
      entityType: "track",
      chart: raw.chart || (raw.track && raw.track.chart) || null,
    });
  }

  if (entity.type === "personal-playlist") {
    const playlist = normPlaylistCard(raw.data || raw.playlist || raw);
    if (playlist) playlist.subtitle = raw.previewDescription || playlist.subtitle;
    return playlist;
  }

  if (entity.type === "playlist") return normPlaylistCard(raw);

  if (entity.type === "play-context") {
    const payload = raw.payload || {};
    if (raw.context === "playlist") return normPlaylistCard(payload);
    if (raw.context === "album") {
      const album = normAlbum(payload);
      return album && Object.assign(album, { entityType: "album", subtitle: album.artist });
    }
    if (raw.context === "track") {
      const track = normTrack(payload);
      return track && Object.assign(track, { entityType: "track" });
    }
  }

  if (entity.type === "podcast") {
    const album = normAlbum(raw.podcast);
    return album && Object.assign(album, {
      entityType: "album",
      subtitle: raw.description || album.artist || "Подкаст",
    });
  }

  if (entity.type === "promotion") {
    return {
      entityType: "promotion",
      id: String(raw.promoId || entity.id || ""),
      title: raw.title || raw.heading || "Интересно сейчас",
      subtitle: raw.subtitle || raw.heading || "Яндекс Музыка",
      cover: cover(raw.image, "400x400"),
      url: musicPromotionUrl(raw.url),
    };
  }

  if (entity.type === "track") {
    const track = normTrack(raw.track || raw);
    return track && track.id ? Object.assign(track, { entityType: "track" }) : null;
  }

  if (entity.type === "album" || entity.type === "single" || raw.coverUri) {
    const album = normAlbum(raw.album || raw);
    return album && Object.assign(album, {
      entityType: "album",
      subtitle: album.artist,
      likesCount: Number(raw.likesCount || 0),
    });
  }
  return null;
}

async function searchLanding(token) {
  const blocks = ["personalplaylists", "chart"];
  const r = await api(token, "/landing3", { params: { blocks: blocks.join(",") } });
  const musicSelections = {
    id: "music-selections",
    type: "music-selections",
    title: "Подборки музыки",
    description: "",
    items: [
      { entityType: "promotion", id: "autumn", title: "Осенняя", subtitle: "", accent: "#9e744c", cover: "https://avatars.yandex.net/get-music-misc/29541/mixes.covers.MW7YOlYcL6iefDOx8A/200x200", url: "https://music.yandex.ru/tag/autumn" },
      { entityType: "promotion", id: "moods", title: "Настроения", subtitle: "", accent: "#a39028", cover: "https://avatars.yandex.net/get-music-misc/28052/mixes.covers.ncXzHKdvbaWKzhOteS/200x200", url: "https://music.yandex.ru/landing?skeleton=music_moods" },
      { entityType: "promotion", id: "activities", title: "Занятия", subtitle: "", accent: "#5badd6", cover: "https://avatars.yandex.net/get-music-misc/69699/mixes.covers.uHnSyrvz7uioKWCTUL/200x200", url: "https://music.yandex.ru/landing?skeleton=music_activities" },
      { entityType: "promotion", id: "genres", title: "Жанры", subtitle: "", accent: "#a37528", cover: "https://avatars.yandex.net/get-music-misc/34161/mixes.covers.NHJtduUgv934hKmWPg/200x200", url: "https://music.yandex.ru/landing?skeleton=music_genres" },
      { entityType: "promotion", id: "epochs", title: "Эпохи", subtitle: "", accent: "#937038", cover: "https://avatars.yandex.net/get-music-misc/70683/mixes.covers.B96IrjJKFIW1kTCcQp/200x200", url: "https://music.yandex.ru/landing?skeleton=music_epochs" },
    ],
  };
  const landingBlocks = ((r && r.blocks) || []).map(block => ({
    id: String(block.id || ""),
    type: block.type || "",
    title: block.title || "",
    description: block.description || "",
    items: (block.entities || []).map(normLandingEntity).filter(Boolean),
  })).filter(block => block.items.length);
  const playlistCard = (id, title, likesCount, image) => ({
    entityType: "playlist", id, title, subtitle: "", trackCount: 0,
    likesCount, cover: image,
  });
  const missed = {
    id: "missed", type: "missed", title: "Вы могли пропустить", description: "",
    items: [
      playlistCard("103372440:2106", "Идеальный бит", 92516, "https://avatars.yandex.net/get-music-user-playlist/10311229/103372440.2106.61580ru/400x400?1785132662387"),
      playlistCard("653503978:1635", "Ночной драйв", 14679, "https://avatars.yandex.net/get-music-user-playlist/11423738/653503978.1635.73071/400x400?1775463673071"),
      playlistCard("653503978:1664", "Гламурный хасл", 3870, "https://avatars.yandex.net/get-music-user-playlist/11418140/653503978.1664.19648/400x400?1779179219648"),
      playlistCard("653503978:1636", "Русский рэп в машину", 9782, "https://avatars.yandex.net/get-music-user-playlist/38125/653503978.1636.80034/400x400?1775463680034"),
      playlistCard("653503978:1554", "Новые таланты", 3747, "https://avatars.yandex.net/get-music-user-playlist/11360783/653503978.1554.17257/400x400?1785450417257"),
      playlistCard("653503978:1572", "Люди ИИскусства", 3471, "https://avatars.yandex.net/get-music-user-playlist/11407514/653503978.1572.55908/400x400?1774371855908"),
      playlistCard("653503978:1539", "Живой звук", 3396, "https://avatars.yandex.net/get-music-user-playlist/11371754/653503978.1539.37119/400x400?1759133437119"),
      playlistCard("2229148106:1000", "Новые добрые", 6734, "https://avatars.yandex.net/get-music-user-playlist/11423738/2229148106.1000.77107/400x400?1764309177107"),
    ],
  };
  const moreNew = {
    id: "more-new", type: "more-new", title: "Больше новой музыки", description: "",
    items: [
      playlistCard("103372440:2616", "Суперлонч", 114765, "https://avatars.yandex.net/get-music-user-playlist/11407805/103372440.2616.74339/400x400?1791200974339"),
      playlistCard("103372440:1175", "Громкие новинки месяца", 651919, "https://avatars.yandex.net/get-music-user-playlist/11360783/103372440.1175.82076/400x400?1785403182076"),
      playlistCard("653503978:1469", "Трендоскоп", 57714, "https://avatars.yandex.net/get-music-user-playlist/11418140/653503978.1469.23810/400x400?1785435623810"),
      playlistCard("103372440:2129", "Фит мечты", 25077, "https://avatars.yandex.net/get-music-user-playlist/11371754/103372440.2129.8182/400x400?1785420908182"),
      playlistCard("103372440:2441", "Громкие новинки: рэп", 85310, "https://avatars.yandex.net/get-music-user-playlist/17884433/103372440.2441.73716/400x400?1785407673716"),
      playlistCard("103372440:2709", "Гиперпоп", 20362, "https://avatars.yandex.net/get-music-user-playlist/11184076/103372440.2709.36630/400x400?1785445536630"),
      playlistCard("103372440:1930", "Ё", 48417, "https://avatars.yandex.net/get-music-user-playlist/11300679/103372440.1930.73804/400x400?1785434873804"),
      playlistCard("103372440:1878", "За кадром", 92733, "https://avatars.yandex.net/get-music-user-playlist/38125/103372440.1878.5856/400x400?1784734805856"),
    ],
  };
  const chartBlock = landingBlocks.find(block => block.type === "chart");
  await Promise.all([refreshEditorialArtwork(token, missed.items[0]), refreshEditorialArtwork(token, moreNew.items[0])]);
  const personalBlock = landingBlocks.find(block => ["personal-playlists", "personalplaylists"].includes(block.type));
  const editorial = personalBlock && {
    id: "editorial-algorithms", type: "editorial-algorithms",
    title: "Редакция x Алгоритмы", description: "Плейлисты для любого настроения",
    items: personalBlock.items,
  };
  return [musicSelections, missed, moreNew, chartBlock, editorial].filter(Boolean);
}

async function loadChartTracks(token, chartId = "russia") {
  const safeId = String(chartId || "russia").replace(/[^a-z0-9_-]/gi, "") || "russia";
  const r = await api(token, "/landing3/chart/" + safeId, { timeout: 12000 });
  const chart = (r && r.chart) || {};
  const items = (chart.tracks || []).map(item => {
    const track = normTrack(item.track || item);
    if (!track) return null;
    return Object.assign(track, {
      entityType: "track",
      chart: item.chart || (item.track && item.track.chart) || null,
    });
  }).filter(Boolean);
  return {
    id: safeId,
    title: chart.title || "Чарт",
    description: (r && r.title) || "Популярные треки Яндекс Музыки прямо сейчас",
    items,
  };
}

async function chartTracks(token, chartId = "russia") {
  const safeId = String(chartId || "russia").replace(/[^a-z0-9_-]/gi, "") || "russia";
  return cachedValue(chartTracksCache, tokenCacheKey(token) + ":" + safeId, CHART_TTL, () => loadChartTracks(token, safeId));
}
async function feedBlocks(token, refresh = false) {
  if (refresh) feedBlocksCache.delete(tokenCacheKey(token));
  return cachedValue(feedBlocksCache, tokenCacheKey(token), FEED_TTL, () => loadFeedBlocks(token));
}
async function rotorStations(token) {
  return cachedValue(rotorStationsCache, tokenCacheKey(token), STATIONS_TTL, () => loadRotorStations(token));
}

/* ---------- треки ---------- */
// Reuse normalized metadata between home, liked library, history and playlists.
// Per-track pending entries also coalesce overlapping pages into one upstream call.
async function getTracks(token, ids) {
  const wanted = [...new Set((ids || []).map(String).filter(Boolean))];
  if (!wanted.length) return [];
  const account = tokenCacheKey(token), result = new Map(), waiting = [], missing = [];
  const now = Date.now();
  for (const id of wanted) {
    const key = account + ":" + id, hit = trackMetaCache.get(key);
    if (hit && hit.value && hit.expires > now) result.set(id, cloneJson(hit.value));
    else if (hit && hit.pending) waiting.push(hit.pending.then(track => { if (track) result.set(id, track); }));
    else missing.push(id);
  }
  if (missing.length) {
    const batch = api(token, "/tracks", {
      method: "POST", timeout: 18000,
      form: { "track-ids": missing.join(","), "with-positions": "true" },
    }).then(raw => {
      const byId = new Map((raw || []).map(normTrack).filter(Boolean).map(track => [String(track.id), track]));
      for (const id of missing) {
        const key = account + ":" + id, track = byId.get(id);
        if (track) trackMetaCache.set(key, { value: track, expires: Date.now() + TRACK_META_TTL });
        else trackMetaCache.delete(key);
      }
      return byId;
    });
    for (const id of missing) {
      const key = account + ":" + id;
      const pending = batch.then(byId => byId.get(id) || null, error => {
        const hit = trackMetaCache.get(key);
        if (hit && hit.pending === pending) trackMetaCache.delete(key);
        throw error;
      });
      trackMetaCache.set(key, { pending, expires: 0 });
      waiting.push(pending.then(track => { if (track) result.set(id, track); }));
    }
  }
  await Promise.all(waiting);
  while (trackMetaCache.size > 2500) trackMetaCache.delete(trackMetaCache.keys().next().value);
  return wanted.map(id => result.get(id)).filter(Boolean).map(cloneJson);
}

async function trackCredits(token, id) {
  const r = await api(token, "/tracks/" + encodeURIComponent(String(id)) + "/credits");
  const list = Array.isArray(r) ? r : (r && Array.isArray(r.credits) ? r.credits : []);
  return list.map(item => ({
    title: String((item && (item.title || item.role || item.name)) || "").trim(),
    value: String((item && item.value) || "").trim(),
  })).filter(item => item.title && item.value);
}
async function likedTracks(token, uid) {
  const ids = await likedTrackIds(token, uid);
  const out = [];
  for (let i = 0; i < ids.length; i += 300) { out.push(...(await getTracks(token, ids.slice(i, i + 300)))); }
  return out;
}
async function dislikedTracksPage(token, uid, offset, limit) {
  const result = await api(token, "/users/" + uid + "/dislikes/tracks");
  const refs = result?.library?.tracks || [];
  const ids = refs.slice(offset, offset + limit).map(item => String(item.id));
  const items = ids.length ? await getTracks(token, ids) : [];
  const nextOffset = offset + ids.length;
  return { items, total: refs.length, nextOffset, hasMore: nextOffset < refs.length };
}
async function likedTrackIds(token, uid) {
  const key = accountCacheKey(uid);
  return cachedAccountList(likedIdsCache, key, LIKED_IDS_TTL, async () => {
    const r = await api(token, "/users/" + uid + "/likes/tracks", { params: { "if-modified-since-revision": "0" } });
    const list = (r && r.library && r.library.tracks) || [];
    return list.map(x => String(x.id || "")).filter(Boolean);
  });
}
async function likeTracks(token, uid, ids) {
  const trackIds = [].concat(ids || []).map(String).filter(Boolean);
  if (!trackIds.length) return true;
  const r = await api(token, "/users/" + uid + "/likes/tracks/add-multiple", {
    method: "POST", form: { "track-ids": trackIds.join(",") },
  });
  const ok = !!(r && r.revision != null);
  if (ok) clearLikedIdsCache(uid);
  return ok;
}
async function unlikeTracks(token, uid, ids) {
  const trackIds = [].concat(ids || []).map(String).filter(Boolean);
  if (!trackIds.length) return true;
  await api(token, "/users/" + uid + "/likes/tracks/remove", {
    method: "POST", form: { "track-ids": trackIds.join(",") },
  });
  clearLikedIdsCache(uid);
  return true;
}
async function topArtistsMonth(token) {
  const data = await api(token, "/personal/top/artists/month", {
    params: { count: 20 }, allowUnwrapped: true, timeout: 8000
  });
  const rows = Array.isArray(data) ? data : data?.artists;
  if (!Array.isArray(rows)) throw Error("Нет данных рейтинга");
  const items = new Map();
  for (const [index, row] of rows.entries()) {
    const artist = row?.artist;
    const id = String(artist?.id ?? "");
    if (!/^\d+$/.test(id) || !artist.name || items.has(id)) continue;
    const position = Number(row.top?.position);
    const seconds = Number(row.listenTimeSeconds);
    items.set(id, {
      id, name: artist.name, cover: cover(artist.cover || artist.ogImage, "400x400"),
      position: Number.isSafeInteger(position) && position > 0 ? position : index + 1,
      listenTimeSeconds: Number.isFinite(seconds) && seconds > 0 ? seconds : 0
    });
  }
  return [...items.values()].sort((a,b) => a.position - b.position);
}

// Only a visible collection block can opt the account in to a year recap.
// A saved playlist with the same title can outlive the campaign by years.
// Do not take a colour from arbitrary playlist covers or promotional cards.
function collectionMusicColor(page) {
  function read(node, depth) {
    if (!node || typeof node !== "object" || depth > 6) return "";
    const data = node.data || node;
    if (data.hidden || data.showPolicy === "HIDDEN") return "";
    const wave = /^(?:my[-_]?wave|collection[-_]?wave|music[-_]?color|vibe|personal[-_]?wave)$/i.test(node.type || "");
    for (const value of [data.musicColor, data.waveColor, data.vibeColor, data.personalColor,
      wave && data.color, wave && data.backgroundColor]) {
      const hex = value?.hex || value?.color || value;
      if (typeof hex === "string" && /^#?[a-f0-9]{6}$/i.test(hex)) return "#" + hex.replace(/^#/, "");
    }
    const rows = Array.isArray(data) ? data : data.blocks || data.tabs?.[data.selectedTabIndex || 0]?.blocks;
    if (Array.isArray(rows)) for (const row of rows) {
      const color = read(row, depth + 1);
      if (color) return color;
    }
    return "";
  }
  return read(page, 0);
}

async function collectionLanding(token, mobile) {
  const page = await api(token, "/landing/skeleton/web_collection", { allowUnwrapped: true, timeout: 5000 });
  if (!mobile) return collectionRecap(token, page);
  const recap = await collectionRecap(token, page).catch(() => []);
  return [{color: collectionMusicColor(page), recap: recap[0] || null}];
}

async function collectionRecap(token, page) {
  const options = { allowUnwrapped: true, timeout: 5000 };

  const blocks = Array.isArray(page) ? page : page?.blocks;
  if (!Array.isArray(blocks)) return [];
  function findRecap(rows) {
    for (const block of rows) {
      const data = block?.data || block;
      if (!data || data.hidden || data.showPolicy === "HIDDEN") continue;
      if (/^мой\s+20\d\d\b/i.test(data.title || "") || /(?:^|[-_])(year[-_]?in[-_]?review|year[-_]?results|recap)(?:[-_]|$)/i.test(block.type || "")) return data;
      if (Array.isArray(data.tabs)) {
        const tab = data.tabs[data.selectedTabIndex || 0];
        const nested = Array.isArray(tab?.blocks) && findRecap(tab.blocks);
        if (nested) return nested;
      }
    }
  }
  const block = findRecap(blocks);
  if (!block) return [];
  let playlist = block.playlist || block.items?.[0]?.playlist;
  const uri = block.source?.uri || "";
  const match = uri.match(/^\/?users\/(\d+)\/playlists\/(\d+)$/);
  if (!playlist && match) playlist = { uid: match[1], kind: match[2], title: block.title };
  if (!playlist && /^\/?landing-blocks\/collection\/[a-zA-Z0-9_-]+$/.test(uri)) {
    const source = await api(token, "/" + uri.replace(/^\//, ""), options);
    playlist = source?.playlist || source?.items?.[0]?.playlist;
  }
  if (!playlist) return [];
  const card = normPlaylistCard({...playlist,uid:playlist.uid ?? playlist.owner?.uid});
  if (!card || !/^\d+:\d+$/.test(card.id)) return [];
  return [{...card,title:block.title || card.title,subtitle:block.subtitle || playlist.description || ""}];
}

// One rich request per shelf, instead of loading each artist and album page.
async function collectionShelf(token, uid, type) {
  if (type === "artists") return topArtistsMonth(token);
  if (type === "recap" || type === "mobile") return collectionLanding(token, type === "mobile");
  if (!["albums", "playlists"].includes(type)) throw Error("Unknown shelf");
  const rows = await api(token, "/users/" + uid + "/likes/" + type, {
    params: type === "albums" ? {rich:"true"} : undefined
  });
  const result = new Map();
  for (const row of rows || []) {
    const raw = row?.[type.slice(0,-1)] || row?.item || row;
    if (!raw) continue;
    let item;
    if (type === "playlists") {
      item = normPlaylistCard({...raw, uid:raw.uid ?? raw.owner?.uid});
      if (!item || !/^\d+:\d+$/.test(item.id)) continue;
    } else {
      const id = entityId(row,type.slice(0,-1));
      if (!/^\d+$/.test(id)) continue;
      item = raw.title ? {...normAlbum(raw),id,entityType:"album"} : {id};
    }
    result.set(item.id,item);
  }
  return [...result.values()];
}

async function userPlaylists(token, uid) {
  const key = accountCacheKey(uid);
  return cachedAccountList(playlistListCache, key, PLAYLIST_LIST_TTL, async () => {
    const r = await api(token, "/users/" + uid + "/playlists/list");
    return (r || []).map(p => ({ id: p.uid + ":" + p.kind, uid: String(p.uid), kind: String(p.kind), title: p.title, trackCount: p.trackCount, visibility: p.visibility || "private", cover: cover(p.cover && p.cover.uri) }));
  });
}
async function playlistTracks(token, ownerUid, kind) {
  const r = await api(token, "/users/" + ownerUid + "/playlists/" + kind);
  const tracks = (r && r.tracks) || [];
  return tracks.map((entry, playlistIndex) => {
    const track = entry && normTrack(entry.track || entry);
    return track && Object.assign(track, { playlistIndex, playlistRevision: r.revision == null ? null : String(r.revision) });
  }).filter(Boolean);
}

/* ---------- поток (get-file-info, transport=raw) ---------- */
function signFileInfo(ts, trackId, quality, codecs, transports) {
  const data = "" + ts + trackId + quality + codecs.replace(/,/g, "") + transports.replace(/,/g, "");
  return crypto.createHmac("sha256", SIGN_KEY).update(data).digest("base64").slice(0, -1);
}
// opts.compat=true — для iPhone/iPad: просим AAC/MP3 (Safari не тянет потоковый FLAC),
// для остальных — сначала FLAC (lossless). Каждая попытка подписывается отдельно.
// iOS makes several Range requests for the same resource. Reuse the signed
// URL briefly instead of spawning curl/get-file-info for each byte range.
const streamInfoCache = new Map();
async function getStreamInfo(token, trackId, opts = {}) {
  const key = JSON.stringify([crypto.createHash('sha256').update(String(token)).digest('hex'), String(trackId), !!opts.compat, !!opts.download]);
  const hit = streamInfoCache.get(key);
  if (!opts.fresh && hit && (hit.pending || hit.expires > Date.now())) return hit.pending || { ...hit.value };
  const entry = { pending: null, value: null, expires: 0 };
  entry.pending = resolveStreamInfo(token, trackId, opts).then(value => {
    entry.value = value; entry.expires = Date.now() + 30000; entry.pending = null;
    return { ...value };
  }, error => {
    if (streamInfoCache.get(key) === entry) streamInfoCache.delete(key);
    throw error;
  });
  streamInfoCache.delete(key);
  streamInfoCache.set(key, entry);
  while (streamInfoCache.size > 128) streamInfoCache.delete(streamInfoCache.keys().next().value);
  return entry.pending;
}
async function resolveStreamInfo(token, trackId, opts = {}) {
  const transports = "raw";
  const flacOnly = ["lossless", "flac"];
  const mp3Hi = ["lossless", "mp3"];
  const mp3Nq = ["nq", "mp3"];
  const mp3Lq = ["lq", "mp3"];
  const lossless = ["lossless", "flac,aac,he-aac,mp3"];
  const aacHi = ["lossless", "aac,he-aac,mp3"]; // lossless-токен валиден, но без flac → высокий AAC
  const aacNq = ["nq", "aac,he-aac,mp3"];
  const aacLq = ["lq", "aac,mp3"];
  // A downloaded file should prefer a container with portable embedded tags.
  const attempts = opts.download
    ? [flacOnly, mp3Hi, mp3Nq, mp3Lq, lossless, aacHi, aacNq, aacLq]
    : opts.compat
      ? [aacHi, aacNq, aacLq, lossless]
      : [lossless, aacHi, aacNq, aacLq];
  let lastErr = null;
  for (const [quality, codecs] of attempts) {
    try {
      const ts = Math.floor(Date.now() / 1000);
      const sign = signFileInfo(ts, trackId, quality, codecs, transports);
      const r = await api(token, "/get-file-info", { params: { ts, trackId, quality, codecs, transports, sign }, timeout: 12000, retry: false });
      const di = (r && r.downloadInfo) || {};
      const url = di.url || (di.urls && di.urls[0]);
      if (url) return { url, codec: di.codec, quality: di.quality, bitrate: di.bitrate };
    } catch (e) { lastErr = e; if (!e.status || e.status === 401 || e.status === 429 || e.status >= 500) throw e; }
  }
  if (lastErr) throw lastErr;
  const e = new Error("Нет ссылки на поток (нужен Плюс?)"); e.status = 403; throw e;
}

/* ---------- артисты / альбомы ---------- */

function artistPhotoUrl(v) {
  if (!v) return null;
  const raw = typeof v === "string" ? v : (v.uri || v.url || v.src || "");
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw.replace("%%", "1000x1000");
  return cover(raw, "1000x1000");
}
function artistPhotos(r, a) {
  const out = [], seen = new Set();
  const add = v => { const u = artistPhotoUrl(v); if (u && !seen.has(u)) { seen.add(u); out.push(u); } };
  const walk = v => {
    if (!v) return;
    if (typeof v === "string") { add(v); return; }
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (typeof v !== "object") return;
    if (v.uri || v.url || v.src) add(v);
    ["items", "images", "photos", "pictures", "variants", "covers"].forEach(k => { if (v[k]) walk(v[k]); });
  };
  [a && a.cover, a && a.ogImage, a && a.images, a && a.photos, a && a.pictures,
   r && r.photos, r && r.images, r && r.artistPhotos, r && r.pictures].forEach(walk);
  return out;
}
// The same account-scoped catalog contract is used in the desktop/Android server and iOS bridge.
async function presavesRequest(token, uid, method, query) {
  const fail=(status,error)=>({status,body:{ok:false,error}});
  if (!token || !/^[1-9]\d{0,19}$/.test(String(uid || ''))) return fail(401,'Для пресейва войдите в Яндекс Музыку.');
  if (!['GET','POST','DELETE'].includes(method)) return fail(405,'Метод не поддерживается.');
  if ((method !== 'GET' || query.has('account')) && (query.getAll('account').length !== 1 || query.get('account') !== String(uid))) return fail(409,'Аккаунт изменился. Откройте страницу заново.');
  const id=query.get('id') || '';
  if (method !== 'GET' && (!/^[1-9]\d{0,19}$/.test(id) || query.getAll('id').length !== 1)) return fail(400,'Некорректный ID релиза.');
  const path='/users/'+uid+'/presaves';
  try {
    if (method === 'GET') {
      const r=await api(token,path,{params:{includeReleased:'true',includeUpcoming:'true'},retry:false});
      if (!r || (!Array.isArray(r.upcomingAlbums) && !Array.isArray(r.releasedAlbums)) ||
          [r.upcomingAlbums,r.releasedAlbums].some(v=>v!=null&&!Array.isArray(v))) return fail(502,'Яндекс не подтвердил список пресейвов.');
      const seen=new Set(), unique=a=>a && !seen.has(a.id) && Boolean(seen.add(a.id));
      const released=(r.releasedAlbums||[]).filter(a=>a && /^[1-9]\d{0,19}$/.test(String(a.id)) && a.title).map(a=>{
        const album=normAlbum({...a,artists:Array.isArray(a.artists)?a.artists.filter(Boolean):[]},'released-list');
        // Publication and playback are separate: absent availability is unknown, not false.
        // Never reinterpret a still-scheduled announcement as a published album.
        return album.upcoming ? null : album;
      }).filter(unique);
      const upcoming=(r.upcomingAlbums||[]).map(a=>normUpcomingAlbum(a,true)).filter(unique);
      return {status:200,body:{ok:true,upcoming,released}};
    }
    const selected=method==='POST';
    const ack=await api(token,path+(selected?'/add':'/remove'),{method:'POST',
      form:selected?{albumId:id,likeAfterRelease:'true'}:{albumId:id},retry:false});
    if (ack !== 'ok') return fail(502,'Яндекс не подтвердил изменение пресейва.');
    return {status:200,body:{ok:true,id,presaved:selected}};
  } catch(e) {
    const status=Number(e?.status);
    const messages={401:'Яндекс отклонил запрос пресейва. Проверьте авторизацию.',403:'Яндекс не разрешил доступ к пресейву.',404:'Яндекс не нашёл этот релиз.',429:'Слишком много запросов. Попробуйте позже.',451:'Пресейвы недоступны в вашем регионе.'};
    return fail(status>=400 && status<=599?status:502,messages[status] || 'Не удалось связаться с Яндекс Музыкой. Попробуйте позже.');
  }
}
// Read missing display metadata only for the numeric ID explicitly announced by this
// artist. Never borrow another album, request tracks, open media or guess a date/title.
async function artistAnnouncement(token, r) {
  const raw=r.upcomingAlbum;
  if (!raw || !normUpcomingAlbum(raw)) return null;
  const restrictions=raw.contentRestrictions;
  if(restrictions===true || restrictions && Object.keys(restrictions).length) return normUpcomingAlbum(raw);
  const item={...raw};const id=String(raw.id);
  const sparse=()=>!item.title?.trim?.() || !(cover(item.coverUri)||cover(item.ogImage)||cover(item.cover?.uri));
  function fill(other) {
    if (!other || String(other.id)!==id) return;
    if (!item.title?.trim?.() && typeof other.title==='string') item.title=other.title;
    if (!(cover(item.coverUri)||cover(item.ogImage)||cover(item.cover?.uri))) {
      if(cover(other.coverUri))item.coverUri=other.coverUri;
      else if(cover(other.ogImage))item.ogImage=other.ogImage;
      else if(cover(other.cover?.uri))item.cover=other.cover;
    }
    if (!item.releaseDate && typeof other.releaseDate==='string') item.releaseDate=other.releaseDate;
    if (!item.artists?.length && Array.isArray(other.artists)) item.artists=other.artists;
    if (item.explicit==null && item.contentWarning==null && (other.explicit===true || other.contentWarning==='explicit')) item.explicit=true;
  }
  for(const set of [r.albums,r.alsoAlbums])if(Array.isArray(set))for(const other of set)fill(other);
  if(sparse()) {
    try {
      // This is the official metadata-only batch read used elsewhere for album summaries.
      const res=await api(token,'/albums',{method:'POST',form:{'album-ids':id},timeout:1800,retry:false});
      if(Array.isArray(res))for(const other of res)fill(other);
    } catch(_) { /* Respect an unavailable/denied metadata lookup. Do not retry via another route. */ }
  }
  return normUpcomingAlbum(item);
}
async function artistInfo(token, id) {
  const r = await api(token, "/artists/" + id + "/brief-info");
  if (!r) return null;
  const a = r.artist || {};
  return {
    artist: { id: String(a.id), name: a.name, cover: cover(a.cover && a.cover.uri, "1000x1000"), cutoutCover: waveCutout(a.cutoutCover), photos: artistPhotos(r, a), listeners: (r.stats && r.stats.lastMonthListeners) || 0, likes: Number(a.likesCount || a.likes || (r.stats && r.stats.likesCount) || 0) },
    description: (a.description && (a.description.text || a.description.shortDescription)) || "",
    upcomingAlbum: await artistAnnouncement(token,r),
    concerts: (r.concerts || []).length,
    concertItems: Array.isArray(r.concerts) ? r.concerts : [],
    popularTracks: (r.popularTracks || []).map(normTrack).filter(Boolean),
    albums: (r.albums || []).map(normAlbum).filter(Boolean),
    alsoAlbums: (r.alsoAlbums || []).map(normAlbum).filter(Boolean),
    similar: (r.similarArtists || []).map(x => ({ id: String(x.id), name: x.name, cover: cover(x.cover && x.cover.uri) })),
  };
}
async function artistTracks(token, id, page = 0, pageSize = 20) {
  const size = Math.max(1, Math.min(50, Number(pageSize) || 20));
  const r = await api(token, "/artists/" + id + "/tracks", { params: { page, "page-size": size } });
  return ((r && r.tracks) || []).map(normTrack).filter(Boolean);
}
async function artistAlbums(token, id, page = 0, pageSize = 50) {
  const size = Math.max(1, Math.min(100, Number(pageSize) || 50));
  const currentPage = Math.max(0, Number(page) || 0);
  const r = await api(token, "/artists/" + id + "/direct-albums", {
    params: { page: currentPage, "page-size": size, "sort-by": "year" },
  });
  const rawAll = Array.isArray(r) ? r : ((r && (r.albums || r.results)) || []);
  const raw = rawAll.filter(a => a && (!Array.isArray(a.artists) || !a.artists.length ||
    a.artists.some(artist => artist && String(artist.id) === String(id))));
  const pager = (!Array.isArray(r) && r && r.pager) || {};
  const total = Number(pager.total || pager.totalCount || 0);
  const perPage = Number(pager.perPage || pager.pageSize || size);
  return {
    items: raw.map(normAlbum).filter(Boolean),
    total,
    hasMore: total ? (currentPage + 1) * perPage < total : rawAll.length >= size,
  };
}
async function albumWithTracks(token, id) {
  if (!/^\d+$/.test(String(id))) return null;
  const result = await api(token, "/albums/" + id + "/with-tracks");
  if (!result) return null;
  const raw = result.album || result;
  const announcement = raw && normAlbum(raw);
  if (announcement?.upcoming) return {album:announcement,tracks:[]};
  const volumes = result.volumes || raw.volumes || [];
  const entries = volumes.flat().map(entry => entry?.track || entry).filter(Boolean);
  const embedded = entries.flatMap(track => track.albums || []).filter(item => String(item?.id) === String(id));
  const metadata = { ...raw, id };
  function completeFrom(source) {
    if (!source || String(source.id) !== String(id)) return;
    for (const key of ["title", "coverUri", "ogImage", "releaseDate", "year", "trackCount", "type"]) {
      if (!metadata[key] && source[key]) metadata[key] = source[key];
    }
    if (!metadata.artists?.length && source.artists?.length) metadata.artists = source.artists;
  }
  for (const album of embedded) completeFrom(album);
  if (!metadata.title || !metadata.artists?.length || !(metadata.coverUri || metadata.ogImage)) {
    try {
      const details = await api(token, "/albums", {
        method: "POST", form: { "album-ids": String(id) }, timeout: 2500, retry: false,
      });
      completeFrom(details?.[0]);
    } catch (error) {
      if (error.status === 401) throw error;
      // The track list is still playable if metadata is temporarily unavailable.
    }
  }
  const tracks = entries.map(normTrack).filter(Boolean);
  const album = normAlbum(metadata);
  album.coverHd = cover(metadata.coverUri || metadata.ogImage, "1000x1000");
  if (!album.cover && embedded.length) album.cover = tracks.find(t => t.albumId === String(id) && t.cover)?.cover || null;
  album.incomplete = !album.title || !album.artist || !album.cover || !tracks.length || album.trackCount > tracks.length;
  for (const track of tracks) {
    if (!track.albumId) track.albumId = String(id);
    if (track.albumId !== String(id)) continue;
    if (!track.album) track.album = album.title;
    if (!track.cover) {
      track.cover = album.cover;
      track.coverHd = album.coverHd || album.cover;
    }
  }
  if (album && !album.explicit && tracks.some(t => t && t.explicit)) album.explicit = true;
  return { album, tracks };
}

/* ---------- Моя волна (rotor) ---------- */
async function waveTracks(token, station = "user:onyourwave", queue = "") {
  const params = { settings2: "true" };
  // Rotor expects one previously played track, not a comma-separated history.
  const cursor = String(queue || "").split(",").map(x => x.trim()).filter(Boolean).pop();
  if (cursor && /^[A-Za-z0-9:_.-]+$/.test(cursor)) params.queue = cursor;
  let r;
  try { r = await api(token, "/rotor/station/" + station + "/tracks", { params, timeout: 10000 }); }
  catch (error) {
    if (error.status !== 400 || !params.queue) throw error;
    // A remembered cursor may no longer belong to Rotor's current session.
    r = await api(token, "/rotor/station/" + station + "/tracks", { params: { settings2: "true" }, timeout: 10000 });
  }
  const seq = (r && r.sequence) || [];
  return {
    items: seq.map(x => normTrack(x.track || x)).filter(Boolean),
    batchId: String((r && (r.batchId || r.batch_id)) || ""),
  };
}
async function waveFeedback(token, station, type, trackId, batchId, totalPlayedSeconds) {
  const allowed = new Set(["radioStarted", "trackStarted", "trackFinished", "skip"]);
  if (!allowed.has(type)) return false;
  const form = { type, timestamp: new Date().toISOString(), from: "web-radio-user" };
  if (trackId) form.trackId = String(trackId);
  if (totalPlayedSeconds != null) form.totalPlayedSeconds = String(Math.max(0, Math.round(Number(totalPlayedSeconds) || 0)));
  await api(token, "/rotor/station/" + station + "/feedback", {
    method: "POST", json: form, params: batchId ? { "batch-id": String(batchId) } : undefined,
  });
  return true;
}

/* ---------- настоящая история прослушиваний аккаунта ---------- */
function historyContext(group, fallbackTrack) {
  const context = (group && group.context) || {};
  const type = String(context.type || "other");
  const data = context.data || {};
  const itemId = data.itemId || {};
  const full = data.fullModel || {};
  const meta = { type, id: "", title: "", subtitle: "", cover: "" };
  if (type === "playlist") {
    const uid = itemId.uid != null ? String(itemId.uid) : (full.uid != null ? String(full.uid) : "");
    const kind = itemId.kind != null ? String(itemId.kind) : (full.kind != null ? String(full.kind) : "");
    meta.id = uid && kind ? uid + ":" + kind : "";
    meta.title = full.title || (kind === "3" ? "Мне нравится" : "Плейлист");
    meta.subtitle = "Плейлист";
    meta.count = Number(full.trackCount || 0);
    meta.cover = cover((full.cover && full.cover.uri) || (full.coverWithoutText && full.coverWithoutText.uri)) || "";
    if (kind === "3") meta.cover = "/img/heart.png";
  } else if (type === "wave") {
    meta.id = String((itemId.type && itemId.tag ? itemId.type + ":" + itemId.tag : "") || full.id || "user:onyourwave");
    meta.title = full.title || full.name || "Моя волна";
    meta.subtitle = "Моя волна";
  } else if (type === "album") {
    meta.id = String(itemId.id || itemId.albumId || full.id || "");
    meta.title = full.title || (fallbackTrack && fallbackTrack.album) || "Альбом";
    meta.subtitle = "Альбом";
    meta.cover = cover(full.coverUri || (full.cover && full.cover.uri)) || "";
  } else if (type === "search") {
    meta.title = "Результаты поиска";
  }
  if (!meta.cover && fallbackTrack && type !== "wave" && type !== "search") meta.cover = fallbackTrack.cover || "";
  return meta;
}

function musicHistoryTokenKey(token) {
  return crypto.createHash("sha1").update(String(token || "")).digest("hex");
}

async function reportPlayback(token, uid, event) {
  const albumId = String(event.albumId);
  const station = event.fromWave ? event.station || "user:onyourwave" : "";
  const playlist = station ? "" : event.playlistId || "";
  const play = {
    playId: event.playId, trackId: event.trackId, albumId,
    from: station === "user:onyourwave" ? "web-wave_landing_screen-wheel-default" : station ? "web-radio-user" : playlist ? "web-playlist" : "web-album",
    context: station ? "radio" : playlist ? "playlist" : "album",
    contextItem: station || playlist || albumId,
    totalPlayedSeconds: event.played, endPositionSeconds: event.position, trackLengthSeconds: event.duration,
    timestamp: event.reportedAt || event.timestamp, startTimestamp: event.timestamp,
    fromCache: event.local, seek: event.seek === true, pause: event.pause === true, maxPlayerStage: "play",
  };
  if (playlist) {
    play.playlistId = playlist;
    if (event.historyGroup) play.addTracksToPlayerTime = event.historyGroup;
  }
  if (station && event.batchId) play.batchId = event.batchId;
  if (event.changedTrack) play.changeReason = "other_track";
  const result = await api(token, "/plays", {
    method: "POST", timeout: 10000,
    params: { clientNow: new Date().toISOString() },
    json: { plays: [play] },
  });
  if (result !== "ok" && result !== true) return false;
  musicHistoryCache.delete(musicHistoryTokenKey(token));
  return true;
}

async function rawMusicHistory(token) {
  const key = musicHistoryTokenKey(token);
  const hit = musicHistoryCache.get(key);
  if (hit && hit.pending) return hit.pending;
  if (hit && hit.data !== undefined && Date.now() - hit.at < MUSIC_HISTORY_TTL) return hit.data;
  const entry = { at: 0, data: undefined, pending: null };
  entry.pending = api(token, "/music-history", { params: { fullModelsCount: "20" }, timeout: 15000 })
    .then(data => {
      entry.at = Date.now(); entry.data = data; entry.pending = null;
      return data;
    }, error => {
      if (musicHistoryCache.get(key) === entry) musicHistoryCache.delete(key);
      throw error;
    });
  musicHistoryCache.set(key, entry);
  return entry.pending;
}

async function musicHistoryPage(token, date, offset = 0, limit = 20) {
  offset = Math.max(0, Number(offset) || 0);
  limit = Math.max(1, Math.min(50, Number(limit) || 20));
  const r = await rawMusicHistory(token);
  const tabs = (r && r.historyTabs) || [];
  const dates = tabs.map(tab => ({
    date: String(tab.date || ""),
    count: ((tab && tab.items) || []).reduce((sum, group) => sum + ((group && group.tracks) || []).filter(item => item && item.type === "track" && item.data).length, 0),
  })).filter(item => item.date);
  const selectedDate = dates.some(item => item.date === String(date || "")) ? String(date) : (dates[0] && dates[0].date) || "";
  const tab = tabs.find(item => String(item && item.date || "") === selectedDate);
  const refs = [];
  ((tab && tab.items) || []).forEach((group, groupIndex) => {
    ((group && group.tracks) || []).forEach((item, itemIndex) => {
      if (!item || item.type !== "track" || !item.data) return;
      const itemId = item.data.itemId || {};
      const full = item.data.fullModel || null;
      const id = String(itemId.trackId || (full && full.id) || "");
      if (id) refs.push({ id, full, group, groupIndex, itemIndex });
    });
  });
  const pageRefs = refs.slice(offset, offset + limit);
  const missingIds = [...new Set(pageRefs.filter(x => !x.full).map(x => x.id))];
  const fetched = missingIds.length ? await getTracks(token, missingIds) : [];
  const fetchedById = new Map(fetched.map(t => [String(t.id), t]));
  const items = pageRefs.map(ref => {
    const track = ref.full ? normTrack(ref.full) : fetchedById.get(ref.id);
    if (!track) return null;
    return Object.assign({}, track, {
      historyDate: selectedDate,
      historyGroup: selectedDate + ":" + ref.groupIndex,
      historyGroupIndex: ref.groupIndex,
      historyItemIndex: ref.itemIndex,
      historyContext: historyContext(ref.group, track),
    });
  }).filter(Boolean);
  return {
    items, dates, date: selectedDate, total: refs.length, offset, limit,
    nextOffset: Math.min(refs.length, offset + pageRefs.length),
  };
}

async function musicHistoryTracks(token, limit = 80) {
  return (await musicHistoryPage(token, "", 0, limit)).items;
}

/* ---------- Фид «Для вас и Тренды» ---------- */
async function loadFeedBlocks(token) {
  const wanted = ["personalplaylists", "new-releases", "new-playlists", "chart"];
  let result, landingError;
  try {
    result = await api(token, "/landing3", { params: { blocks: wanted.join(",") }, timeout: 4500 });
  } catch (error) {
    if (error.status === 401) throw error;
    landingError = error;
  }
  const blocks = ((result && result.blocks) || []).map(block => ({
    id: String(block.id || ""),
    type: block.type === "personalplaylists" ? "personal-playlists" : block.type || "",
    title: block.title || "",
    items: (block.entities || []).map(normLandingEntity).filter(item => item && item.id !== "undefined"),
  })).filter(block => block.items.length);

  // The personalized landing page and the releases index update independently.
  const current = blocks.find(block => block.type === "new-releases");
  const records = new Map();
  const recentIds = new Set();
  const addAlbum = raw => {
    const id = String(raw?.id ?? "");
    if (!/^\d+$/.test(id)) return;
    // Two indexes can each carry only a part of a newly released album.
    // Do not discard artwork, credits or release date on a sparse update.
    const fields = Object.entries(raw).filter(([, value]) =>
      value != null && value !== "" && (!Array.isArray(value) || value.length));
    records.set(id, { ...records.get(id), ...Object.fromEntries(fields), id });
    return id;
  };
  const landingReleases = result?.blocks?.find(block => block.type === "new-releases");
  for (const entity of landingReleases?.entities || []) {
    if (normLandingEntity(entity)?.entityType === "album") addAlbum(entity.data);
  }
  let title = current?.title;
  try {
    const releases = await api(token, "/landing3/new-releases", { timeout: 2000, retry: false });
    title ||= releases?.title;
    for (const ref of releases?.newReleases || []) {
      const id = addAlbum(typeof ref === "object" ? ref : { id: ref });
      if (id) recentIds.add(id);
    }
  } catch (error) {
    if (error.status === 401) throw error;
  }
  const ids = [...new Set([...recentIds, ...records.keys()])].filter(id => {
    const a = records.get(id);
    return !a.title || !(a.releaseDate || a.originalReleaseDate) || !a.artists?.length || !(a.coverUri || a.ogImage);
  }).slice(0, 50);
  if (ids.length) {
    try {
      const details = await api(token, "/albums", {
        method: "POST", form: { "album-ids": ids.join(",") }, timeout: 2500,
      });
      const requested = new Set(ids);
      for (const raw of details || []) if (requested.has(String(raw?.id))) addAlbum(raw);
    } catch (error) {
      if (error.status === 401) throw error;
    }
  }
  const items = [...records.values()].filter(raw => raw.title).map(raw => normLandingEntity({ type: "album", data: raw }));
  if (items.length) {
    const stamp = item => Date.parse(item.releaseDate || String(item.year || "")) || 0;
    items.sort((a, b) => stamp(b) - stamp(a));
    if (current) current.items = items;
    else blocks.unshift({ type: "new-releases", title: title || "Новые релизы", items });
  }
  if (landingError && !blocks.length) throw landingError;
  return blocks;
}

function stationImage(url) {
  const raw = String(url || "");
  if (!raw) return "";
  const withSize = raw.indexOf("%%") >= 0 ? raw.replace("%%", "400x400") : raw;
  return /^https?:/.test(withSize) ? withSize : "https://" + withSize.replace(/^\/+/, "");
}

async function loadRotorStations(token) {
  let r = null;
  r = await api(token, "/rotor/stations/list", { params: { language: "ru" }, timeout: 12000 });
  const list = Array.isArray(r) ? r : ((r && r.stations) || []);
  const seen = new Set();
  const out = [];
  for (const entry of list) {
    const st = (entry && entry.station) || entry || {};
    const sid = st.id || {};
    const type = String(sid.type || "");
    const tag = String(sid.tag || "");
    if (!type || !tag) continue;
    const key = type + ":" + tag;
    if (seen.has(key) || tag === "user:onyourwave") continue;
    seen.add(key);
    const icon = st.icon || st.mtsIcon || st.geocellIcon || {};
    const parent = st.parentId || null;
    out.push({
      id: key,
      type,
      tag,
      name: st.name || tag,
      parent: parent ? String(parent.type || "") + ":" + String(parent.tag || "") : "",
      color: icon.backgroundColor || "",
      image: stationImage(st.fullImageUrl || st.mtsFullImageUrl || (icon.imageUrl || "")),
    });
  }
  return out;
}

async function similarTracks(token, id) {
  const r = await api(token, "/tracks/" + String(id) + "/similar");
  const list = (r && (r.similarTracks || r.tracks)) || [];
  return list.map(x => normTrack(x.track || x)).filter(Boolean);
}
async function removeFromPlaylist(token, uid, kind, position, expected = {}) {
  const index = Number(position);
  if (position == null || String(position).trim() === "" || !Number.isSafeInteger(index) || index < 0) {
    const error = new Error("Неверная позиция трека в плейлисте"); error.status = 400; throw error;
  }
  const playlistKind = String(kind || "");
  if (!/^\d+$/.test(playlistKind)) {
    const error = new Error("Неверный плейлист"); error.status = 400; throw error;
  }
  if (!expected.owner || !expected.track || expected.revision == null || expected.revision === "") {
    const error = new Error("Обновите страницу или клиент и выберите трек заново"); error.status = 409; throw error;
  }
  if (String(expected.owner) !== String(uid) || playlistKind === "3") {
    const error = new Error("Можно изменять только свои обычные плейлисты"); error.status = 403; throw error;
  }
  const pl = await api(token, "/users/" + uid + "/playlists/" + playlistKind);
  const entry = pl?.tracks?.[index];
  const track = entry?.track || entry;
  if (!track || pl.revision == null || String(pl.revision) !== String(expected.revision) ||
      String(track.id || track.trackId || "") !== String(expected.track)) {
    const error = new Error("Плейлист изменился. Выберите трек заново"); error.status = 409; throw error;
  }
  const diff = JSON.stringify([{ op: "delete", from: index, to: index + 1 }]);
  const result = await api(token, "/users/" + uid + "/playlists/" + playlistKind + "/change-relative", {
    method: "POST", form: { diff, revision: pl.revision },
  });
  return !!result;
}

// One revision and one upstream mutation per user action. A retry rereads the
// playlist, so a response lost after a successful insert cannot create copies.
async function addTracksToPlaylist(token, uid, body) {
  function fail(status, message) { throw Object.assign(new Error(message), { status }); }
  function textId(x) { return typeof x === "string" || Number.isSafeInteger(x) ? String(x) : ""; }
  const id = /^\d{1,20}$/, kind = textId(body?.kind), owner = textId(body?.owner);
  if (!id.test(kind)) fail(400, "Неверный плейлист");
  if (!owner || owner !== String(uid) || kind === "3") fail(403, "Доступны только свои обычные плейлисты");
  if (!Array.isArray(body.tracks) || !body.tracks.length || body.tracks.length > 1000)
    fail(400, "Выберите от 1 до 1000 треков");
  const unique = new Map();
  for (const t of body.tracks) {
    const trackId = textId(t?.id);
    let albumId = t?.albumId == null ? "" : textId(t.albumId);
    if (!id.test(trackId)) fail(400, "Можно добавить только треки из каталога");
    if (t.albumId != null && typeof t.albumId !== "string" && !Number.isSafeInteger(t.albumId))
      fail(400, "Неверный идентификатор альбома");
    if (/^a\d{1,20}$/.test(albumId)) albumId = "";
    if (albumId && !id.test(albumId)) fail(400, "Неверный идентификатор альбома");
    if (!unique.has(trackId)) unique.set(trackId, { id: trackId, albumId });
  }
  const path = "/users/" + uid + "/playlists/" + kind;
  const pl = await api(token, path);
  // Some empty playlists omit the tracks array, but an absent array on a
  // non-empty or unknown-size playlist is not an authoritative snapshot.
  const entries = pl?.tracks ?? (pl?.trackCount != null && Number(pl.trackCount) === 0 ? [] : null);
  if (!pl || pl.revision == null || pl.revision === "" || !Array.isArray(entries) ||
      Number(pl.trackCount || 0) > entries.length)
    fail(502, "Не удалось получить актуальный состав плейлиста");
  if ((pl.uid != null && String(pl.uid) !== owner) || (pl.owner?.uid != null && String(pl.owner.uid) !== owner))
    fail(403, "Доступны только свои обычные плейлисты");
  const present = new Set(entries.map(e => String(e?.track?.id ?? e?.id ?? e?.trackId ?? "")));
  const tracks = [...unique.values()].filter(t => !present.has(t.id));
  if (tracks.length) {
    const diff = JSON.stringify([{ op:"insert", at:0, tracks }]);
    const result = await api(token, path + "/change-relative", { method:"POST", form:{ diff, revision:pl.revision } });
    if (!result) fail(502, "Яндекс не подтвердил добавление. Проверьте плейлист и повторите");
  }
  clearPlaylistListCache(uid);
  return { added:tracks.length, skipped:unique.size - tracks.length };
}

async function addToPlaylist(token, uid, kind, trackId, albumId) {
  if (/^u\d+$/.test(String(trackId))) return false;
  if (/^a\d+$/.test(String(albumId))) albumId = "";
  const pl = await api(token, "/users/" + uid + "/playlists/" + String(kind));
  if (!pl) return false;
  const diff = JSON.stringify([{ op: "insert", at: 0, tracks: [{ id: String(trackId), albumId: String(albumId || "") }] }]);
  const r = await api(token, "/users/" + uid + "/playlists/" + String(kind) + "/change-relative", {
    method: "POST", form: { diff, revision: pl.revision },
  });
  const ok = !!r;
  if (ok) clearPlaylistListCache(uid);
  return ok;
}

async function createPlaylist(token, uid, title, visibility = "private") {
  const r = await api(token, "/users/" + uid + "/playlists/create", {
    method: "POST", form: { title: String(title), visibility: visibility === "public" ? "public" : "private" },
  });
  if (!r) return null;
  clearPlaylistListCache(uid);
  return { id: String(r.uid) + ":" + String(r.kind), uid: String(r.uid), kind: String(r.kind), title: r.title || String(title), trackCount: Number(r.trackCount || 0), visibility: r.visibility || visibility, cover: cover(r.cover && r.cover.uri) };
}

async function renamePlaylist(token, uid, kind, title) {
  const r = await api(token, "/users/" + uid + "/playlists/" + String(kind) + "/name", {
    method: "POST", form: { value: String(title) },
  });
  const ok = !!r;
  if (ok) clearPlaylistListCache(uid);
  return ok;
}

async function deletePlaylist(token, uid, kind) {
  const r = await api(token, "/users/" + uid + "/playlists/" + String(kind) + "/delete", { method: "POST" });
  const ok = r === "ok" || r === true || r == null;
  if (ok) clearPlaylistListCache(uid);
  return ok;
}

function entityId(value, type) {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  const nested = value[type] || value.item || value.data || {};
  return String(value.id || value[type + "Id"] || nested.id || "");
}

async function likedEntityIds(token, uid, type) {
  if (!new Set(["album", "artist", "playlist"]).has(type)) return [];
  const params = type === "album" ? { rich: "false" } : type === "artist" ? { "with-timestamps": "true" } : undefined;
  const r = await api(token, "/users/" + uid + "/likes/" + type + "s", { params });
  return (r || []).map(item => entityId(item, type)).filter(Boolean);
}

async function setEntityLike(token, uid, type, id, enabled) {
  if (type === "album" && !/^\d+$/.test(String(id))) return false;
  if (!new Set(["album", "artist", "playlist"]).has(type)) return false;
  const action = enabled ? "add-multiple" : "remove";
  const r = await api(token, "/users/" + uid + "/likes/" + type + "s/" + action, {
    method: "POST", form: { [type + "-ids"]: String(id) },
  });
  return r === "ok" || r === true || r == null;
}

async function setEntityDislike(token, uid, type, id, enabled) {
  if (type === "album" && !/^\d+$/.test(String(id))) return false;
  if (!new Set(["track", "artist"]).has(type)) return false;
  const action = enabled ? "add-multiple" : "remove";
  const r = await api(token, "/users/" + uid + "/dislikes/" + type + "s/" + action, {
    method: "POST", form: { [type + "-ids"]: String(id) },
  });
  return type === "track" ? !!(r && r.revision != null) : r === "ok" || r === true || r == null;
}

function pinCover(data) {
  const raw = data && data.cover;
  return cover(typeof raw === "string" ? raw : raw && raw.uri);
}

function normPin(pin) {
  const data = (pin && pin.data) || {};
  const rawType = String((pin && pin.type) || "").replace(/_item$/, "");
  if (!new Set(["playlist", "album", "artist", "wave"]).has(rawType)) return null;
  const id = rawType === "playlist" ? String(data.uid || "") + ":" + String(data.kind || "") : String(data.id || data.seeds || "");
  if (!id || id === ":") return null;
  return { type: rawType, id, uid: data.uid != null ? String(data.uid) : "", kind: data.kind != null ? String(data.kind) : "", title: data.title || data.name || "", cover: pinCover(data) };
}

async function pins(token) {
  const r = await api(token, "/pins");
  return ((r && r.pins) || []).map(normPin).filter(Boolean);
}

async function setPin(token, type, data, enabled) {
  if (type === "album" && !/^\d+$/.test(String(data.id))) return false;
  if (!new Set(["playlist", "album", "artist", "wave"]).has(type)) return false;
  const body = type === "playlist" ? { uid: data.uid, kind: data.kind } : type === "wave" ? { seeds: data.id } : { id: data.id };
  const r = await api(token, "/pin/" + type, { method: enabled ? "PUT" : "DELETE", json: body });
  return enabled ? !!r : r === "ok" || r === true || r == null;
}

module.exports = {
  similarTracks, addTracksToPlaylist, addToPlaylist, removeFromPlaylist, createPlaylist, renamePlaylist, deletePlaylist,
  presavesRequest, collectionShelf, likedEntityIds, setEntityLike, setEntityDislike, pins, setPin,
  accountStatus, search, searchAll, searchLanding, chartTracks, feedBlocks, rotorStations, getTracks, trackCredits, likedTracks, dislikedTracksPage, likedTrackIds, likeTracks, unlikeTracks, userPlaylists, playlistTracks,
  signFileInfo, getStreamInfo, artistInfo, artistTracks, artistAlbums, albumWithTracks, waveTracks, waveFeedback, reportPlayback, musicHistoryTracks, musicHistoryPage,
};

