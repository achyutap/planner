package app.planner.android;

import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Rings a reminder for a few seconds, then stops by itself and leaves the notification behind.
 *
 * Why it gets through silent mode and Do Not Disturb: the sound plays on Android's ALARM stream (the one
 * the Clock app uses). Silent / vibrate mode only mutes the ringer and notification streams, and Do Not
 * Disturb lets alarms through unless the user turned that off. If the alarm volume is below the chosen
 * minimum it is raised just for the ring and put back afterwards.
 */
public class AlarmService extends Service {
    static final String ACTION_RING = "app.planner.android.RING";
    static final String ACTION_TEST = "app.planner.android.TEST";
    static final String ACTION_STOP = "app.planner.android.STOP";
    private static final String TAG = "PlannerAlarms";

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable stopper = this::finish;
    /** Reminders shown during this ring, by notification id (several can fire in the same minute). */
    private final Map<Integer, JSONObject> shown = new LinkedHashMap<>();

    private MediaPlayer player;
    private Vibrator vibrator;
    private PowerManager.WakeLock wake;
    private int restoreVolume = -1;
    private boolean foreground;
    private int fgId;

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (ACTION_STOP.equals(action) || intent == null) { // Stop button / swipe (started with startService)
            finish();
            return START_NOT_STICKY;
        }
        JSONObject item;
        try {
            item = new JSONObject(intent.getStringExtra("item"));
        } catch (Exception e) {
            // Started with startForegroundService, so it must still go foreground before it can quit.
            if (!foreground) {
                goForeground(Notifs.idFor(placeholder()), placeholder());
                stopForeground(STOP_FOREGROUND_REMOVE);
                foreground = false;
            }
            if (player == null) stopSelf();
            return START_NOT_STICKY;
        }
        final boolean test = ACTION_TEST.equals(action);
        final int id = Notifs.idFor(item);
        shown.put(id, item);
        // Must go foreground within a few seconds of starting; show the reminder right away.
        goForeground(id, item);
        acquireWake();

