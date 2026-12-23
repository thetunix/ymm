package com.ymm.music;

import java.util.Locale;

/** Filename and MIME for a local file saved from the bundled WebView. */
final class ExportName {
    final String stem, extension, mime;

    private ExportName(String stem, String extension, String mime) {
        this.stem = stem; this.extension = "." + extension; this.mime = mime;
    }

    private static final String[][] TYPES = {
        {"zip","application/zip"}, {"json","application/json"}, {"mp3","audio/mpeg"},
        {"m4a","audio/mp4"}, {"aac","audio/aac"}, {"wav","audio/wav"},
        {"ogg","audio/ogg"}, {"opus","audio/ogg"}, {"flac","audio/flac"},
        {"webm","audio/webm"}
    };

    static ExportName of(String rawName, String rawMime, long now) {
        String name = rawName.replace('\\','/');
        name = name.substring(name.lastIndexOf('/') + 1).replaceAll("[\\p{Cntrl}<>:\"|?*]", "_").trim();
        int dot = name.lastIndexOf('.');
        String ext = dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
        String type = rawMime.split(";",2)[0].trim().toLowerCase(Locale.ROOT);
        if (type.equals("audio/x-wav") || type.equals("audio/wave")) type = "audio/wav";
        if (type.equals("audio/x-flac")) type = "audio/flac";
        if (type.equals("audio/x-m4a")) type = "audio/mp4";
        if (type.equals("audio/mp3")) type = "audio/mpeg";
        if (type.equals("application/x-zip-compressed")) type = "application/zip";
        String[] byName = null, byType = null;
        for (String[] entry : TYPES) {
            if (entry[0].equals(ext)) byName = entry;
            if (byType == null && entry[1].equals(type)) byType = entry;
        }
        // File.type may be empty or generic; preserve a known audio extension.
        // For codecs sharing a MIME (Opus/Ogg) keep the more specific filename.
        String[] chosen = byName != null && (byType == null || byName[1].equals(type)) ? byName
                : byType != null ? byType : new String[] {"bin", "application/octet-stream"};
        String stem = (dot < 0 ? name : name.substring(0, dot)).replaceFirst("^[. ]+", "").trim();
        if (stem.isEmpty()) stem = "YMM-export-" + now;
        // Bound by Unicode code points to avoid splitting a surrogate pair.
        if (stem.codePointCount(0, stem.length()) > 60) stem = stem.substring(0, stem.offsetByCodePoints(0, 60));
        return new ExportName(stem, chosen[0], chosen[1]);
    }
}
