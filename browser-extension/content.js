"use strict";

function trackLink(value) {
  try {
    const url = new URL(String(value || ""), location.href);
    if (url.protocol !== "https:" || !/^music\.yandex\.(ru|com)$/i.test(url.hostname)) return null;
    let match = url.pathname.match(/^\/album\/(\d+)\/track\/(\d+)(?:\/|$)/i);
    if (match) return `ymm://track/${match[2]}?album=${match[1]}`;
    match = url.pathname.match(/^\/track\/(\d+)(?:\/|$)/i);
    return match ? `ymm://track/${match[1]}` : null;
  } catch (_) {
    return null;
  }
}

const directTrack = trackLink(location.href);
if (directTrack) location.replace(directTrack);

document.addEventListener("click", event => {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const anchor = event.target && event.target.closest && event.target.closest("a[href]");
  if (!anchor) return;
  const target = trackLink(anchor.href);
  if (!target) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  location.href = target;
}, true);
