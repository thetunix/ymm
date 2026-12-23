/* Full-bleed desktop material without sacrificing the native scroll thumb.
   #content remains the only content owner (wheel, keyboard, touch, scroll
   restoration and lazy loading). Only a classic gutter gets an overlay;
   its scrollbar is drawn and hit-tested by the browser, not imitated. */
(() => {
  'use strict';
  const main = document.getElementById('main');
  const content = document.getElementById('content');
  if (!main || !content || !window.ResizeObserver || !CSS.supports('scrollbar-width:none')) return;
  const desktop = matchMedia('(min-width:900px) and (forced-colors:none)');
  let stop = null;

  function mount() {
    const rail = document.createElement('div'), extent = document.createElement('div');
    rail.className = 'ymm-material-rail';
    rail.setAttribute('aria-hidden', 'true');
    rail.tabIndex = -1;
    rail.append(extent);
    main.append(rail);
    let frame = 0, mirroredRail = NaN, mirroredContent = NaN;
    const px = (el, prop, value) => {
      const next = value + 'px';
      if (el.style[prop] !== next) el.style[prop] = next;
    };
    function syncRail() {
      if (!main.hasAttribute('data-overlay-rail') ||
          Math.abs(rail.scrollTop - content.scrollTop) < 0.5) return;
      rail.scrollTop = content.scrollTop;
      mirroredRail = rail.scrollTop;
    }
    function syncContent() {
      if (!rail.hasAttribute('data-overflow') ||
          Math.abs(content.scrollTop - rail.scrollTop) < 0.5) return;
      content.scrollTop = rail.scrollTop;
      mirroredContent = content.scrollTop;
    }
    // Consume the expected echo once. A later real thumb drag may revisit
    // exactly the same scroll position (Home/End, route change or wheel).
    function onContent() {
      if (content.scrollTop !== mirroredContent) syncRail();
      mirroredContent = NaN;
    }
    function onRail() {
      if (rail.scrollTop !== mirroredRail) syncContent();
      mirroredRail = NaN;
    }
    function update() {
      frame = 0;
      const gutter = rail.offsetWidth - rail.clientWidth;
      main.toggleAttribute('data-overlay-rail', gutter > 0);
      if (!gutter) { rail.removeAttribute('data-overflow'); return; }
      // Use the scrollport, not the viewport: an in-flow navigation bar can
      // move its top, and a settings change can alter the available height.
      const box = content.getBoundingClientRect(), parent = main.getBoundingClientRect();
      px(rail, 'top', box.top - parent.top - main.clientTop);
      px(rail, 'height', content.clientHeight);
      px(rail, 'width', gutter + 1);
      px(extent, 'height', content.scrollHeight);
      rail.toggleAttribute('data-overflow', content.scrollHeight > content.clientHeight);
      syncRail();
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(update); }
    // Observe the scrollport AND its actual page/track-list children: new
    // pages, image loads and asynchronously appended rows change its extent.
    const sizes = new ResizeObserver(schedule);
    const watched = new Set();
    function observeChildren() {
      for (const child of watched) if (child.parentNode !== content) {
        sizes.unobserve(child); watched.delete(child);
      }
      for (const child of content.children) if (!watched.has(child)) {
        sizes.observe(child); watched.add(child);
      }
      schedule();
    }
    sizes.observe(content); sizes.observe(rail);
    const mutations = new MutationObserver(observeChildren);
    mutations.observe(content, {childList:true});
    content.addEventListener('scroll', onContent, {passive:true});
    rail.addEventListener('scroll', onRail, {passive:true});
    observeChildren();
    return () => {
      cancelAnimationFrame(frame); mutations.disconnect(); sizes.disconnect();
      content.removeEventListener('scroll', onContent); rail.removeEventListener('scroll', onRail);
      rail.remove(); main.removeAttribute('data-overlay-rail');
    };
  }
  function toggle() {
    const cls = document.documentElement.classList;
    const wanted = desktop.matches && (cls.contains('ymm-acrylic-mode') || cls.contains('ymm-mica-mode'));
    if (wanted && !stop) stop = mount();
    else if (!wanted && stop) { stop(); stop = null; }
  }
  desktop.addEventListener('change', toggle);
  window.addEventListener('ymm-settings-changed', toggle);
  // Settings may be restored asynchronously at startup.
  new MutationObserver(toggle).observe(document.documentElement, {attributes:true, attributeFilter:['class']});
  toggle();
})();
