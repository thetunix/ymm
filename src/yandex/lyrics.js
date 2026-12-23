"use strict";
// Авто: Библиотека → Яндекс → внешние каталоги.
const crypto = require("crypto");
const { api, curlRaw, LYRICS_SIGN_KEY, LRCLIB, LRCMUX, LRCLIB_UA } = require("./client");

// разбор LRC в массив строк {t: секунды, text}. Строки без таймингов -> t=null
function parseLrc(lrc) {
  const out = [];
  if (!lrc) return out;
  const re = /\[(\d+):(\d+)(?:[.:](\d+))?\]/g;
  for (const line of String(lrc).split(/\r?\n/)) {
    let m, times = []; re.lastIndex = 0;
    while ((m = re.exec(line)) !== null) {
      const frac = m[3] ? parseFloat("0." + m[3]) : 0;
      times.push(parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + frac);
    }
    const text = line.replace(re, "").trim();
    if (times.length) { for (const t of times) out.push({ t, text }); }
    else if (text && !/^\[[a-zA-Z#]+:.*\]$/.test(line.trim())) out.push({ t: null, text });
  }
  out.sort((a, b) => (a.t == null ? 1e9 : a.t) - (b.t == null ? 1e9 : b.t));
  return out;
}

function hasTiming(lines) {
  return Array.isArray(lines) && lines.some(line => line && line.t != null && Number.isFinite(Number(line.t)));
}

function isPlaceholderLyrics(lines) {
  if (!Array.isArray(lines) || !lines.length) return true;
  const text = lines.map(line => String(line && line.text || "")).join("").replace(/\s+/g, "");
  return !text || /^[.…⋯·•]+$/u.test(text);
}

function isYandexLyricsSubscriptionNotice(lines) {
  const text = lines.map(line => String(line && line.text || "")).join(" ").replace(/[^а-яё]+/gi, " ");
  return /подключите\s+подписку(?:\s+на\s+плюс)?\s+чтобы\s+видеть\s+тексты/iu.test(text);
}

function lyricsResult(source, raw, plain) {
  const lines = parseLrc(raw || plain || "");
  if (!lines.length || isPlaceholderLyrics(lines)) return null;
  return { source, synced: lines, plain: plain || raw || null, isSynced: hasTiming(lines) };
}

function normalizeMeta(value) {
  return String(value || "")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/ё/g, "е")
    .replace(/\b(feat|ft)\.?\s+.*$/i, "")
    .replace(/[^a-zа-я0-9]+/gi, " ").trim();
}

function cleanTitle(value) {
  return String(value || "")
    .replace(/\s*[([].*?(remaster(?:ed)?|live|version|edit|mix|deluxe|bonus).*?[)\]]\s*/ig, " ")
    .replace(/\s+[-–—]\s+(remaster(?:ed)?|live|version|edit|mix).*$/ig, "")
    .replace(/\s+/g, " ").trim();
}

function firstArtist(value) {
  return String(value || "").split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
}

function uniq(values) {
  return values.filter((value, index) => value && values.indexOf(value) === index);
}

const LYRICS_TIMEOUT = 4000;

async function requestLyrics(url, headers = []) {
  let text, status;
  if (process.env.YMM_NATIVE_FETCH === "1") {
    const response = await fetch(url, {
      headers: headers.map(header => {
        const colon = header.indexOf(":");
        return [header.slice(0, colon), header.slice(colon + 1).trim()];
      }),
      signal: AbortSignal.timeout(LYRICS_TIMEOUT),
    });
    text = await response.text();
    status = response.status;
  } else {
    const args = ["-sS", "--compressed", "--connect-timeout", "3", "--max-time",
      String(LYRICS_TIMEOUT / 1000), "-w", "\nYMMSTATUS:%{http_code}"];
    for (const header of headers) args.push("-H", header);
    const raw = await curlRaw([...args, url], LYRICS_TIMEOUT + 500);
    const marker = raw.lastIndexOf("\nYMMSTATUS:");
    if (marker === -1) return { status: 0, text: "", json: null };
    status = Number(raw.slice(marker + "\nYMMSTATUS:".length));
    text = raw.slice(0, marker);
  }
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status, text, json };
}

// lrcmux (https://api.lrcmux.dev) — основной источник текстов в моде
async function lrcmuxLyrics({ artist, title, album, durationSec }) {
  if (!artist || !title) return null;
  const qp = new URLSearchParams({ title, artist, level: "line", format: "lrc" });
  if (album) qp.set("album", album);
  if (durationSec) qp.set("duration", String(Math.round(durationSec)));
  try {
    const r = await requestLyrics(LRCMUX + "/get?" + qp.toString(), ["Accept: */*"]);
    if (r.status >= 200 && r.status < 300 && r.text && r.text.trim() && /[\[а-яa-z]/i.test(r.text)) return r.text;
  } catch (_) {}
  return null;
}

function lrclibScore(item, meta) {
  if (!item) return -Infinity;
  const lines = parseLrc(item.syncedLyrics || item.plainLyrics || "");
  const timed = hasTiming(lines);
  const wantedTitle = normalizeMeta(meta.title);
  const wantedArtist = normalizeMeta(firstArtist(meta.artist));
  const gotTitle = normalizeMeta(item.trackName || item.name);
  const gotArtist = normalizeMeta(item.artistName);
  let score = timed ? 1000 : 0;
  if (wantedTitle && gotTitle === wantedTitle) score += 220;
  else if (wantedTitle && gotTitle && (wantedTitle.includes(gotTitle) || gotTitle.includes(wantedTitle))) score += 100;
  if (wantedArtist && gotArtist === wantedArtist) score += 160;
  else if (wantedArtist && gotArtist && (wantedArtist.includes(gotArtist) || gotArtist.includes(wantedArtist))) score += 70;
  const wantedDuration = Number(meta.durationSec || 0), gotDuration = Number(item.duration || 0);
  if (wantedDuration && gotDuration) {
    const diff = Math.abs(wantedDuration - gotDuration);
    score += diff <= 2 ? 80 : diff <= 5 ? 50 : diff <= 10 ? 20 : diff > 25 ? -100 : 0;
  }
  if (meta.album && item.albumName && normalizeMeta(meta.album) === normalizeMeta(item.albumName)) score += 30;
  return score;
}

// LRCLIB: точный запрос + несколько вариантов поиска. Всегда предпочитаем запись с syncedLyrics.
async function lrclibSearch({ artist, title, album, durationSec }) {
  const hdr = ["User-Agent: " + LRCLIB_UA, "Accept: application/json"];
  if (!artist || !title) return [];
  const titleVariants = uniq([String(title).trim(), cleanTitle(title)]);
  const artistVariants = uniq([String(artist).trim(), firstArtist(artist)]);
  const urls = [];
  const exact = new URLSearchParams({ artist_name: artistVariants[0], track_name: titleVariants[0] });
  if (album) exact.set("album_name", album);
  if (durationSec) exact.set("duration", String(Math.round(durationSec)));
  urls.push(LRCLIB + "/api/get?" + exact.toString());
  for (const tv of titleVariants) {
    for (const av of artistVariants) {
      const qp = new URLSearchParams({ track_name: tv, artist_name: av });
      urls.push(LRCLIB + "/api/search?" + qp.toString());
      urls.push(LRCLIB + "/api/search?" + new URLSearchParams({ q: av + " " + tv }).toString());
    }
    urls.push(LRCLIB + "/api/search?" + new URLSearchParams({ q: tv }).toString());
  }
  const responses = await Promise.allSettled(uniq(urls).map(url => requestLyrics(url, hdr)));
  const candidates = [];
  for (const response of responses) {
    if (response.status !== "fulfilled" || !response.value || response.value.status !== 200) continue;
    const data = response.value.json;
    if (Array.isArray(data)) candidates.push(...data);
    else if (data && (data.syncedLyrics || data.plainLyrics)) candidates.push(data);
  }
  const seen = new Set();
  const uniqueCandidates = candidates.filter(item => {
    const key = String(item.id || "") + "|" + String(item.trackName || "") + "|" + String(item.artistName || "");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  uniqueCandidates.sort((a, b) => lrclibScore(b, { artist, title, album, durationSec }) - lrclibScore(a, { artist, title, album, durationSec }));
  return uniqueCandidates;
}

async function lrclibLyrics(meta) {
  const list = await lrclibSearch(meta);
  return list[0] || null;
}

// YouTube Music's unofficial search → next → browse flow. Only song metadata
// goes to this provider. Never reuse the Yandex client or its authorization.
async function youtubeLyrics({artist,title,durationSec}) {
  if (!artist || !title) return null;
  const deadline = Date.now() + 7500;
  async function post(route, data, mobile=false) {
    const timeout = deadline - Date.now();
    if (timeout <= 0) throw Error("YouTube Music timeout");
    const client = mobile ? {clientName:"ANDROID_MUSIC",clientVersion:"7.21.50"} :
      {clientName:"WEB_REMIX",clientVersion:"1."+new Date().toISOString().slice(0,10).replace(/-/g,"")+".01.00"};
    const url = "https://music.youtube.com/youtubei/v1/"+route+"?prettyPrint=false";
    const options = {method:"POST",headers:{"Content-Type":"application/json","Origin":"https://music.youtube.com"},
      body:JSON.stringify({context:{client:{...client,hl:"en"}},...data})};
    let raw;
    if (typeof window !== "undefined" && window.ymmDirect) {
      let timer;
      try {
        const response = await Promise.race([window.ymmDirect.request(url,options),
          new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("YouTube Music timeout")),timeout);})]);
        if (!response.ok) return null;
        raw=response.body;
      } finally {clearTimeout(timer);}
    } else {
      const response=await fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(timeout)});
      if (!response.ok) return null;
      raw=await response.text();
    }
    return raw && raw.length<=4000000 ? JSON.parse(raw) : null;
  }
  function* fields(obj,key,depth=0) {
    if (!obj || typeof obj!=="object" || depth>32) return;
    if (obj[key]) yield obj[key];
    for (const child of Object.values(obj)) yield* fields(child,key,depth+1);
  }
  const normalized=s=>String(s||"").normalize("NFKC").toLowerCase().replace(/ё/g,"е").replace(/[^\p{L}\p{N}]/gu,"");
  const name=normalized(firstArtist(artist)),track=normalized(title);
  if (!name || !track) return null;
  const search=await post("search",{query:(artist+" "+title).slice(0,300),params:"EgWKAQIIAWoMEA4QChADEAQQCRAF"});
  let videoId;
  for (const row of fields(search,"musicResponsiveListItemRenderer")) {
    const cols=(row.flexColumns||[]).map(c=>c.musicResponsiveListItemFlexColumnRenderer?.text?.runs||[]);
    const recording=cols[0]?.[0], info=cols.slice(1).flat();
    if (normalized(recording?.text)!==track || !info.some(r=>normalized(r.text)===name)) continue;
    const time=info.find(r=>/^\d{1,3}:\d\d$/.test(r.text))?.text;
    if (time && durationSec>0 && Math.abs(time.split(":").reduce((n,v)=>n*60+Number(v),0)-durationSec)>8) continue;
    const id=row.playlistItemData?.videoId||recording.navigationEndpoint?.watchEndpoint?.videoId;
    if (/^[\w-]{11}$/.test(id||"")) { videoId=id; break; }
  }
  if (!videoId) return null;
  const next=await post("next",{videoId,playlistId:"RDAMVM"+videoId});
  const browseId=[...fields(next,"browseId")].find(id=>/^MPLY[\w-]+={0,2}$/.test(id));
  if (!browseId) return null;
  for (const mobile of [true,false]) {
    const result=await post("browse",{browseId},mobile);
    const rows=fields(result,"timedLyricsData").next().value;
    if (Array.isArray(rows) && rows.length && rows.length<=5000) {
      const synced=rows.map(({lyricLine,cueRange})=>({
        text:String(lyricLine||"").trim(),t:Number(cueRange?.startTimeMilliseconds)/1000,
        end:Number(cueRange?.endTimeMilliseconds)/1000
      }));
      if (isPlaceholderLyrics(synced)) continue;
      const plain=synced.map(line=>line.text).join("\n");
      if (synced.every((line,i)=>Number.isFinite(line.t)&&line.t>=0&&(!i||line.t>=synced[i-1].t)))
        return {source:"youtube",synced,plain,isSynced:true};
      return lyricsResult("youtube",plain,plain);
    }
    const shelf=fields(result,"musicDescriptionShelfRenderer").next().value;
    const plain=shelf?.description?.runs?.map(r=>r.text).join("");
    if (plain) return lyricsResult("youtube",plain,plain);
  }
  return null;
}

