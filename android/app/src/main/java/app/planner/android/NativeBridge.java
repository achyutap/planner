package app.planner.android;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * window.PlannerNative in the website (only inside the app). The website's Settings page uses it to show
 * whether alarms will ring, fix what's missing, and pick the sound. See src/native.ts.
 */
final class NativeBridge {
    private final MainActivity a;

    NativeBridge(MainActivity a) { this.a = a; }

    /** Everything that decides whether alarms will ring, plus sync state. */
    @JavascriptInterface
    public String status() {
        try {
            Context c = a.getApplicationContext();
            Prefs p = new Prefs(c);
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            AlarmManager am = c.getSystemService(AlarmManager.class);
            PowerManager pm = c.getSystemService(PowerManager.class);
            AudioManager au = c.getSystemService(AudioManager.class);
            Notifs.ensureChannels(c);
            NotificationChannel ring = nm.getNotificationChannel(Notifs.CH_RING);

            JSONObject o = new JSONObject();
            o.put("version", a.versionName());
            o.put("maker", Build.MANUFACTURER);
            o.put("model", Build.MODEL);
            o.put("android", Build.VERSION.RELEASE);
            o.put("notifications", nm.areNotificationsEnabled());
            o.put("ringChannel", ring == null || ring.getImportance() != NotificationManager.IMPORTANCE_NONE);
            o.put("exact", AlarmScheduler.canExact(am));
            o.put("battery", pm.isIgnoringBatteryOptimizations(c.getPackageName()));
            o.put("aggressiveMaker", Oem.aggressive());
            o.put("alarmVolume", au.getStreamVolume(AudioManager.STREAM_ALARM));
            o.put("alarmVolumeMax", au.getStreamMaxVolume(AudioManager.STREAM_ALARM));
            o.put("dndOn", nm.getCurrentInterruptionFilter() > NotificationManager.INTERRUPTION_FILTER_ALL);
            o.put("ringerMode", au.getRingerMode()); // 0 silent, 1 vibrate, 2 normal
            o.put("lastSync", p.lastSync());
            o.put("lastError", p.lastError());
            o.put("signedOut", p.signedOut());

            JSONArray sch = new JSONArray(p.scheduled());
            long now = System.currentTimeMillis();
            int upcoming = 0;
            JSONObject next = null;
            for (int i = 0; i < sch.length(); i++) {
                JSONObject it = sch.getJSONObject(i);
                if (it.optLong("at") <= now) continue;
                upcoming++;
                if (next == null) next = new JSONObject()
                    .put("at", it.optLong("at")).put("title", it.optString("title"))
                    .put("rings", p.rings(it.optString("kind")));
            }
            o.put("scheduled", upcoming);
            o.put("next", next == null ? JSONObject.NULL : next);
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    @JavascriptInterface
    public String prefs() {
        try { return new Prefs(a).toJson().toString(); } catch (Exception e) { return "{}"; }
    }

    @JavascriptInterface
    public void setPrefs(String json) {
        try {
            Prefs p = new Prefs(a);
            boolean wasOn = p.enabled();
            p.update(new JSONObject(json));
            if (p.enabled() != wasOn) AlarmScheduler.syncAsync(a);
        } catch (Exception ignored) {}
    }

    /** Re-read the plan now (the website calls this after every change). */
    @JavascriptInterface
    public void sync() {
        AlarmScheduler.syncAsync(a);
    }

    @JavascriptInterface
    public void test() {
        a.runOnUiThread(() -> {
            try { AlarmService.test(a); } catch (Exception ignored) {}
        });
    }

    /** Plays a sound for a few seconds so the user can hear it. Empty = the chosen sound. */
    @JavascriptInterface
    public void preview(String sound) {
        a.runOnUiThread(() -> {
            String s = sound == null || sound.isEmpty() ? new Prefs(a).sound() : sound;
            if (s.startsWith("builtin:") || "system".equals(s) || s.equals(new Prefs(a).sound())) Sounds.preview(a, s);
        });
    }

    /** Stops a preview early (the user tapped somewhere else). */
    @JavascriptInterface
    public void stopPreview() {
        a.runOnUiThread(Sounds::stopPreview);
    }

    /** "ringtone": pick one of the phone's sounds. "file": pick any audio file. */
    @JavascriptInterface
    public void pickSound(String how) {
        a.runOnUiThread(() -> {
            if ("file".equals(how)) a.pickSoundFile(); else a.pickRingtone();
        });
    }

    /** Opens the screen that fixes one thing. */
    @JavascriptInterface
    public void open(String what) {
        a.runOnUiThread(() -> {
            String pkg = a.getPackageName();
            switch (what == null ? "" : what) {
                case "notifications":
                    a.requestNotifications();
                    break;
                case "channel":
                    a.startSafely(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, pkg).putExtra(Settings.EXTRA_CHANNEL_ID, Notifs.CH_RING));
                    break;
                case "exact":
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        a.startSafely(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + pkg)));
                    }
                    break;
                case "battery":
                    try {
                        a.startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + pkg)));
                    } catch (Exception e) {
                        a.startSafely(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                    }
                    break;
                case "autostart":
                    Oem.openAutostart(a);
                    break;
                case "volume": // shows the alarm volume slider
                    a.getSystemService(AudioManager.class)
                        .adjustStreamVolume(AudioManager.STREAM_ALARM, AudioManager.ADJUST_SAME, AudioManager.FLAG_SHOW_UI);
                    break;
                case "dnd":
                    try {
                        a.startActivity(new Intent("android.settings.ZEN_MODE_SETTINGS"));
                    } catch (Exception e) {
                        a.startSafely(new Intent(Settings.ACTION_SOUND_SETTINGS));
                    }
                    break;
                case "guide":
                    a.openExternal(Oem.guideUrl());
                    break;
                default:
                    Oem.openAppSettings(a);
            }
        });
    }

    /** Saves text (e.g. a backup) where the user picks: web downloads don't work inside an app. */
    @JavascriptInterface
    public void saveFile(String name, String mime, String text) {
        a.runOnUiThread(() -> a.saveFile(name, mime, text));
    }

    @JavascriptInterface
    public void openExternal(String url) {
        if (url != null && url.startsWith("https://")) a.runOnUiThread(() -> a.openExternal(url));
    }
}
