package audio.grooves.app;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * JS bridge for the media-playback foreground service.
 * Start from a play tap while the activity is visible (Android 12+).
 */
@CapacitorPlugin(
    name = "PlaybackService",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class PlaybackServicePlugin extends Plugin {

    @Override
    public void load() {
        PlaybackService.setTransportListener(
            action -> {
                JSObject data = new JSObject();
                data.put("action", action);
                notifyListeners("transport", data);
            }
        );
    }

    @Override
    protected void handleOnDestroy() {
        PlaybackService.setTransportListener(null);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void start(PluginCall call) {
        startOrUpdate(call, true);
    }

    @PluginMethod
    public void update(PluginCall call) {
        startOrUpdate(call, false);
    }

    private void startOrUpdate(PluginCall call, boolean allowStart) {
        boolean playing = Boolean.TRUE.equals(call.getBoolean("playing", true));
        if (!allowStart && !PlaybackService.isRunning()) {
            call.resolve();
            return;
        }
        Intent intent = new Intent(getContext(), PlaybackService.class);
        intent.putExtra(PlaybackService.EXTRA_PLAYING, playing);
        if (Build.VERSION.SDK_INT >= 26) {
            ContextCompat.startForegroundService(getContext(), intent);
        } else {
            getContext().startService(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), PlaybackService.class));
        call.resolve();
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33) {
            resolveNotifications(call, true);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            resolveNotifications(call, true);
            return;
        }
        requestPermissionForAlias("notifications", call, "onNotificationsResult");
    }

    @PermissionCallback
    private void onNotificationsResult(PluginCall call) {
        resolveNotifications(call, getPermissionState("notifications") == PermissionState.GRANTED);
    }

    private void resolveNotifications(PluginCall call, boolean granted) {
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }
}