async function yandexLyrics(token, trackId) {
  if (!token || !trackId || String(trackId).startsWith("u")) return null;
  try {
    const ts = Math.floor(Date.now() / 1000);
    const sign = crypto.createHmac("sha256", LYRICS_SIGN_KEY).update("" + trackId + ts).digest("base64");
    const response = await api(token, "/tracks/" + trackId + "/lyrics", {
      params: { format: "LRC", timeStamp: ts, sign },
      client: "YandexMusicAndroid/24023621",
      userAgent: "Yandex-Music-API",
      timeout: LYRICS_TIMEOUT,
      retry: false,
    });
    if (!response || !response.downloadUrl) return null;
    const { status, text } = await requestLyrics(response.downloadUrl);
    return status >= 200 && status < 300 ? lyricsResult("yandex", text, text) : null;
  } catch (_) {
    return null;
  }
}

async function externalLyrics(source, meta) {
  if (source === "youtube") return youtubeLyrics(meta).catch(() => null);
  if (source === "lrcmux") {
    const raw = await lrcmuxLyrics(meta);
    return raw ? lyricsResult("lrcmux", raw, raw) : null;
  }
  const data = await lrclibLyrics(meta);
  if (!data) return null;
  return lyricsResult("lrclib", data.syncedLyrics || data.plainLyrics, data.plainLyrics || null);
}

