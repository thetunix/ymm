"use strict";
// Низкоуровневый клиент API Яндекс.Музыки.
// ЗАПРОСЫ ИДУТ ЧЕРЕЗ СИСТЕМНЫЙ curl — undici/fetch ловит антибот Яндекса (403 HTML).
const { execFile } = require("child_process");
const { log } = require("../log");

const API = "https://api.music.yandex.net";
const CLIENT = "YandexMusicDesktopAppWindows/5.13.2";
const SIGN_KEY = process.env.YMM_SIGN_KEY || "kzqU4XhfCaY6B6JTHODeq5";
const LYRICS_SIGN_KEY = process.env.YMM_LYRICS_SIGN_KEY || "p93jhgh689SBReK6ghtw62";
const CURL = process.env.YMM_CURL || "curl";
const NATIVE_FETCH = process.env.YMM_NATIVE_FETCH === "1";
const LRCLIB = process.env.YMM_LRCLIB || "https://lrclib.net";
const LRCMUX = process.env.YMM_LRCMUX || "https://api.lrcmux.dev";
const LRCLIB_UA = "YandexMusicWeb (https://github.com/tunix/ymm-app)";

function curlRaw(args, timeout = 45000) {
  return new Promise((resolve, reject) => {
    execFile(CURL, args, { maxBuffer: 128 * 1024 * 1024, timeout }, (e, stdout, stderr) => {
      if (e) { const error = new Error("curl: " + (stderr || e.message)); error.code = e.code; error.cause = e; return reject(error); }
      resolve(stdout);
    });
  });
}

function headerObject(headers) {
  const out = {};
  (headers || []).forEach((h) => {
    const i = h.indexOf(":");
    if (i > 0) out[h.slice(0, i).trim()] = h.slice(i + 1).trim();
  });
  return out;
}

async function nativeRequest(url, options = {}, timeout = 45000) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch (_) { json = null; }
  return { status: res.status, json, text };
}

// универсальный JSON-запрос через curl
async function apiOnce(token, path, { method = "GET", params, form, json: jsonBody, client = CLIENT, userAgent, timeout = 20000, allowUnwrapped = false } = {}) {
  let url = API + path;
  if (params) { const qs = new URLSearchParams(params).toString(); url += (url.indexOf("?") >= 0 ? "&" : "?") + qs; }
  if (NATIVE_FETCH) {
    const headers = { "Authorization": "OAuth " + token, "X-Yandex-Music-Client": client, "Accept": "*/*" };
    if (userAgent) headers["User-Agent"] = userAgent;
    const options = { method, headers };
    if (form) { headers["Content-Type"] = "application/x-www-form-urlencoded"; options.body = new URLSearchParams(form).toString(); }
    else if (jsonBody !== undefined) { headers["Content-Type"] = "application/json"; options.body = JSON.stringify(jsonBody); }
    const r = await nativeRequest(url, options, timeout);
    if (r.status < 200 || r.status >= 300) {
      const msg = (r.json && r.json.error && (r.json.error.message || r.json.error.name)) || ("HTTP " + r.status);
      const e = new Error(msg); e.status = r.status; e.body = r.text.slice(0, 400); throw e;
    }
    return r.json?.result ?? (allowUnwrapped ? r.json : null);
  }
  const args = ["-sS", "--compressed", "--connect-timeout", String(Math.min(8, Math.max(3, Math.ceil(timeout / 1000)))), "--max-time", String(Math.max(1, Math.ceil(timeout / 1000))), "-X", method,
    "-H", "Authorization: OAuth " + token,
    "-H", "X-Yandex-Music-Client: " + client,
    "-H", "Accept: */*",
    "-w", "\nYMMSTATUS:%{http_code}"];
  if (userAgent) args.push("-H", "User-Agent: " + userAgent);
  if (form) { args.push("-H", "Content-Type: application/x-www-form-urlencoded", "--data", new URLSearchParams(form).toString()); }
  else if (jsonBody !== undefined) { args.push("-H", "Content-Type: application/json", "--data", JSON.stringify(jsonBody)); }
  args.push(url);
  const out = await curlRaw(args, timeout + 2000);
  const idx = out.lastIndexOf("\nYMMSTATUS:");
  const status = idx >= 0 ? parseInt(out.slice(idx + 11), 10) : 0;
  const text = idx >= 0 ? out.slice(0, idx) : out;
  let json; try { json = JSON.parse(text); } catch (_) { json = null; }
  if (status < 200 || status >= 300) {
    const msg = (json && json.error && (json.error.message || json.error.name)) || ("HTTP " + status);
    const e = new Error(msg); e.status = status; e.body = text.slice(0, 400); throw e;
  }
  return json?.result ?? (allowUnwrapped ? json : null);
}

