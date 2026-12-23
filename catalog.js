'use strict';
const LEGACY_LIST_URL = "https://raw.githubusercontent.com/Hazzz895/FckCensorData/refs/heads/main/list.json";
const V2_LIST_URL = "https://raw.githubusercontent.com/fcensor-data/FkCensorData/refs/heads/main/list_v2.json";
const CUSTOM_LIST_URL = "https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/custom_tracks.json";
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


// Only tracks with a playable source enter the catalog. Never render remote markup.
function parseDirectory(markdown,legacyHtml){
  const out=new Map();
  const unpack=s=>s.replace(/\\([*_~\[\]()])/g,'$1').replaceAll('&amp;','&').trim();
  function add(row,track,artists){
    if(!track)return;
    const cover=row.match(/src="https:\/\/(avatars\.yandex\.(?:net|ru)\/[\w./-]+\/)\d+x\d+"/);
    out.set(track[2],{title:unpack(track[1]),artists:[...artists].map(m=>({name:unpack(m[1]),id:m[2]})),coverUri:cover?cover[1]+'%%':''});
  }
  for(const row of (legacyHtml||'').split('</tr>')){
    const link=type=>new RegExp('<a href="https://music\\.yandex\\.ru/'+type+'/(\\d+)">([^<]+)</a>','g');
    const entries=type=>[...row.matchAll(link(type))].map(([,id,title])=>[null,title,id]);
    add(row,entries('track')[0],entries('artist'));
  }
  for(const line of (markdown||'').split('\n')){
    const row=line.slice(line.indexOf('| [')+1);
    add(line,row.match(/\[(.*?)\]\(https:\/\/music\.yandex\.ru\/track\/(\d+)\)/),row.split('/track/').pop().matchAll(/\[(.*?)\]\(https:\/\/music\.yandex\.ru\/artist\/(\d+)\)/g));
  }
  return out;
}
function combine(custom,legacy,v2,markdown,legacyHtml){
  const directory=parseDirectory(markdown,legacyHtml);
  const rows=parseLegacyCatalog(legacy),albumArt=new Map(),meta=new Map();
  for(const source of v2?.sources||[]){
    for(const [id,m] of Object.entries(source.tracks||{}))meta.set(id,m);
    for(const a of Object.values(source.albums||{})){
      if(!/^raw\.githubusercontent\.com\/fcensor-data\/FkCensorData\/(?:refs\/heads\/)?main\/covers\/\d+\.(?:png|webp|jpe?g)$/i.test(a.coverUri))continue;
      for(const volume of a.volumes||[])for(const item of volume)albumArt.set(String(item.id),'https://'+a.coverUri);
    }
  }
  for(const [id,t] of parseV2Catalog(v2))rows.set(id,t);
  for(const [id,t] of parseSupplementalCatalog())if(!rows.has(id))rows.set(id,t);
  for(const [id,t] of Object.entries(custom?.tracks||{})){
    if(!/^u?\d{1,20}$/.test(id))continue;
    if(t?.enabled===false){rows.delete(id);continue}
    rows.set(id,{...rows.get(id),...t,url:CUSTOM_LIST_URL.replace('custom_tracks.json','tracks/'+id),source:'custom'});
  }
  const tracks={};
  for(const [id,t] of rows){
    const info=directory.get(id)||{},m=meta.get(id)||{};
    const people=Array.isArray(m.artists)&&m.artists.length?m.artists:info.artists;
    tracks[id]={...t,title:m.title||info.title||t.title,artists:people||t.artists,
      artist:t.artist||(typeof t.artists==='string'?t.artists:''),coverUri:info.coverUri,albumArt:albumArt.get(id),
      synced:!!m.__fckCensor?.lyrics, extra:id.length>=14&&t.source==='v2'};
  }
  return {...custom,tracks};
}