async function libraryLyrics(trackId) {
  if (!/^u?\d{1,20}$/.test(String(trackId))) return null;
  try {
    const libraryId = /^u600000001\d{6}$/.test(String(trackId)) ? String(trackId).slice(1) : trackId;
    const {status, text} = await requestLyrics("https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/lyrics/" + libraryId + ".lrc");
    if (status !== 200 || !text || text.length > 512000 || /^\s*(?:<|404:|version https:\/\/git-lfs)/i.test(text)) return null;
    const value = lyricsResult("library", text.replace(/^\uFEFF/, ""), text);
    return value && !isYandexLyricsSubscriptionNotice(value.synced) ? value : null;
  } catch (_) { return null; }
}

async function getLyrics(token, trackId, meta = {}, source = "auto") {
  const query = { artist: meta.artist, title: meta.title, album: meta.album, durationSec: meta.durationSec };
  if (source === "auto" || source === "library") {
    const library = await libraryLyrics(trackId);
    if (library || source === "library") return library;
  }
  if (source === "yandex") return yandexLyrics(token, trackId);
  if (source === "lrcmux" || source === "lrclib" || source === "youtube") {
    try { return await externalLyrics(source, query); } catch (_) { return null; }
  }

  let yandex = await yandexLyrics(token, trackId);
  if (yandex && isYandexLyricsSubscriptionNotice(yandex.synced)) yandex = null;
  if (yandex) return yandex;

  const sources = ["lrcmux", "lrclib"].map(source => externalLyrics(source, query).catch(() => null));
  const lrcmux = await sources[0];
  if (lrcmux?.isSynced) return lrcmux;
  const lrclib = await sources[1];
  if (lrclib?.isSynced) return lrclib;
  return lrcmux || lrclib || externalLyrics("youtube",query);
}

