package audio.grooves.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;

public class MainActivity extends BridgeActivity {

    private static final String[] ALLOW_NAVIGATION = new String[] {
        "*",
        "localhost",
        "127.0.0.1",
        "10.*.*.*",
        "172.*.*.*",
        "192.168.*.*",
    };

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(KeepInWebViewPlugin.class);
        registerPlugin(MicPermissionPlugin.class);
        registerPlugin(PcmCapturePlugin.class);
        registerPlugin(PlaybackServicePlugin.class);
        registerPlugin(SaveFilePlugin.class);

        SharedPreferences prefs = getSharedPreferences(KeepInWebViewPlugin.PREFS, MODE_PRIVATE);
        if (prefs.getBoolean(KeepInWebViewPlugin.KEY_PREFER_STATIC, false)) {
            // Do not CapConfig.loadDefault() — live-reload overwrites assets with
            // server.url only; reflection-clearing that field is brittle. Build a
            // clean local config so Cap injects the bridge for https://localhost.
            this.config =
                new CapConfig.Builder(this)
                    .setHostname("localhost")
                    .setAndroidScheme("https")
                    .setAllowNavigation(ALLOW_NAVIGATION)
                    .create();
        }

        super.onCreate(savedInstanceState);
        setNormalAudioMode();
    }

    @Override
    public void onResume() {
        super.onResume();
        setNormalAudioMode();
    }

    @Override
    public void onPause() {
        super.onPause();
        keepWebViewRunningIfPlaying();
    }

    @Override
    public void onStop() {
        super.onStop();
        keepWebViewRunningIfPlaying();
    }

    /** Capacitor KeepRunning leaves timers up; some WebViews still pause on lock. */
    private void keepWebViewRunningIfPlaying() {
        if (!PlaybackService.isRunning() || getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        webView.onResume();
        webView.resumeTimers();
    }

    private void setNormalAudioMode() {
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audio != null) {
            audio.setMode(AudioManager.MODE_NORMAL);
        }
    }
}
