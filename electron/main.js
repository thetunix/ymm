"use strict";

const path = require("path");
const fs = require("fs");
const { app, BrowserWindow, Menu, ipcMain, shell, dialog, session, clipboard } = require("electron");

// 1280 px / 1.1 ≈ 1164: the default window starts at 110%,
// while a 2K-wide window reaches the 175% cap.
const LAYOUT_WIDTH = 1164;
const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 800;
const MIN_WIDTH = 900;
const MIN_HEIGHT = 560;
const MAX_ZOOM = 1.75;
const MIN_FIXED_ZOOM = 0.5;
const MAX_FIXED_ZOOM = 3;
const DEEP_LINK_PROTOCOL = "ymm";

let mainWindow = null;
let ownedServer = null;
let appUrl = "";
let activeDataDir = "";
let pendingDeepLink = null;
let zoomTimer = null;
let forceZoomSync = false;
let zoomPreferences = {};
let desktopPreferences = {};

function zoomPreferencesPath() {
  return path.join(app.getPath("userData"), "zoom-preferences.json");
}

function loadZoomPreferences() {
  try {
    const parsed = JSON.parse(fs.readFileSync(zoomPreferencesPath(), "utf8"));
    zoomPreferences = parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    zoomPreferences = {};
  }
}

function saveZoomPreferences() {
  try {
    fs.mkdirSync(path.dirname(zoomPreferencesPath()), { recursive: true });
    fs.writeFileSync(zoomPreferencesPath(), JSON.stringify(zoomPreferences, null, 2), "utf8");
  } catch (error) {
    console.error("[electron-zoom] unable to save preferences", error);
  }
}

function desktopPreferencesPath() {
  return path.join(app.getPath("userData"), "desktop-preferences.json");
}

function loadDesktopPreferences() {
  try {
    const parsed = JSON.parse(fs.readFileSync(desktopPreferencesPath(), "utf8"));
    desktopPreferences = parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    desktopPreferences = {};
  }
}

function saveDesktopPreferences() {
  try {
    fs.mkdirSync(path.dirname(desktopPreferencesPath()), { recursive: true });
    fs.writeFileSync(desktopPreferencesPath(), JSON.stringify(desktopPreferences, null, 2), "utf8");
  } catch (error) {
    console.error("[electron-data] unable to save preferences", error);
  }
}

function readJsonObject(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function dataDirectoryScore(dir) {
  const files = ["sessions.json", "replacements.json", "renames.json", "covers.json", "uploads.json"];
  return files.reduce((sum, file) => sum + (fs.existsSync(path.join(dir, file)) ? 1 : 0), 0);
}

function normalizeDataDirectory(value) {
  let selected = path.resolve(String(value || ""));
  const nested = path.join(selected, "data");
  // It is convenient to select either the data directory itself or its parent.
  if (path.basename(selected).toLowerCase() !== "data" && dataDirectoryScore(selected) === 0 && dataDirectoryScore(nested) > 0) {
    selected = nested;
  }
  return selected;
}

function ensureDataDirectory(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(dir, "audio"), { recursive: true });
  fs.mkdirSync(path.join(dir, "covers"), { recursive: true });
  fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
  return dir;
}

function defaultDataDirectory() {
  if (!app.isPackaged) return path.resolve(__dirname, "..", "data");
  return path.join(app.getPath("userData"), "data");
}

function discoveredDataDirectories() {
  const candidates = [
    path.resolve(process.cwd(), "data"),
    path.resolve(process.cwd(), "ymmodsite", "data"),
    path.join(app.getPath("home"), "ymmodsite", "data"),
    path.join(app.getPath("documents"), "ymmodsite", "data"),
  ];
  if (process.platform === "win32") {
    // Legacy desktop builds were commonly started from <drive>:\ymmodsite.
    // Probe only this exact, bounded path; never crawl users' disks.
    for (let code = 67; code <= 90; code += 1) candidates.push(`${String.fromCharCode(code)}:\\ymmodsite\\data`);
  }
  const unique = new Set();
  return candidates.map(value => normalizeDataDirectory(value)).filter(value => {
    const key = process.platform === "win32" ? value.toLowerCase() : value;
    if (unique.has(key)) return false;
    unique.add(key);
    return fs.existsSync(value) && dataDirectoryScore(value) > 0;
  });
}

