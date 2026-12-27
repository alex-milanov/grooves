package audio.grooves.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Foreground media service: keeps playback alive with the screen locked and
 * publishes shade / lock-screen play, pause, and stop controls.
 */
public class PlaybackService extends Service {

    public static final String ACTION_PLAY = "audio.grooves.app.PLAYBACK_PLAY";
    public static final String ACTION_PAUSE = "audio.grooves.app.PLAYBACK_PAUSE";
    public static final String ACTION_STOP = "audio.grooves.app.PLAYBACK_STOP";
    public static final String EXTRA_PLAYING = "playing";

    private static final String CHANNEL_ID = "grooves-playback";
    private static final int NOTIFICATION_ID = 23;
    private static volatile boolean running = false;
    private static volatile boolean playing = false;
    private static TransportListener listener;

    public interface TransportListener {
        void onTransportAction(String action);
    }

    private PowerManager.WakeLock wakeLock;
    private MediaSession mediaSession;

    public static boolean isRunning() {
        return running;
    }

    public static void setTransportListener(TransportListener next) {
        listener = next;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        mediaSession = new MediaSession(this, "Grooves");
        mediaSession.setCallback(
            new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    dispatch("play");
                }

                @Override
                public void onPause() {
                    dispatch("pause");
                }

                @Override
                public void onStop() {
                    dispatch("stop");
                }
            }
        );
        mediaSession.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_PLAY.equals(action)) {
            dispatch("play");
            return START_NOT_STICKY;
        }
        if (ACTION_PAUSE.equals(action)) {
            dispatch("pause");
            return START_NOT_STICKY;
        }
        if (ACTION_STOP.equals(action)) {
            dispatch("stop");
            return START_NOT_STICKY;
        }

        if (intent != null && intent.hasExtra(EXTRA_PLAYING)) {
            playing = intent.getBooleanExtra(EXTRA_PLAYING, true);
        } else if (!running) {
            playing = true;
        }

        createChannel();
        publishSession();
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
        if (playing) acquireWakeLock();
        else releaseWakeLock();
        running = true;
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        playing = false;
        releaseWakeLock();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        stopForeground(true);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void dispatch(String action) {
        TransportListener current = listener;
        if (current != null) current.onTransportAction(action);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Playback",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Grooves playback controls");
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    private void publishSession() {
        if (mediaSession == null) return;
        mediaSession.setMetadata(
            new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, "Grooves")
                .putString(MediaMetadata.METADATA_KEY_ARTIST, "Session")
                .putString(MediaMetadata.METADATA_KEY_ALBUM, "Grooves")
                .build()
        );
        long actions =
            PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_STOP;
        mediaSession.setPlaybackState(
            new PlaybackState.Builder()
                .setActions(actions)
                .setState(
                    playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                    PlaybackState.PLAYBACK_POSITION_UNKNOWN,
                    playing ? 1f : 0f
                )
                .build()
        );
        mediaSession.setActive(true);
    }

    private Notification buildNotification() {
        Intent launch = new Intent(this, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent content = PendingIntent.getActivity(this, 0, launch, pendingFlags());

        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);
        builder
            .setContentTitle("Grooves")
            .setContentText(playing ? "Playing" : "Paused")
            .setSmallIcon(
                playing ? android.R.drawable.ic_media_play : android.R.drawable.ic_media_pause
            )
            .setContentIntent(content)
            .setOngoing(playing)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setShowWhen(false);

        if (playing) {
            builder.addAction(
                android.R.drawable.ic_media_pause,
                "Pause",
                serviceAction(ACTION_PAUSE, 1)
            );
        } else {
            builder.addAction(
                android.R.drawable.ic_media_play,
                "Play",
                serviceAction(ACTION_PLAY, 2)
            );
        }
        builder.addAction(
            android.R.drawable.ic_menu_close_clear_cancel,
            "Stop",
            serviceAction(ACTION_STOP, 3)
        );

        Notification.MediaStyle style = new Notification.MediaStyle().setShowActionsInCompactView(0, 1);
        if (mediaSession != null) {
            style.setMediaSession(mediaSession.getSessionToken());
        }
        builder.setStyle(style);

        if (Build.VERSION.SDK_INT >= 21) {
            builder.setVisibility(Notification.VISIBILITY_PUBLIC);
        }
        return builder.build();
    }

    private PendingIntent serviceAction(String action, int requestCode) {
        Intent intent = new Intent(this, PlaybackService.class);
        intent.setAction(action);
        return PendingIntent.getService(this, requestCode, intent, pendingFlags());
    }

    private int pendingFlags() {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return flags;
    }

    private void acquireWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) return;
        PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
        if (power == null) return;
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "grooves:playback");
        wakeLock.setReferenceCounted(false);
        wakeLock.acquire();
    }

    private void releaseWakeLock() {
        if (wakeLock == null) return;
        if (wakeLock.isHeld()) wakeLock.release();
        wakeLock = null;
    }
}
