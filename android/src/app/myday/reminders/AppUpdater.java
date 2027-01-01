package app.myday.reminders;

import android.app.*;
import android.content.*;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import org.json.*;

import java.io.*;
import java.lang.ref.WeakReference;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** A user-initiated self-update. No periodic checks or external input from the planner. */
public final class AppUpdater extends BroadcastReceiver {
    private static final String RESULT = "app.myday.reminders.UPDATE_RESULT";
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    private static final Controller updater = new Controller();

    static void resume(Activity activity) { updater.resume(activity); }
    static void pause(Activity activity) { updater.pause(activity); }
    static void update(Activity activity) { updater.update(activity); }
    static String status() { return updater.json; }

    @Override public void onReceive(Context c, Intent intent) {
        if (RESULT.equals(intent.getAction())) updater.receive(c,intent);
    }

    private static final class Controller {
        private WeakReference<Activity> visible = new WeakReference<>(null);
        private String version="", latest="", state="idle";
        private volatile String json="{}";
        private File apk;
        private boolean waitingPermission;
        private int sessionId=-1;
        private Intent confirmation;

        private void show(String next, String message, int progress) {
            state=next;
            try {
                json=new JSONObject().put("version",version).put("latest",latest)
                    .put("state",state).put("message",message).put("progress",progress).toString();
            } catch(JSONException impossible) { throw new IllegalStateException(impossible); }
        }

        void resume(Activity activity) {
            visible=new WeakReference<>(activity);
            if(version.isEmpty()) {
                try {
                    version=activity.getPackageManager().getPackageInfo(activity.getPackageName(),0).versionName;
                    show("idle","",0);
                    File dir=activity.getCacheDir();
                    WORK.execute(()->{
                        File[] files=dir.listFiles();
                        if(files!=null) for(File file:files)
                            if(file.getName().startsWith("myday-update-") && file.getName().endsWith(".apk")) file.delete();
                    });
                } catch(Exception unavailable) { show("error","Could not read the installed version.",0); }
            }
            if(waitingPermission) {
                waitingPermission=false;
                if(activity.getPackageManager().canRequestPackageInstalls()) install(activity);
                else show("permission","Android needs permission to install this update. You can also download it in your browser.",0);
            }
        }

        void pause(Activity activity) {
            if(visible.get()==activity) visible.clear();
        }

        void update(Activity activity) {
            if(visible.get()!=activity)return;
            if("permission".equals(state) || "ready".equals(state)) {
                if(confirmation!=null) { ask(activity); return; }
                if(!activity.getPackageManager().canRequestPackageInstalls()) {
                    try {
                        waitingPermission=true;
                        activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:"+activity.getPackageName())));
                    } catch(RuntimeException unsupported) {
                        waitingPermission=false;
                        fail("Android could not open install settings. Download the APK in your browser.");
                    }
                } else install(activity);
                return;
            }
            if(!"idle".equals(state) && !"current".equals(state) && !"error".equals(state))return;
            latest="";
            show("checking","",0);
            Context app=activity.getApplicationContext();
            WORK.execute(()->check(app));
        }

        private static void ui(Runnable action) {
            new android.os.Handler(android.os.Looper.getMainLooper()).post(action);
        }

        private void check(Context app) {
            File temp=null;
            try {
                JSONObject release=new JSONObject(UpdateDownload.release());
                String tag=release.getString("tag_name");
                if(!tag.startsWith("android-v") || release.getBoolean("draft") || release.getBoolean("prerelease"))
                    throw new JSONException("Not a stable release");
                String offered=tag.substring("android-v".length());
                if(!UpdateDownload.newer(offered,version)){
                    ui(()->{latest=offered;show("current","",0);});
                    return;
                }
                JSONArray assets=release.getJSONArray("assets");
                JSONObject asset=null;
                for(int i=0;i<assets.length();i++){
                    JSONObject candidate=assets.getJSONObject(i);
                    if("MyDay.apk".equals(candidate.optString("name"))
                            && "uploaded".equals(candidate.optString("state"))
                            && UpdateDownload.assetUrl(offered).equals(candidate.optString("browser_download_url"))){
                        asset=candidate; break;
                    }
                }
                if(asset==null) throw new JSONException("Missing release asset");
                ui(()->{latest=offered;show("downloading","",0);});
                temp=File.createTempFile("myday-update-",".apk",app.getCacheDir());
                UpdateDownload.download(offered,temp,asset.getLong("size"),asset.getString("digest"),
                        percent->ui(()->show("downloading","",percent)));
                ui(()->show("verifying","",100));
                UpdateVerifier.verify(app,temp,offered);
                File verified=temp;
                ui(()->{
                    apk=verified;
                    Activity activity=visible.get();
                    if(!app.getPackageManager().canRequestPackageInstalls()){
                        show("permission","Update verified. Continue to let Android install updates from MyDay.",100);
                    } else if(activity==null) show("ready","The verified update is ready.",100);
                    else install(activity);
                });
                temp=null;
            } catch(IOException network) {
                ui(()->fail("Could not reach GitHub or save the download. Check your connection and storage, then retry."));
            } catch(Exception unsafe) {
                ui(()->fail("Could not verify this release. Your installed version is unchanged."));
            } finally { if(temp!=null)temp.delete(); }
        }