async function api(token, path, options = {}) {
  const method = options.method || "GET";
  const retryable = options.retry !== false && method === "GET" && (options.timeout == null || options.timeout >= 10000);
  const attempts = retryable ? 2 : 1;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const started = Date.now();
    try {
      const result = await apiOnce(token, path, options);
      const elapsed = Date.now() - started;
      if (elapsed >= 700) log("Yandex API", method, path, elapsed + "ms");
      return result;
    } catch (error) {
      const elapsed = Date.now() - started;
      log("Yandex API ERROR", method, path, "status=" + (error.status || error.code || 0), elapsed + "ms", error.message);
      const transient = !error.status || error.status === 429 || error.status >= 500;
      if (attempt + 1 < attempts && transient) {
        await new Promise(resolve => setTimeout(resolve, 300));
        continue;
      }
      throw error;
    }
  }
  throw new Error("Yandex API request failed");
}

// скачать текстовый ресурс (LRC и т.п.) через curl
async function curlText(url) {
  if (NATIVE_FETCH) return (await nativeRequest(url)).text;
  return await curlRaw(["-sS", "--compressed", "--max-time", "45", url]);
}
// GET JSON с произвольного хоста через curl, со статусом
async function curlJson(url, headers) {
  if (NATIVE_FETCH) return await nativeRequest(url, { headers: headerObject(headers) }, 30000);
  const args = ["-sS", "--compressed", "--max-time", "30", "-w", "\nYMMSTATUS:%{http_code}"];
  (headers || []).forEach(h => args.push("-H", h));
  args.push(url);
  const out = await curlRaw(args);
  const idx = out.lastIndexOf("\nYMMSTATUS:");
  const status = idx >= 0 ? parseInt(out.slice(idx + 11), 10) : 0;
  const text = idx >= 0 ? out.slice(0, idx) : out;
  let json; try { json = JSON.parse(text); } catch (_) { json = null; }
  return { status, json, text };
}

// POST form на произвольный URL (для обмена OAuth-кода на токен)
async function curlPost(url, form, headers) {
  if (NATIVE_FETCH) {
    const h = headerObject(headers);
    h["Content-Type"] = "application/x-www-form-urlencoded";
    return await nativeRequest(url, { method: "POST", headers: h, body: new URLSearchParams(form).toString() }, 30000);
  }
  const args = ["-sS", "--compressed", "--max-time", "30", "-w", "\nYMMSTATUS:%{http_code}", "-X", "POST"];
  (headers || []).forEach(h => args.push("-H", h));
  args.push("--data", new URLSearchParams(form).toString(), url);
  const out = await curlRaw(args);
  const idx = out.lastIndexOf("\nYMMSTATUS:");
  const status = idx >= 0 ? parseInt(out.slice(idx + 11), 10) : 0;
  const text = idx >= 0 ? out.slice(0, idx) : out;
  let json; try { json = JSON.parse(text); } catch (_) { json = null; }
  return { status, json, text };
}

// Данные пользователя из Яндекс.Паспорта (для аватарки/имени)
async function passportInfo(token) {
  const { status, json } = await curlJson("https://login.yandex.ru/info?format=json", ["Authorization: OAuth " + token]);
  if (status < 200 || status >= 300 || !json) return null;
  return json;
}

// URL аватарки пользователя Яндекса (yandex.net => работает через /api/img)
function avatarUrl(info) {
  if (!info || info.is_avatar_empty) return "";
  const id = info.default_avatar_id;
  return id ? "https://avatars.yandex.net/get-yapic/" + id + "/islands-200" : "";
}

module.exports = { API, CLIENT, SIGN_KEY, LYRICS_SIGN_KEY, CURL, LRCLIB, LRCMUX, LRCLIB_UA, curlRaw, api, curlText, curlJson, curlPost, passportInfo, avatarUrl };
