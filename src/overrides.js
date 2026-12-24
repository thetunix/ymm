"use strict";
// Наложение общих переименований/обложек/меток замены на треки Яндекса
// + подмешивание заменённых треков в Мою волну (как в оригинальном моде).
const ya = require("./yandex");
const { db } = require("./store");
const { log } = require("./log");

function applyOverrides(items) {
  return (items || []).map(t => {
    if (!t) return t;
    const id = String(t.id);
    const o = Object.assign({}, t);
    if (db.renames[id]) { o.title = db.renames[id]; o.renamed = true; }
    if (db.covers[id]) {
      o.cover = "/api/cover/" + encodeURIComponent(id);
      o.coverHd = o.cover;
      o.customCover = true;
    }
    if (db.replacements[id]) {
      o.serverReplacement = true;
      o.serverReplacementEnabled = db.replacements[id].enabled !== false;
      o.replaced = true;
      o.replacementEnabled = db.replacements[id].enabled !== false;
    }
    return o;
  });
}

async function injectReplaced(s, items) {
  try {
    const repIds = Object.keys(db.replacements).filter(id => /^\d+$/.test(id) && db.replacements[id].enabled !== false);
    if (!repIds.length) return items;
    const present = new Set((items || []).map(t => String(t.id)));
    const missing = repIds.filter(id => !present.has(id));
    if (!missing.length) return items;
    let resolved = [];
    try { resolved = applyOverrides(await ya.getTracks(s.token, missing.slice(0, 15))); } catch (e) { log("wave inject fail", e.message); return items; }
    const out = []; let ri = 0;
    for (let i = 0; i < items.length; i++) { out.push(items[i]); if ((i + 1) % 3 === 0 && ri < resolved.length) out.push(resolved[ri++]); }
    while (ri < resolved.length) out.push(resolved[ri++]);
    log("wave injected", resolved.length, "replaced tracks");
    return out;
  } catch (e) { return items; }
}

module.exports = { applyOverrides, injectReplaced };