function configuredDataDirectory() {
  const fromEnvironment = String(process.env.YMM_DATA_DIR || "").trim();
  if (fromEnvironment) return normalizeDataDirectory(fromEnvironment);
  const saved = String(desktopPreferences.dataDir || "").trim();
  if (saved && desktopPreferences.dataDirExplicit === true) return normalizeDataDirectory(saved);
  const savedDir = saved ? normalizeDataDirectory(saved) : defaultDataDirectory();
  const savedScore = dataDirectoryScore(savedDir);
  const discovered = discoveredDataDirectories().sort((a, b) => dataDirectoryScore(b) - dataDirectoryScore(a))[0];
  if (discovered && dataDirectoryScore(discovered) > savedScore) return discovered;
  if (saved) return savedDir;
  return defaultDataDirectory();
}

function dataDirectoryInfo(dir) {
  const target = normalizeDataDirectory(dir || activeDataDir || configuredDataDirectory());
  const count = file => Object.keys(readJsonObject(path.join(target, file))).length;
  return {
    path: target,
    exists: fs.existsSync(target),
    sessions: count("sessions.json"),
    replacements: count("replacements.json"),
    renames: count("renames.json"),
    covers: count("covers.json"),
    uploads: count("uploads.json"),
  };
}

function mergeSessions(fromDir, toDir) {
  if (!fromDir || path.resolve(fromDir) === path.resolve(toDir)) return;
  const source = readJsonObject(path.join(fromDir, "sessions.json"));
  if (!Object.keys(source).length) return;
  const targetFile = path.join(toDir, "sessions.json");
  const target = readJsonObject(targetFile);
  fs.writeFileSync(targetFile, JSON.stringify({ ...target, ...source }, null, 2), "utf8");
}

function populateEmptyDataDirectory(fromDir, toDir) {
  if (!fromDir || !fs.existsSync(fromDir) || path.resolve(fromDir) === path.resolve(toDir) || dataDirectoryScore(toDir) > 0) return;
  for (const entry of fs.readdirSync(fromDir, { withFileTypes: true })) {
    const source = path.join(fromDir, entry.name);
    const target = path.join(toDir, entry.name);
    if (fs.existsSync(target) && entry.isDirectory()) {
      for (const nested of fs.readdirSync(source, { withFileTypes: true })) {
        fs.cpSync(path.join(source, nested.name), path.join(target, nested.name), { recursive: true, force: false, errorOnExist: false });
      }
    } else if (!fs.existsSync(target)) {
      fs.cpSync(source, target, { recursive: true, force: false, errorOnExist: false });
    }
  }
}

async function rememberCurrentSessionId() {
  if (!mainWindow || mainWindow.isDestroyed() || !appUrl) return;
  try {
    const found = await mainWindow.webContents.session.cookies.get({ url: appUrl, name: "ymm_sid" });
    if (found[0] && found[0].value) {
      desktopPreferences.activeSessionId = found[0].value;
      saveDesktopPreferences();
    }
  } catch (_) {}
}

