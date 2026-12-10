"use strict";

const { db } = require("./store");

function uploadedTrack(id) {
  const up = db.uploads[id] || {};
  const artists = Array.isArray(up.artists) ? up.artists : [];
  const artist = artists.length ? artists.map(a => a.name).join(", ") : (up.artistName || "Zagruzhennoe");
  const cover = db.covers[id] ? "/api/cover/" + encodeURIComponent(id) : (up.cover || (artists[0] && artists[0].cover) || null);
  const replacement = db.replacements[id];
  return { id: String(id), title: db.renames[id] || up.title || id, artist, artistList: artists, artistId: (artists[0] && artists[0].id) || null, artistCover: (artists[0] && artists[0].cover) || null, album: up.album || "Загруженное", albumId: up.albumId || null, year: up.year || "", releaseDate: up.releaseDate || "", genre: up.genre || "", label: up.label || "", copyright: up.copyright || "", composers: [].concat(up.composers || []).map(x => typeof x === "string" ? x : x && x.name).filter(Boolean), lyricists: [].concat(up.lyricists || []).map(x => typeof x === "string" ? x : x && x.name).filter(Boolean), phonogramSource: up.phonogramSource || "", cover, coverHd: cover, durationMs: up.durationMs || 0, explicit: !!up.explicit, available: !!replacement && replacement.enabled !== false, replaced: !!replacement, replacementEnabled: !!replacement && replacement.enabled !== false, renamed: !!db.renames[id], customCover: !!db.covers[id], uploaded: true };
}


module.exports = { uploadedTrack };
