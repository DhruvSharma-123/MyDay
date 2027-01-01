package app.myday.reminders;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import org.json.JSONObject;

import java.io.*;
import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int PICK = 20, CREATE = 21, ALERTS = 22;
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private WebView web;
    private WebView printView;
    private ValueCallback<Uri[]> chooser;
    private Uri capture;
    private File export;
    private volatile String error = "";
    private AlertDialog alarmDialog;
    private Intent shownAlarm;
    private final Runnable checkDeadline = new Runnable(){
        @Override public void run(){
            if(web==null || isFinishing())return;
            long at=AlarmScheduler.foregroundAt;
            if(at>0 && at<=System.currentTimeMillis()) {
                try { AlarmScheduler.recover(MainActivity.this,true); }
                catch(RuntimeException e) { AlarmScheduler.record(MainActivity.this,"Could not start alarm"); }
            }
            Intent event=AlarmScheduler.live;
            if(event!=shownAlarm){
                if(alarmDialog!=null)alarmDialog.dismiss();
                shownAlarm=event;
                if(event!=null){
                    String token=event.getStringExtra("token");
                    alarmDialog=new AlertDialog.Builder(MainActivity.this)
                        .setTitle(event.getStringExtra("title"))
                        .setMessage(event.getStringExtra("body"))
                        .setPositiveButton("Stop alarm",(dialog,which)->AlarmScheduler.action(MainActivity.this,token,false))
                        .setNegativeButton("Snooze 5 min",(dialog,which)->AlarmScheduler.action(MainActivity.this,token,true))
                        .setOnCancelListener(dialog->AlarmScheduler.action(MainActivity.this,token,false))
                        .show();
                }
                web.evaluateJavascript("window.dispatchEvent(new Event('myday-scheduled'))",null);
            }
            web.postDelayed(this,500);
        }
    };

    @SuppressLint({"SetJavaScriptEnabled","AddJavascriptInterface"})
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        WebView.setWebContentsDebuggingEnabled(false);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.rgb(244,247,253));
        if (Build.VERSION.SDK_INT >= 35) {
            frame.setOnApplyWindowInsetsListener((view,insets) -> {
                android.graphics.Insets v = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(v.left, v.top, v.right, v.bottom);
                return insets;
            });
        }
        web = new WebView(this);
        frame.addView(web, new FrameLayout.LayoutParams(-1,-1));
        setContentView(frame);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        // Only native update requests access GitHub. The planner remains local.
        settings.setBlockNetworkLoads(true);
        web.setWebViewClient(new PackagedClient());
        web.setWebChromeClient(new Chrome());
        web.addJavascriptInterface(new Bridge(), "MyDayAndroid");
        String id = taskFrom(getIntent());
        web.loadUrl(ORIGIN + "/" + (id.isEmpty() ? "" : "?task=" + Uri.encode(id)));
        IO.execute(() -> {
            File[] files=getCacheDir().listFiles();
            if(files!=null) for(File f:files)
                if((f.getName().startsWith("capture-")||f.getName().startsWith("export-"))
                   && System.currentTimeMillis()-f.lastModified()>86400000L) f.delete();
        });
    }

    private String taskFrom(Intent i) {
        String id = i.getStringExtra("taskId");
        String token = i.getStringExtra("alarmToken");
        if (token!=null && !token.isEmpty()) AlarmScheduler.action(this,token,false);
        return id!=null && id.matches("[a-zA-Z0-9_-]{1,150}") ? id : "";
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String id=taskFrom(intent);
        if(!id.isEmpty()) web.evaluateJavascript("window.dispatchEvent(new CustomEvent('myday-task',{detail:"
             + JSONObject.quote(id) + "}))",null);
    }
    @Override protected void onResume(){
        super.onResume();
        AppUpdater.resume(this);
        web.onResume();
        web.removeCallbacks(checkDeadline);
        web.post(checkDeadline);
        resumeUi();
    }
    @Override protected void onPause(){
        AppUpdater.pause(this);
        web.removeCallbacks(checkDeadline);
        web.onPause();
        super.onPause();
    }
    private void resumeUi(){
        if (web!=null) web.evaluateJavascript("window.dispatchEvent(new Event('myday-resume'))",null);
    }
    @Override public void onRequestPermissionsResult(int code,String[] names,int[] results){
        super.onRequestPermissionsResult(code,names,results);
        if(code==ALERTS)resumeUi();
    }
    @Override public void onBackPressed() {
        web.evaluateJavascript("(()=>{const d=Array.from(document.querySelectorAll('dialog[open]')).pop();"
             +"if(!d)return false;d.dispatchEvent(new Event('cancel',{cancelable:true}));return true})()",
             result -> {if(!"true".equals(result))moveTaskToBack(true);});
    }
    @Override protected void onDestroy() {
        if(alarmDialog!=null)alarmDialog.dismiss();
        if(chooser!=null)chooser.onReceiveValue(null);
        if(printView!=null)printView.destroy();
        web.removeJavascriptInterface("MyDayAndroid");
        web.destroy();
        web=null;
        super.onDestroy();
    }

    private void message(String value) {
        runOnUiThread(()->Toast.makeText(this,value,Toast.LENGTH_LONG).show());
    }
    private void launch(Intent intent){
        try{startActivity(intent);}
        catch(Exception ex){message("Open MyDay Alarm in Android Settings to check permissions.");}
    }
    private void openLink(Uri url){
        if(url!=null && "https".equals(url.getScheme()) &&
            ("chatgpt.com".equals(url.getHost()) || "github.com".equals(url.getHost())))
            launch(new Intent(Intent.ACTION_VIEW,url).addCategory(Intent.CATEGORY_BROWSABLE));
    }

    private class PackagedClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
            if(request.isForMainFrame()&&request.hasGesture())openLink(request.getUrl());
            return true;
        }
        @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest req){
            Uri uri=req.getUrl();
            String path=uri.getPath();
            if ("GET".equals(req.getMethod()) && "https".equals(uri.getScheme()) &&
                "appassets.androidplatform.net".equals(uri.getAuthority()) && path!=null &&
                path.matches("/[A-Za-z0-9_./+-]*") && !path.contains("..")){
                if(path.equals("/"))path="/index.html";
                String mime=path.endsWith(".html")?"text/html":
                        path.endsWith(".js")||path.endsWith(".mjs")?"text/javascript":
                        path.endsWith(".css")?"text/css":path.endsWith(".svg")?"image/svg+xml":
                        path.endsWith(".json")||path.endsWith(".webmanifest")?"application/json":
                        path.endsWith(".png")?"image/png":path.endsWith(".webp")?"image/webp":
                        path.endsWith(".woff2")?"font/woff2":path.endsWith(".wasm")?"application/wasm":
                        "application/octet-stream";
                try{
                    Map<String,String> headers=new HashMap<>();
                    headers.put("Cache-Control","no-store");
                    headers.put("X-Content-Type-Options","nosniff");
                    if(path.endsWith(".html"))headers.put("Content-Security-Policy",
                       "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline';"
                        +" img-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self' data: blob:;"
                        +" object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
                    return new WebResourceResponse(mime,mime.startsWith("text/")?"utf-8":null,200,"OK",
                        headers,getAssets().open("www"+path));
                } catch(IOException ignored){}
            }
            return new WebResourceResponse("text/plain","utf-8",404,"Not Found",
                    Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
        }
    }

    private class Chrome extends WebChromeClient {
        @Override public boolean onCreateWindow(WebView view,boolean dialog,boolean gesture,Message result){
            if(!gesture)return false;
            WebView link=new WebView(MainActivity.this);
            link.getSettings().setBlockNetworkLoads(true);
            link.setWebViewClient(new WebViewClient(){
                @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){
                    openLink(req.getUrl());
                    v.post(v::destroy);
                    return true;
                }
            });
            ((WebView.WebViewTransport)result.obj).setWebView(link);
            result.sendToTarget();
            return true;
        }
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb,FileChooserParams params){
            if(chooser!=null)chooser.onReceiveValue(null);
            chooser=cb;
            capture=null;
            try{
                if(params.isCaptureEnabled()){
                    capture=CaptureProvider.create(MainActivity.this);
                    Intent camera=new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                        .putExtra(MediaStore.EXTRA_OUTPUT,capture)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    camera.setClipData(ClipData.newRawUri("MyDay photo",capture));
                    startActivityForResult(camera,PICK);
                } else {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE),PICK);
                }
            }catch(Exception ex){
                chooser.onReceiveValue(null);chooser=null;
                message("Could not open the picker. Choose an existing file instead.");
            }
            return true;
        }
    }
    @Override protected void onActivityResult(int code,int result,Intent intent){
        super.onActivityResult(code,result,intent);
        if(code==PICK && chooser!=null){
            List<Uri> selected=new ArrayList<>();
            if(result==RESULT_OK){
                if(capture!=null) selected.add(capture);
                else if(intent!=null && intent.getClipData()!=null){
                    ClipData list=intent.getClipData();
                    for(int i=0;i<list.getItemCount();i++)selected.add(list.getItemAt(i).getUri());
                } else if(intent!=null)selected.add(intent.getData());
            }
            if(capture!=null)revokeUriPermission(capture,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            selected.removeIf(u->u==null||!"content".equals(u.getScheme()));
            ValueCallback<Uri[]> callback=chooser; chooser=null;capture=null;
            callback.onReceiveValue(selected.isEmpty()?null:selected.toArray(new Uri[0]));
        }
        if(code==CREATE && export!=null){
            File temp=export;export=null;
            Uri target=intent==null?null:intent.getData();
            if(result!=RESULT_OK||target==null||!"content".equals(target.getScheme())){temp.delete();return;}
            IO.execute(()->{
                try(InputStream in=new FileInputStream(temp); OutputStream out=getContentResolver().openOutputStream(target,"wt")){
                    byte[] buf=new byte[65536];int n;
                    while((n=in.read(buf))!=-1)out.write(buf,0,n);
                    message("File saved");
                }catch(Exception e){message("Could not save file");}
                finally{temp.delete();}
            });
        }
    }

    private final class Bridge {
        @JavascriptInterface public String updateStatus(){
            return AppUpdater.status();
        }
        @JavascriptInterface public void updateApp(){
            runOnUiThread(()->{
                AppUpdater.update(MainActivity.this);
                if(web!=null)web.evaluateJavascript("window.dispatchEvent(new Event('myday-update'))",null);
            });
        }
        @JavascriptInterface public String status(){
            try {
                JSONObject state=AlarmScheduler.health(MainActivity.this);
                if(!error.isEmpty())state.put("error",error);
                return state.toString();
            }catch(Exception ex){return "{\"error\":\"Check Android permissions\"}";}
        }
        @JavascriptInterface public void schedule(String json){
            if(json==null||json.length()>18000000)throw new IllegalArgumentException("Invalid schedule");
            // WebView invokes bridge methods on a private background thread. Persist
            // before returning so closing the activity cannot discard a new task.
            try{AlarmScheduler.replace(MainActivity.this,json);error="";}
            catch(Exception ex){error="Could not save alarms. Check Alarms & reminders access.";}
        }
        @JavascriptInterface public void requestNotifications(){
            runOnUiThread(()->{
                if(Build.VERSION.SDK_INT>=33 &&
                    checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED &&
                    (!getPreferences(0).getBoolean("asked",false) ||
                     shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))){
                    getPreferences(0).edit().putBoolean("asked",true).apply();
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},ALERTS);
                }else launch(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName()));
            });
        }
        @JavascriptInterface public void requestExact(){
            if(Build.VERSION.SDK_INT>=31)runOnUiThread(()->launch(new Intent(
                Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,Uri.parse("package:"+getPackageName()))));
        }
        @JavascriptInterface public void openSoundSettings(){
            runOnUiThread(()->AlarmScheduler.channelSettings(MainActivity.this,false));
        }
        @JavascriptInterface public void openAlarmSettings(){
            runOnUiThread(()->AlarmScheduler.channelSettings(MainActivity.this,true));
        }
        @JavascriptInterface public void openBatterySettings(){
            runOnUiThread(()->launch(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:"+getPackageName()))));
        }
        @JavascriptInterface public void openVolume(){
            runOnUiThread(()->getSystemService(android.media.AudioManager.class).adjustStreamVolume(
                    android.media.AudioManager.STREAM_ALARM,android.media.AudioManager.ADJUST_SAME,
                    android.media.AudioManager.FLAG_SHOW_UI));
        }
        @JavascriptInterface public void scheduleTest(String tone){
            try { AlarmScheduler.toggleTest(MainActivity.this,tone); }
            catch(RuntimeException ex) {message("Could not schedule a test. Check your alarm settings.");}
        }
        @JavascriptInterface public void test(String tone){
            runOnUiThread(()->AlarmScheduler.test(MainActivity.this,tone));
        }
        @JavascriptInterface public void stop(){
            runOnUiThread(()->AlarmScheduler.stop(MainActivity.this));
        }

        @JavascriptInterface public boolean saveChunk(String part,boolean first){
            try{
                if(part==null||part.length()>200000)return false;
                if(first)export=File.createTempFile("export-",".tmp",getCacheDir());
                if(export==null||export.length()>300000000L)return false;
                try(OutputStream out=new FileOutputStream(export,true)){
                    out.write(android.util.Base64.decode(part,android.util.Base64.DEFAULT));
                }
                return true;
            }catch(Exception e){return false;}
        }
        @JavascriptInterface public void saveDocument(String filename,String mime){
            if(export==null)return;
            String name=filename.replaceAll("[^a-zA-Z0-9_. -]","_");
            runOnUiThread(()->{
                try{
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(mime.split(";")[0])
                        .putExtra(Intent.EXTRA_TITLE,name),CREATE);
                }catch(Exception e){message("Could not open the save dialog.");}
            });
        }
        @JavascriptInterface public void printDocument(String html){
            runOnUiThread(()->{
                if(printView!=null)printView.destroy();
                printView=new WebView(MainActivity.this);
                printView.getSettings().setBlockNetworkLoads(true);
                printView.getSettings().setAllowFileAccess(false);
                printView.setWebViewClient(new WebViewClient(){
                    @Override public void onPageFinished(WebView view,String url){
                        PrintManager manager=(PrintManager)getSystemService(PRINT_SERVICE);
                        manager.print("MyDay",view.createPrintDocumentAdapter("MyDay"),null);
                    }
                });
                printView.loadDataWithBaseURL(null,html,"text/html","utf-8",null);
            });
        }
    }
}
