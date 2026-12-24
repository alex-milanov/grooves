package audio.grooves.app;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Build;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * 16-bit PCM capture for USB headsets whose HAL leaves float WebView buffers
 * unconverted. AudioRecord reads shorts; this plugin scales them to float and
 * streams little-endian float32 chunks to JS.
 */
@CapacitorPlugin(
    name = "PcmCapture",
    permissions = {
        @Permission(
            alias = "mic",
            strings = { Manifest.permission.RECORD_AUDIO }
        )
    }
)
public class PcmCapturePlugin extends Plugin {

    private static final int[] SAMPLE_RATES = { 48000, 44100, 16000 };

    private final Object lock = new Object();
    private AudioRecord recorder;
    private Thread captureThread;
    private volatile boolean running;
    private int sampleRate;
    private int channelCount;
    private int bufferFrames;
    private int readFrames;

    @PluginMethod
    public void start(PluginCall call) {
        if (
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            call.reject("RECORD_AUDIO not granted");
            return;
        }

        int requestedRate = call.getInt("sampleRate", 48000);
        int requestedChannels = call.getInt("channelCount", 1);
        if (requestedChannels != 2) requestedChannels = 1;

        synchronized (lock) {
            stopLocked();
            try {
                startLocked(requestedRate, requestedChannels);
            } catch (Exception err) {
                stopLocked();
                call.reject(err.getMessage() != null ? err.getMessage() : "AudioRecord start failed");
                return;
            }
        }

        JSObject ret = new JSObject();
        ret.put("sampleRate", sampleRate);
        ret.put("channelCount", channelCount);
        ret.put("bufferFrames", bufferFrames);
        ret.put("readFrames", readFrames);
        call.resolve(ret);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        synchronized (lock) {
            stopLocked();
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (lock) {
            stopLocked();
        }
        super.handleOnDestroy();
    }

    private void startLocked(int requestedRate, int requestedChannels) {
        AudioRecord next = openRecorder(requestedRate, requestedChannels);
        if (next == null && requestedChannels == 2) {
            next = openRecorder(requestedRate, 1);
        }
        if (next == null) {
            throw new IllegalStateException("AudioRecord could not open PCM_16BIT capture");
        }

        recorder = next;
        preferUsbInput(recorder);
        recorder.startRecording();
        if (recorder.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
            throw new IllegalStateException("AudioRecord did not enter RECORDSTATE_RECORDING");
        }

        running = true;
        final AudioRecord active = recorder;
        readFrames = Math.max(256, sampleRate / 100);
        captureThread =
            new Thread(
                () -> pump(active, readFrames),
                "grooves-pcm-capture"
            );
        captureThread.start();
    }

    private AudioRecord openRecorder(int requestedRate, int channels) {
        int channelConfig =
            channels == 2 ? AudioFormat.CHANNEL_IN_STEREO : AudioFormat.CHANNEL_IN_MONO;
        int[] rates = ratesFor(requestedRate);
        for (int rate : rates) {
            int minBytes =
                AudioRecord.getMinBufferSize(rate, channelConfig, AudioFormat.ENCODING_PCM_16BIT);
            if (minBytes <= 0) continue;
            // Keep the capture buffer near the platform minimum so loop punch-in
            // is not delayed by tens of extra milliseconds.
            int bufferBytes = Math.max(minBytes, rate * channels * 2 / 50);
            AudioRecord candidate = null;
            try {
                candidate =
                    new AudioRecord(
                        MediaRecorder.AudioSource.MIC,
                        rate,
                        channelConfig,
                        AudioFormat.ENCODING_PCM_16BIT,
                        bufferBytes
                    );
                if (candidate.getState() == AudioRecord.STATE_INITIALIZED) {
                    sampleRate = rate;
                    channelCount = channels;
                    bufferFrames = bufferBytes / Math.max(1, channels * 2);
                    return candidate;
                }
            } catch (Exception ignored) {
                /* try the next rate */
            }
            if (candidate != null) candidate.release();
        }
        return null;
    }

    private int[] ratesFor(int requestedRate) {
        int[] rates = new int[SAMPLE_RATES.length + 1];
        rates[0] = requestedRate > 0 ? requestedRate : SAMPLE_RATES[0];
        int n = 1;
        for (int rate : SAMPLE_RATES) {
            if (rate == rates[0]) continue;
            rates[n++] = rate;
        }
        if (n == rates.length) return rates;
        int[] trimmed = new int[n];
        System.arraycopy(rates, 0, trimmed, 0, n);
        return trimmed;
    }

    /** Route capture to a USB headset when the default mic is still the phone. */
    private void preferUsbInput(AudioRecord record) {
        if (Build.VERSION.SDK_INT < 23) return;
        AudioManager audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (audio == null) return;
        AudioDeviceInfo[] devices = audio.getDevices(AudioManager.GET_DEVICES_INPUTS);
        AudioDeviceInfo usb = null;
        for (AudioDeviceInfo device : devices) {
            int type = device.getType();
            if (type == AudioDeviceInfo.TYPE_USB_HEADSET || type == AudioDeviceInfo.TYPE_USB_DEVICE) {
                usb = device;
                break;
            }
        }
        if (usb != null) record.setPreferredDevice(usb);
    }

    private void pump(AudioRecord active, int framesPerRead) {
        short[] pcm = new short[framesPerRead * Math.max(1, channelCount)];
        ByteBuffer bytes = ByteBuffer.allocate(pcm.length * 4).order(ByteOrder.LITTLE_ENDIAN);
        while (running && recorder == active) {
            int read = active.read(pcm, 0, pcm.length);
            if (read <= 0) continue;
            bytes.clear();
            for (int i = 0; i < read; i++) {
                bytes.putFloat(pcm[i] / 32768f);
            }
            JSObject event = new JSObject();
            event.put("sampleRate", sampleRate);
            event.put("channelCount", channelCount);
            event.put("frames", read / Math.max(1, channelCount));
            event.put("pcm", Base64.encodeToString(bytes.array(), 0, read * 4, Base64.NO_WRAP));
            notifyListeners("pcm", event);
        }
    }

    private void stopLocked() {
        running = false;
        AudioRecord active = recorder;
        recorder = null;
        if (active != null) {
            try {
                active.stop();
            } catch (Exception ignored) {
                /* already stopped */
            }
        }
        Thread thread = captureThread;
        captureThread = null;
        if (thread != null) {
            try {
                thread.join(400);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
        }
        if (active != null) {
            try {
                active.release();
            } catch (Exception ignored) {
                /* already released */
            }
        }
    }
}