// Один вариант текста для выбора на клиенте
function makeVariant(source, key, info, raw, plain) {
  const lines = parseLrc(raw || plain || "");
  if (!lines.length) return null;
  return {
    key, source,
    title: info.title || "",
    artist: info.artist || "",
    album: info.album || "",
    duration: Number(info.duration || 0) || null,
    isSynced: hasTiming(lines),
    lineCount: lines.length,
    synced: lines,
    plain: plain || raw || null,
  };
}

// Все найденные тексты, чтобы пользователь выбрал подходящий к треку
async function getLyricsVariants(token, trackId, meta = {}) {
  const query = { artist: meta.artist, title: meta.title, album: meta.album, durationSec: meta.durationSec };
  const [library, yandex, lrcmuxRaw, lrclibList, youtube] = await Promise.all([
    libraryLyrics(trackId),
    yandexLyrics(token, trackId).catch(() => null),
    lrcmuxLyrics(query).catch(() => null),
    lrclibSearch(query).catch(() => []),
    externalLyrics("youtube",query),
  ]);
  const out = [];
  if (library) out.push({...library, key:"library", title:meta.title, artist:meta.artist, lineCount:library.synced.length});
  if (yandex && !isYandexLyricsSubscriptionNotice(yandex.synced) && Array.isArray(yandex.synced) && yandex.synced.length) {
    out.push({
      key: "yandex", source: "yandex",
      title: meta.title || "", artist: meta.artist || "", album: meta.album || "",
      duration: Number(meta.durationSec || 0) || null,
      isSynced: !!yandex.isSynced, lineCount: yandex.synced.length,
      synced: yandex.synced, plain: yandex.plain || null,
    });
  }
  if (lrcmuxRaw) {
    const variant = makeVariant("lrcmux", "lrcmux", { title: meta.title, artist: meta.artist, album: meta.album, duration: meta.durationSec }, lrcmuxRaw, lrcmuxRaw);
    if (variant) out.push(variant);
  }
  if (youtube) out.push({...youtube,key:"youtube",title:meta.title,artist:meta.artist,lineCount:youtube.synced.length});
  let index = 0;
  for (const item of (lrclibList || []).slice(0, 20)) {
    index += 1;
    const variant = makeVariant("lrclib", "lrclib:" + (item.id || index), {
      title: item.trackName || item.name, artist: item.artistName, album: item.albumName, duration: item.duration,
    }, item.syncedLyrics || item.plainLyrics, item.plainLyrics || null);
    if (variant) out.push(variant);
  }
  const seen = new Set();
  return out.filter(variant => {
    const sig = variant.source + "|" + variant.key + "|" + variant.lineCount + "|" + (variant.synced[0] ? variant.synced[0].text : "");
    if (seen.has(sig)) return false;
    seen.add(sig);
    return true;
  }).slice(0, 24);
}

module.exports = { parseLrc, lrcmuxLyrics, lrclibLyrics, lrclibSearch, getLyrics, getLyricsVariants };
