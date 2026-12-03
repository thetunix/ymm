"use strict";
// Главный диспетчер: собирает контекст запроса и передаёт его группам роутов по порядку.
const http = require("http");
const { log } = require("./log");
const { sessionOf, send, err } = require("./http");

const publicRoutes = require("./routes/public");
const nowplaying = require("./routes/nowplaying");
const auth = require("./routes/auth");
const stream = require("./routes/stream");
const download = require("./routes/download");
const catalog = require("./routes/catalog");
const library = require("./routes/library");
const backup = require("./routes/backup");
const admin = require("./routes/admin");
const staticRoute = require("./routes/static");

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const requestUrl = req.url || "/";
  res.once("finish", () => {
    if (requestUrl.startsWith("/api/") && Date.now() - started >= 400) {
      log("HTTP API", req.method, requestUrl.split("?")[0], "status=" + res.statusCode, (Date.now() - started) + "ms");
    }
  });
  try {
    const u = new URL(req.url, "http://x");
    const p = u.pathname;
    const s = sessionOf(req);
    const ctx = { req, res, u, p, s };

    // публичное (без авторизации)
    if (await nowplaying(ctx)) return;    // мост для обоев: /api/np
    if (await publicRoutes(ctx)) return;   // health, обложка GET, прокси картинок
    if (await auth(ctx)) return;           // login / me / logout
    if (await stream(ctx)) return;         // /api/stream/*

    // остальные API — только с авторизацией
    if (p.startsWith("/api/")) {
      if (!s) return send(res, 401, { ok: false, error: "auth" });
      if (await download(ctx)) return;
      if (await admin(ctx)) return;
      if (await catalog(ctx)) return;
      if (await library(ctx)) return;
      if (await backup(ctx)) return;
      return send(res, 404, { ok: false, error: "unknown api" });
    }

    // статика
    return staticRoute(ctx);
  } catch (e) { err(res, e); }
});

module.exports = { server };
