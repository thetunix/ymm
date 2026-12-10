package com.ymm.music;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import org.json.JSONObject;
import java.io.IOException;
import java.net.URLEncoder;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

@UnstableApi
final class ListeningHistory {
    private static final java.util.ArrayDeque<JSONObject> diagnostics = new java.util.ArrayDeque<>();

    static synchronized org.json.JSONArray diagnostics() {
        return new org.json.JSONArray(diagnostics);
    }

    private static synchronized void record(String stage, Listen listen, int played, int status) {
        try {
            diagnostics.addLast(new JSONObject().put("at", Instant.now().toString()).put("stage", stage)
                .put("trackId", listen.track).put("played", played).put("upstreamHttp", status));
            if (diagnostics.size() > 60) diagnostics.removeFirst();
        } catch (org.json.JSONException ignored) {}
    }

    private static final String API = "https://api.music.yandex.net";
    private final SharedPreferences auth;
    private final TokenStore tokens;
    private final YandexApi api;
    private final ScheduledThreadPoolExecutor worker = new ScheduledThreadPoolExecutor(1);
    private Listen current;
    private static final class Listen {
        final String track, account, playlistId, historyGroup, id = UUID.randomUUID().toString();
        final String timestamp = Instant.now().toString();
        final boolean cached;
        long at, position, duration, played, queued;
        boolean sampling;
        // The worker serializes submissions and skips stale retries.
        int submitted;
        String album = "";

        Listen(String track, String account, boolean cached, String playlistId, String historyGroup) {
            this.track = track;
            this.account = account;
            this.cached = cached;
            this.playlistId = playlistId;
            this.historyGroup = historyGroup;
        }
    }

    ListeningHistory(Context context, YandexApi api) {
        this.api = api;
        auth = context.getSharedPreferences("auth", Context.MODE_PRIVATE);
        tokens = new TokenStore(context);
        worker.setExecuteExistingDelayedTasksAfterShutdownPolicy(false);
    }

    void resetPosition() {
        if (current != null) current.sampling = false;
    }

    void transition() {
        checkpoint(true);
        current = null;
    }

    void sample(Player player) {
        MediaItem item = player.getCurrentMediaItem();
        String marker = auth.getString("token", "");
        if (item == null || !item.mediaId.matches("[0-9]+") || marker.isEmpty()) {
            transition();
            return;
        }
        boolean playing = player.isPlaying();
        if (current == null || !current.track.equals(item.mediaId) || !current.account.equals(marker)) {
            transition();
            if (!playing) return;
            boolean cached = item.localConfiguration != null
                && "file".equals(item.localConfiguration.uri.getScheme());
            android.os.Bundle extras = item.mediaMetadata.extras;
            String playlist = extras == null ? "" : extras.getString("ymm.playlistId", "");
            String group = extras == null ? "" : extras.getString("ymm.historyGroup", "");
            current = new Listen(item.mediaId, marker, cached, playlist, group);
        }

        Listen listen = current;
        long now = SystemClock.elapsedRealtime();
        long position = player.getCurrentPosition();
        long delta = position - listen.position;
        if (listen.sampling && delta > 0
            && delta <= (now - listen.at) * player.getPlaybackParameters().speed + 350) {
            listen.played += delta;
        }
        if (player.getDuration() > 0) listen.duration = player.getDuration();
        listen.position = position;
        listen.at = now;
        boolean justStopped = listen.sampling && !playing;
        listen.sampling = playing;
        checkpoint(justStopped);
    }

    private void checkpoint(boolean force) {
        Listen listen = current;
        if (listen == null || listen.duration < 1000) return;
        int duration = (int) Math.min(86400, Math.round(listen.duration / 1000.0));
        int played = (int) Math.min(duration, listen.played / 1000);
        if (played - listen.queued < (force ? 1 : 45)) return;
        int position = (int) Math.max(0, Math.min(duration, Math.round(listen.position / 1000.0)));
        listen.queued = played;
        record("queued", listen, played, 0);
        String reportedAt = Instant.now().toString();
        worker.execute(() -> send(listen, duration, played, position, reportedAt, 0));
    }