async function restoreLocalAccount(dataDir) {
  const storedSessions = readJsonObject(path.join(dataDir, "sessions.json"));
  const ids = Object.keys(storedSessions);
  if (!ids.length) return;
  try {
    const cookies = await session.defaultSession.cookies.get({ name: "ymm_sid" });
    const savedId = String(desktopPreferences.activeSessionId || "");
    const matchingCookie = cookies.find(cookie => cookie.value === savedId && storedSessions[cookie.value])
      || cookies.find(cookie => storedSessions[cookie.value]);
    const sid = matchingCookie && matchingCookie.value
      || (storedSessions[savedId] ? savedId : "")
      || ids.sort((a, b) => Number(storedSessions[b].createdAt || 0) - Number(storedSessions[a].createdAt || 0))[0];
    if (!sid) return;
    await session.defaultSession.cookies.set({
      url: "http://127.0.0.1/",
      name: "ymm_sid",
      value: sid,
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      expirationDate: Math.floor(Date.now() / 1000) + 31536000,
    });
    desktopPreferences.activeSessionId = sid;
    saveDesktopPreferences();
  } catch (error) {
    console.error("[electron-data] unable to restore local account", error);
  }
}

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();

function registerDeepLinkProtocol() {
  try {
    if (process.defaultApp && process.argv[1]) {
      app.setAsDefaultProtocolClient(DEEP_LINK_PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
    } else {
      app.setAsDefaultProtocolClient(DEEP_LINK_PROTOCOL);
    }
  } catch (error) {
    console.error("[deep-link] protocol registration failed", error);
  }
}

function parseMusicDeepLink(value, nestedAllowed = true) {
  if (!value) return null;
  let url;
  try { url = new URL(String(value).trim()); } catch (_) { return null; }

  if (url.username || url.password || url.port) return null;
  if (url.protocol === DEEP_LINK_PROTOCOL + ":") {
    if (url.hash) return null;
    if (url.hostname === "open" && nestedAllowed) {
      const nested = url.searchParams.get("url");
      return nested ? parseMusicDeepLink(nested, false) : null;
    }
    if (url.hostname === "track") {
      const match = url.pathname.match(/^\/(u?[1-9][0-9]{0,19})\/?$/);
      const album = url.search.match(/^\?album=([1-9][0-9]{0,19})$/);
      if (match && (!url.search || album)) return { trackId: match[1], albumId: album ? album[1] : "" };
    }
    return null;
  }

  if (!/^https?:$/.test(url.protocol) || !/(^|\.)music\.yandex\.(ru|com)$/i.test(url.hostname)) return null;
  let match = url.pathname.match(/^\/album\/(\d+)\/track\/(\d+)(?:\/|$)/i);
  if (match) return { albumId: match[1], trackId: match[2], sourceUrl: url.href };
  match = url.pathname.match(/^\/album\/(\d+)\/?$/i);
  if (match) return { albumId: match[1], trackId: "", sourceUrl: url.href };
  match = url.pathname.match(/^\/track\/(\d+)(?:\/|$)/i);
  if (match) return { albumId: "", trackId: match[1], sourceUrl: url.href };
  return null;
}

function deepLinkFromArgs(args) {
  for (const arg of args || []) {
    const parsed = parseMusicDeepLink(arg);
    if (parsed) return parsed;
  }
  return null;
}

function deliverDeepLink(payload) {
  if (!payload) return;
  pendingDeepLink = payload;
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoadingMainFrame()) return;
  mainWindow.webContents.send("ymm-deep-link", payload);
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

registerDeepLinkProtocol();
pendingDeepLink = deepLinkFromArgs(process.argv);
app.on("open-url", (event, url) => {
  event.preventDefault();
  deliverDeepLink(parseMusicDeepLink(url));
});

function normalizeUrl(value) {
  const url = new URL(String(value));
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url.href;
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = error => { server.off("listening", onListening); reject(error); };
    const onListening = () => { server.off("error", onError); resolve(); };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

async function resolveAppUrl() {
  require("../src/load-env")();

  if (process.env.YMM_ELECTRON_URL) return normalizeUrl(process.env.YMM_ELECTRON_URL);

  const previousDataDir = String(desktopPreferences.dataDir || "").trim();
  activeDataDir = ensureDataDirectory(configuredDataDirectory());
  if (previousDataDir) {
    const sourceDir = normalizeDataDirectory(previousDataDir);
    if (fs.existsSync(sourceDir) && path.resolve(sourceDir) !== path.resolve(activeDataDir)) {
      populateEmptyDataDirectory(sourceDir, activeDataDir);
      mergeSessions(sourceDir, activeDataDir);
    }
  }
  const migrationSource = String(desktopPreferences.dataDirMigrationSource || "").trim();
  if (migrationSource) {
    const sourceDir = normalizeDataDirectory(migrationSource);
    if (fs.existsSync(sourceDir) && path.resolve(sourceDir) !== path.resolve(activeDataDir)) {
      populateEmptyDataDirectory(sourceDir, activeDataDir);
      mergeSessions(sourceDir, activeDataDir);
    }
    delete desktopPreferences.dataDirMigrationSource;
  }
  // Remember the automatic default without presenting it as a manual choice.
  // A path selected in Settings is marked explicit and survives every update.
  desktopPreferences.dataDir = activeDataDir;
  if (desktopPreferences.dataDirExplicit !== true) desktopPreferences.dataDirExplicit = false;
  saveDesktopPreferences();
  process.env.YMM_DATA_DIR = activeDataDir;
  if (process.env.YMM_ELECTRON_EXPOSE_SERVER !== "1") process.env.YMM_HOST = "127.0.0.1";

  const { server } = require("../src/router");
  const { runSeedIfNeeded } = require("../src/seed");
  const cfg = require("../src/config");
  runSeedIfNeeded();
  let port = cfg.PORT;
  try {
    await listen(server, port, cfg.HOST);
  } catch (error) {
    if (!error || error.code !== "EADDRINUSE" || process.env.YMM_ELECTRON_EXPOSE_SERVER === "1") throw error;
    // Never attach the desktop client to a random server with another data folder.
    // A free loopback port keeps the selected database and its sessions deterministic.
    await listen(server, 0, cfg.HOST);
    port = server.address().port;
  }
  ownedServer = server;
  const localUrl = `http://127.0.0.1:${port}/`;
  console.log(`[electron-server] embedded ${localUrl} data=${cfg.DATA_DIR}`);
  return localUrl;
}

function restartDesktopApp() {
  setTimeout(() => {
    if (ownedServer) {
      try { ownedServer.close(); } catch (_) {}
      ownedServer = null;
    }
    app.relaunch();
    app.exit(0);
  }, 550);
}

function automaticZoom(win) {
  if (!win || win.isDestroyed()) return 1;
  const [width] = win.getContentSize();
  const raw = Math.min(MAX_ZOOM, Math.max(1, width / LAYOUT_WIDTH));
  return Math.round(raw * 100) / 100;
}

function displayInfo(win) {
  const { screen } = require("electron");
  const display = screen.getDisplayMatching(win.getBounds());
  const scale = Number(display.scaleFactor) || 1;
  const width = Math.round(display.size.width * scale);
  const height = Math.round(display.size.height * scale);
  return {
    key: `${width}x${height}@${scale}`,
    label: `${width} × ${height}`,
    width,
    height,
    scaleFactor: scale,
  };
}

function zoomInfo(win) {
  const display = displayInfo(win);
  const automatic = automaticZoom(win);
  const saved = zoomPreferences[display.key] || {};
  const fixed = Math.min(MAX_FIXED_ZOOM, Math.max(MIN_FIXED_ZOOM, Number(saved.zoom) || automatic));
  const mode = saved.mode === "fixed" ? "fixed" : "auto";
  return { ...display, mode, fixed, automatic, applied: mode === "fixed" ? fixed : automatic };
}

function sendWindowState(win, info) {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  const current = info || zoomInfo(win);
  win.webContents.send("ymm-window-state", {
    maximized: win.isMaximized(),
    fullscreen: win.isFullScreen(),
    zoom: current.applied || win.webContents.getZoomFactor() || 1,
    zoomInfo: current,
  });
}

function applyAdaptiveZoom(win, force) {
  if (!win || win.isDestroyed()) return;
  const info = zoomInfo(win);
  const target = info.applied;
  const current = win.webContents.getZoomFactor();
  if (force && Math.abs(current - target) <= 0.001) {
    // Chromium can retain the old renderer scale after a native maximize even
    // though getZoomFactor() already reports the new value. A one-percent
    // nudge makes the viewport and the reported value converge without reload.
    const nudge = target >= MAX_FIXED_ZOOM ? target - 0.01 : target + 0.01;
    win.webContents.setZoomFactor(nudge);
    setTimeout(() => {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.setZoomFactor(target);
        sendWindowState(win, zoomInfo(win));
      }
    }, 24);
    return;
  }
  if (Math.abs(current - target) > 0.001) win.webContents.setZoomFactor(target);
  sendWindowState(win, info);
}

function scheduleAdaptiveZoom(win, force) {
  forceZoomSync = forceZoomSync || !!force;
  clearTimeout(zoomTimer);
  zoomTimer = setTimeout(() => {
    const shouldForce = forceZoomSync;
    forceZoomSync = false;
    applyAdaptiveZoom(win, shouldForce);
  }, 70);
}

function createWindow(url) {
  const { screen } = require("electron");
  const work = screen.getPrimaryDisplay().workArea;
  const width = Math.max(MIN_WIDTH, Math.min(DEFAULT_WIDTH, Math.floor(work.width * 0.9)));
  const height = Math.max(MIN_HEIGHT, Math.min(DEFAULT_HEIGHT, Math.floor(work.height * 0.88)));

  const materialPref = desktopPreferences.windowMaterial !== undefined ? Number(desktopPreferences.windowMaterial) : 1;
  const isTransparent = materialPref !== 0;
  const materialName = materialPref === 2 ? "mica" : "acrylic";

  const win = new BrowserWindow({
    width,
    height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    useContentSize: true,
    show: false,
    frame: false,
    thickFrame: true,
    roundedCorners: true,
    resizable: true,
    maximizable: true,
    fullscreenable: true,
    autoHideMenuBar: true,
    backgroundColor: isTransparent ? "#00000000" : "#090b10",
    ...(process.platform === "win32" && isTransparent ? { backgroundMaterial: materialName } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
      autoplayPolicy: "no-user-gesture-required",
      devTools: true,
    },
  });

  mainWindow = win;
  win.center();
  Menu.setApplicationMenu(null);
  applyWindowMaterial(win);

  win.webContents.on("preload-error", (_event, preloadPath, error) => {
    console.error(`[electron-preload] ${preloadPath}`, error);
  });

  // Frameless windows have no application menu, so Electron's standard
  // accelerators must be handled explicitly.
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.isAutoRepeat) return;
    const key = String(input.key || "").toLowerCase();
    const code = String(input.code || "");
    const command = process.platform === "darwin" ? input.meta : input.control;
    if (command && !input.alt && input.shift && (key === "i" || code === "KeyI")) {
      event.preventDefault();
      win.webContents.toggleDevTools();
      return;
    }
    if (command && !input.alt && (key === "r" || code === "KeyR")) {
      event.preventDefault();
      if (input.shift) win.webContents.reloadIgnoringCache();
      else win.webContents.reload();
    }
  });

  win.webContents.setWindowOpenHandler(({ url: target }) => {
    try {
      const deepLink = parseMusicDeepLink(target);
      if (deepLink) {
        deliverDeepLink(deepLink);
        return { action: "deny" };
      }
      if (new URL(target).origin === new URL(url).origin) win.loadURL(target);
      else shell.openExternal(target);
    } catch (_) {}
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, target) => {
    try {
      const deepLink = parseMusicDeepLink(target);
      if (deepLink) {
        event.preventDefault();
        deliverDeepLink(deepLink);
        return;
      }
      if (new URL(target).origin !== new URL(url).origin) {
        event.preventDefault();
        shell.openExternal(target);
      }
    } catch (_) {}
  });

  win.webContents.on("did-finish-load", () => {
    applyAdaptiveZoom(win);
    applyWindowMaterial(win);
    if (pendingDeepLink) win.webContents.send("ymm-deep-link", pendingDeepLink);
  });
  win.once("ready-to-show", () => {
    applyAdaptiveZoom(win);
    applyWindowMaterial(win);
    win.show();
  });
  win.on("resize", () => scheduleAdaptiveZoom(win));
  win.on("move", () => scheduleAdaptiveZoom(win));
  win.on("maximize", () => {
    scheduleAdaptiveZoom(win, true);
    applyWindowMaterial(win);
  });
  win.on("unmaximize", () => {
    scheduleAdaptiveZoom(win, true);
    applyWindowMaterial(win);
  });
  win.on("restore", () => {
    scheduleAdaptiveZoom(win, true);
    applyWindowMaterial(win);
  });
  win.on("enter-full-screen", () => scheduleAdaptiveZoom(win, true));
  win.on("leave-full-screen", () => scheduleAdaptiveZoom(win, true));
  win.on("closed", () => { if (mainWindow === win) mainWindow = null; });

  win.loadURL(url);
  return win;
}

