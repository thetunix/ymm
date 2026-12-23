/* A layout choice for this account on this device. No network, UI or playback. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ymmMobileHomeLayout = factory();
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';
  function key(uid) {
    const id = String(uid == null ? '' : uid);
    return /^\d{1,24}$/.test(id) ? 'ymm.mobile-home.v1.' + id : '';
  }
  function enabled(storage, uid) {
    const k = key(uid);
    if (!k || !storage) return false;
    try { return storage.getItem(k) === '1'; } catch (_) { return false; }
  }
  function choose(storage, uid, on) {
    const k = key(uid);
    if (!k || !storage || typeof on !== 'boolean') return false;
    try {
      if (on) storage.setItem(k, '1'); else storage.removeItem(k);
      return true;
    } catch (_) { return false; }
  }
  // Existing routes and desktop keep their original renderer, even if a phone
  // backup containing the preference is later restored to a desktop window.
  function active(storage, uid, scope) {
    return !!(scope && scope.route === 'home' && scope.mobile && !scope.desktopShell && enabled(storage, uid));
  }
  return Object.freeze({enabled, choose, active});
});
