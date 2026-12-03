"use strict";
// Аудио-стриминг с поддержкой Range: локальный файл (замены) и проксирование из Яндекса.
const fs = require("fs");
const { Readable } = require("stream");

function pipeSafely(src, res) {
  src.once("error", () => {
    // Proxy/CDN disconnects are normal during seeks and track switches. Consume
    // the stream error so it cannot terminate the whole Node process.
    if (!res.destroyed) res.destroy();
  });
  res.once("close", () => { if (!src.destroyed) src.destroy(); });
  src.pipe(res);
}

function streamLocal(req, res, file, ext) {
  const stat = fs.statSync(file);
  const total = stat.size;
  const type = ext === ".flac" ? "audio/flac" : ext === ".mp3" ? "audio/mpeg" : ext === ".aac" || ext === ".m4a" ? "audio/mp4" : ext === ".ogg" ? "audio/ogg" : ext === ".wav" ? "audio/wav" : "application/octet-stream";
  const range = req.headers.range;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
    let start = m[1] ? parseInt(m[1], 10) : 0;
    let end = m[2] ? parseInt(m[2], 10) : total - 1;
    if (isNaN(start)) start = 0; if (isNaN(end) || end >= total) end = total - 1;
    res.writeHead(206, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Range": "bytes " + start + "-" + end + "/" + total, "Content-Length": end - start + 1, "Cache-Control": "no-store" });
    pipeSafely(fs.createReadStream(file, { start, end }), res);
  } else {
    res.writeHead(200, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": total, "Cache-Control": "no-store" });
    pipeSafely(fs.createReadStream(file), res);
  }
}

// iOS Safari отказывается играть application/octet-stream — маппим кодек в корректный audio/*.
function audioTypeForCodec(codec) {
  switch (String(codec || "").toLowerCase()) {
    case "flac": return "audio/flac";
    case "mp3": return "audio/mpeg";
    case "aac":
    case "he-aac": return "audio/aac";
    default: return null;
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchRemoteWithRetry(url, headers) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const upstream = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
      if (upstream.status < 500 || attempt === 2) return upstream;
      lastError = new Error("Audio CDN returned HTTP " + upstream.status);
      if (upstream.body) await upstream.body.cancel().catch(() => {});
    } catch (err) {
      lastError = err;
      if (attempt === 2) throw err;
    }
    await wait(180 * (attempt + 1));
  }
  throw lastError || new Error("Audio CDN request failed");
}

async function streamRemote(req, res, url, codec, options = {}) {
  const fwd = {}; if (req.headers.range) fwd["Range"] = req.headers.range;
  const up = await fetchRemoteWithRetry(url, fwd);
  if (options.fallbackOnError && !up.ok) {
    if (up.body) await up.body.cancel().catch(() => {});
    return false;
  }
  const byCodec = audioTypeForCodec(codec);
  const upType = up.headers.get("content-type");
  const type = byCodec || (upType && !/octet-stream/i.test(upType) ? upType : "audio/mpeg");
  const h = { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "no-store" };
  const cr = up.headers.get("content-range"); if (cr) h["Content-Range"] = cr;
  const cl = up.headers.get("content-length"); if (cl) h["Content-Length"] = cl;
  res.writeHead(up.status, h);
  if (up.body) pipeSafely(Readable.fromWeb(up.body), res); else res.end();
  return up.ok;
}

module.exports = { streamLocal, streamRemote };
