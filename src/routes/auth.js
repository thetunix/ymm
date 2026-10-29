"use strict";
// Авторизация: OAuth Device Flow Яндекс Музыки + вход по токену (fallback), текущий пользователь, выход.
const crypto = require("crypto");
const ya = require("../yandex");
const client = require("../yandex/client");
const cfg = require("../config");
const { send, readBody, cookies } = require("../http");
const { db, save } = require("../store");
const { log } = require("../log");
const { ensureOwner, isAdmin } = require("../admin");

const SESS_COOKIE = (sid) => "ymm_sid=" + sid + "; HttpOnly; Path=/; Max-Age=31536000; SameSite=Lax";
const DEVICE_COOKIE = (id, maxAge) => "ymm_dflow=" + id + "; HttpOnly; Path=/api/auth/yandex/device; Max-Age=" + maxAge + "; SameSite=Lax";
const CLEAR_DEVICE_COOKIE = "ymm_dflow=; HttpOnly; Path=/api/auth/yandex/device; Max-Age=0; SameSite=Lax";
const DEVICE_FLOWS = new Map();
const MAX_DEVICE_FLOWS = 128;

function familyNameFirst(value) {
  const parts = String(value || '').trim().split(/\s+/).filter(Boolean);
  return parts.length === 2 ? parts[1] + ' ' + parts[0] : String(value || '');
}

function pruneDeviceFlows() {
  const now = Date.now();
  for (const [id, flow] of DEVICE_FLOWS) {
    if (!flow || flow.expiresAt <= now) DEVICE_FLOWS.delete(id);
  }
}

function oauthMessage(json, fallback) {
  if (!json) return fallback;
  return json.error_description || json.message || json.error || fallback;
}

function musicDeviceId() {
  if (!db.meta.musicDeviceId) {
    db.meta.musicDeviceId = "ymm-" + crypto.randomBytes(10).toString("hex");
    save.meta();
  }
  return String(db.meta.musicDeviceId);
}

// Создать сессию по OAuth-токену: тянем аккаунт (Музыка) + аватарку (Паспорт).
async function createSession(token) {
  const acc = await ya.accountStatus(token);
  if (!acc || acc.uid === undefined || acc.uid === null || String(acc.uid) === "") {
    const e = new Error("Этот вход не дал доступ к Яндекс Музыке. Войди через кнопку Яндекс Музыки или используй музыкальный токен.");
    e.status = 401;
    throw e;
  }
  let profile = null;
  let avatar = "";
  try { profile = await ya.passportInfo(token); avatar = ya.avatarUrl(profile); } catch (_) {}
  const login = acc.login || (profile && profile.login) || "";
  const name = acc.name || (profile && (profile.display_name || profile.real_name)) || login || "Яндекс Музыка";
  const sid = crypto.randomBytes(24).toString("hex");
  db.sessions[sid] = { token, uid: acc.uid, login, name, plus: acc.plus, avatar, createdAt: Date.now() };
  save.sessions();
  return { sid, me: { login, name: familyNameFirst(name), plus: acc.plus, avatar } };
}

