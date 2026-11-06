"use strict";

// Metadata writers used by the explicit download endpoint. Playback keeps using
// the untouched source stream; only the downloaded copy is rebuilt with tags.

function value(v) {
  if (v == null) return "";
  return String(v).replace(/\u0000/g, "").trim();
}

function list(v) {
  if (Array.isArray(v)) return v.map(value).filter(Boolean);
  const one = value(v);
  return one ? [one] : [];
}

function positiveNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function numbered(index, total) {
  const i = positiveNumber(index);
  const n = positiveNumber(total);
  if (!i) return "";
  return n ? i + "/" + n : String(i);
}

function synchsafe(n) {
  const out = Buffer.alloc(4);
  out[0] = (n >>> 21) & 0x7f;
  out[1] = (n >>> 14) & 0x7f;
  out[2] = (n >>> 7) & 0x7f;
  out[3] = n & 0x7f;
  return out;
}

function utf16(v) {
  return Buffer.concat([Buffer.from([0x01, 0xff, 0xfe]), Buffer.from(value(v), "utf16le")]);
}

function id3Frame(id, payload) {
  if (!payload || !payload.length) return null;
  const head = Buffer.alloc(10);
  head.write(id, 0, 4, "ascii");
  head.writeUInt32BE(payload.length, 4);
  return Buffer.concat([head, payload]);
}

function textFrame(id, text) {
  const v = value(text);
  return v ? id3Frame(id, utf16(v)) : null;
}

function userTextFrame(description, text) {
  const d = value(description);
  const v = value(text);
  if (!d || !v) return null;
  const payload = Buffer.concat([
    Buffer.from([0x01, 0xff, 0xfe]),
    Buffer.from(d, "utf16le"),
    Buffer.from([0x00, 0x00, 0xff, 0xfe]),
    Buffer.from(v, "utf16le"),
  ]);
  return id3Frame("TXXX", payload);
}

function commentFrame(text) {
  const v = value(text);
  if (!v) return null;
  const payload = Buffer.concat([
    Buffer.from([0x01]),
    Buffer.from("eng", "ascii"),
    Buffer.from([0xff, 0xfe, 0x00, 0x00, 0xff, 0xfe]),
    Buffer.from(v, "utf16le"),
  ]);
  return id3Frame("COMM", payload);
}

function imageMime(image) {
  if (!image || image.length < 12) return "image/jpeg";
  if (image[0] === 0xff && image[1] === 0xd8) return "image/jpeg";
  if (image.slice(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (image.slice(0, 4).toString("ascii") === "RIFF" && image.slice(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (image.slice(0, 3).toString("ascii") === "GIF") return "image/gif";
  return "image/jpeg";
}

function imageDimensions(image, mime) {
  const unknown = { width: 0, height: 0, depth: 0, colors: 0 };
  try {
    if (mime === "image/png" && image.length >= 29) {
      const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[image[25]] || 0;
      return { width: image.readUInt32BE(16), height: image.readUInt32BE(20), depth: image[24] * channels, colors: 0 };
    }
    if (mime === "image/gif" && image.length >= 10) {
      return { width: image.readUInt16LE(6), height: image.readUInt16LE(8), depth: 8, colors: 0 };
    }
    if (mime === "image/jpeg" && image[0] === 0xff && image[1] === 0xd8) {
      const sof = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
      let p = 2;
      while (p + 9 < image.length) {
        if (image[p] !== 0xff) { p++; continue; }
        while (p < image.length && image[p] === 0xff) p++;
        const marker = image[p++];
        if (marker === 0xd8 || marker === 0xd9) continue;
        if (p + 2 > image.length) break;
        const size = image.readUInt16BE(p);
        if (sof.has(marker) && p + 8 < image.length) {
          const bits = image[p + 2];
          const height = image.readUInt16BE(p + 3);
          const width = image.readUInt16BE(p + 5);
          const channels = image[p + 7] || 0;
          return { width, height, depth: bits * channels, colors: 0 };
        }
        if (size < 2) break;
        p += size;
      }
    }
  } catch (_) {}
  return unknown;
}

function pictureFrame(image) {
  if (!image || !image.length) return null;
  const mime = imageMime(image);
  const payload = Buffer.concat([
    Buffer.from([0x00]),
    Buffer.from(mime, "ascii"),
    Buffer.from([0x00, 0x03, 0x00]), // front cover, empty latin-1 description
    image,
  ]);
  return id3Frame("APIC", payload);
}

function buildId3(metadata, image) {
  const m = metadata || {};
  const artists = list(m.artists && m.artists.length ? m.artists : m.artist);
  const albumArtists = list(m.albumArtists && m.albumArtists.length ? m.albumArtists : m.albumArtist);
  const releaseDate = value(m.releaseDate);
  const year = value(m.year || (releaseDate && releaseDate.slice(0, 4)));
  const frames = [
    textFrame("TIT2", m.title),
    textFrame("TPE1", artists.join(", ")),
    textFrame("TPE2", albumArtists.join(", ") || artists.join(", ")),
    textFrame("TALB", m.album),
    textFrame("TYER", year),
    textFrame("TRCK", numbered(m.trackNumber, m.trackTotal)),
    textFrame("TPOS", numbered(m.discNumber, m.discTotal)),
    textFrame("TCON", m.genre),
    textFrame("TCOM", list(m.composers).join(", ")),
    textFrame("TBPM", m.bpm),
    textFrame("TPUB", m.label),
    textFrame("TCOP", m.copyright),
    textFrame("TSRC", m.isrc),
    textFrame("TLEN", positiveNumber(m.durationMs)),
    textFrame("TENC", "YMM"),
    userTextFrame("RELEASEDATE", releaseDate),
    userTextFrame("Yandex Music Track ID", m.id),
    userTextFrame("Content Warning", m.explicit ? "Explicit" : "Clean"),
    commentFrame(m.comment || "Downloaded from Yandex Music"),
    m.sourceUrl ? id3Frame("WOAS", Buffer.from(value(m.sourceUrl), "latin1")) : null,
    pictureFrame(image),
  ].filter(Boolean);
  const body = Buffer.concat(frames);
  return Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00]), synchsafe(body.length), body]);
}

