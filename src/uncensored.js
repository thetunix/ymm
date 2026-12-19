"use strict";

// Optional alternative-track catalog used by the Rust desktop preview.
// Only numeric Yandex track IDs and explicitly allowlisted raw GitHub audio paths
// are accepted. MP3 files are streamed on demand; they are never downloaded to disk.
const LEGACY_LIST_URL = "https://raw.githubusercontent.com/Hazzz895/FckCensorData/refs/heads/main/list.json";
const V2_LIST_URL = "https://raw.githubusercontent.com/fcensor-data/FkCensorData/refs/heads/main/list_v2.json";
const CUSTOM_LIST_URL = "https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/custom_tracks.json";
const CACHE_TTL = 6 * 60 * 60 * 1000;
const PARTIAL_CACHE_TTL = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12000;
const MAX_CATALOG_BYTES = 2 * 1024 * 1024;
const ID_RE = /^\d{1,20}$/;

const LEGACY_PATH = /^\/Hazzz895\/FckCensorData\/(?:refs\/heads\/)?main\/tracks\/\d{1,20}$/;
const V2_PATH = /^\/fcensor-data\/FkCensorData_(?:0[1-9]|[1-9]\d)\/(?:refs\/heads\/)?main\/tracks\/\d{1,20}$/;
const EXTRA_PATH = /^\/(?:artikl95-source\/FckCensorData|d1343243423234\/FckCensorData|kotzillac\/FckCensorData|S4YN3X\/FkCensorData|seuyh\/FckCensorDataAdditional)\/(?:refs\/heads\/)?main\/tracks\/\d{1,20}$/;

const CUSTOM_PATH = /^\/thetunix\/FkCensorDataYMM\/(?:refs\/heads\/)?main\/tracks\/\d{1,20}$/;
const SUPPLEMENTAL = Object.freeze([
  { repo: "artikl95-source/FckCensorData", id: "107367770", title: "Смокиш", artists: "Lida, Слава КПСС" },
  { repo: "artikl95-source/FckCensorData", id: "111948550", title: "Кики", artists: "Экспайн" },
  { repo: "artikl95-source/FckCensorData", id: "118851341", title: "Толер (До предела)", artists: "лучнадежды" },
  { repo: "artikl95-source/FckCensorData", id: "121004904", title: "Новогодняя", artists: "BOOKER" },
  { repo: "artikl95-source/FckCensorData", id: "25785332", title: "Дисконнект", artists: "Loc-Dog" },
  { repo: "artikl95-source/FckCensorData", id: "25785337", title: "Присел и пиздец", artists: "Loc-Dog" },
  { repo: "artikl95-source/FckCensorData", id: "25785339", title: "Подгрузило", artists: "Loc-Dog" },
  { repo: "artikl95-source/FckCensorData", id: "51039987", title: "Я сошёл с ума", artists: "1.Kla$" },
  { repo: "artikl95-source/FckCensorData", id: "51040068", title: "Я хочу", artists: "1.Kla$, CZAR" },
  { repo: "artikl95-source/FckCensorData", id: "72521790", title: "Любит небо", artists: "Loc-Dog х Koala х the First Station" },
  { repo: "artikl95-source/FckCensorData", id: "94960284", title: "Есть че вспомнить", artists: "Loc-Dog, GUF" },
  { repo: "d1343243423234/FckCensorData", id: "132521805" },
  { repo: "kotzillac/FckCensorData", id: "144998587", title: "СВЕТЛАНА!", artists: "NEXTIME" },
  { repo: "kotzillac/FckCensorData", id: "145242788", title: "ALASKA PUFFER 2", artists: "паранойя" },
  { repo: "kotzillac/FckCensorData", id: "146150936", title: "АНТИСВЕТЛАНА", artists: "NEXTIME" },
  { repo: "S4YN3X/FkCensorData", id: "111001123", title: "Невменоз", artists: "две тысячи ярдов" },
  { repo: "S4YN3X/FkCensorData", id: "113268472", title: "стимуляторы", artists: "две тысячи ярдов" },
  { repo: "S4YN3X/FkCensorData", id: "145467517", title: "Uno dos tres", artists: "KURT GUETTO, TRAKOV" },
  { repo: "S4YN3X/FkCensorData", id: "41152828", title: "Витамин", artists: "RASA, kavabanga Depo kolibri" },
  { repo: "S4YN3X/FkCensorData", id: "50534118", title: "С особым настроением", artists: "УННВ" },
  { repo: "S4YN3X/FkCensorData", id: "67304889", title: "Ананасовый сироп", artists: "Natan, Ганвест" },
  { repo: "seuyh/FckCensorDataAdditional", id: "105628871" },
  { repo: "seuyh/FckCensorDataAdditional", id: "106476833" },
  { repo: "seuyh/FckCensorDataAdditional", id: "106844308" },
  { repo: "seuyh/FckCensorDataAdditional", id: "107482028" },
  { repo: "seuyh/FckCensorDataAdditional", id: "107827233" },
  { repo: "seuyh/FckCensorDataAdditional", id: "112873872" },
  { repo: "seuyh/FckCensorDataAdditional", id: "124085087" },
  { repo: "seuyh/FckCensorDataAdditional", id: "131240179" },
  { repo: "seuyh/FckCensorDataAdditional", id: "137656533" },
  { repo: "seuyh/FckCensorDataAdditional", id: "77226183" },
  { repo: "seuyh/FckCensorDataAdditional", id: "99697486" },
  { repo: "seuyh/FckCensorDataAdditional", id: "99697494" }
]);

