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

// Only the dedicated My Wave asset is a cutout. An artist's profile photo,
// album art and backgroundImageUrl are different editorial fields.
function waveCutout(value) {
  const url = value && typeof value.uri === 'string' && cover(value.uri, 'orig');
  return url && /^https:\/\/avatars\.(?:mds\.)?yandex\.(?:net|ru)\//i.test(url) ? url : null;
}

// Keep the provider's original public preview fields independently of the
// presentation decorators. Only the canonical music-cover CDN is allowed.
function trackShareCover(value) {
  const uri=cover(value,'400x400');
  if(!uri)return '';
  const match=uri.match(/^https:\/\/avatars\.(?:mds\.)?yandex\.net\/get-music-content\/([\w.-]+)\/([\w.-]+)\/(?:%%|orig|m?\d{2,4}x\d{2,4})$/);
  if(!match||[match[1],match[2]].some(v=>v==='.'||v==='..'))return '';
  return uri.replace(/(?:%%|orig|m?\d{2,4}x\d{2,4})$/,'400x400');
}
function originalTrackShare(t,id,album,artists) {
  if(!/^[1-9][0-9]{0,19}$/.test(id))return undefined;
  const clean=v=>typeof v==='string'&&!/[\u0000-\u001f\u007f]/.test(v)?Array.from(v.trim()).slice(0,180).join(''):'';
  const title=clean(String(t.title||'')+(t.version?' ('+t.version+')':'')),artist=clean(artists.join(', ')),albumId=String(album.id??'');
  if(!title||!artist)return undefined;
  return Object.freeze({id,title,artist,cover:trackShareCover(t.coverUri)||trackShareCover(album.coverUri),albumId:/^[1-9][0-9]{0,19}$/.test(albumId)?albumId:''});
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
    artistList: (t.artists || []).filter(a => a && a.name).map(a => ({ id: a.id == null ? null : String(a.id), name: a.name, cover: a.cover && a.cover.uri ? cover(a.cover.uri, "400x400") : null, cutoutCover: waveCutout(a.cutoutCover) })),
    artistCover,
    cutoutCover: waveCutout(t.cutoutCover),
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
    // Strict provider assertion for opt-in metadata references; never infer
    // availability from a replacement or a missing provider flag.
    catalogAvailable: t.available === true,
    explicit: t.contentWarning === "explicit" || t.explicit === true,
    publicShare: originalTrackShare(t,id,album,artists),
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

// An explicit announcement is metadata, never a playable album. Keep only the
// documented public fields; drop volumes, track IDs, media URLs and restrictions' payloads.
function isScheduledAlbum(a,source) {
  if (!a || typeof a !== 'object') return false;
  if (a.upcoming === true || typeof a.millisecondsUntilRelease === 'number' && a.millisecondsUntilRelease > 0) return true;
  // A published pre-save is catalog metadata even if the remaining duration is zero
  // and rights are omitted. Only this authoritative list overrides date heuristics.
  if (source === 'released-list') return false;
  return a.available !== true && (a.millisecondsUntilRelease === 0 ||
    typeof a.releaseDate === 'string' && Date.parse(a.releaseDate) > Date.now());
}
function normUpcomingAlbum(a, selected) {
  if (!a || !/^[1-9]\d{0,19}$/.test(String(a.id || ''))) return null;
  const artists = Array.isArray(a.artists) ? a.artists.filter(x => x && typeof x.name === 'string') : [];
  const date = typeof a.releaseDate === 'string' && /^\d{4}-\d\d-\d\d(?:T|$)/.test(a.releaseDate) && Number.isFinite(Date.parse(a.releaseDate)) ? a.releaseDate : '';
  return { id:String(a.id), title:typeof a.title === 'string' ? a.title.trim() : '', type:normAlbumType(a), upcoming:true, available:false,
    presaved:typeof selected === 'boolean' ? selected : typeof a.presaved === 'boolean' ? a.presaved : null,
    releaseDate:date, year:date.slice(0,4), cover:cover(a.coverUri, '600x600') || cover(a.ogImage, '600x600') || cover(a.cover?.uri, '600x600'), explicit:a.contentWarning === 'explicit' || a.explicit === true,
    artist:artists.map(x=>x.name).join(', '), artists:artists.map(x=>x.name),
    artistId:artists[0]?.id == null ? null : String(artists[0].id), artistList:artists.map(x=>({id:x.id == null ? null : String(x.id),name:x.name})) };
}

function normAlbum(a,source) {
  if (!a) return null;
  if (isScheduledAlbum(a,source)) return normUpcomingAlbum(a);
  const primaryArtist = a.artists && a.artists[0];
  const labels = [].concat(a.labels || []).map(x => typeof x === "string" ? x : x && x.name).filter(Boolean);
  return {
    id: String(a.id), title: a.title,
    ...(typeof a.available === 'boolean' ? {available:a.available} : {}),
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

module.exports = { cover, waveCutout, normTrack, normAlbum, normUpcomingAlbum };
