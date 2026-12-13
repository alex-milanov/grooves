package org.iblokz.grooves;

import android.Manifest;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Android runtime mic permissions for Cap WebView getUserMedia.
 * BridgeWebChromeClient also needs MODIFY_AUDIO_SETTINGS declared in the
 * manifest when granting android.webkit.resource.AUDIO_CAPTURE.
 */
@CapacitorPlugin(
    name = "MicPermission",
    permissions = {
        @Permission(
            alias = "mic",
            strings = {
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.MODIFY_AUDIO_SETTINGS
            }
        )
    }
)
public class MicPermissionPlugin extends Plugin {

    @PluginMethod
    public void check(PluginCall call) {
        resolveGranted(call);
    }

    @PluginMethod
    public void request(PluginCall call) {
        if (getPermissionState("mic") == PermissionState.GRANTED) {
            resolveGranted(call);
            return;
        }
        requestPermissionForAlias("mic", call, "onMicResult");
    }

    @PermissionCallback
    private void onMicResult(PluginCall call) {
        resolveGranted(call);
    }

    private void resolveGranted(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("mic") == PermissionState.GRANTED);
        call.resolve(ret);
    }
}
