"use strict";

function trackLink(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" || !/^music\.yandex\.(ru|com)$/i.test(url.hostname)) return null;
    let match = url.pathname.match(/^\/album\/(\d+)\/track\/(\d+)(?:\/|$)/i);
    if (match) return `ymm://track/${match[2]}?album=${match[1]}`;
    match = url.pathname.match(/^\/track\/(\d+)(?:\/|$)/i);
    return match ? `ymm://track/${match[1]}` : null;
  } catch (_) {
    return null;
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "open-in-ymm",
    title: "Открыть трек в YMM Music",
    contexts: ["link"],
    targetUrlPatterns: [
      "https://music.yandex.ru/track/*", "https://music.yandex.ru/album/*/track/*",
      "https://music.yandex.com/track/*", "https://music.yandex.com/album/*/track/*",
    ],
  });
});

chrome.contextMenus.onClicked.addListener(info => {
  if (info.menuItemId !== "open-in-ymm") return;
  const target = trackLink(info.linkUrl);
  if (target) chrome.tabs.create({ url: target });
});