function stripLeadingId3(audio) {
  if (!audio || audio.length < 10 || audio.slice(0, 3).toString("ascii") !== "ID3") return audio;
  const size = ((audio[6] & 0x7f) << 21) | ((audio[7] & 0x7f) << 14) | ((audio[8] & 0x7f) << 7) | (audio[9] & 0x7f);
  let end = 10 + size;
  if (audio[3] === 4 && (audio[5] & 0x10)) end += 10;
  return end <= audio.length ? audio.slice(end) : audio;
}

function tagId3Audio(audio, metadata, image) {
  return Buffer.concat([buildId3(metadata, image), stripLeadingId3(audio)]);
}

function u32be(n) {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(Number(n) >>> 0);
  return out;
}

function flacPicture(image) {
  if (!image || !image.length) return null;
  const mime = imageMime(image);
  const info = imageDimensions(image, mime);
  const mimeBuffer = Buffer.from(mime, "utf8");
  return Buffer.concat([
    u32be(3),
    u32be(mimeBuffer.length), mimeBuffer,
    u32be(0),
    u32be(info.width), u32be(info.height), u32be(info.depth), u32be(info.colors),
    u32be(image.length), image,
  ]);
}

function vorbisComment(metadata) {
  const m = metadata || {};
  const entries = [];
  const add = (key, v) => {
    for (const item of list(v)) entries.push(Buffer.from(key + "=" + item, "utf8"));
  };
  const artists = list(m.artists && m.artists.length ? m.artists : m.artist);
  const albumArtists = list(m.albumArtists && m.albumArtists.length ? m.albumArtists : m.albumArtist);
  add("TITLE", m.title);
  add("ARTIST", artists);
  add("ALBUMARTIST", albumArtists.length ? albumArtists : artists);
  add("ALBUM", m.album);
  add("DATE", m.releaseDate || m.year);
  add("YEAR", m.year);
  add("TRACKNUMBER", positiveNumber(m.trackNumber));
  add("TRACKTOTAL", positiveNumber(m.trackTotal));
  add("TOTALTRACKS", positiveNumber(m.trackTotal));
  add("DISCNUMBER", positiveNumber(m.discNumber));
  add("DISCTOTAL", positiveNumber(m.discTotal));
  add("TOTALDISCS", positiveNumber(m.discTotal));
  add("GENRE", m.genre);
  add("COMPOSER", list(m.composers));
  add("BPM", m.bpm);
  add("LABEL", m.label);
  add("COPYRIGHT", m.copyright);
  add("ISRC", m.isrc);
  add("COMMENT", m.comment || "Downloaded from Yandex Music");
  add("ENCODEDBY", "YMM");
  add("YANDEX_MUSIC_TRACK_ID", m.id);
  add("SOURCE", m.sourceUrl);
  add("ITUNESADVISORY", m.explicit ? "1" : "0");
  const vendor = Buffer.from("YMM metadata writer", "utf8");
  const vendorLength = Buffer.alloc(4); vendorLength.writeUInt32LE(vendor.length);
  const count = Buffer.alloc(4); count.writeUInt32LE(entries.length);
  const chunks = [vendorLength, vendor, count];
  for (const entry of entries) {
    const length = Buffer.alloc(4); length.writeUInt32LE(entry.length);
    chunks.push(length, entry);
  }
  return Buffer.concat(chunks);
}

