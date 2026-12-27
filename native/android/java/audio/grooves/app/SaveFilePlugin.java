package audio.grooves.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Save or share an export. WebView blob downloads never reach shared storage,
 * so JS streams bytes here. Save opens the Storage Access Framework picker;
 * share opens the Android chooser (Localsend, Telegram, Drive, …).
 */
@CapacitorPlugin(name = "SaveFile")
public class SaveFilePlugin extends Plugin {

    private static final long SHARE_CACHE_MS = 60 * 60 * 1000;

    private File pendingFile;
    private String pendingName;

    @PluginMethod
    public void begin(PluginCall call) {
        String filename = call.getString("filename", "project.bin");
        try {
            clearPending();
            File dir = savesDir();
            cleanOldShareFiles(dir);
            pendingFile = new File(dir, "pending-" + System.currentTimeMillis());
            pendingName = filename;
            new FileOutputStream(pendingFile).close();
            call.resolve();
        } catch (Exception e) {
            clearPending();
            call.reject("Could not start save", e);
        }
    }

    @PluginMethod
    public void append(PluginCall call) {
        String data = call.getString("data");
        if (pendingFile == null || data == null) {
            call.reject("No save in progress");
            return;
        }
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            try (FileOutputStream out = new FileOutputStream(pendingFile, true)) {
                out.write(bytes);
            }
            call.resolve();
        } catch (Exception e) {
            clearPending();
            call.reject("Could not write save chunk", e);
        }
    }

    @PluginMethod
    public void finish(PluginCall call) {
        if (pendingFile == null || !pendingFile.exists()) {
            call.reject("No save in progress");
            return;
        }
        String mime = call.getString("mimeType", "application/octet-stream");
        String filename = call.getString("filename", pendingName);
        String action = call.getString("action", "save");
        if ("share".equals(action)) {
            sharePending(call, filename, mime);
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime);
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        startActivityForResult(call, intent, "onCreateDocument");
    }

    @ActivityCallback
    private void onCreateDocument(PluginCall call, ActivityResult result) {
        if (call == null) {
            clearPending();
            return;
        }
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            clearPending();
            JSObject ret = new JSObject();
            ret.put("saved", false);
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        Uri uri = result.getData().getData();
        if (uri == null || pendingFile == null) {
            clearPending();
            call.reject("No destination chosen");
            return;
        }
        try (
            InputStream in = new FileInputStream(pendingFile);
            OutputStream out = getContext().getContentResolver().openOutputStream(uri, "w")
        ) {
            if (out == null) {
                throw new Exception("Could not open destination");
            }
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            out.flush();
            JSObject ret = new JSObject();
            ret.put("saved", true);
            ret.put("uri", uri.toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not write file", e);
        } finally {
            clearPending();
        }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        clearPending();
        call.resolve();
    }

    private void sharePending(PluginCall call, String filename, String mime) {
        try {
            File shareFile = namedShareFile(filename);
            if (pendingFile != null && !pendingFile.equals(shareFile)) {
                if (shareFile.exists() && !shareFile.delete()) {
                    throw new Exception("Could not replace previous share file");
                }
                if (!pendingFile.renameTo(shareFile)) {
                    copyFile(pendingFile, shareFile);
                    pendingFile.delete();
                }
            }
            pendingFile = null;
            pendingName = null;

            Uri uri =
                FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    shareFile
                );
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.putExtra(Intent.EXTRA_SUBJECT, filename);
            send.setClipData(ClipData.newRawUri(filename, uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "Share " + filename);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);

            JSObject ret = new JSObject();
            ret.put("saved", true);
            ret.put("shared", true);
            ret.put("uri", uri.toString());
            call.resolve(ret);
        } catch (Exception e) {
            clearPending();
            call.reject("Could not share file", e);
        }
    }

    private File savesDir() throws Exception {
        File dir = new File(getContext().getCacheDir(), "saves");
        if (!dir.exists() && !dir.mkdirs()) {
            throw new Exception("Could not create save cache");
        }
        return dir;
    }

    private File namedShareFile(String filename) throws Exception {
        String safe = filename == null ? "project.bin" : filename.replaceAll("[\\\\/]+", "_").trim();
        if (safe.isEmpty()) safe = "project.bin";
        return new File(savesDir(), safe);
    }

    private void cleanOldShareFiles(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return;
        long cutoff = System.currentTimeMillis() - SHARE_CACHE_MS;
        for (File file : files) {
            if (file.lastModified() < cutoff) {
                file.delete();
            }
        }
    }

    private void copyFile(File from, File to) throws Exception {
        try (InputStream in = new FileInputStream(from); OutputStream out = new FileOutputStream(to)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
        }
    }

    private void clearPending() {
        if (pendingFile != null && pendingFile.exists()) {
            pendingFile.delete();
        }
        pendingFile = null;
        pendingName = null;
    }
}
