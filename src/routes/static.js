"use strict";
// Статика: главная (app/login в зависимости от сессии) и прочие файлы из public/.
const fs = require("fs");
const path = require("path");
const cfg = require("../config");
const { send, serveStatic } = require("../http");

let originalIconsScript = null;
let liquidGlassScript = null;

function iconBody(svg) {
  return String(svg || "")
    .replace(/^<svg[^>]*>/i, "")
    .replace(/<\/svg>\s*$/i, "")
    .replace(/<defs[\s\S]*?<\/defs>/gi, "")
    .replace(/\sclip-path="[^"]*"/gi, "")
    .replace(/\sxmlns="[^"]*"/gi, "")
    .trim();
}

function serveOriginalIcons(res) {
  if (originalIconsScript === null) {
    let icons = {};
    try {
      const source = JSON.parse(fs.readFileSync(path.join(cfg.ROOT, "icons.json"), "utf8"));
      for (const item of source) {
        if (!item || !item.id || !item.svg || /_clip\d|^[^_]+_[abc]$/.test(item.id)) continue;
        icons[item.id] = { v: item.viewBox || "0 0 24 24", p: iconBody(item.svg) };
      }
    } catch (_) {
      // The app keeps its built-in fallback icons if the optional source file is absent.
    }
    originalIconsScript = "window.YM_ORIGINAL_ICONS=" + JSON.stringify(icons) + ";";
  }
  return send(res, 200, originalIconsScript, { "Content-Type": "text/javascript; charset=utf-8" });
}

function serveLiquidGlass(res) {
  if (process.env.YMM_RUST_DESKTOP === "1") return send(res, 404, "Liquid Glass is disabled in Rust desktop", { "Content-Type": "text/plain; charset=utf-8" });
  if (liquidGlassScript === null) {
    liquidGlassScript = fs.readFileSync(
      path.join(cfg.ROOT, "node_modules", "@ybouane", "liquidglass", "dist", "index.js"),
      "utf8"
    );
  }
  return send(res, 200, liquidGlassScript, {
    "Content-Type": "text/javascript; charset=utf-8",
    "Cache-Control": "public, max-age=31536000, immutable"
  });
}

function handle(ctx) {
  const { res, p, s } = ctx;
  if (p === "/" || p === "/index.html") return serveStatic(res, s ? "app.html" : "login.html");
  if (p === "/login") return serveStatic(res, "login.html");
  if (p === "/js/original-icons.js") return serveOriginalIcons(res);
  if (p === "/js/vendor/liquidglass.js") return serveLiquidGlass(res);
  return serveStatic(res, p.slice(1));
}

module.exports = handle;