        if (test) {
            ring();
        } else {
            // Quick check that the reminder still applies (e.g. the task was marked done on the laptop after
            // the last sync). Offline or slow: ring anyway.
            new Thread(() -> {
                boolean still = stillDue(item.optString("key"));
                main.post(() -> {
                    if (still) {
                        ring();
                    } else {
                        shown.remove(id);
                        getSystemService(NotificationManager.class).cancel(id);
                        if (shown.isEmpty() && player == null) finish();
                    }
                });
                AlarmScheduler.sync(getApplicationContext()); // refresh the rest while we're online
            }).start();
        }
        return START_NOT_STICKY;
    }

    /* ───────────── ringing ───────────── */

    private void ring() {
        Prefs p = new Prefs(this);
        main.removeCallbacks(stopper);
        main.postDelayed(stopper, p.durationSec() * 1000L);
        if (player != null) return; // already ringing: the newer reminder just extends it
        raiseVolume(p.minVolume());
        player = startPlayer(p.sound());
        if (p.vibrate()) vibrate();
    }

    private MediaPlayer startPlayer(String sound) {
        MediaPlayer mp = tryPlay(sound);
        if (mp == null && !"builtin:chime".equals(sound)) mp = tryPlay("builtin:chime"); // chosen file gone etc.
        return mp;
    }

    private MediaPlayer tryPlay(String sound) {
        MediaPlayer mp = new MediaPlayer();
        try {
            mp.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
            if (sound.startsWith("builtin:")) {
                int res = rawSound(sound.substring(8));
                try (AssetFileDescriptor fd = getResources().openRawResourceFd(res)) {
                    mp.setDataSource(fd.getFileDescriptor(), fd.getStartOffset(), fd.getLength());
                }
            } else {
                Uri uri = "system".equals(sound) ? systemAlarmUri() : Uri.parse(sound.replaceFirst("^uri:", ""));
                if (uri == null) throw new IllegalStateException("no system sound");
                mp.setDataSource(this, uri);
            }
            mp.setLooping(true);
            mp.prepare();
            mp.start();
            return mp;
        } catch (Exception e) {
            Log.w(TAG, "couldn't play " + sound, e);
            mp.release();
            return null;
        }
    }

    private Uri systemAlarmUri() {
        Uri u = RingtoneManager.getActualDefaultRingtoneUri(this, RingtoneManager.TYPE_ALARM);
        if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        return u;
    }

    static int rawSound(String name) {
        switch (name) {
            case "beep": return R.raw.beep;
            case "bell": return R.raw.bell;
            case "pulse": return R.raw.pulse;
            default: return R.raw.chime;
        }
    }

    private void raiseVolume(int minPercent) {
        if (minPercent <= 0) return;
        try {
            AudioManager am = getSystemService(AudioManager.class);
            int max = am.getStreamMaxVolume(AudioManager.STREAM_ALARM);
            int cur = am.getStreamVolume(AudioManager.STREAM_ALARM);
            int target = (int) Math.ceil(max * minPercent / 100.0);
            if (cur < target) {
                am.setStreamVolume(AudioManager.STREAM_ALARM, target, 0);
                restoreVolume = cur;
            }
        } catch (Exception e) { // some phones block volume changes in DND; ring at the current volume
            Log.w(TAG, "couldn't raise the alarm volume", e);
        }
    }

    private void vibrate() {
        try {
            vibrator = getSystemService(Vibrator.class);
            if (vibrator == null || !vibrator.hasVibrator()) return;
            VibrationEffect effect = VibrationEffect.createWaveform(new long[]{0, 600, 400}, 0);
            if (Build.VERSION.SDK_INT >= 33) {
                vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM));
            } else {
                vibrator.vibrate(effect, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
            }
        } catch (Exception e) {
            Log.w(TAG, "couldn't vibrate", e);
        }
    }

    /** Stops the sound, leaves the reminders as normal notifications, and ends the service. */
    private void finish() {
        main.removeCallbacks(stopper);
        if (player != null) {
            try { player.stop(); } catch (Exception ignored) {}
            player.release();
            player = null;
        }
        if (vibrator != null) { vibrator.cancel(); vibrator = null; }
        if (restoreVolume >= 0) {
            try { getSystemService(AudioManager.class).setStreamVolume(AudioManager.STREAM_ALARM, restoreVolume, 0); }
            catch (Exception ignored) {}
            restoreVolume = -1;
        }
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (foreground) {
            stopForeground(STOP_FOREGROUND_DETACH);
            foreground = false;
            if (!shown.containsKey(fgId)) nm.cancel(fgId); // its reminder turned out not to apply any more
        }
        for (Map.Entry<Integer, JSONObject> e : shown.entrySet()) {
            nm.notify(e.getKey(), Notifs.build(this, e.getValue(), false, true)); // quiet, swipeable copy
        }
        shown.clear();
        if (wake != null && wake.isHeld()) wake.release();
        stopSelf();
    }

    /* ───────────── helpers ───────────── */

    private void goForeground(int id, JSONObject item) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(id, Notifs.build(this, item, true, true), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(id, Notifs.build(this, item, true, true));
            }
            foreground = true;
            fgId = id;
        } catch (Exception e) { // not allowed right now: still show the reminder
            Log.w(TAG, "couldn't go foreground", e);
            getSystemService(NotificationManager.class).notify(id, Notifs.build(this, item, false, false));
        }
    }

    private static JSONObject placeholder() {
        JSONObject o = new JSONObject();
        try { o.put("key", "planner-stop").put("title", "Planner"); } catch (Exception ignored) {}
        return o;
    }

    private void acquireWake() {
        if (wake == null) {
            PowerManager pm = getSystemService(PowerManager.class);
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "planner:ring");
            wake.setReferenceCounted(false);
        }
        wake.acquire(90_000); // longest ring is 60 s; released early in finish()
    }

    /** True unless the server says this reminder no longer applies. Network trouble counts as "still due". */
    private static boolean stillDue(String key) {
        try {
            Api.Response r = Api.call("GET", "/api/alarms?hours=1", null, 2500);
            if (!r.ok()) return true;
            JSONArray items = new JSONObject(r.body).getJSONArray("items");
            for (int i = 0; i < items.length(); i++) {
                if (key.equals(items.getJSONObject(i).optString("key"))) return true;
            }
            return false;
        } catch (Exception e) {
            return true;
        }
    }

    @Override
    public void onDestroy() {
        main.removeCallbacks(stopper);
        if (player != null) { player.release(); player = null; }
        if (vibrator != null) vibrator.cancel();
        if (wake != null && wake.isHeld()) wake.release();
        super.onDestroy();
    }

    /** Starts a test ring now (from Settings). */
    static void test(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("key", "test-" + System.currentTimeMillis())
                .put("title", "Test alarm")
                .put("body", "If you can hear this on silent + Do Not Disturb, your reminders will ring too.")
                .put("kind", "pre")
                .put("at", System.currentTimeMillis())
                .put("url", "/#settings");
        } catch (Exception ignored) {}
        c.startForegroundService(new Intent(c, AlarmService.class).setAction(ACTION_TEST).putExtra("item", o.toString()));
    }
}
