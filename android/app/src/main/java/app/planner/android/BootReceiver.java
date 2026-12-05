package app.planner.android;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Android clears all alarms on restart, and a clock or time-zone change moves them: set them again.
 * Also runs after the app is updated and when the exact-alarm permission is granted.
 */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        final PendingResult result = goAsync();
        final Context app = context.getApplicationContext();
        AlarmScheduler.ensurePeriodicSync(app);
        new Thread(() -> {
            try {
                AlarmScheduler.sync(app);
            } finally {
                result.finish();
            }
        }).start();
    }
}
