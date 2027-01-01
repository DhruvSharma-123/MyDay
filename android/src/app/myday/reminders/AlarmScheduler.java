package app.myday.reminders;

import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.database.sqlite.*;
import android.os.Build;
import android.provider.Settings;
import org.json.*;

import java.util.HashSet;
import java.util.UUID;

/** Durable native queue. No foreground WebView or network connection is needed for delivery. */
public final class AlarmScheduler {
    private static final String CHANNEL = "myday_deadlines_v1";
    private static final String REMINDERS = "myday_reminders_v1";
    private static final String ACTION = "app.myday.reminders.";
    static final String TICK = ACTION + "TICK";
    static final String RECOVER = ACTION + "RECOVER";
    static final String STOP = ACTION + "STOP";
    static final String SNOOZE = ACTION + "SNOOZE";
    static final int RINGING = 304;
    private static final int ORDINARY = 305;
    private static final int IMMUTABLE = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
    private static final long GRACE = 300_000L;
    private static final String TEST = "device-check";
    static volatile long foregroundAt;
    static volatile Intent live;
    private static volatile String schedulingError="";
    private static Store store;

    private AlarmScheduler() {}

    private static final class Store extends SQLiteOpenHelper {
        Store(Context context) {
            super(context.getApplicationContext(), "myday_alarms.db", null, 1);
        }

        @Override public void onCreate(SQLiteDatabase db) {
            db.execSQL("CREATE TABLE events (id TEXT, at INTEGER, task TEXT, title TEXT, body TEXT, loud INTEGER, snoozed INTEGER, PRIMARY KEY(id,at))");
            db.execSQL("CREATE INDEX by_due ON events(loud,at)");
            db.execSQL("CREATE TABLE sent (id TEXT, at INTEGER, PRIMARY KEY(id,at))");
            db.execSQL("CREATE TABLE ringing (id TEXT, task TEXT, title TEXT, body TEXT)");
            db.execSQL("CREATE TABLE settings (name TEXT PRIMARY KEY,value TEXT)");
        }

