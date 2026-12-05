package app.planner.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

/** Builds the reminder notifications and their channels. */
final class Notifs {
    /** Reminders that ring: the app plays the alarm sound itself, so this channel is silent. */
    static final String CH_RING = "ring";
    /** Reminders that don't ring: an ordinary notification with the phone's notification sound. */
    static final String CH_REMIND = "remind";

    private static final int COLOR = 0xFF9FB1FF;

    private Notifs() {}

    static void ensureChannels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CH_RING) == null) {
            NotificationChannel ch = new NotificationChannel(CH_RING, "Alarm reminders", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Reminders that ring like an alarm. The sound is set in the app's Settings.");
            ch.setSound(null, null);
            ch.enableVibration(false); // the alarm service vibrates
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            ch.setBypassDnd(true); // only applies if the user allows it; the sound uses the alarm stream either way
            nm.createNotificationChannel(ch);
        }
        if (nm.getNotificationChannel(CH_REMIND) == null) {
            NotificationChannel ch = new NotificationChannel(CH_REMIND, "Other reminders", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Reminders that arrive as normal notifications, like the daily task list.");
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
    }

    static int idFor(JSONObject item) {
        return item.optString("key", "planner").hashCode();
    }

    /**
     * The notification for a reminder. `ringing`: shows a Stop button and can't be swiped away while the
     * sound plays. `silentChannel`: post on the silent channel (used for the ringing one and for the quiet
     * update after the ring ends).
     */
    static Notification build(Context c, JSONObject item, boolean ringing, boolean silentChannel) {
        ensureChannels(c);
        int id = idFor(item);
        String title = item.optString("title", "Planner");
        String body = item.optString("body", "");
        Notification.Builder b = new Notification.Builder(c, silentChannel ? CH_RING : CH_REMIND)
            .setSmallIcon(R.drawable.ic_stat)
            .setColor(COLOR)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body))
            .setCategory(ringing ? Notification.CATEGORY_ALARM : Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(openApp(c, id, item.optString("url", "/#today")))
            .setAutoCancel(true)
            .setOnlyAlertOnce(!ringing && silentChannel)
            .setOngoing(ringing);
        long at = item.optLong("at", 0);
        if (at > 0) b.setWhen(at).setShowWhen(true);

        if (ringing) {
            b.addAction(new Notification.Action.Builder(null, "Stop", stopIntent(c)).build());
            b.setDeleteIntent(stopIntent(c));
        }
        // The reminder's own buttons (Started / Skip, Done / Partial, Prep done), like the web notifications.
        JSONArray actions = item.optJSONArray("actions");
        if (actions != null) {
            for (int i = 0; i < actions.length() && i < 2; i++) {
                JSONObject a = actions.optJSONObject(i);
                if (a == null) continue;
                b.addAction(new Notification.Action.Builder(null, a.optString("title"),
                    ActionReceiver.intent(c, item, a.optString("action"), id, i)).build());
            }
        }
        return b.build();
    }

    static PendingIntent openApp(Context c, int requestCode, String url) {
        Intent i = new Intent(c, MainActivity.class)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .setData(Uri.parse("planner://open/" + requestCode))
            .putExtra("url", url);
        return PendingIntent.getActivity(c, requestCode, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static PendingIntent stopIntent(Context c) {
        Intent i = new Intent(c, AlarmService.class).setAction(AlarmService.ACTION_STOP);
        return PendingIntent.getService(c, 2, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
