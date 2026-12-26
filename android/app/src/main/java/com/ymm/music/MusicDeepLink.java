package com.ymm.music;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
final class MusicDeepLink {
    private static final Pattern LINK = Pattern.compile("ymm://track/(u?[1-9][0-9]{0,19})/?(?:\\?album=([1-9][0-9]{0,19}))?");
    final String trackId, albumId;
    private MusicDeepLink(String trackId, String albumId) { this.trackId=trackId; this.albumId=albumId; }
    static MusicDeepLink parse(String uri) {
        if (uri == null) return null;
        Matcher match = LINK.matcher(uri);
        if (!match.matches()) return null;
        return new MusicDeepLink(match.group(1), match.group(2) == null ? "" : match.group(2));
    }
}