function applyWindowMaterial(win) {
  if (!win || win.isDestroyed()) return;
  const curPref = desktopPreferences.windowMaterial !== undefined ? Number(desktopPreferences.windowMaterial) : 1;
  const isTransparent = curPref !== 0;
  const materialName = curPref === 2 ? "mica" : curPref === 1 ? "acrylic" : "none";
  try {
    if (typeof win.setBackgroundColor === "function") {
      win.setBackgroundColor(isTransparent ? "#00000000" : "#090b10");
    }
    if (process.platform === "win32" && typeof win.setBackgroundMaterial === "function") {
      win.setBackgroundMaterial(materialName);
    }
  } catch (err) {
    console.error("[electron-material] unable to apply window material", err);
  }
}

ipcMain.on("ymm-window-control", (event, action) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win !== mainWindow) return;
  if (action === "minimize") win.minimize();
  else if (action === "maximize") win.isMaximized() ? win.unmaximize() : win.maximize();
  else if (action === "close") win.close();
});

ipcMain.handle("ymm-copy-share-link", (event, text) => {
  const frame = event.senderFrame;
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents ||
      frame !== mainWindow.webContents.mainFrame || !appUrl) throw Error("Untrusted clipboard sender");
  const source = new URL(frame.url), own = new URL(appUrl);
  if (source.origin !== own.origin || source.protocol !== "http:" || source.hostname !== "127.0.0.1")
    throw Error("Untrusted clipboard origin");
  const allowed = /^https:\/\/(?:ymm-share\.vercel\.app\/t\/u?[1-9][0-9]{0,19}(?:\/[A-Za-z0-9_-]{12})?|thetunix\.github\.io\/ymm\/t\/(?:u?[1-9][0-9]{0,19}\/|\?id=u?[1-9][0-9]{0,19})|music\.yandex\.ru\/(?:album\/[1-9][0-9]{0,19}\/)?track\/[1-9][0-9]{0,19})$/;
  if (typeof text !== "string" || text.length > 256 || !/^[\x21-\x7e]+$/.test(text) || !allowed.test(text))
    throw Error("Invalid share URL");
  clipboard.writeText(text);
  return {ok:true};
});