let cache = null;
let pending = null;
let lastAttempt = 0;

function validId(value) {
  const id = String(value == null ? "" : value);
  return ID_RE.test(id) ? id : "";
}

function allowedAudioUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "raw.githubusercontent.com" ||
        url.username || url.password || url.port || url.search || url.hash) return "";
    if (!LEGACY_PATH.test(url.pathname) && !V2_PATH.test(url.pathname) && !EXTRA_PATH.test(url.pathname) && !CUSTOM_PATH.test(url.pathname)) return "";
    return url.href;
  } catch (_) {
    return "";
  }
}

function trackIdFromUrl(value) {
  try {
    const match = /\/tracks\/(\d{1,20})$/.exec(new URL(value).pathname);
    return match ? match[1] : "";
  } catch (_) {
    return "";
  }
}

function parseLegacyCatalog(value) {
  const out = new Map();
  const tracks = value && value.tracks;
  if (!tracks || typeof tracks !== "object" || Array.isArray(tracks)) return out;
  for (const [rawId, rawRecord] of Object.entries(tracks)) {
    const id = validId(rawId);
    const rawUrl = typeof rawRecord === "string" ? rawRecord : rawRecord && rawRecord.url;
    const url = allowedAudioUrl(rawUrl);
    if (!id || !url || trackIdFromUrl(url) !== id || out.size >= 30000) continue;
    out.set(id, { id, url, source: "legacy" });
  }
  return out;
}

