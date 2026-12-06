package app.planner.android;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

/** Loads an alarm sound on the ALARM stream, and plays short previews of it for the Settings screen. */
final class Sounds {
    private static final String TAG = "PlannerSounds";
    /** How long a preview plays. */
    static final long PREVIEW_MS = 4000;

    private static final Handler main = new Handler(Looper.getMainLooper());
    private static MediaPlayer preview;
    private static final Runnable stopPreview = Sounds::stopPreview;

    private Sounds() {}

    /** A started, looping player for `sound` (builtin:x, system, uri:...), or null if it can't play. */
    static MediaPlayer play(Context c, String sound, boolean loop) {
        MediaPlayer mp = new MediaPlayer();
        try {
            mp.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
            if (sound.startsWith("builtin:")) {
                int res = rawSound(sound.substring(8));
                try (AssetFileDescriptor fd = c.getResources().openRawResourceFd(res)) {
                    mp.setDataSource(fd.getFileDescriptor(), fd.getStartOffset(), fd.getLength());
                }
            } else {
                Uri uri = "system".equals(sound) ? systemAlarmUri(c) : Uri.parse(sound.replaceFirst("^uri:", ""));
                if (uri == null) throw new IllegalStateException("no system sound");
                mp.setDataSource(c, uri);
            }
            mp.setLooping(loop);
            mp.prepare();
            mp.start();
            return mp;
        } catch (Exception e) {
            Log.w(TAG, "couldn't play " + sound, e);
            mp.release();
            return null;
        }
    }

    /** Plays `sound` for a few seconds (stops any earlier preview first). Call on the main thread. */
    static void preview(Context c, String sound) {
        stopPreview();
        preview = play(c.getApplicationContext(), sound, true);
        if (preview != null) main.postDelayed(stopPreview, PREVIEW_MS);
    }

    static void stopPreview() {
        main.removeCallbacks(stopPreview);
        if (preview == null) return;
        try { preview.stop(); } catch (Exception ignored) {}
        preview.release();
        preview = null;
    }

    static Uri systemAlarmUri(Context c) {
        Uri u = RingtoneManager.getActualDefaultRingtoneUri(c, RingtoneManager.TYPE_ALARM);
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
}