ipcMain.handle("ymm-material-get", () => {
  const mode = desktopPreferences.windowMaterial !== undefined ? Number(desktopPreferences.windowMaterial) : 1;
  return { material: mode };
});

ipcMain.handle("ymm-material-set", (event, mode) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win !== mainWindow) throw new Error("window unavailable");
  const numMode = Math.max(0, Math.min(2, Number(mode) || 0));
  desktopPreferences.windowMaterial = numMode;
  saveDesktopPreferences();
  applyWindowMaterial(win);
  return { material: numMode };
});

ipcMain.handle("ymm-zoom-get", event => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win !== mainWindow) throw new Error("window unavailable");
  return zoomInfo(win);
});

ipcMain.handle("ymm-zoom-set", (event, preference) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win !== mainWindow) throw new Error("window unavailable");
  const display = displayInfo(win);
  const mode = preference && preference.mode === "fixed" ? "fixed" : "auto";
  const zoom = Math.round(Math.min(MAX_FIXED_ZOOM, Math.max(MIN_FIXED_ZOOM, Number(preference && preference.zoom) || automaticZoom(win))) * 100) / 100;
  zoomPreferences[display.key] = { mode, zoom };
  saveZoomPreferences();
  applyAdaptiveZoom(win, true);
  return zoomInfo(win);
});

