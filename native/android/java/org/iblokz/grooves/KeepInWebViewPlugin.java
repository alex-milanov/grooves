package org.iblokz.grooves;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.webkit.WebView;
import com.getcapacitor.CapConfig;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * HMR ↔ static must recreate the Activity when Cap live-reload is involved.
 * Document-start JS is bound to the Bridge appUrl origin; after a static
 * recreate that origin is https://localhost, so loadUrl(LAN) gets a page
 * without Cap plugins (KeepInWebView.loadStatic "missing").
 */
@CapacitorPlugin(name = "KeepInWebView")
public class KeepInWebViewPlugin extends Plugin {

    public static final String PREFS = "grooves.loadmode";
    public static final String KEY_PREFER_STATIC = "preferStatic";
    public static final String KEY_HMR_URL = "hmrUrl";

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        String scheme = url.getScheme();
        if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
            return false;
        }
        return null;
    }

    @PluginMethod
    public void getHmrUrl(PluginCall call) {
        String url = prefs().getString(KEY_HMR_URL, "");
        JSObject ret = new JSObject();
        ret.put("url", url != null ? url : "");
        call.resolve(ret);
    }

    @PluginMethod
    public void setHmrUrl(PluginCall call) {
        String url = call.getString("url", "");
        SharedPreferences.Editor ed = prefs().edit();
        if (url == null || url.isEmpty()) {
            ed.remove(KEY_HMR_URL);
        } else {
            ed.putString(KEY_HMR_URL, url);
        }
        ed.apply();
        call.resolve();
    }

    @PluginMethod
    public void navigate(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("url required");
            return;
        }
        Uri parsed = Uri.parse(url);
        String scheme = parsed.getScheme();
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
            call.reject("only http(s) urls");
            return;
        }

        prefs().edit().putBoolean(KEY_PREFER_STATIC, false).putString(KEY_HMR_URL, url).apply();

        // Live-reload APK: assets still have server.url — recreate so Cap reinjects
        // the bridge for that origin. Plain loadUrl after a static session leaves
        // the WebView without plugins.
        CapConfig assetConfig = CapConfig.loadDefault(getContext());
        boolean liveReloadApk = assetConfig.getServerUrl() != null && !assetConfig.getServerUrl().isEmpty();

        bridge
            .getActivity()
            .runOnUiThread(() -> {
                if (liveReloadApk) {
                    call.resolve();
                    bridge.getActivity().recreate();
                    return;
                }
                WebView webView = bridge.getWebView();
                if (webView == null) {
                    call.reject("WebView missing");
                    return;
                }
                webView.loadUrl(url);
                call.resolve();
            });
    }

    @PluginMethod
    public void loadStatic(PluginCall call) {
        String hmrUrl = call.getString("hmrUrl", "");
        SharedPreferences.Editor ed = prefs().edit().putBoolean(KEY_PREFER_STATIC, true);
        if (hmrUrl != null && !hmrUrl.isEmpty()) {
            ed.putString(KEY_HMR_URL, hmrUrl);
        }
        ed.apply();

        bridge
            .getActivity()
            .runOnUiThread(() -> {
                call.resolve();
                bridge.getActivity().recreate();
            });
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
