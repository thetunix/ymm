"use strict";

if (window.top === window && location.origin === 'http://127.0.0.1:18770') {
const invoke=(action,payload=null,updateProgress)=>window.__TAURI__.core.invoke('desktop',{action,payload,updateProgress});
const listeners=new Map();
let deepLinkChannel=null;
const emit=(event,payload)=>{for(const fn of listeners.get(event)||[])fn(null,payload);};
const ipcRenderer={
 invoke:(action,payload)=>invoke(action,payload),
 send:(action,payload)=>{invoke(action,payload).then(next=>{if(next&&next.zoomInfo)emit('ymm-window-state',next);}).catch(console.warn);},
 on:(event,fn)=>{if(!listeners.has(event))listeners.set(event,new Set());listeners.get(event).add(fn);},
 removeListener:(event,fn)=>listeners.get(event)?.delete(fn)
};
const contextBridge={exposeInMainWorld:(name,value)=>Object.defineProperty(window,name,{value,configurable:false,writable:false})};

let state = { maximized: false, fullscreen: false, zoom: 1, zoomInfo: null };

contextBridge.exposeInMainWorld("ymmDesktop", Object.freeze({
  isElectron: false,
  isTauri: true,
  copyShareLink: url => invoke('ymm-copy-share-link',url),
  beginExport:(kind,stem,ext)=>invoke('ymm-export-begin',{kind,stem,ext}),
  writeExport:(id,offset,chunk)=>window.__TAURI__.core.invoke('append_local_export',chunk,{headers:{'x-ymm-job':String(id),'x-ymm-offset':String(offset)}}),
  finishExport:(id,size)=>invoke('ymm-export-finish',{id,size}),
  cancelExport:id=>invoke('ymm-export-abort',{id}),
  revealExport:id=>invoke('ymm-export-reveal',{id}),
  stageUpdate(version,onProgress){
    const channel=new window.__TAURI__.core.Channel();
    if(typeof onProgress==='function')channel.onmessage=onProgress;
    return invoke("ymm-update-stage",version,channel);
  },
  installUpdate: version => invoke("ymm-update-install",version),
  setUiSleep: asleep => invoke('ymm-ui-sleep',Boolean(asleep)),
  getWindowMaterial: () => ipcRenderer.invoke("ymm-material-get"),
  setWindowMaterial: mode => ipcRenderer.invoke("ymm-material-set", mode),
  getZoomInfo: () => ipcRenderer.invoke("ymm-zoom-get"),
  setZoomPreference: (mode, zoom) => ipcRenderer.invoke("ymm-zoom-set", { mode, zoom }),
  getDataDirectory: () => ipcRenderer.invoke("ymm-data-get"),
  selectDataDirectory: () => ipcRenderer.invoke("ymm-data-select"),
  revealDataDirectory: () => ipcRenderer.invoke("ymm-data-reveal"),
  onZoomInfo: callback => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, next) => callback(next && next.zoomInfo ? next.zoomInfo : null);
    ipcRenderer.on("ymm-window-state", listener);
    return () => ipcRenderer.removeListener("ymm-window-state", listener);
  },
  onDeepLink: callback => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, payload) => callback(payload || null);
    ipcRenderer.on("ymm-deep-link", listener);
    if (!deepLinkChannel) {
      // Login has no consumer. The native side keeps the link until the
      // authenticated page attaches and confirms that it opened the track.
      deepLinkChannel=new window.__TAURI__.core.Channel();
      deepLinkChannel.onmessage=payload=>emit("ymm-deep-link", payload);
      window.__TAURI__.core.invoke("desktop", {action:"ymm-deep-link-listen", deepLinkChannel})
        .catch(error=>{deepLinkChannel=null;console.warn("YMM deep link",error);});
    }
    return () => ipcRenderer.removeListener("ymm-deep-link", listener);
  },
  deepLinkConsumed: trackId => ipcRenderer.send("ymm-deep-link-consumed", String(trackId || "")),
}));

function icon(name) {
  const icons = {
    minimize: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5h10"/></svg>',
    maximize: '<svg class="maximize-shape" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.25" y="3.25" width="9.5" height="9.5" rx="1.4"/></svg><svg class="restore-shape" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.2 5.1V3.7c0-.8.6-1.4 1.4-1.4h5.7c.8 0 1.4.6 1.4 1.4v5.7c0 .8-.6 1.4-1.4 1.4h-1.4M3.7 5.2h5.7c.8 0 1.4.6 1.4 1.4v5.7c0 .8-.6 1.4-1.4 1.4H3.7c-.8 0-1.4-.6-1.4-1.4V6.6c0-.8.6-1.4 1.4-1.4Z"/></svg>',
    close: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 3.5 9 9m0-9-9 9"/></svg>',
  };
  return icons[name];
}

function applyState(next) {
  state = Object.assign({}, state, next || {});
  const root = document.documentElement;
  root.style.setProperty("--ymm-titlebar-height", "32px");
  root.style.setProperty("--ymm-titlebar-button", "46px");
  root.style.setProperty("--ymm-titlebar-icon", "11px");
  const bar = document.getElementById("ymm-electron-titlebar");
  if (bar) {
    bar.classList.toggle("is-maximized", !!state.maximized);
    bar.querySelector('[data-window-action="maximize"]').setAttribute("aria-label", state.maximized ? "Восстановить" : "Развернуть");
  }
  root.classList.toggle("is-maximized", !!state.maximized);
}

