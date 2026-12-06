package app.planner.android;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.OneTimeWorkRequest;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Keeps the phone's alarms in step with the plan: fetches the next 48 hours of reminders from the website
 * (GET /api/alarms, the same reminders web notifications use) and sets one exact alarm for each.
 * Runs when the app opens, after every change made in the app, every ~15 minutes in the background,
 * and after a restart.
 */
final class AlarmScheduler {
    static final String ACTION_ALARM = "app.planner.android.ALARM";
    private static final String TAG = "PlannerAlarms";
    private static final int HOURS = 48;
    private static final int MAX_ALARMS = 120;

    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean pending = new AtomicBoolean(false);
    /** When a sync was last asked for, and when the last one that started after it finished OK (ms). */
    private static volatile long askedAt = 0, doneFrom = 0;

    /** A sync was asked for (e.g. after a change) and hasn't completed yet. */
    static boolean hasUnsyncedChange() { return askedAt > doneFrom; }

    private AlarmScheduler() {}

    /** Background sync every ~15 minutes (Android's minimum), only when online. */
    static void ensurePeriodicSync(Context c) {
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(SyncWorker.class, 15, TimeUnit.MINUTES)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build();
        WorkManager.getInstance(c.getApplicationContext())
            .enqueueUniquePeriodicWork("planner-sync", ExistingPeriodicWorkPolicy.KEEP, req);
    }

    /**
     * Sync in the background in a way that survives the app closing (e.g. leaving the app right after a change):
     * a one-off job that runs as soon as there's internet, even if the app is gone by then.
     */
    static void syncSoonEvenIfClosed(Context c) {
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(SyncWorker.class)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build();
        WorkManager.getInstance(c.getApplicationContext())
            .enqueueUniqueWork("planner-sync-now", ExistingWorkPolicy.REPLACE, req);
    }

    /** Sync soon on a background thread; several calls close together run once. */
    static void syncAsync(Context c) {
        final Context app = c.getApplicationContext();
        askedAt = System.currentTimeMillis();
        if (!pending.compareAndSet(false, true)) return;
        IO.execute(() -> {
            pending.set(false);
            sync(app);
        });
    }

    /**
     * Blocking sync. Returns true when the server answered (even if signed out).
     * One at a time: otherwise a slow older sync could finish last and put back the alarms from before a change.
     */
    static synchronized boolean sync(Context c) {
        final long started = System.currentTimeMillis();
        boolean answered = syncOnce(c);
        if (answered) doneFrom = started; // the server's answer includes every change asked for before `started`
        return answered;
    }

    private static boolean syncOnce(Context c) {
        Prefs p = new Prefs(c);
        if (!p.enabled()) {
            cancelAll(c, p);
            p.saveSync("[]", null, false);
            return true;
        }
        try {
            Api.Response r = Api.call("GET", "/api/alarms?hours=" + HOURS, null, 15000);
            if (r.status == 401) { // signed out: no alarms for nobody
                cancelAll(c, p);
                p.saveSync("[]", null, true);
                return true;
            }
            if (!r.ok()) {
                restoreCached(c, p);
                p.saveSync(null, "Server error " + r.status, false);
                return false;
            }
            JSONArray items = new JSONObject(r.body).getJSONArray("items");
            schedule(c, p, items, true);
            return true;
        } catch (Exception e) { // offline etc.: keep the last known alarms (and put them back after a restart)
            Log.w(TAG, "sync failed", e);
            restoreCached(c, p);
            p.saveSync(null, "Couldn't reach the server (offline?)", false);
            return false;
        }
    }

    /** Re-sets the alarms from the last successful sync (Android forgets alarms on restart). */
    private static void restoreCached(Context c, Prefs p) {
        try {
            schedule(c, p, new JSONArray(p.scheduled()), false);
        } catch (Exception e) {
            Log.w(TAG, "restore failed", e);
        }
    }

    private static void schedule(Context c, Prefs p, JSONArray items, boolean fresh) throws Exception {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        long now = System.currentTimeMillis();
        // Nothing changed and every alarm is still set: leave them alone (just note the sync time).
        if (fresh) {
            JSONArray want = new JSONArray();
            for (int i = 0; i < items.length() && want.length() < MAX_ALARMS; i++) {
                JSONObject it = items.getJSONObject(i);
                if (it.getLong("at") > now + 1000 && !it.optString("key").isEmpty()) want.put(it);
            }
            if (want.toString().equals(p.scheduled()) && allSet(c, want)) {
                p.saveSync(want.toString(), null, false);
                return;
            }
        }
        cancelAll(c, p);
        JSONArray kept = new JSONArray();
        for (int i = 0; i < items.length() && kept.length() < MAX_ALARMS; i++) {
            JSONObject it = items.getJSONObject(i);
            long at = it.getLong("at");
            if (at <= now + 1000) continue;
            PendingIntent pi = alarmIntent(c, it, false);
            if (pi == null) continue;
            if (canExact(am)) {
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, openAppIntent(c)), pi);
            } else { // no exact-alarm permission: still deliver, maybe a few minutes late
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            }
            kept.put(it);
        }
        if (fresh) p.saveSync(kept.toString(), null, false);
        else p.saveScheduledOnly(kept.toString());
    }

    /** True if Android still holds an alarm for every item (it drops them after a force-stop, for example). */
    private static boolean allSet(Context c, JSONArray items) throws Exception {
        for (int i = 0; i < items.length(); i++) if (alarmIntent(c, items.getJSONObject(i), true) == null) return false;
        return true;
    }

    /** Cancels every alarm set by the last sync. */
    static void cancelAll(Context c, Prefs p) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        try {
            JSONArray old = new JSONArray(p.scheduled());
            for (int i = 0; i < old.length(); i++) {
                PendingIntent pi = alarmIntent(c, old.getJSONObject(i), true);
                if (pi != null) { am.cancel(pi); pi.cancel(); }
            }
        } catch (Exception e) {
            Log.w(TAG, "cancel failed", e);
        }
    }

    static boolean canExact(AlarmManager am) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
    }

    /** One PendingIntent per reminder; the reminder's key in the data URI keeps them apart. */
    private static PendingIntent alarmIntent(Context c, JSONObject it, boolean noCreate) {
        String key = it.optString("key");
        if (key.isEmpty()) return null;
        Intent i = new Intent(c, AlarmReceiver.class)
            .setAction(ACTION_ALARM)
            .setData(Uri.parse("planner://alarm/" + Uri.encode(key)))
            .putExtra("item", it.toString());
        int flags = PendingIntent.FLAG_IMMUTABLE | (noCreate ? PendingIntent.FLAG_NO_CREATE : PendingIntent.FLAG_UPDATE_CURRENT);
        return PendingIntent.getBroadcast(c, 0, i, flags);
    }

    static PendingIntent openAppIntent(Context c) {
        Intent i = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 1, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