        private void install(Activity activity) {
            if(apk==null || !apk.isFile()){fail("The download expired. Please try again.");return;}
            show("installing","",100);
            Context app=activity.getApplicationContext();
            File verified=apk;
            WORK.execute(()->{
                PackageInstaller installer=app.getPackageManager().getPackageInstaller();
                int created=-1;
                try {
                    // Recheck after a possible trip through Android settings.
                    UpdateVerifier.verify(app,verified,latest);
                    PackageInstaller.SessionParams params=new PackageInstaller.SessionParams(
                            PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                    params.setAppPackageName(app.getPackageName());
                    params.setSize(verified.length());
                    if(Build.VERSION.SDK_INT>=31)params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
                    created=installer.createSession(params);
                    int id=created;
                    try(PackageInstaller.Session session=installer.openSession(id)){
                        try(InputStream in=new FileInputStream(verified);
                                OutputStream out=session.openWrite("base.apk",0,verified.length())){
                            byte[] buf=new byte[32768];
                            int n;
                            while((n=in.read(buf))!=-1)out.write(buf,0,n);
                            session.fsync(out);
                        }
                        // Only PackageInstaller receives this explicit, private result callback.
                        Intent result=new Intent(app,AppUpdater.class).setAction(RESULT);
                        int flags=PendingIntent.FLAG_UPDATE_CURRENT;
                        if(Build.VERSION.SDK_INT>=31)flags|=PendingIntent.FLAG_MUTABLE;
                        PendingIntent callback=PendingIntent.getBroadcast(app,id,result,flags);
                        ui(()->sessionId=id);
                        session.commit(callback.getIntentSender());
                    }
                } catch(Exception failure) {
                    if(created>=0)abandon(app,created);
                    ui(()->fail("Could not prepare the installer. Check storage or use the browser download."));
                }
            });
        }

        private void receive(Context context,Intent result) {
            if(sessionId<0 || result.getIntExtra(PackageInstaller.EXTRA_SESSION_ID,-1)!=sessionId)return;
            int status=result.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
            if(status==PackageInstaller.STATUS_PENDING_USER_ACTION) {
                confirmation=result.getParcelableExtra(Intent.EXTRA_INTENT);
                Activity activity=visible.get();
                if(activity==null) show("ready","Return to Android to confirm the update.",100);
                else ask(activity);
            } else if(status==PackageInstaller.STATUS_SUCCESS) {
                discard();
                show("current","",0);
            } else {
                fail(status==PackageInstaller.STATUS_FAILURE_ABORTED
                        ?"Update cancelled. You can try again at any time."
                        :"Android could not finish the update. Check your install settings or use the browser download.");
            }
        }

        private void ask(Activity activity) {
            try {
                if(confirmation==null)throw new IllegalStateException();
                show("installing","",100);
                activity.startActivity(confirmation);
                confirmation=null;
            } catch(RuntimeException blocked) {
                abandon(activity,sessionId);
                fail("Android could not open the installer. Use the browser download.");
            }
        }

        private static void abandon(Context context,int id) {
            try { context.getPackageManager().getPackageInstaller().abandonSession(id); }
            catch(RuntimeException ignored) {}
        }

        private void discard(){
            if(apk!=null)apk.delete();
            apk=null;
            sessionId=-1;
            confirmation=null;
        }

        private void fail(String message){
            discard();
            show("error",message,0);
        }
    }
}