async function handle(ctx) {
  const { req, res, u, p, s } = ctx;

  // Device Flow не требует Callback URL и даёт музыкальный токен, в отличие от обычного Яндекс ID OAuth.
  if (p === "/api/auth/config") {
    send(res, 200, { ok: true, oauth: cfg.MUSIC_DEVICE_AUTH_ENABLED, oauthMode: "device" });
    return true;
  }

  // Шаг 1: получаем короткий код. device_code хранится только в памяти сервера и HttpOnly-cookie.
  if (p === "/api/auth/yandex/device/start" && req.method === "POST") {
    if (!cfg.MUSIC_DEVICE_AUTH_ENABLED) {
      send(res, 400, { ok: false, error: "Вход через Яндекс Музыку отключён" });
      return true;
    }
    pruneDeviceFlows();
    if (DEVICE_FLOWS.size >= MAX_DEVICE_FLOWS) {
      send(res, 429, { ok: false, error: "Слишком много незавершённых входов. Попробуй через минуту." });
      return true;
    }
    try {
      const { status, json } = await client.curlPost("https://oauth.yandex.ru/device/code", {
        client_id: cfg.MUSIC_OAUTH_CLIENT_ID,
        device_id: musicDeviceId(),
        device_name: "YMM Web",
      });
      if (status < 200 || status >= 300 || !json || !json.device_code || !json.user_code) {
        send(res, 502, { ok: false, error: oauthMessage(json, "Яндекс не выдал код входа") });
        return true;
      }
      const flowId = crypto.randomBytes(24).toString("hex");
      const expiresIn = Math.max(60, Math.min(900, Number(json.expires_in) || 600));
      const interval = Math.max(5, Math.min(30, Number(json.interval) || 5));
      DEVICE_FLOWS.set(flowId, {
        deviceCode: String(json.device_code),
        expiresAt: Date.now() + expiresIn * 1000,
        interval,
        nextPollAt: 0,
        polling: false,
      });
      send(res, 200, {
        ok: true,
        userCode: String(json.user_code),
        verificationUrl: String(json.verification_url || "https://oauth.yandex.ru/device"),
        expiresIn,
        interval,
      }, { "Set-Cookie": DEVICE_COOKIE(flowId, expiresIn) });
    } catch (e) {
      log("music oauth start fail", e.message);
      send(res, 502, { ok: false, error: "Не удалось связаться с Яндекс OAuth" });
    }
    return true;
  }

  // Шаг 2: браузер опрашивает наш сервер, а сервер — Яндекс. access_token в браузер не попадает.
  if (p === "/api/auth/yandex/device/poll" && req.method === "POST") {
    pruneDeviceFlows();
    const flowId = cookies(req).ymm_dflow;
    const flow = flowId && DEVICE_FLOWS.get(flowId);
    if (!flow) {
      send(res, 410, { ok: false, error: "Код входа истёк. Начни вход заново." }, { "Set-Cookie": CLEAR_DEVICE_COOKIE });
      return true;
    }
    const now = Date.now();
    if (flow.polling || now < flow.nextPollAt) {
      const retryAfter = Math.max(1, Math.ceil((flow.nextPollAt - now) / 1000));
      send(res, 202, { ok: false, pending: true, retryAfter });
      return true;
    }
    flow.polling = true;
    flow.nextPollAt = now + flow.interval * 1000;
    try {
      const { status, json } = await client.curlPost("https://oauth.yandex.ru/token", {
        grant_type: "device_code",
        code: flow.deviceCode,
        client_id: cfg.MUSIC_OAUTH_CLIENT_ID,
        client_secret: cfg.MUSIC_OAUTH_CLIENT_SECRET,
      });
      if (status >= 200 && status < 300 && json && json.access_token) {
        const r = await createSession(String(json.access_token));
        DEVICE_FLOWS.delete(flowId);
        log("music oauth login", r.me.login, "plus=" + r.me.plus);
        send(res, 200, { ok: true, me: r.me }, { "Set-Cookie": [SESS_COOKIE(r.sid), CLEAR_DEVICE_COOKIE] });
        return true;
      }
      const code = json && json.error;
      if (code === "authorization_pending" || code === "slow_down") {
        if (code === "slow_down") flow.interval = Math.min(30, flow.interval + 5);
        send(res, 202, { ok: false, pending: true, retryAfter: flow.interval });
        return true;
      }
      DEVICE_FLOWS.delete(flowId);
      send(res, 400, { ok: false, error: oauthMessage(json, "Яндекс отклонил вход") }, { "Set-Cookie": CLEAR_DEVICE_COOKIE });
    } catch (e) {
      log("music oauth poll fail", e.message);
      send(res, 502, { ok: false, error: e.message || "Ошибка входа через Яндекс" });
    } finally {
      flow.polling = false;
    }
    return true;
  }

  // Старые ссылки на Authorization Code переводим на новый музыкальный Device Flow.
  if (p === "/api/auth/yandex/start") {
    send(res, 302, "", { "Location": "/login?device=1" });
    return true;
  }

  // Callback старого Яндекс ID OAuth больше не создаёт неполную музыкальную сессию.
  if (p === "/api/auth/yandex/callback") {
    send(res, 302, "", { "Location": "/login?device=1", "Set-Cookie": "ymm_ostate=; Path=/; Max-Age=0" });
    return true;
  }

  // вход по токену (fallback)
  if (p === "/api/login" && req.method === "POST") {
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    const token = (body.token || "").trim();
    if (!token) { send(res, 400, { ok: false, error: "Нужен токен" }); return true; }
    try {
      const r = await createSession(token);
      log("login", r.me.login, "plus=" + r.me.plus);
      send(res, 200, { ok: true, me: r.me }, { "Set-Cookie": SESS_COOKIE(r.sid) });
    } catch (e) {
      send(res, 401, { ok: false, error: e.message || "Не удалось войти" });
    }
    return true;
  }

  if (p === "/api/me") {
    if (!s) { send(res, 401, { ok: false }); return true; }
    if (s.uid === undefined || s.uid === null || String(s.uid) === "") {
      delete db.sessions[s.sid];
      save.sessions();
      send(res, 401, { ok: false, error: "Нужно заново войти через Яндекс Музыку" }, { "Set-Cookie": "ymm_sid=; Path=/; Max-Age=0" });
      return true;
    }
    ensureOwner(s);
    const admin = isAdmin(s);
    send(res, 200, { ok: true, me: { uid: String(s.uid), login: s.login, name: familyNameFirst(s.name), plus: s.plus, avatar: s.avatar || "", admin }, stats: { replacements: Object.keys(db.replacements).length, renames: Object.keys(db.renames).length, covers: Object.keys(db.covers).length, uploads: Object.keys(db.uploads).length }, pending: admin ? Object.keys(db.pending).length : 0 });
    return true;
  }

  if (p === "/api/logout" && req.method === "POST") {
    if (s) { delete db.sessions[s.sid]; save.sessions(); }
    send(res, 200, { ok: true }, { "Set-Cookie": "ymm_sid=; Path=/; Max-Age=0" });
    return true;
  }

  return false;
}

module.exports = handle;
