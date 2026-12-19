"use strict";
// Нормализация сырых объектов API → компактные треки/альбомы для фронта.
function cover(uri, size) {
  if (!uri) return null;
  if (typeof uri === "object") uri = uri.uri || uri.url;
  if (typeof uri !== "string" || !uri.trim()) return null;
  const value = uri.trim().replace("%%", (size || "400x400"));
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("//")) return "https:" + value;
  return "https://" + value.replace(/^\/+/, "");
}

function normTrack(t) {
  if (!t) return null;
  const id = String(t.id || t.trackId || "");
  const album = t.albums && t.albums[0] ? t.albums[0] : {};
  const position = t.trackPosition || album.trackPosition || {};
  const primaryArtist = t.artists && t.artists[0];
  const artistCover = primaryArtist && primaryArtist.cover && primaryArtist.cover.uri
    ? cover(primaryArtist.cover.uri, "400x400")
    : null;
  const artists = (t.artists || []).map(a => a.name).filter(Boolean);
  const albumArtists = (album.artists || []).map(a => a.name).filter(Boolean);
  const releaseDate = t.releaseDate || album.releaseDate || "";
  const labels = [].concat(t.labels || album.labels || []).map(x => typeof x === "string" ? x : x && x.name).filter(Boolean);
  return {
    id,
    title: String(t.title || "") + (t.version ? " (" + t.version + ")" : ""),
    version: t.version || "",
    artists,
    artist: artists.join(", "),
    artistId: t.artists && t.artists[0] ? String(t.artists[0].id) : null,
    artistList: (t.artists || []).filter(a => a && a.name).map(a => ({ id: a.id == null ? null : String(a.id), name: a.name, cover: a.cover && a.cover.uri ? cover(a.cover.uri, "400x400") : null })),
    artistCover,
    album: album.title || "",
    albumId: album.id != null ? String(album.id) : null,
    albumArtists,
    albumArtist: albumArtists.join(", "),
    year: t.year || album.year || (releaseDate ? String(releaseDate).slice(0, 4) : ""),
    releaseDate,
    trackNumber: position.index || t.trackNumber || 0,
    trackTotal: album.trackCount || t.trackTotal || 0,
    discNumber: position.volume || t.discNumber || 0,
    discTotal: album.volumeCount || (Array.isArray(album.volumes) ? album.volumes.length : 0),
    genre: t.genre || album.genre || "",
    label: labels.join(", "),
    copyright: t.copyright || album.copyright || "",
    isrc: t.isrc || t.isrcCode || "",
    composers: (t.composers || []).map(x => typeof x === "string" ? x : x && x.name).filter(Boolean),
    bpm: t.bpm || "",
    cover: cover(t.coverUri) || cover(album.coverUri) || cover(t.ogImage) || cover(album.ogImage),
    coverHd: cover(t.coverUri, "1000x1000") || cover(album.coverUri, "1000x1000") || cover(t.ogImage) || cover(album.ogImage),
    durationMs: t.durationMs || 0,
    available: t.available !== false,
    explicit: t.contentWarning === "explicit" || t.explicit === true,
    sourceUrl: id ? "https://music.yandex.ru/track/" + encodeURIComponent(id) : "",
  };
}

function normAlbumType(a) {
  const raw = String((a && (a.type || a.releaseType || a.kind || a.metaType)) || "").toLowerCase();
  const count = Number((a && a.trackCount) || 0);
  if (/podcast|audiobook|audio-book/.test(raw + " " + String(a.metaType || "").toLowerCase())) return "podcast";
  if (raw.includes("single") || raw.includes("сингл")) return "single";
  if (raw === "ep" || raw.includes("extended")) return "ep";
  // Yandex sometimes marks a one-track single as a generic album/music entity.
  if (count === 1) return "single";
  if ((raw === "" || raw === "music") && count > 0 && count <= 3) return "single";
  if (raw.includes("compilation")) return "compilation";
  return "album";
}

function normAlbum(a) {
  if (!a) return null;
  const primaryArtist = a.artists && a.artists[0];
  const labels = [].concat(a.labels || []).map(x => typeof x === "string" ? x : x && x.name).filter(Boolean);
  return {
    id: String(a.id), title: a.title,
    version: a.version || "",
    explicit: !!(a.explicit === true || (a.contentWarning && String(a.contentWarning).toLowerCase().indexOf("explicit") >= 0)),
    year: a.year || (a.releaseDate ? String(a.releaseDate).slice(0, 4) : ""),
    releaseDate: a.releaseDate || a.originalReleaseDate || "",
    artist: (a.artists || []).map(x => x.name).join(", "),
    artists: (a.artists || []).map(x => x.name).filter(Boolean),
    artistList: (a.artists || []).filter(x => x && x.name).map(x => ({ id: x.id == null ? null : String(x.id), name: x.name })),
    artistId: primaryArtist ? String(primaryArtist.id) : null,
    artistCover: primaryArtist && primaryArtist.cover && primaryArtist.cover.uri ? cover(primaryArtist.cover.uri, "100x100") : null,
    cover: cover(a.coverUri) || cover(a.ogImage), trackCount: a.trackCount || 0,
    discCount: a.volumeCount || (Array.isArray(a.volumes) ? a.volumes.length : 0),
    genre: a.genre || "", label: labels.join(", "), copyright: a.copyright || "",
    type: normAlbumType(a),
  };
}

module.exports = { cover, normTrack, normAlbum };
