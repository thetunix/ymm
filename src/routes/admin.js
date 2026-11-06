"use strict";
// Роуты модерации (только для администратора).
const { send } = require("../http");
const { isAdmin, listPending, approvePending, rejectPending } = require("../admin");

async function handle(ctx) {
  const { req, res, p, s } = ctx;
  if (!p.startsWith("/api/admin/")) return false;
  if (!isAdmin(s)) { send(res, 403, { ok: false, error: "Только для администратора" }); return true; }

  if (p === "/api/admin/pending" && req.method === "GET") {
    send(res, 200, { ok: true, items: listPending() });
    return true;
  }
  let m;
  if ((m = p.match(/^\/api\/admin\/pending\/(.+)\/approve$/)) && req.method === "POST") {
    const ok = approvePending(decodeURIComponent(m[1]));
    send(res, ok ? 200 : 404, { ok });
    return true;
  }
  if ((m = p.match(/^\/api\/admin\/pending\/(.+)\/reject$/)) && req.method === "POST") {
    const ok = rejectPending(decodeURIComponent(m[1]));
    send(res, ok ? 200 : 404, { ok });
    return true;
  }
  return false;
}

module.exports = handle;
