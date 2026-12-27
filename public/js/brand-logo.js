/* Restore an opted-in legacy logo before first paint. The full
   settings manager takes over in app.js, even if this script is unavailable. */
(function () {
  'use strict';
  try {
    const saved = localStorage.getItem('ymm.setting.brandLogoStyle') ?? localStorage.getItem('brandLogoStyle');
    if (Number(saved) === 1) document.documentElement.setAttribute('data-yandex-wordmark', '');
  } catch (_) { /* With no accessible storage the static markup shows YMM. */ }
})();