function addDesktopChrome() {
  const root = document.documentElement;
  root.classList.add("ymm-electron");

  const style = document.createElement("style");
  style.id = "ymm-electron-style";
  style.textContent = `
    :root{--ymm-titlebar-height:32px;--ymm-titlebar-button:46px;--ymm-titlebar-icon:11px}
    html.ymm-electron,html.ymm-electron body{width:100%;height:100%;min-height:100%;overflow:hidden;margin:0!important;box-shadow:none!important}
    html.ymm-electron body{box-sizing:border-box;padding-top:32px!important;padding-left:8px!important;padding-right:8px!important;padding-bottom:8px!important}
    html.ymm-electron:not(.ymm-solid-mode),
    html.ymm-electron:not(.ymm-solid-mode) body{background:transparent!important}
    html.ymm-electron.ymm-solid-mode,
    html.ymm-electron.ymm-solid-mode body{background:#000!important}
    html.ymm-electron body>#app{height:100%!important;max-height:100%!important}
    html.ymm-electron #top{padding-right:calc(var(--ymm-titlebar-button)*3 + 16px)!important}
    html.ymm-electron #full{inset:0!important;border:0!important;border-radius:0!important;box-shadow:none!important}
    #ymm-electron-titlebar{position:fixed;z-index:10000;left:0;right:0;top:0;height:var(--ymm-titlebar-height);display:flex;align-items:stretch;overflow:hidden;box-sizing:border-box;box-shadow:none;user-select:none;-webkit-user-select:none;pointer-events:none}
    html.ymm-electron.ymm-solid-mode body:not(.full-open) #ymm-electron-titlebar{background:#000}
    .ymm-electron-drag{flex:1;height:100%;app-region:drag;pointer-events:auto}
    .ymm-electron-controls{display:flex;height:100%;align-self:stretch;app-region:no-drag;pointer-events:auto}
    .ymm-electron-control,
    .ymm-electron-control:focus,
    .ymm-electron-control:focus-visible{position:relative;display:flex;align-items:center;justify-content:center;width:var(--ymm-titlebar-button);height:100%;flex:0 0 var(--ymm-titlebar-button);margin:0;padding:0;border:0!important;border-radius:0!important;box-sizing:border-box;background:transparent;color:rgba(255,255,255,.7);outline:none!important;box-shadow:none!important;transition:background .12s ease,color .12s ease}
    .ymm-electron-control:focus-visible{outline:2px solid currentColor!important;outline-offset:-3px}
    .ymm-electron-control:hover{background:rgba(255,255,255,.1);color:#fff}
    .ymm-electron-control:active{background:rgba(255,255,255,.16)}
    .ymm-electron-control.close:hover{background:#e81123;color:#fff}
    .ymm-electron-control svg{position:absolute;width:var(--ymm-titlebar-icon);height:var(--ymm-titlebar-icon);fill:none;stroke:currentColor;stroke-width:1.2;stroke-linecap:round;stroke-linejoin:round}
    .ymm-electron-control .restore-shape{display:none}
    #ymm-electron-titlebar.is-maximized .ymm-electron-control .maximize-shape{display:none}
    #ymm-electron-titlebar.is-maximized .ymm-electron-control .restore-shape{display:block}
  `;
  document.head.appendChild(style);

  const bar = document.createElement("div");
  bar.id = "ymm-electron-titlebar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Управление окном");
  bar.innerHTML = `
    <div class="ymm-electron-drag"></div>
    <div class="ymm-electron-controls">
      <button type="button" class="ymm-electron-control minimize" data-window-action="minimize" aria-label="Свернуть">${icon("minimize")}</button>
      <button type="button" class="ymm-electron-control maximize" data-window-action="maximize" aria-label="Развернуть">${icon("maximize")}</button>
      <button type="button" class="ymm-electron-control close" data-window-action="close" aria-label="Закрыть">${icon("close")}</button>
    </div>`;
  document.body.prepend(bar);

  bar.querySelectorAll("[data-window-action]").forEach(button => {
    button.addEventListener("click", event => {
      if (!event.isTrusted) return;
      ipcRenderer.send("ymm-window-control", button.dataset.windowAction);
    });
  });
  // WebView2 handles the draggable region and double-click through Windows caption hit testing.
  applyState(state);
}

window.addEventListener("DOMContentLoaded", () => {
  try {
    document.documentElement.classList.add("ymm-electron");
    addDesktopChrome();
  } catch (error) {
    console.error("[ymm-preload] titlebar failed", error);
  }
}, { once: true });
ipcRenderer.on("ymm-window-state", (_event, next) => applyState(next));
let resizeTimer;
function syncWindow(){invoke("ymm-window-sync").then(next=>emit("ymm-window-state",next)).catch(console.warn);}
window.addEventListener("resize",()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(syncWindow,100);});
window.addEventListener("DOMContentLoaded",()=>{
  syncWindow();
  let attempts=0;
  function ready(){Promise.resolve().then(()=>invoke("ymm-ready")).catch(error=>{
    if(++attempts<20)setTimeout(ready,250);else console.error("YMM startup IPC",error);
  });}
  ready();
},{once:true});
window.addEventListener("focus",syncWindow);
}

