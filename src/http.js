"use strict";
// HTTP-хелперы: cookie/сессии, ответы, чтение тела, статика.
const fs = require("fs");
const path = require("path");
const cfg = require("./config");
const { log } = require("./log");
const { db } = require("./store");

function cookies(req) {
  const h = req.headers.cookie || ""; const o = Object.create(null);
  for (const part of h.split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    // Ignore one undecodable cookie without breaking unrelated sessions or static files.
    try { o[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
    catch (_) {}
  }
  return o;
}
function sessionOf(req) {
  const sid = cookies(req).ymm_sid;
  return sid && Object.hasOwn(db.sessions, sid) && db.sessions[sid]
    ? Object.assign({ sid }, db.sessions[sid]) : null;
}
function send(res, code, body, headers) {
  const h = Object.assign({ "Cache-Control": "no-store" }, headers || {});
  if (body !== null && typeof body === "object" && !Buffer.isBuffer(body)) { body = JSON.stringify(body); h["Content-Type"] = "application/json; charset=utf-8"; }
  res.writeHead(code, h); res.end(body);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const c = []; let n = 0, tooBig = false;
    req.on("data", d => {
      if (tooBig) return;
      n += d.length;
      if (n > (limit || 1e6)) {
        tooBig = true; c.length = 0;
        const error = new Error("Слишком большой запрос"); error.httpStatus = 413;
        reject(error);
      } else c.push(d);
    });
    req.on("end", () => { if (!tooBig) resolve(Buffer.concat(c)); });
    req.on("error", reject);
  });
}
async function readJsonObject(req, limit) {
  const raw = await readBody(req, limit);
  let value;
  try { value = JSON.parse(raw.toString("utf8") || "{}"); } catch (_) {}
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    const error = new Error("Нужен JSON-объект"); error.httpStatus = 400; throw error;
  }
  return value;
}
function imgType(ext) { return ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : ext === ".gif" ? "image/gif" : "image/jpeg"; }

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2" };
function serveStatic(res, rel) {
  const file = path.join(cfg.PUBLIC_DIR, rel.replace(/\.\./g, ""));
  fs.readFile(file, (e, buf) => { if (e) return send(res, 404, "Not found"); send(res, 200, buf, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" }); });
}
function err(res, e) {
  const up = e && e.status; const code = (e && [400, 413].includes(e.httpStatus)) ? e.httpStatus : (up ? (up === 401 ? 401 : 502) : 500);
  log("ERR", "code=" + code, "upstream=" + up, (e && e.message), "body=" + String((e && e.body) || "").slice(0, 400));
  send(res, code, { ok: false, error: (e && e.message) || "error", upstream: up || null }, code === 413 ? { Connection: "close" } : undefined);
}

module.exports = { cookies, sessionOf, send, readBody, readJsonObject, imgType, serveStatic, err, MIME };