ipcMain.handle("ymm-data-get", event => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win !== mainWindow) throw new Error("window unavailable");
  return dataDirectoryInfo();
});

ipcMain.handle("ymm-data-select", async event => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win !== mainWindow) throw new Error("window unavailable");
  const result = await dialog.showOpenDialog(win, {
    title: "Выберите папку data YMM Music",
    defaultPath: activeDataDir || configuredDataDirectory(),
    buttonLabel: "Использовать эту папку",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true, ...dataDirectoryInfo() };

  const nextDir = ensureDataDirectory(normalizeDataDirectory(result.filePaths[0]));
  await rememberCurrentSessionId();
  populateEmptyDataDirectory(activeDataDir, nextDir);
  mergeSessions(activeDataDir, nextDir);
  desktopPreferences.dataDir = nextDir;
  desktopPreferences.dataDirExplicit = true;
  delete desktopPreferences.dataDirMigrationSource;
  saveDesktopPreferences();
  const info = dataDirectoryInfo(nextDir);
  if (path.resolve(nextDir) !== path.resolve(activeDataDir)) {
    restartDesktopApp();
    return { canceled: false, restarting: true, ...info };
  }
  return { canceled: false, restarting: false, ...info };
});

ipcMain.handle("ymm-data-reveal", async event => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win !== mainWindow) throw new Error("window unavailable");
  const target = ensureDataDirectory(activeDataDir || configuredDataDirectory());
  const error = await shell.openPath(target);
  if (error) throw new Error(error);
  return dataDirectoryInfo(target);
});

