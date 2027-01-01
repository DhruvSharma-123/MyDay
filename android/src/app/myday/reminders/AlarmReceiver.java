package app.myday.reminders;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class AlarmReceiver extends BroadcastReceiver {
    private static final ExecutorService QUEUE = Executors.newSingleThreadExecutor();

    @Override public void onReceive(Context context, Intent intent) {
        Context app = context.getApplicationContext();
        PendingResult pending = goAsync();
        QUEUE.execute(() -> {
            try {
                String action = intent.getAction();
                if (AlarmScheduler.TICK.equals(action)) {
                    AlarmScheduler.dispatch(app,0);
                } else if (AlarmScheduler.RECOVER.equals(action)) {
                    AlarmScheduler.recover(app,false);
                } else if (AlarmScheduler.STOP.equals(action) || AlarmScheduler.SNOOZE.equals(action)) {
                    AlarmScheduler.action(app, intent.getStringExtra("token"), AlarmScheduler.SNOOZE.equals(action));
                } else {
                    // Restore triggers after startup, app updates, time or exact access changes.
                    AlarmScheduler.rearm(app);
                }
            } catch (RuntimeException failure) {
                Log.e("MyDay", "Unable to handle alarm event: " + failure.getClass().getSimpleName());
            } finally {
                pending.finish();
            }
        });
    }
}
