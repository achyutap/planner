package app.planner.android;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

import org.json.JSONObject;

/** A reminder's exact time has come: ring it, or post it as a normal notification. */
public class AlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (!AlarmScheduler.ACTION_ALARM.equals(intent.getAction())) return;
        final Context app = context.getApplicationContext();
        Prefs p = new Prefs(app);
        if (!p.enabled()) return;
        JSONObject item;
        try {
            item = new JSONObject(intent.getStringExtra("item"));
        } catch (Exception e) {
            return;
        }

        if (p.rings(item.optString("kind"))) {
            Intent ring = new Intent(app, AlarmService.class)
                .setAction(AlarmService.ACTION_RING)
                .putExtra("item", item.toString());
            try {
                // Allowed from the background because this broadcast comes from an exact alarm.
                app.startForegroundService(ring);
                return;
            } catch (Exception e) { // some phones still refuse: at least show the reminder
                Log.w("PlannerAlarms", "couldn't start the ring", e);
            }
        }

        NotificationManager nm = app.getSystemService(NotificationManager.class);
        nm.notify(Notifs.idFor(item), Notifs.build(app, item, false, false));
        // Refresh the remaining alarms (the plan may have changed since the last sync).
        final PendingResult result = goAsync();
        new Thread(() -> {
            try { AlarmScheduler.sync(app); } finally { result.finish(); }
        }).start();
    }
}
