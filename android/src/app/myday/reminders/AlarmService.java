package app.myday.reminders;

import android.app.*;
import android.content.Intent;
import android.media.*;
import android.net.Uri;
import android.os.*;
import android.util.Log;

/** A bounded playback service. Android's alarm stream controls volume and interruption policy. */
public final class AlarmService extends Service {
    private static final AudioAttributes ALARM = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build();

    private final Handler main = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock wake;

    private AudioTrack track;
    private MediaPlayer player;
    private int active;

    @Override public IBinder onBind(Intent intent) {
        return null;
    }

    @Override public int onStartCommand(Intent request, int flags, int startId) {
        Intent intent=request!=null && AlarmScheduler.TICK.equals(request.getAction())
                ? AlarmScheduler.dispatch(this,1) : request;
        if (intent == null) {
            // The foreground check may already have claimed this same tick.
            if(active==0)stopSelf(startId);
            return START_NOT_STICKY;
        }
        release();
        active=startId;
        final boolean test=intent.getBooleanExtra("test",false);
        final int duration=test?3000:30000;
        AlarmScheduler.createChannels(this);
        Notification notification=AlarmScheduler.notification(this,intent);
        try {
            startForeground(AlarmScheduler.RINGING,notification);
        } catch (RuntimeException denied) {
            Log.w("MyDay","Alarm service blocked by Android",denied);
            AlarmScheduler.notifyFallback(this,intent);
            stopSelf();
            return START_NOT_STICKY;
        }
        main.postDelayed(() -> {
            if(active!=startId)return;
            release();
            if (!test) {
                // Keep the task and Snooze action visible after the audio ends.
                stopForeground(STOP_FOREGROUND_DETACH);
                Notification missed=Notification.Builder.recoverBuilder(this,notification)
                    .setOngoing(false).setAutoCancel(true).build();
                getSystemService(NotificationManager.class).notify(AlarmScheduler.RINGING,missed);
            } else {
                stopForeground(STOP_FOREGROUND_REMOVE);
            }
            stopSelf();
        },duration);
        try {
            wake=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"MyDay:alarm");
            wake.acquire(duration+5000L);
            // Use the alarm stream as a short mixed alert. No media focus
            // takeover, volume change, call access or Do Not Disturb override.
            AudioManager manager=getSystemService(AudioManager.class);
            if(manager.getMode()==AudioManager.MODE_IN_CALL || manager.getMode()==AudioManager.MODE_IN_COMMUNICATION){
                AlarmScheduler.record(this,"Notification posted. Audio paused during call");
                return START_NOT_STICKY;
            }
            if(manager.getStreamVolume(AudioManager.STREAM_ALARM)==0)
                AlarmScheduler.record(this,"Alarm volume is zero");
            String tone=intent.getStringExtra("tone");
            if("system".equals(tone)) playSystem();
            else playWave(tone);
        } catch (Exception unavailable) {
            Log.w("MyDay","Alarm audio unavailable: "+unavailable.getClass().getSimpleName());
            AlarmScheduler.record(this,"Alarm audio could not start");
            try { playSystem(); } catch(Exception ignored) {}
        }
        return START_NOT_STICKY;
    }

    private void playSystem() throws Exception {
        Uri uri=RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if(uri==null){ playWave("pulse");return; }
        player=new MediaPlayer();
        player.setAudioAttributes(ALARM);
        player.setDataSource(this,uri);
        player.setLooping(true);
        player.setOnPreparedListener(p -> {
            if(player==p){p.start();played();}
        });
        player.setOnErrorListener((p,what,extra)->{
            if(player==p && track==null) {
                try { playWave("pulse"); }
                catch(RuntimeException unavailable) { AlarmScheduler.record(this,"Phone sound unavailable"); }
            }
            return true;
        });
        player.prepareAsync();
    }

    private void playWave(String tone) {
        short[] samples=AlarmTone.render(tone);
        AudioFormat format=new AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(AlarmTone.RATE)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .build();
        track=new AudioTrack.Builder()
            .setAudioAttributes(ALARM)
            .setAudioFormat(format)
            .setBufferSizeInBytes(samples.length*2)
            .setTransferMode(AudioTrack.MODE_STATIC)
            .build();
        if(track.write(samples,0,samples.length)!=samples.length)throw new IllegalStateException("Partial alarm buffer");
        if(track.setLoopPoints(0,samples.length,-1)!=AudioTrack.SUCCESS)throw new IllegalStateException("No loop");
        track.play();
        if (track.getPlayState()!=AudioTrack.PLAYSTATE_PLAYING) throw new IllegalStateException("Audio inactive");
        played();
    }

    private void played() {
        Log.i("MyDay","Alarm playback started");
        int volume=getSystemService(AudioManager.class).getStreamVolume(AudioManager.STREAM_ALARM);
        AlarmScheduler.record(this,volume==0?"Alarm volume is zero":"Alarm playback started");
    }

    private void release() {
        active=0;
        main.removeCallbacksAndMessages(null);
        if(track!=null){
            track.release();
            track=null;
        }
        if(player!=null){
            player.release();
            player=null;
        }
        if(wake!=null && wake.isHeld())wake.release();
        wake=null;
    }

    @Override public void onDestroy() {
        release();
        super.onDestroy();
    }
}
