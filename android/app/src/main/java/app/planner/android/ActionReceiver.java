package app.planner.android;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

import org.json.JSONObject;

/**
 * Notification buttons, the same as on the web notifications: Started / Skip / Done / Partial update the
 * day's entry, Prep done ticks the event's prep. If that fails (offline, signed out), the app opens instead.
 */
public class ActionReceiver extends BroadcastReceiver {
    private static final String ACTION = "app.planner.android.NOTIF_ACTION";

    static PendingIntent intent(Context c, JSONObject item, String action, int notifId, int index) {
        Intent i = new Intent(c, ActionReceiver.class)
            .setAction(ACTION)
            .setData(Uri.parse("planner://action/" + notifId + "/" + index))
            .putExtra("item", item.toString())
            .putExtra("action", action)
            .putExtra("notifId", notifId);
        return PendingIntent.getBroadcast(c, notifId * 4 + index, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!ACTION.equals(intent.getAction())) return;
        final Context app = context.getApplicationContext();
        final String action = intent.getStringExtra("action");
        final int notifId = intent.getIntExtra("notifId", 0);
        final JSONObject item;
        try {
            item = new JSONObject(intent.getStringExtra("item"));
        } catch (Exception e) {
            return;
        }
        // The buttons also end a ring that's still going.
        try {
            app.startService(new Intent(app, AlarmService.class).setAction(AlarmService.ACTION_STOP));
        } catch (Exception ignored) { // nothing ringing / not allowed right now
        }

        final PendingResult result = goAsync();
        new Thread(() -> {
            try {
                boolean ok = send(item, action);
                NotificationManager nm = app.getSystemService(NotificationManager.class);
                if (ok) {
                    nm.cancel(notifId);
                    AlarmScheduler.sync(app); // e.g. no "Have you started?" nudge after tapping Started
                } else {
                    // Android won't let a notification button open the app from here, so say so on the
                    // notification; tapping it opens the app.
                    try {
                        JSONObject copy = new JSONObject(item.toString());
                        copy.put("title", "Couldn't update — tap to open Planner");
                        copy.put("body", item.optString("title") + "\n" + item.optString("body"));
                        copy.remove("actions");
                        nm.notify(notifId, Notifs.build(app, copy, false, true));
                    } catch (Exception ignored) {
                    }
                }
            } finally {
                result.finish();
            }
        }).start();
    }

    private static boolean send(JSONObject item, String action) {
        JSONObject d = item.optJSONObject("data");
        if (d == null || action == null) return false;
        try {
            String path, body;
            if ("prep-done".equals(action)) {
                path = "/api/events/" + d.getInt("event_id") + "/check/" + d.getString("occurrence");
                body = "{\"done\":true}";
            } else {
                switch (action) {
                    case "done": body = "{\"status\":\"done\"}"; break;
                    case "partial": body = "{\"status\":\"partial\"}"; break;
                    case "skip": body = "{\"status\":\"skipped\"}"; break;
                    case "start": body = "{\"started\":true}"; break;
                    default: return false;
                }
                path = "/api/entries/" + d.getInt("topic_id") + "/" + d.getString("date");
            }
            return Api.call("PUT", path, body, 10000).ok();
        } catch (Exception e) {
            return false;
        }
    }
}
