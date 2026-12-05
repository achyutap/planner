package app.planner.android;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

/** Runs every ~15 minutes so plan changes made on the laptop reach the phone's alarms. */
public class SyncWorker extends Worker {
    public SyncWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        AlarmScheduler.sync(getApplicationContext());
        return Result.success(); // failures just wait for the next run; the alarms already set stay
    }
}
