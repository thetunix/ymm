package com.ymm.music;

import android.app.Activity;
import android.app.Application;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
public final class YmmApplication extends Application implements Application.ActivityLifecycleCallbacks {
    private final ExecutorService updates = Executors.newSingleThreadExecutor();
    private Uri pendingUpdate;

    @Override public void onCreate() {
        super.onCreate();
        registerActivityLifecycleCallbacks(this);
    }

    @Override public void onActivityCreated(Activity activity, Bundle state) {
        if (!(activity instanceof MainActivity)) return;
        WindowCompat.setDecorFitsSystemWindows(activity.getWindow(), false);
        activity.getWindow().setStatusBarColor(Color.TRANSPARENT);
        activity.getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 28) activity.getWindow().setNavigationBarDividerColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 29) {
            activity.getWindow().setStatusBarContrastEnforced(false);
            activity.getWindow().setNavigationBarContrastEnforced(false);
        }
        WindowCompat.getInsetsController(activity.getWindow(), activity.getWindow().getDecorView())
                .setAppearanceLightNavigationBars(false);

    }

    private static JSONArray insets(WebView web, WindowInsetsCompat windowInsets, boolean buttons) {
        Insets values = windowInsets == null ? Insets.NONE : windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
        float density = web.getResources().getDisplayMetrics().density;
        JSONArray result = new JSONArray();
        try {
            result.put(values.top / density).put(values.bottom / density)
                    .put(values.left / density).put(values.right / density).put(buttons);
        } catch (org.json.JSONException ignored) {}
        return result;
    }

    void configure(MainActivity activity, WebView web, ButtonNavigationFrame frame) {
        web.setBackgroundColor(Color.rgb(12, 12, 12));
        frame.onInsets = remaining ->
                web.evaluateJavascript("window.ymmPlatform?.setInsets(" + insets(web, remaining, frame.hasButtonArea()) + ")", null);
        ViewCompat.requestApplyInsets(frame);
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        WebViewCompat.addWebMessageListener(web, "ymmNativePlatform", Collections.singleton(MainActivity.ORIGIN),
                (view, message, origin, mainFrame, reply) -> {
                    if (!mainFrame || !MainActivity.ORIGIN.equals(origin.toString().replaceAll("/$", ""))) return;
                    try {
                        JSONObject request = new JSONObject(message.getData());
                        String id = request.getString("id"), command = request.getString("command");
                        if (command.equals("navBackdrop")) {
                            frame.refresh();
                            return; // one-way, no pending JS timer
                        }
                        if (command.equals("historyDiagnostics")) {
                            send(reply, id, new JSONObject().put("ok", true).put("events", ListeningHistory.diagnostics()));
                            return;
                        }
                        if (command.equals("insets")) {
                            reply.postMessage(new JSONObject().put("id", id).put("ok", true)
                                    .put("insets", insets(web, frame.remainingInsets(), frame.hasButtonArea())).toString());
                            return;
                        }
                        if (!ReleaseUpdate.handle(activity, updates, command, request, percent ->
                                activity.runOnUiThread(() -> sendProgress(reply, id, percent)), result ->
                                activity.runOnUiThread(() -> send(reply, id, result)), error ->
                                activity.runOnUiThread(() -> failure(reply, id, error.getMessage())))) {
                            failure(reply, id, "Неизвестная команда");
                        }
                    } catch (Exception ignored) {}
                });
    }

    private static void send(androidx.webkit.JavaScriptReplyProxy reply, String id, JSONObject result) {
        try { reply.postMessage(result.put("id", id).toString()); } catch (Exception ignored) {}
    }
    private static void sendProgress(androidx.webkit.JavaScriptReplyProxy reply, String id, int percent) {
        try { send(reply, id, new JSONObject().put("progress", percent)); } catch (org.json.JSONException ignored) {}
    }
    private static void failure(androidx.webkit.JavaScriptReplyProxy reply, String id, String message) {
        try { send(reply, id, new JSONObject().put("ok", false).put("error", message)); } catch (Exception ignored) {}
    }

    @Override public void onActivityStarted(Activity activity) {}
    void requestUpdatePermission(MainActivity activity, Uri uri) {
        pendingUpdate = uri;
        try {
            activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.fromParts("package", activity.getPackageName(), null)));
        } catch (RuntimeException error) {
            pendingUpdate = null;
            throw error;
        }
    }

    @Override public void onActivityResumed(Activity activity) {
        if (!(activity instanceof MainActivity main) || pendingUpdate == null) return;
        Uri uri = pendingUpdate;
        pendingUpdate = null;
        boolean launched = false;
        try {
            if (main.getPackageManager().canRequestPackageInstalls()) {
                ReleaseUpdate.openInstaller(main, uri);
                launched = true;
            }
        } catch (ActivityNotFoundException | SecurityException ignored) {}
        WebView web = main.web;
        if (web != null && web.getUrl() != null && web.getUrl().startsWith(MainActivity.ORIGIN + "/")) {
            web.evaluateJavascript("document.dispatchEvent(new CustomEvent('ymm-update-permission',{detail:"
                    + launched + "}))", null);
        }
    }
    @Override public void onActivityPaused(Activity activity) {}
    @Override public void onActivityStopped(Activity activity) {}
    @Override public void onActivitySaveInstanceState(Activity activity, Bundle state) {}
    @Override public void onActivityDestroyed(Activity activity) {}
}
