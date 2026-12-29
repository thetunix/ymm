package com.ymm.music;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import androidx.core.content.FileProvider;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.concurrent.Executor;
import java.util.function.Consumer;
import javax.net.ssl.HttpsURLConnection;

@androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
final class ReleaseUpdate {
    private static final String REPO = "thetunix/ymm";
    private static final String NEXT_ID = "com.ymm.music.next";
    private static final String NEXT2_ID = "com.ymm.music.next2";
    private static final String NEXT_CERT = "52396e4246815913c92f2e10397aad875b6bed2b6fced27b6a8f2702ab8309c6";
    private static final String NEXT2_CERT = "b60e188b00edbe3a21c8c70dca1f2ff2582c2f8a0d66f4f7aa77d496a0dd5b30";
    private static final long MAX_APK = 100L * 1024 * 1024;
    private static final int BUFFER_SIZE = 64 * 1024;

    private ReleaseUpdate() {}

    static boolean handle(MainActivity activity, Executor executor, String command, JSONObject payload,
                          java.util.function.IntConsumer progress, Consumer<JSONObject> reply, Consumer<Exception> reject) {
        if (!command.equals("stageUpdate") && !command.equals("installUpdate")) return false;
        String version = payload.optString("version");
        String requestedTag = payload.optString("tag", "");
        executor.execute(() -> {
            try {
                boolean stage = command.equals("stageUpdate");
                File file = verifiedUpdate(activity, version, requestedTag, stage ? progress : ignored -> {});
                if (stage) {
                    reply.accept(new JSONObject().put("ok", true));
                    return;
                }
                activity.runOnUiThread(() -> {
                    try {
                        if (activity.isFinishing() || activity.isDestroyed()) throw new IOException("Откройте YMM, чтобы установить обновление");
                        Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".updates", file);
                        if (!activity.getPackageManager().canRequestPackageInstalls()) {
                            ((YmmApplication) activity.getApplication()).requestUpdatePermission(activity, uri);
                            reply.accept(new JSONObject().put("ok", true).put("permissionNeeded", true));
                            return;
                        }
                        openInstaller(activity, uri);
                        reply.accept(new JSONObject().put("ok", true));
                    } catch (Exception error) { reject.accept(error); }
                });
            } catch (Exception error) { reject.accept(error); }
        });
        return true;
    }

    static void openInstaller(MainActivity activity, Uri uri) {
        Intent install = new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(uri, "application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        activity.startActivity(install);
    }

    private static synchronized File verifiedUpdate(Context context, String version, String requestedTag, java.util.function.IntConsumer progress) throws Exception {
        if (!version.matches("\\d{1,5}\\.\\d{1,5}\\.\\d{1,5}")) throw new IOException("Неверная версия обновления");
        PackageManager manager = context.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo installed = manager.getPackageInfo(context.getPackageName(), flags);
        if (!newer(version, installed.versionName)) throw new IOException("Эта версия уже установлена");

        boolean next = NEXT_ID.equals(context.getPackageName());
        boolean next2 = NEXT2_ID.equals(context.getPackageName());
        if (!next && !next2 && !"com.ymm.music".equals(context.getPackageName())) throw new IOException("Неизвестный канал обновлений YMM");
        String name = "YMM-Music-v" + version + (next2 ? "-Android-Next2.apk" : next ? "-Android-Next.apk" : "-Android.apk");
        String tag = releaseTag(context.getPackageName(), version, requestedTag);
        String link = "https://github.com/" + REPO + "/releases/download/" + tag + "/" + name;
        JSONObject asset = releaseAsset(tag, next || (next2 && tag.startsWith("android-next2-v")), name, link);
        String digest = asset.optString("digest");
        long size = asset.optLong("size");
        if (!digest.matches("sha256:[a-f0-9]{64}") || size <= 0 || size > MAX_APK) {
            throw new IOException("У релиза нет проверяемой контрольной суммы APK");
        }

        File dir = new File(context.getCacheDir(), "updates");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Не удалось создать папку обновлений");
        File file = new File(dir, name);
        if (!file.isFile() || file.length() != size || !digest.equals(digest(file))) {
            File partial = File.createTempFile("update-", ".apk", dir);
            try {
                HttpsURLConnection download = connection(link, false);
                try (InputStream input = download.getInputStream(); FileOutputStream output = new FileOutputStream(partial)) {
                    byte[] buffer = new byte[BUFFER_SIZE];
                    long written = 0;
                    int previous = 0;
                    for (int n; (n = input.read(buffer)) != -1; ) {
                        written += n;
                        if (written > size) throw new IOException("Неверный размер APK");
                        output.write(buffer, 0, n);
                        int percent = (int) Math.min(99, written * 100 / size);
                        if (percent != previous) {
                            progress.accept(percent);
                            previous = percent;
                        }
                    }
                    if (written != size) throw new IOException("Загрузка APK прервалась");
                } finally { download.disconnect(); }
                if (!digest.equals(digest(partial))) throw new IOException("Контрольная сумма APK не совпала");
                verifyPackage(manager, installed, partial, version, flags);
                java.nio.file.Files.move(partial.toPath(), file.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            } finally { partial.delete(); }
        }
        verifyPackage(manager, installed, file, version, flags);
        return file;
    }

    // The web UI selects an exact published release. Native code independently
    // verifies its tag, stable/prerelease status, asset name/URL, digest, size,
    // app identity, version and pinned signing certificate; no arbitrary URL.
    static String releaseTag(String packageName, String version, String requestedTag) throws IOException {
        if (version == null || !version.matches("\\d{1,5}\\.\\d{1,5}\\.\\d{1,5}")) throw new IOException("Неверная версия обновления");
        if (NEXT2_ID.equals(packageName)) {
            String legacy = "android-next2-v" + version, combined = "v" + version;
            if (requestedTag == null || requestedTag.isEmpty()) return legacy; // old packaged WebView compatibility
            if (requestedTag.equals(combined) || requestedTag.equals(legacy)) return requestedTag;
        } else if (NEXT_ID.equals(packageName) || "com.ymm.music".equals(packageName)) {
            String expected = (NEXT_ID.equals(packageName) ? "android-next-v" : "v") + version;
            if (requestedTag == null || requestedTag.isEmpty() || requestedTag.equals(expected)) return expected;
        }
        throw new IOException("Неверный канал обновлений YMM");
    }

    private static JSONObject releaseAsset(String tag, boolean next, String name, String link) throws Exception {
        HttpsURLConnection request = connection("https://api.github.com/repos/" + REPO + "/releases/tags/" + tag, true);
        try (InputStream input = request.getInputStream(); ByteArrayOutputStream json = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            for (int n; (n = input.read(buffer)) != -1; ) {
                if (json.size() + n > 1024 * 1024) throw new IOException("Слишком большой ответ GitHub");
                json.write(buffer, 0, n);
            }
            JSONObject release = new JSONObject(new String(json.toByteArray(), StandardCharsets.UTF_8));
            if (release.has("draft") && !release.optBoolean("draft") && release.has("prerelease") && release.optBoolean("prerelease") == next && tag.equals(release.optString("tag_name"))) {
                JSONArray assets = release.getJSONArray("assets");
                for (int i = 0; i < assets.length(); i++) {
                    JSONObject asset = assets.getJSONObject(i);
                    if (name.equals(asset.optString("name")) && link.equals(asset.optString("browser_download_url")) && "uploaded".equals(asset.optString("state"))) return asset;
                }
            }
            throw new IOException("В релизе отсутствует APK");
        } finally { request.disconnect(); }
    }

    private static HttpsURLConnection connection(String address, boolean api) throws IOException {
        URL url = new URL(address);
        for (int attempt = 0; attempt < 5; attempt++) {
            String host = url.getHost();
            boolean allowed = api ? host.equals("api.github.com")
                    : host.equals("github.com") || host.equals("release-assets.githubusercontent.com") || host.equals("objects.githubusercontent.com");
            if (!allowed || !url.getProtocol().equals("https") || url.getUserInfo() != null || url.getPort() != -1) {
                throw new IOException("GitHub вернул неподдерживаемый адрес обновления");
            }
            HttpsURLConnection request = (HttpsURLConnection) url.openConnection();
            request.setInstanceFollowRedirects(false);
            request.setConnectTimeout(8000);
            request.setReadTimeout(15000);
            request.setRequestProperty("User-Agent", "YMM Music Android");
            request.setRequestProperty("Accept-Encoding", "identity");
            if (api) request.setRequestProperty("Accept", "application/vnd.github+json");
            int status = request.getResponseCode();
            if (status == 200) return request;
            String location = request.getHeaderField("Location");
            request.disconnect();
            if (status < 300 || status >= 400 || location == null) throw new IOException("Обновление недоступно (HTTP " + status + ")");
            url = new URL(url, location);
        }
        throw new IOException("Слишком много перенаправлений при обновлении");
    }

    private static void verifyPackage(PackageManager manager, PackageInfo installed, File file, String version, int flags) throws IOException {
        PackageInfo apk = manager.getPackageArchiveInfo(file.getPath(), flags);
        if (apk == null || !installed.packageName.equals(apk.packageName) || !version.equals(apk.versionName)
                || versionCode(apk) <= versionCode(installed)) throw new IOException("APK не подходит для обновления YMM");
        Signature[] have = signatures(installed), incoming = signatures(apk);
        if (have == null || have.length == 0 || incoming == null
                || !new HashSet<>(Arrays.asList(have)).equals(new HashSet<>(Arrays.asList(incoming)))) {
            throw new IOException("Подпись APK отличается от установленного YMM");
        }
        // Next 2 trusts the exact installed signer (checked above and by Android).
        // The separate owner-signed distribution is never an upgrade for the old
        // debug-signed package. Pin its original public certificate as well.
        if (NEXT2_ID.equals(installed.packageName)) {
            if (have.length != 1 || !NEXT2_CERT.equals(certDigest(have[0])))
                throw new IOException("YMM Next 2 certificate does not match the owner release certificate");
        } else if (NEXT_ID.equals(installed.packageName)) {
            if (have.length != 1 || !NEXT_CERT.equals(certDigest(have[0])))
                throw new IOException("Установленный YMM Next не имеет ожидаемой подписи владельца");
        }
    }

    private static String certDigest(Signature cert) throws IOException {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(cert.toByteArray());
            StringBuilder hex = new StringBuilder(64);
            for (byte b : digest) hex.append(String.format(Locale.ROOT, "%02x", b & 0xff));
            return hex.toString();
        } catch (Exception e) { throw new IOException("Не удалось проверить сертификат APK", e); }
    }

    private static Signature[] signatures(PackageInfo pack) {
        return Build.VERSION.SDK_INT >= 28 ? pack.signingInfo == null ? null : pack.signingInfo.getApkContentsSigners() : pack.signatures;
    }

    private static long versionCode(PackageInfo pack) {
        return Build.VERSION.SDK_INT >= 28 ? pack.getLongVersionCode() : pack.versionCode;
    }

    private static boolean newer(String available, String installed) {
        if (installed == null || !installed.matches("\\d{1,5}\\.\\d{1,5}\\.\\d{1,5}")) return false;
        String[] a = available.split("\\."), b = installed.split("\\.");
        for (int i = 0; i < 3; i++) {
            int difference = Integer.parseInt(a[i]) - Integer.parseInt(b[i]);
            if (difference != 0) return difference > 0;
        }
        return false;
    }

    private static String digest(File file) throws Exception {
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[BUFFER_SIZE];
            for (int n; (n = input.read(buffer)) != -1; ) sha.update(buffer, 0, n);
        }
        StringBuilder result = new StringBuilder("sha256:");
        for (byte value : sha.digest()) result.append(String.format(Locale.ROOT, "%02x", value & 255));
        return result.toString();
    }
}
