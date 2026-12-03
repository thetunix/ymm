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
    LYRICS.busy = true;
    LYRICS.tries++;
    LYRICS.at = Date.now();
    // Сначала просим сам сайт загрузить текст его же функцией loadLyrics():
    // так учитывается выбранный источник, свой текст и кэш сайта.
    try {
      if (typeof loadLyrics === 'function') {
        loadLyrics();
        setTimeout(function () {
          try {
            if (typeof lyLines !== 'undefined' && lyLines && lyLines.length &&
              typeof lySourceTrackId !== 'undefined' && String(lySourceTrackId) === id) {
              LYRICS = {
                id: id, lines: lyLines,
                source: (typeof lyResolvedSource !== 'undefined' ? lyResolvedSource : ''),
                synced: (typeof lyIsSynced !== 'undefined' ? !!lyIsSynced : true),
                busy: false, tries: LYRICS.tries, at: Date.now()
              };
              post(true);
              return;
            }
          } catch (e) { }
          LYRICS.busy = false;
        }, 1500);
        return;
      }
    } catch (e) { }
    // Запасной путь: тот же запрос, что делает сайт (те же параметры).
    var artist = (t.artistList && t.artistList[0] && t.artistList[0].name) || t.artist || '';
    var src = 'auto';
    try { if (typeof lySource === 'string' && lySource && lySource !== 'custom') src = lySource; } catch (e) { }
    var url = '/api/lyrics?id=' + encodeURIComponent(t.id) +
      '&artist=' + encodeURIComponent(artist) +
      '&title=' + encodeURIComponent(t.title || '') +
      '&album=' + encodeURIComponent(t.album || '') +
      '&dur=' + (t.durationMs || 0) + '&source=' + src;
    fetch(url, { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var ly = d && d.lyrics;
        LYRICS = {
          id: id,
          lines: (ly && ly.synced) || [],
          source: (ly && ly.source) || '',
          synced: !!(ly && ly.isSynced !== false),
          busy: false,
          tries: LYRICS.tries,
          at: Date.now()
        };
      })
      .catch(function () { LYRICS = { id: id, lines: [], source: '', synced: false, busy: false, tries: LYRICS.tries, at: Date.now() }; });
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