ipcMain.on("ymm-deep-link-consumed", (_event, key) => {
  const pendingKey = pendingDeepLink && (pendingDeepLink.trackId || "album:" + pendingDeepLink.albumId);
  if (pendingKey === String(key || "")) pendingDeepLink = null;
});

app.on("second-instance", (_event, commandLine) => {
  const deepLink = deepLinkFromArgs(commandLine);
  if (deepLink) deliverDeepLink(deepLink);
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

app.whenReady().then(async () => {
  app.setAppUserModelId("ru.ymm.music.desktop");
  loadZoomPreferences();
  loadDesktopPreferences();
  appUrl = await resolveAppUrl();
  await restoreLocalAccount(activeDataDir);
  session.defaultSession.cookies.on("changed", (_event, cookie, cause, removed) => {
    if (!cookie || cookie.name !== "ymm_sid") return;
    if (removed || cause === "expired" || cause === "evicted") {
      if (desktopPreferences.activeSessionId === cookie.value) {
        delete desktopPreferences.activeSessionId;
        saveDesktopPreferences();
      }
      return;
    }
    desktopPreferences.activeSessionId = cookie.value;
    saveDesktopPreferences();
  });
  createWindow(appUrl);

  const { screen } = require("electron");
  screen.on("display-metrics-changed", () => { if (mainWindow) scheduleAdaptiveZoom(mainWindow); });
  screen.on("display-added", () => { if (mainWindow) scheduleAdaptiveZoom(mainWindow); });
  screen.on("display-removed", () => { if (mainWindow) scheduleAdaptiveZoom(mainWindow); });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(appUrl);
  });
}).catch(error => {
  console.error(error);
  app.quit();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  rememberCurrentSessionId();
  if (ownedServer) {
    try { ownedServer.close(); } catch (_) {}
    ownedServer = null;
  }
});