        @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
            throw new IllegalStateException("Unsupported alarm schema");
        }
    }

    private static SQLiteDatabase database(Context context) {
        if (store == null) store = new Store(context);
        return store.getWritableDatabase();
    }

    private static void put(SQLiteDatabase db, String key, String value) {
        db.execSQL("INSERT OR REPLACE INTO settings(name,value) VALUES (?,?)", new Object[]{key, value});
    }

    private static String get(SQLiteDatabase db, String key) {
        try (Cursor cursor = db.rawQuery("SELECT value FROM settings WHERE name=?", new String[]{key})) {
            return cursor.moveToFirst() ? cursor.getString(0) : "";
        }
    }

    private static NotificationManager notifications(Context c) {
        return c.getSystemService(NotificationManager.class);
    }

    static void createChannels(Context c) {
        NotificationManager manager = notifications(c);
        if (manager.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel alarms = new NotificationChannel(CHANNEL,"Task alarms",NotificationManager.IMPORTANCE_HIGH);
            alarms.setDescription("The MyDay alarm player uses your phone's alarm volume.");
            // A single audio source plays the selected tone, avoiding a simultaneous system chime.
            alarms.setSound(null, null);
            alarms.enableVibration(true);
            alarms.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            manager.createNotificationChannel(alarms);
        }
        if (manager.getNotificationChannel(REMINDERS) == null) {
            NotificationChannel reminders = new NotificationChannel(REMINDERS, "Task reminders", NotificationManager.IMPORTANCE_DEFAULT);
            reminders.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            manager.createNotificationChannel(reminders);
        }
    }

    public static boolean notificationsEnabled(Context c) {
        createChannels(c);
        return notifications(c).areNotificationsEnabled()
            && notifications(c).getNotificationChannel(CHANNEL).getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    public static void channelSettings(Context c,boolean alarm) {
        createChannels(c);
        Intent intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE,c.getPackageName())
            .putExtra(Settings.EXTRA_CHANNEL_ID,alarm?CHANNEL:REMINDERS)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        c.startActivity(intent);
    }

    public static boolean canSchedule(Context c) {
        return Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    private static String clip(String s, int limit) {
        return s.length() <= limit ? s : s.substring(0,limit);
    }

    /** Atomic replacement retains native snoozes for tasks that are still pending. */
    public static synchronized void replace(Context c, String json) {
        try {
            JSONObject options = new JSONObject(json);
            boolean enabled = options.optBoolean("enabled", false);
            JSONArray active = options.optJSONArray("activeTaskIds");
            HashSet<String> ids = new HashSet<>();
            ids.add("focus");
            if(options.optBoolean("siren",true)) ids.add(TEST);
            if (active != null) {
                for (int i=0; i<active.length(); i++) ids.add(active.optString(i));
            }
            JSONArray events = options.getJSONArray("events");
            SQLiteDatabase db = database(c);
            long floor = System.currentTimeMillis() - GRACE;
            boolean stopNow;
            db.beginTransaction();
            try {
                put(db,"enabled",enabled ? "1" : "0");
                put(db,"tone",clip(options.optString("tone","pulse"),20));
                // The focus UI resets its countdown at zero. Leave its just-due
                // event in the queue until the alarm receiver has consumed it.
                if (enabled) db.execSQL("DELETE FROM events WHERE snoozed=0 AND (task!='focus' OR at>?)",
                    new Object[]{System.currentTimeMillis()});
                else db.execSQL("DELETE FROM events");
                db.execSQL("DELETE FROM sent WHERE at<?",new Object[]{floor - 86_400_000L});
                if (enabled) {
                    if (events.length() > 20000) throw new IllegalArgumentException("Too many scheduled events");
                    try (SQLiteStatement insert = db.compileStatement("INSERT OR IGNORE INTO events VALUES (?,?,?,?,?,?,0)")) {
                        for (int i=0; i<events.length(); i++) {
                            JSONObject event = events.getJSONObject(i);
                            String id = event.getString("id");
                            String task = event.optString("taskId","");
                            long at = event.getLong("at");
                            if (active == null) ids.add(task);
                            if (id.length()>1024 || task.length()>512 || id.isEmpty() || at<floor) continue;
                            insert.bindString(1,id);
                            insert.bindLong(2,at);
                            insert.bindString(3,task);
                            insert.bindString(4,clip(event.optString("title","MyDay"),160));
                            insert.bindString(5,clip(event.optString("body","Task reminder"),240));
                            insert.bindLong(6,event.optBoolean("alarm") ? 1 : 0);
                            insert.executeInsert();
                        }
                    }
                    // Reopening the app in the same minute must not ring a second time.
                    db.execSQL("DELETE FROM events WHERE EXISTS (SELECT 1 FROM sent WHERE sent.id=events.id AND sent.at=events.at)");
                }
                prune(db, "events", " WHERE snoozed=1", ids, enabled);
                prune(db, "ringing", "", ids, enabled);
                stopNow = !enabled || (!get(db,"token").isEmpty() && !hasRinging(db));
                if (stopNow) put(db,"token","");
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
            if (stopNow) silence(c);
            rearm(c);
        } catch (JSONException error) {
            throw new IllegalArgumentException("Invalid alarm data",error);
        }
    }

    private static void prune(SQLiteDatabase db, String table, String where, HashSet<String> ids, boolean enabled) {
        try (Cursor rows = db.rawQuery("SELECT DISTINCT task FROM " + table + where, null)) {
            while (rows.moveToNext()) {
                String id = rows.getString(0);
                if (!enabled || (!id.isEmpty() && !ids.contains(id))) {
                    db.delete(table, (table.equals("events") ? "snoozed=1 AND " : "") + "task=?", new String[]{id});
                }
            }
        }
    }

    private static boolean hasRinging(SQLiteDatabase db) {
        try (Cursor rows=db.rawQuery("SELECT 1 FROM ringing LIMIT 1",null)) {
            return rows.moveToFirst();
        }
    }

    private static long next(SQLiteDatabase db, int loud) {
        try (Cursor rows = db.rawQuery("SELECT min(at) FROM events WHERE loud=?",new String[]{String.valueOf(loud)})) {
            return rows.moveToFirst() ? rows.getLong(0) : 0L;
        }
    }

    public static synchronized long nextAt(Context c) {
        if (!canSchedule(c) || !notificationsEnabled(c)) return 0;
        SQLiteDatabase db=database(c);
        long a=next(db,1), b=next(db,0);
        return (a==0 || b==0) ? Math.max(a,b) : Math.min(a,b);
    }

    static void record(Context c,String result) {
        c.getSharedPreferences("delivery",0).edit().putString("last",result)
                .putLong("time",System.currentTimeMillis()).apply();
    }

    static synchronized JSONObject health(Context c) throws JSONException {
        SQLiteDatabase db=database(c);
        long testAt=0;
        try(Cursor rows=db.rawQuery("SELECT min(at) FROM events WHERE task=?",new String[]{TEST})){
            if(rows.moveToFirst()) testAt=rows.getLong(0);
        }
        android.media.AudioManager audio=c.getSystemService(android.media.AudioManager.class);
        int stream=android.media.AudioManager.STREAM_ALARM;
        int volume=Math.round(100f*audio.getStreamVolume(stream)/Math.max(1,audio.getStreamMaxVolume(stream)));
        int filter=notifications(c).getCurrentInterruptionFilter();
        SharedPreferences history=c.getSharedPreferences("delivery",0);
        boolean ready=notificationsEnabled(c)&&canSchedule(c)&&schedulingError.isEmpty();
        return new JSONObject().put("notifications",notificationsEnabled(c)).put("exact",canSchedule(c))
                .put("volume",volume).put("restricted",Build.VERSION.SDK_INT>=28 && c.getSystemService(ActivityManager.class).isBackgroundRestricted())
                .put("dnd",filter==NotificationManager.INTERRUPTION_FILTER_NONE || filter==NotificationManager.INTERRUPTION_FILTER_PRIORITY)
                .put("last",history.getString("last","")).put("lastAt",history.getLong("time",0))
                .put("error",schedulingError).put("testAt",testAt)
                .put("nextAlarm",ready?next(db,1):0).put("nextAt",ready?nextAt(c):0);
    }

    static synchronized void toggleTest(Context c,String tone) {
        SQLiteDatabase db=database(c);
        if(db.delete("events","task=?",new String[]{TEST})==0 && canSchedule(c) && notificationsEnabled(c)){
            long at=System.currentTimeMillis()+30000L;
            put(db,"tone",clip(tone,20));
            put(db,"enabled","1");
            db.execSQL("INSERT INTO events VALUES(?,?,?,?,?,1,1)",new Object[]{
                    TEST+at,at,TEST,"MyDay alarm check","Scheduled 30 seconds ago"});
        }
        arm(c,1);
    }

    private static PendingIntent broadcast(Context c, String action, int code, String token) {
        Intent intent = new Intent(c,AlarmReceiver.class).setAction(action).putExtra("token",token);
        return PendingIntent.getBroadcast(c,code,intent,IMMUTABLE);
    }

    private static PendingIntent open(Context c,String task,String token,int request) {
        Intent intent = new Intent(c,MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra("taskId",task).putExtra("alarmToken",token);
        return PendingIntent.getActivity(c,request,intent,IMMUTABLE);
    }

    // The next loud deadline has its own alarm clock. A throttled advance reminder
    // must never hold it up, even while the device is idle.
    static synchronized void rearm(Context c) {
        arm(c,0);
        arm(c,1);
    }

    private static void arm(Context c,int loud) {
        SQLiteDatabase db=database(c);
        AlarmManager manager=c.getSystemService(AlarmManager.class);
        long now=System.currentTimeMillis();
        db.execSQL("DELETE FROM events WHERE loud=? AND at<?",new Object[]{loud,now-GRACE});
        boolean permitted=canSchedule(c) && notificationsEnabled(c) && "1".equals(get(db,"enabled"));
        // Android starts the player directly for exact alarms. An ordinary
        // reminder receiver never consumes or starts a deadline alarm.
        PendingIntent operation=loud==1
            ? PendingIntent.getForegroundService(c,1,new Intent(c,AlarmService.class).setAction(TICK),IMMUTABLE)
            : broadcast(c,TICK,0,"");
        long queued=next(db,loud);
        if(loud==1) {
            foregroundAt=queued;
            schedulingError="";
        }
        long at=permitted?queued:0;
        PendingIntent backup=loud==1?broadcast(c,RECOVER,4,""):null;
        if(at==0) {
            manager.cancel(operation);
            if(backup!=null)manager.cancel(backup);
            return;
        }
        try {
            if(loud==1) manager.setAlarmClock(new AlarmManager.AlarmClockInfo(Math.max(now+100,at),open(c,"",null,1)),operation);
            else manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,Math.max(now+100,at),operation);
        } catch (RuntimeException denied) {
            schedulingError="Android could not schedule the alert. Check Alarms & reminders access.";
            manager.cancel(operation);
        }
        // Different wake-up path when a device delays a service PendingIntent.
        // Successful dispatch cancels or moves this backup to the next event.
        if(backup!=null) {
            try { manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,Math.max(now,at)+5000L,backup); }
            catch(RuntimeException denied) { manager.cancel(backup); }
        }
    }

    static synchronized Intent dispatch(Context c,int loud) {
        return dispatch(c,loud,false);
    }

    static synchronized void recover(Context c,boolean foreground) {
        Intent event=dispatch(c,1,foreground);
        if(event==null) return;
        try { c.startForegroundService(event); }
        catch(RuntimeException blocked) { notifyFallback(c,event); }
    }

    private static Intent dispatch(Context c,int loud,boolean foreground) {
        SQLiteDatabase db=database(c);
        long now=System.currentTimeMillis();
        if (!"1".equals(get(db,"enabled"))) return null;
        if (!foreground && (!notificationsEnabled(c) || !canSchedule(c))) {
            record(c,"Permission unavailable at the alarm time");
            return null;
        }
        String[] due={String.valueOf(loud),String.valueOf(now-GRACE),String.valueOf(now)};
        String token=UUID.randomUUID().toString();
        String title=null, body=null, task=null;
        int alarms=0;
        db.beginTransaction();
        try (Cursor cursor=db.rawQuery("SELECT id,task,title,body,loud,at FROM events WHERE loud=? AND at BETWEEN ? AND ? ORDER BY at",due)) {
            while(cursor.moveToNext()) {
                String id=cursor.getString(0);
                String taskId=cursor.getString(1);
                String name=cursor.getString(2);
                String text=cursor.getString(3);
                if (cursor.getInt(4)==1) {
                    if (alarms++==0) {
                        db.execSQL("DELETE FROM ringing");
                        put(db,"token",token);
                        task=taskId;title=name;body=text;
                    }
                    db.execSQL("INSERT INTO ringing VALUES(?,?,?,?)",new Object[]{id,taskId,name,text});
                } else if (!hasSnooze(db,taskId,now)) {
                    int code=ORDINARY+(id.hashCode() & 0xffff);
                    Notification notification=builder(c,REMINDERS,name,text,taskId,null,code).setAutoCancel(true).build();
                    notifications(c).notify("reminder",code,notification);
                }
            }
            db.execSQL("INSERT OR IGNORE INTO sent SELECT id,at FROM events WHERE loud=? AND at<=?",new Object[]{loud,now});
            db.execSQL("DELETE FROM events WHERE loud=? AND at<=?",new Object[]{loud,now});
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
            arm(c,loud);
        }
        if(alarms>0) {
            if(alarms>1) body="Plus "+(alarms-1)+" other due "+(alarms==2?"task":"tasks");
            record(c,"Alarm received. Starting sound");
            live=playback(c,title,body,task,token,get(db,"tone"),false);
            return live;
        }
        return null;
    }

    // A five-minute snooze should also suppress the one-minute overdue message.
    private static boolean hasSnooze(SQLiteDatabase db, String task, long now) {
        if (task.isEmpty()) return false;
        try (Cursor row=db.rawQuery("SELECT 1 FROM events WHERE snoozed=1 AND task=? AND at>? LIMIT 1",
                new String[]{task,String.valueOf(now)})) {
            return row.moveToFirst();
        }
    }

    private static Notification.Builder builder(Context c,String channel,String title,String body,String task,String token,int code) {
        return new Notification.Builder(c,channel)
            .setSmallIcon(R.drawable.ic_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(open(c,task,token,code))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setCategory(token != null ? Notification.CATEGORY_ALARM : Notification.CATEGORY_REMINDER);
    }

    static Notification notification(Context c, Intent event) {
        String token=event.getStringExtra("token");
        Notification.Builder builder=builder(c,CHANNEL,event.getStringExtra("title"),event.getStringExtra("body"),
                event.getStringExtra("taskId"),token,RINGING)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setDeleteIntent(broadcast(c,STOP,2,token))
            .addAction(new Notification.Action.Builder(null,"Stop",broadcast(c,STOP,2,token)).build());
        if (!event.getBooleanExtra("test",false))
            builder.addAction(new Notification.Action.Builder(null,"Snooze 5 min",broadcast(c,SNOOZE,3,token)).build());
        if (Build.VERSION.SDK_INT>=31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return builder.build();
    }

    private static Intent playback(Context c,String title,String body,String task,String token,String tone,boolean test) {
        return new Intent(c,AlarmService.class)
            .putExtra("title",title).putExtra("body",body).putExtra("taskId",task)
            .putExtra("tone",tone).putExtra("test",test).putExtra("token",token);
    }

    static void notifyFallback(Context c,Intent event) {
        record(c,"Android blocked the player. Check battery settings");
        if(!notificationsEnabled(c))return;
        Notification fallback=builder(c,REMINDERS,event.getStringExtra("title"),event.getStringExtra("body"),
                event.getStringExtra("taskId"),event.getStringExtra("token"),RINGING).setAutoCancel(true).build();
        notifications(c).notify("fallback",RINGING,fallback);
    }

    public static synchronized void test(Context c,String tone) {
        if(!notificationsEnabled(c)) return;
        Intent preview=playback(c,"MyDay","Alarm sound test","","",tone,true);
        try { c.startForegroundService(preview); }
        catch(RuntimeException denied) { notifyFallback(c,preview); }
    }

    static synchronized void action(Context c, String token, boolean snooze) {
        if (token==null) return;
        SQLiteDatabase db=database(c);
        if(!token.isEmpty() && !token.equals(get(db,"token"))) return;
        if(snooze && !token.isEmpty()) {
            long at=System.currentTimeMillis()+300000;
            db.execSQL("INSERT OR REPLACE INTO events SELECT id,?,task,title,body,1,1 FROM ringing",new Object[]{at});
        }
        put(db,"token","");
        db.execSQL("DELETE FROM ringing");
        silence(c);
        if(snooze) rearm(c);
    }

    public static synchronized void stop(Context c) {
        action(c,"",false);
    }

    private static void silence(Context c) {
        live=null;
        c.stopService(new Intent(c,AlarmService.class));
        notifications(c).cancel(RINGING);
        notifications(c).cancel("fallback",RINGING);
    }
}