function flacBlock(type, payload, last) {
  if (payload.length > 0xffffff) throw new Error("FLAC metadata block is too large");
  const head = Buffer.alloc(4);
  head[0] = (last ? 0x80 : 0) | (type & 0x7f);
  head.writeUIntBE(payload.length, 1, 3);
  return Buffer.concat([head, payload]);
}

function tagFlac(audio, metadata, image) {
  if (!audio || audio.length < 8 || audio.slice(0, 4).toString("ascii") !== "fLaC") return audio;
  const kept = [];
  let p = 4;
  let reachedLast = false;
  while (!reachedLast && p + 4 <= audio.length) {
    const first = audio[p];
    reachedLast = !!(first & 0x80);
    const type = first & 0x7f;
    const size = audio.readUIntBE(p + 1, 3);
    const end = p + 4 + size;
    if (end > audio.length) throw new Error("Invalid FLAC metadata");
    // Replace comments and pictures, and drop padding so the result stays compact.
    if (type !== 1 && type !== 4 && type !== 6) kept.push({ type, payload: audio.slice(p + 4, end) });
    p = end;
  }
  if (!reachedLast || !kept.length || kept[0].type !== 0) throw new Error("Invalid FLAC stream info");
  kept.push({ type: 4, payload: vorbisComment(metadata) });
  const picture = flacPicture(image);
  if (picture) kept.push({ type: 6, payload: picture });
  const blocks = kept.map((block, i) => flacBlock(block.type, block.payload, i === kept.length - 1));
  return Buffer.concat([Buffer.from("fLaC", "ascii"), ...blocks, audio.slice(p)]);
}

function tagWav(audio, metadata, image) {
  if (!audio || audio.length < 12 || audio.slice(0, 4).toString("ascii") !== "RIFF" || audio.slice(8, 12).toString("ascii") !== "WAVE") return audio;
  const chunks = [];
  let p = 12;
  while (p + 8 <= audio.length) {
    const id = audio.slice(p, p + 4).toString("ascii");
    const size = audio.readUInt32LE(p + 4);
    const end = p + 8 + size + (size & 1);
    if (end > audio.length) break;
    if (id.toLowerCase() !== "id3 ") chunks.push(audio.slice(p, end));
    p = end;
  }
  if (p < audio.length) chunks.push(audio.slice(p));
  const tag = buildId3(metadata, image);
  const head = Buffer.alloc(8);
  head.write("ID3 ", 0, 4, "ascii");
  head.writeUInt32LE(tag.length, 4);
  const taggedChunk = Buffer.concat([head, tag, tag.length & 1 ? Buffer.from([0]) : Buffer.alloc(0)]);
  const body = Buffer.concat([Buffer.from("WAVE", "ascii"), ...chunks, taggedChunk]);
  const riff = Buffer.alloc(8);
  riff.write("RIFF", 0, 4, "ascii");
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

function detectFormat(audio, hint) {
  const h = value(hint).toLowerCase().replace(/^\./, "");
  if (audio && audio.length >= 12) {
    if (audio.slice(0, 4).toString("ascii") === "fLaC") return "flac";
    if (audio.slice(0, 4).toString("ascii") === "RIFF" && audio.slice(8, 12).toString("ascii") === "WAVE") return "wav";
    if (audio.slice(0, 4).toString("ascii") === "OggS") return "ogg";
    if (audio.slice(4, 8).toString("ascii") === "ftyp") return "m4a";
    if (audio.slice(0, 3).toString("ascii") === "ID3") return h === "aac" || h === "he-aac" ? "aac" : "mp3";
    if (audio[0] === 0xff && (audio[1] & 0xf6) === 0xf0) return h === "mp3" ? "mp3" : "aac";
    if (audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0) return "mp3";
  }
  if (h === "he-aac") return "aac";
  return ["flac", "mp3", "aac", "m4a", "ogg", "wav"].includes(h) ? h : "mp3";
}

function tagAudio(audio, hint, metadata, image) {
  const format = detectFormat(audio, hint);
  let buffer = audio;
  let tagged = false;
  if (format === "flac") { buffer = tagFlac(audio, metadata, image); tagged = true; }
  else if (format === "mp3" || format === "aac") { buffer = tagId3Audio(audio, metadata, image); tagged = true; }
  else if (format === "wav") { buffer = tagWav(audio, metadata, image); tagged = true; }
  const types = { flac: "audio/flac", mp3: "audio/mpeg", aac: "audio/aac", m4a: "audio/mp4", ogg: "audio/ogg", wav: "audio/wav" };
  return { buffer, format, extension: "." + format, mime: types[format] || "application/octet-stream", tagged };
}

module.exports = {
  buildId3,
  detectFormat,
  imageMime,
  tagAudio,
  tagFlac,
};