function parseV2Catalog(value) {
  const out = new Map();
  if (!value || !Array.isArray(value.sources)) return out;
  for (const source of value.sources.slice(0, 200)) {
    if (!source || !Array.isArray(source.tracksStorages)) continue;
    const metadata = source.tracks && typeof source.tracks === "object" && !Array.isArray(source.tracks)
      ? source.tracks : {};
    for (const storage of source.tracksStorages.slice(0, 512)) {
      if (!storage || typeof storage !== "object" || typeof storage.urlTemplate !== "string") continue;
      const template = storage.urlTemplate;
      if ((template.match(/%%/g) || []).length !== 1) continue;

      function add(rawId, rawTarget, durationMs) {
        const id = validId(rawId);
        const target = validId(rawTarget);
        if (!id || !target || out.size >= 30000 && !out.has(id)) return;
        let candidate = template.replace("%%", target);
        if (!/^https:\/\//i.test(candidate)) candidate = "https://" + candidate;
        const url = allowedAudioUrl(candidate);
        if (!url || trackIdFromUrl(url) !== target) return;
        const meta = metadata[id] && typeof metadata[id] === "object" ? metadata[id] : {};
        const duration = Number(durationMs || meta.durationMs || 0);
        out.set(id, {
          id, url, source: "v2",
          title: typeof meta.title === "string" ? meta.title.slice(0, 320) : "",
          artists: typeof meta.artists === "string" ? meta.artists.slice(0, 320) : "",
          durationMs: Number.isFinite(duration) && duration > 0 && duration <= 86400000 ? Math.round(duration) : 0
        });
      }

      if (Array.isArray(storage.trackIds)) {
        for (const item of storage.trackIds) {
          const id = item && typeof item === "object" ? item.id : item;
          add(id, id, item && typeof item === "object" ? item.durationMs : 0);
        }
      }
      if (storage.tracks && typeof storage.tracks === "object" && !Array.isArray(storage.tracks)) {
        for (const [id, rawTarget] of Object.entries(storage.tracks)) {
          const target = rawTarget && typeof rawTarget === "object" ? rawTarget.id : rawTarget;
          add(id, target, rawTarget && typeof rawTarget === "object" ? rawTarget.durationMs : 0);
        }
      }
    }
  }
  return out;
}

function parseSupplementalCatalog(list = SUPPLEMENTAL) {
  const out = new Map();
  for (const item of list) {
    const id = validId(item && item.id);
    const repo = item && item.repo;
    if (!id || typeof repo !== "string" || !/^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(repo)) continue;
    const url = allowedAudioUrl("https://raw.githubusercontent.com/" + repo + "/refs/heads/main/tracks/" + id);
    if (!url) continue;
    out.set(id, {
      id, url, source: "supplemental",
      title: typeof item.title === "string" ? item.title.slice(0, 320) : "",
      artists: typeof item.artists === "string" ? item.artists.slice(0, 320) : ""
    });
  }
  return out;
}

function parseCustomCatalog(value) {
  const out = new Map();
  const tracks = value && value.tracks;
  if (!tracks || typeof tracks !== "object" || Array.isArray(tracks)) return out;
  for (const [rawId, meta] of Object.entries(tracks)) {
    const id = validId(rawId);
    if (!id || !meta || typeof meta !== "object" || Array.isArray(meta) || meta.enabled === false || out.size >= 30000) continue;
    const url = allowedAudioUrl("https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/tracks/" + id);
    if (!url) continue;
    const duration = Number(meta.durationMs || 0);
    out.set(id, {
      id, url, source: "custom",
      title: typeof meta.title === "string" ? meta.title.slice(0, 320) : "",
      artists: typeof meta.artists === "string" ? meta.artists.slice(0, 320) : "",
      durationMs: Number.isFinite(duration) && duration > 0 && duration <= 86400000 ? Math.round(duration) : 0
    });
  }
  return out;
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!response.ok || !response.body) throw new Error("HTTP " + response.status + " при загрузке каталога");
  const contentLength = Number(response.headers.get("content-length") || 0);
  if (contentLength > MAX_CATALOG_BYTES) throw new Error("Каталог превышает лимит размера");
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.length;
      if (total > MAX_CATALOG_BYTES) {
        await reader.cancel();
        throw new Error("Каталог превышает лимит размера");
      }
      chunks.push(Buffer.from(part.value));
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

let baseEntries, customChecked=0;
const readCustom=()=>fetchJson(CUSTOM_LIST_URL+"?v="+Math.floor(Date.now()/30000));
async function loadCatalog(force = false) {
  const now = Date.now();
  if (pending) return pending;
  if (!force && cache && now - cache.updated < (cache.partial ? PARTIAL_CACHE_TTL : CACHE_TTL)) {
    if(now-customChecked<30000)return cache;
    customChecked=now;
    pending=readCustom().then(raw=>{
      const custom=parseCustomCatalog(raw),entries=new Map(baseEntries);
      for(const [id,record] of custom)entries.set(id,{...entries.get(id),...record});
      return cache={...cache,entries,count:entries.size,customCount:custom.size};
    }).catch(()=>cache).finally(()=>{pending=null;});
    return pending;
  }
  if (!force && cache && now - lastAttempt < 60000) return cache;
  if (pending) return pending;
  lastAttempt = now;

  pending = (async () => {
    const [legacyResult, v2Result, customResult] = await Promise.allSettled([
      fetchJson(LEGACY_LIST_URL),
      fetchJson(V2_LIST_URL),
      readCustom()
    ]);
    const legacy = legacyResult.status === "fulfilled" ? parseLegacyCatalog(legacyResult.value) : new Map();
    const v2 = v2Result.status === "fulfilled" ? parseV2Catalog(v2Result.value) : new Map();
    const supplemental = parseSupplementalCatalog();
    const custom = customResult.status === "fulfilled" ? parseCustomCatalog(customResult.value) : new Map(cache ? [...cache.entries].filter(([, record]) => record.source === "custom") : []);
    const entries = new Map(legacy);
    for (const [id, record] of v2) entries.set(id, record);
    for (const [id, record] of supplemental) if (!entries.has(id)) entries.set(id, record);

    baseEntries=new Map(entries);customChecked=now;
    for (const [id, record] of custom) entries.set(id, { ...entries.get(id), ...record });

    if (!entries.size) {
      if (cache) return cache;
      const errors = [legacyResult, v2Result, customResult]
        .filter(result => result.status === "rejected")
        .map(result => result.reason && result.reason.message || "источник недоступен");
      throw new Error(errors.join("; ") || "Каталог пуст");
    }

    const partial = legacyResult.status !== "fulfilled" || v2Result.status !== "fulfilled" || customResult.status !== "fulfilled";
    cache = {
      entries,
      count: entries.size,
      legacyCount: legacy.size,
      v2Count: v2.size,
      supplementalCount: supplemental.size,
      customCount: custom.size,
      updated: Date.now(),
      partial
    };
    return cache;
  })().finally(() => { pending = null; });
  return pending;
}

async function findTrack(id) {
  const key = validId(id);
  if (!key) return null;
  const catalog = await loadCatalog();
  return catalog.entries.get(key) || null;
}

module.exports = {
  findTrack,
  loadCatalog,
  parseLegacyCatalog,
  parseV2Catalog,
  parseSupplementalCatalog,
  parseCustomCatalog,
  allowedAudioUrl
};
