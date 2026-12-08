/* ==========================================================================
   Репортёр "сейчас играет" для обоев Wallpaper Engine.
   Подключается ПОСЛЕ app.js и ничего в нём не меняет: только читает
   состояние плеера (cur_track(), audio, lyLines) и раз в секунду отправляет
   его на /api/np. Обои читают этот же адрес.
   ========================================================================== */
(function () {
  'use strict';
  if(window.ymmDirect)return; // Wallpaper server reporter is desktop-only.

  var LAST = { id: null, sent: 0 };
  var LYRICS = { id: null, lines: [], source: '', synced: false, busy: false, tries: 0, at: 0 };
  var RETRY_MS = 8000, MAX_TRIES = 4;

  function abs(url) {
    if (!url) return '';
    if (/^(https?:|data:)/i.test(url)) return url;
    if (url.charAt(0) === '/') return location.origin + url;
    return location.origin + '/' + url;
  }

  function player() { try { return audio; } catch (e) { return null; } }
  function track() { try { return cur_track(); } catch (e) { return null; } }

  // Текст берём тем же путём, что и сайт: сначала то, что уже загружено
  // в интерфейсе, иначе сами дергаем /api/lyrics для текущего трека.
  function ensureLyrics(t) {
    var id = String(t.id);
    try {
      if (typeof lyLines !== 'undefined' && lyLines && lyLines.length &&
        typeof lySourceTrackId !== 'undefined' && String(lySourceTrackId) === id) {
        LYRICS = { id: id, lines: lyLines, source: (typeof lyResolvedSource !== 'undefined' ? lyResolvedSource : ''), synced: (typeof lyIsSynced !== 'undefined' ? !!lyIsSynced : true), busy: false };
        return;
      }
    } catch (e) { }
    if (LYRICS.busy) return;
    if (LYRICS.id === id) {
      // текст уже искали: если ничего не нашли, пробуем ещё несколько раз
      if (LYRICS.lines.length || LYRICS.tries >= MAX_TRIES) return;
      if (Date.now() - LYRICS.at < RETRY_MS) return;
    } else {
      LYRICS.tries = 0;
    }
    var attempt = { id: id, lines: [], source: '', synced: false, busy: true, tries: LYRICS.tries + 1, at: Date.now() };
    LYRICS = attempt;
    var src = lySource || 'auto';
    var variant = (lyVariantMap || {})[id];
    var load;
    if (src === 'custom') {
      var lines = customLrc == null ? [] : parseLrcC(customLrc);
      load = Promise.resolve({ lyrics: { synced: lines, source: src, isSynced: lines.some(line => line.t != null) } });
    } else if (variant && lyricsLinesUseful(variant.lines) && (src === 'auto' || src === variant.source)) {
      load = Promise.resolve({ lyrics: { synced: variant.lines, source: variant.source, isSynced: variant.isSynced } });
    } else {
      load = requestTrackLyrics(t, src);
    }
    load.then(function (data) {
      if (LYRICS !== attempt) return;
      var lyrics = data && data.lyrics;
      attempt.lines = (lyrics && lyrics.synced) || [];
      attempt.source = (lyrics && lyrics.source) || '';
      attempt.synced = !!(lyrics && lyrics.isSynced !== false);
      if (attempt.lines.length) post(true);
    }).catch(function () {}).finally(function () { attempt.busy = false; });
  }

  function post(force) {
    var a = player(), t = track();
    if (!a) return;
    if (!t) {
      if (!force) return;
      send({ track: null, paused: true, position: 0, lyrics: [] });
      return;
    }
    ensureLyrics(t);
    var dur = isFinite(a.duration) && a.duration > 0 ? a.duration : (t.durationMs || 0) / 1000;
    send({
      track: {
        id: t.id,
        title: t.title || '',
        artist: t.artist || '',
        cover: abs(t.coverHd || t.cover || ''),
        durationSec: dur,
        explicit: !!t.explicit
      },
      paused: !!a.paused,
      position: a.currentTime || 0,
      lyrics: LYRICS.id === String(t.id) ? LYRICS.lines : [],
      lyricsSource: LYRICS.source,
      isSynced: LYRICS.synced
    });
  }

  function send(payload) {
    LAST.sent = Date.now();
    try {
      fetch('/api/np', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true
      }).catch(function () { });
    } catch (e) { }
  }

  // раз в секунду + сразу при смене трека / play / pause / перемотке
  setInterval(function () { post(false); }, 1000);
  var a = player();
  if (a) {
    ['play', 'pause', 'seeked', 'loadedmetadata', 'ended'].forEach(function (ev) {
      a.addEventListener(ev, function () { post(true); });
    });
  }
  setTimeout(function () { post(true); }, 800);
})();