    private void send(Listen listen, int duration, int played, int position, String reportedAt, int retry) {
        if (played <= listen.submitted || !listen.account.equals(auth.getString("token", ""))) return;
        String stage = "account";
        try {
            String token = tokens.get();
            if (token.isEmpty() || !listen.account.equals(auth.getString("token", ""))) return;
            stage = "album";
            if (listen.album.isEmpty()) {
                JSONObject track = request("/tracks", token, form("track-ids", listen.track), "application/x-www-form-urlencoded")
                    .getJSONArray("result").optJSONObject(0);
                if (track == null || track.optJSONArray("albums") == null) { record("missing_album", listen, played, 0); return; }
                JSONObject album = track.getJSONArray("albums").optJSONObject(0);
                if (album == null) { record("missing_album", listen, played, 0); return; }
                listen.album = album.optString("id");
                if (!listen.album.matches("[0-9]+")) return;
            }
            stage = "plays";
            record("sending", listen, played, 0);
            JSONObject play = new JSONObject().put("playId", listen.id).put("trackId", listen.track)
                .put("albumId", listen.album).put("from", "web-album").put("context", "album")
                .put("contextItem", listen.album).put("startTimestamp", listen.timestamp)
                .put("timestamp", reportedAt).put("fromCache", listen.cached).put("maxPlayerStage", "play")
                .put("trackLengthSeconds", duration).put("totalPlayedSeconds", played)
                .put("endPositionSeconds", position);
            if (!listen.playlistId.isEmpty()) {
                play.put("from", "web-playlist").put("context", "playlist")
                    .put("contextItem", listen.playlistId).put("playlistId", listen.playlistId);
                if (!listen.historyGroup.isEmpty()) play.put("addTracksToPlayerTime", listen.historyGroup);
            }
            String clientNow = URLEncoder.encode(Instant.now().toString(), "UTF-8");
            String body = new JSONObject().put("plays", new org.json.JSONArray().put(play)).toString();
            JSONObject reply = request("/plays?clientNow=" + clientNow, token, body, "application/json");
            Object result = reply.opt("result");
            if (!"ok".equals(result) && !Boolean.TRUE.equals(result)) throw new IOException("History rejected");
            listen.submitted = played;
            record("accepted", listen, played, 200);
        } catch (Exception error) {
            record(stage + "_failed", listen, played, error instanceof HttpStatus failure ? failure.status : 0);
            if (retry >= 4 || worker.isShutdown()) return;
            try {
                worker.schedule(() -> send(listen, duration, played, position, reportedAt, retry + 1),
                    3L << retry, TimeUnit.SECONDS);
            } catch (java.util.concurrent.RejectedExecutionException ignored) {
                // The playback service shut down before the retry could be queued.
            }
        }
    }

    private static final class HttpStatus extends IOException {
        final int status;
        HttpStatus(int status) { this.status = status; }
    }

    private JSONObject request(String path, String token, String body, String contentType) throws Exception {
        JSONObject headers = new JSONObject().put("Authorization", "OAuth " + token)
            .put("X-Yandex-Music-Client", "YandexMusicDesktopAppWindows/5.13.2");
        JSONObject options = new JSONObject().put("headers", headers);
        if (body != null) {
            headers.put("Content-Type", contentType);
            options.put("method", "POST").put("body", body);
        }
        JSONObject reply = api.request(API + path, options);
        if (!reply.optBoolean("ok")) throw new HttpStatus(reply.optInt("status"));
        return new JSONObject(reply.getString("body"));
    }

    private static String form(String... fields) throws Exception {
        StringBuilder body = new StringBuilder();
        for (int index = 0; index < fields.length; index += 2) {
            if (index > 0) body.append('&');
            body.append(fields[index]).append('=').append(URLEncoder.encode(fields[index + 1], "UTF-8"));
        }
        return body.toString();
    }

    void close() {
        transition();
        worker.shutdown();
    }
}
