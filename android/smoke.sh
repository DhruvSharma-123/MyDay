#!/usr/bin/env bash
# This job only runs on a fresh hosted runner. The emulator, signing keys and
# test-signed APKs are ephemeral. No debug bridge is enabled in the shipped app.
set -euo pipefail
cd "$(dirname "$0")/.."
(cd android/build && sha256sum --check MyDay-unsigned.apk.sha256)
sdk="${ANDROID_HOME:?Set ANDROID_HOME}"
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
export PATH="$sdk/platform-tools:$sdk/cmdline-tools/latest/bin:$sdk/emulator:$PATH"
tmp="$(mktemp -d)"
export ANDROID_AVD_HOME="$tmp/avds"
export ANDROID_SERIAL=emulator-5554
mkdir -p "$ANDROID_AVD_HOME" "$tmp/classes"
cleanup() {
  if [[ "$?" -ne 0 ]]; then tail -n 20 "$tmp/emulator.log" || true; fi
  adb emu kill >/dev/null 2>&1 || true
  if [[ -n "${device:-}" ]]; then wait "$device" || true; fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
echo no | avdmanager create avd -n myday-ci -k 'system-images;android-35;google_apis;x86_64'
emulator -avd myday-ci -port 5554 -no-window -no-boot-anim -noaudio -no-snapshot \
  -gpu swiftshader_indirect -accel on -memory 3072 > "$tmp/emulator.log" 2>&1 &
device=$!
keytool -genkeypair -alias test -keyalg RSA -keysize 2048 -validity 2 \
  -keystore "$tmp/test.p12" -storepass emulator-test -dname 'CN=MyDay CI test only'
sign_test() {
  "$tools/apksigner" sign --ks "${3:-$tmp/test.p12}" --ks-pass pass:emulator-test \
    --out "$2" "$1"
  "$tools/apksigner" verify "$2"
}
sign_test android/build/MyDay-unsigned.apk "$tmp/app.apk"
# These small signed fixtures live only in the test APK's assets. They never
# replace the app on the device or require a connection to GitHub.
mkdir -p "$tmp/fixtures"
keytool -genkeypair -alias other -keyalg RSA -keysize 2048 -validity 2 \
  -keystore "$tmp/other.p12" -storepass emulator-test -dname 'CN=Unrelated CI test key'
cat > "$tmp/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="app.myday.reminders"
    android:versionName="123.0.0" android:versionCode="1230000">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35" />
  <application android:hasCode="false" />
</manifest>
XML
"$tools/aapt2" link -I "$platform" --manifest "$tmp/AndroidManifest.xml" -o "$tmp/update.apk"
sign_test "$tmp/update.apk" "$tmp/fixtures/newer.bin"
sign_test "$tmp/update.apk" "$tmp/fixtures/unrelated.bin" "$tmp/other.p12"
cat > "$tmp/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="app.myday.check"
    android:versionName="123.0.0" android:versionCode="1230000">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35" />
  <instrumentation android:name="app.myday.check.AlarmCheck" android:targetPackage="app.myday.reminders"/>
  <application android:label="MyDay CI check" />
</manifest>
XML
cat > "$tmp/AlarmCheck.java" <<'JAVA'
package app.myday.check;
import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import java.io.File;
import java.io.InputStream;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Field;
import java.nio.file.Files;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;

public class AlarmCheck extends Instrumentation {
  private boolean installerOnly, foregroundOnly;
  @Override public void onCreate(Bundle args) {
    super.onCreate(args);
    foregroundOnly=args!=null && "foreground".equals(args.getString("mode"));
    installerOnly=args!=null && "installer".equals(args.getString("mode"));
    start();
  }
  private File fixture(String name) throws Exception {
    File apk=File.createTempFile("update-", ".apk",getTargetContext().getCacheDir());
    try(InputStream input=getContext().getAssets().open(name+".bin")) {
      Files.copy(input,apk.toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING);
    }
    return apk;
  }
  private void reject(Method verify,File apk,String version,String reason) throws Exception {
    try {
      verify.invoke(null,getTargetContext(),apk,version);
    } catch(InvocationTargetException failure) {
      if (failure.getCause() instanceof Exception) return;
      throw failure;
    }
    throw new AssertionError("Updater accepted "+reason);
  }
  private void verifyUpdates(String current) throws Exception {
    Context app=getTargetContext();
    Method verify=app.getClassLoader().loadClass("app.myday.reminders.UpdateVerifier")
        .getDeclaredMethod("verify",Context.class,File.class,String.class);
    verify.setAccessible(true);
    File newer=fixture("newer"), unrelated=fixture("unrelated");
    try {
      verify.invoke(null,app,newer,"123.0.0");
      reject(verify,newer,"124.0.0","mismatched release metadata");
      reject(verify,unrelated,"123.0.0","a different signing key");
      reject(verify,new File(app.getApplicationInfo().sourceDir),current,"the installed version");
      reject(verify,new File(getContext().getApplicationInfo().sourceDir),"123.0.0","a different package");
    } finally {
      newer.delete();
      unrelated.delete();
    }
  }
  private WebView find(View v) {
    if (v instanceof WebView) return (WebView)v;
    if (v instanceof ViewGroup) {
      ViewGroup group = (ViewGroup)v;
      for (int i=0; i<group.getChildCount(); i++) {
        WebView web = find(group.getChildAt(i));
        if (web != null) return web;
      }
    }
    return null;
  }
  // Exercise Android's actual install confirmation with the same-key fixture.
  // Only the disposable test app has this code. Never confirm the update.
  private void checkInstaller(Activity activity,String installed) throws Exception {
    Context app=getTargetContext();
    Class<?> updaterClass=app.getClassLoader().loadClass("app.myday.reminders.AppUpdater");
    Field field=updaterClass.getDeclaredField("updater");
    field.setAccessible(true);
    Object controller=field.get(null);
    Field file=controller.getClass().getDeclaredField("apk");
    Field latest=controller.getClass().getDeclaredField("latest");
    Method show=controller.getClass().getDeclaredMethod("show",String.class,String.class,int.class);
    file.setAccessible(true);
    latest.setAccessible(true);
    show.setAccessible(true);
    File candidate=fixture("newer");
    runOnMainSync(()->{
      try {
        file.set(controller,candidate);
        latest.set(controller,"123.0.0");
        show.invoke(controller,"ready","",100);
      }catch(Exception e){throw new IllegalStateException(e);}
    });
    eval(activity,"window.dispatchEvent(new Event('myday-update'))");
    expect(activity,"!!Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Install update')","Ready to install");
    eval(activity,"Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Install update').click()");
    // The shell checks the foreground system activity before pressing Back.
    // No accessibility automation runs inside the app under test.
    boolean cancelled=false;
    for(int i=0;i<100;i++){
      Thread.sleep(400);
      if("true".equals(eval(activity,"JSON.parse(MyDayAndroid.updateStatus()).state==='error'"))) {
        cancelled=true; break;
      }
    }
    if(!cancelled)throw new AssertionError("Missing cancellation: "+eval(activity,"MyDayAndroid.updateStatus()"));
    if(!installed.equals(app.getPackageManager().getPackageInfo(app.getPackageName(),0).versionName))
      throw new AssertionError("Unexpected replacement");
  }
  private String eval(Activity a, String js) throws Exception {
    ArrayBlockingQueue<String> out = new ArrayBlockingQueue<>(1);
    runOnMainSync(() -> {
      WebView view = find(a.getWindow().getDecorView());
      if (view == null) out.offer("null");
      else view.evaluateJavascript(js, result -> out.offer(String.valueOf(result)));
    });
    return out.poll(10,TimeUnit.SECONDS);
  }
  private void expect(Activity a, String js, String step) throws Exception {
    for(int i=0;i<30;i++) {
      if("true".equals(eval(a,js))) return;
      Thread.sleep(200);
    }
    throw new AssertionError(step+" failed: "+eval(a,"document.body.innerText.slice(-700)")+
      " / "+eval(a,"MyDayAndroid.status()"));
  }
  @Override public void onStart() {
    Bundle result = new Bundle();
    try {
      String app = "app.myday.reminders";
      Intent launch = new Intent(Intent.ACTION_MAIN).setClassName(app,app+".MainActivity")
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      Activity activity = startActivitySync(launch);
      String ready = "!!(window.MyDayAndroid && document.querySelector('nav') && document.body.innerText.length>50)";
      boolean rendered = false;
      for (int i=0; i<40; i++) {
        if ("true".equals(eval(activity, ready))) { rendered=true; break; }
        Thread.sleep(500);
      }
      if (!rendered) throw new AssertionError("Dashboard did not render");
      Thread.sleep(1500);
      String version=getTargetContext().getPackageManager().getPackageInfo(app,0).versionName;
      verifyUpdates(version);
      result.putString("verifier","newer accepted, wrong key/package/version rejected");
      eval(activity,"document.querySelector('nav button[aria-label=Profile]').click()");
      expect(activity,"document.body.innerText.includes('Updates') && document.body.innerText.includes('"+version+"')" +
        " && Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Update now' && !b.disabled)",
        "Profile update button and version");
      result.putString("updates","MyDay Alarm "+version+" update control visible");
      if(installerOnly){
        checkInstaller(activity,version);
        result.putString("installer","Android displayed user confirmation, cancellation kept MyDay installed");
        runOnMainSync(activity::finish);
        finish(Activity.RESULT_OK,result);
        return;
      }
      eval(activity,"document.querySelector('nav button[aria-label=Home]').click()");
      expect(activity,"!document.querySelector('.profile-page')","Back to dashboard");
      String status = eval(activity, "JSON.parse(MyDayAndroid.status())");
      result.putString("status",status);
      eval(activity,"document.querySelector('button[aria-label=Notifications]').click()");
      expect(activity,"!!document.querySelector('dialog[open] option[value=bell]')","Alarm options");
      eval(activity,"(()=>{const el=document.querySelector('dialog[open] option[value=bell]').parentElement;" +
        "el.value='bell';el.dispatchEvent(new Event('change',{bubbles:true}))})()");
      expect(activity,"document.querySelector('dialog[open] select').value==='bell'","Repeating bell");
      if(foregroundOnly){
        android.util.Log.i("MyDay","Starting foreground alarm test");
        eval(activity,"Array.from(document.querySelectorAll('dialog[open] button')).find(b=>b.textContent.includes('Test in 30 seconds')).click()");
        expect(activity,"JSON.parse(MyDayAndroid.status()).testAt>Date.now()","Schedule device check");
        boolean foreground=false;
        for(int i=0;i<76;i++) {
          Thread.sleep(500);
          if("true".equals(eval(activity,"JSON.parse(MyDayAndroid.status()).last==='Alarm playback started'"))) {
            foreground=true; break;
          }
        }
        if(!foreground)throw new AssertionError("No foreground playback: "+eval(activity,"MyDayAndroid.status()"));
        result.putString("foreground","Alarm playback started");
        eval(activity,"MyDayAndroid.stop()");
        Thread.sleep(900);
        runOnMainSync(activity::finish);
        finish(Activity.RESULT_OK,result);
        return;
      }
      eval(activity,"document.querySelector('dialog[open] button[aria-label=Close]').click()");
      expect(activity,"!document.querySelector('dialog[open]')","Close alarm settings");
      // Exercise the shipped editor, React state and scheduling hook without
      // injecting a plan directly into the native scheduler.
      eval(activity,"document.querySelector('nav button.fab').click()");
      expect(activity,"!!document.querySelector('dialog[open] form input[required]')","Open editor");
      // Round up to a real local minute boundary 25–85 seconds ahead.
      long due = ((System.currentTimeMillis()+84999L)/60000L)*60000L;
      result.putString("dueMillis",Long.toString(due));
      String fill = "(()=>{const d=new Date("+due+"),pad=n=>String(n).padStart(2,'0');" +
        "const put=(sel,value)=>{const el=document.querySelector('dialog[open] form '+sel);" +
        "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);" +
        "el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))};" +
        "put('input[required]','L');" +
        "put('input[type=date]',d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()));" +
        "put('input[type=time]',pad(d.getHours())+':'+pad(d.getMinutes()));return true})()";
      if(!"true".equals(eval(activity,fill))) throw new AssertionError("Could not enter task L");
      expect(activity,"!!document.querySelector('dialog[open] form input[type=checkbox]:checked')",
        "Default timed alarm enabled");
      eval(activity,"document.querySelector('dialog[open] form .form-end button.primary').click()");
      expect(activity,"!document.querySelector('dialog[open] form input[required]')","Save task");
      expect(activity,"JSON.parse(MyDayAndroid.status()).nextAt==="+due,"Native registration");
      result.putString("scheduled",eval(activity,"JSON.parse(MyDayAndroid.status())"));
      Thread.sleep(800);
      runOnMainSync(activity::finish);
      result.putString("verified","editor-and-schedule");
      finish(Activity.RESULT_OK,result);
    } catch(Throwable t) {
      result.putString("failure",t.toString());
      finish(Activity.RESULT_CANCELED,result);
    }
  }
}
JAVA
"$tools/aapt2" link -I "$platform" --manifest "$tmp/AndroidManifest.xml" -A "$tmp/fixtures" -o "$tmp/check-raw.apk"
javac --release 8 -classpath "$platform" -d "$tmp/classes" "$tmp/AlarmCheck.java"
jar cf "$tmp/check.jar" -C "$tmp/classes" .
"$tools/d8" --min-api 26 --lib "$platform" --output "$tmp" "$tmp/check.jar"
(cd "$tmp" && zip -q -X check-raw.apk classes.dex)
"$tools/zipalign" 4 "$tmp/check-raw.apk" "$tmp/check-unsigned.apk"
sign_test "$tmp/check-unsigned.apk" "$tmp/check.apk"

for _ in {1..150}; do
  if ! kill -0 "$device" || [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then break; fi
  sleep 2
done
if [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" != 1 ]]; then
  tail -n 60 "$tmp/emulator.log"
  exit 1
fi
app=app.myday.reminders
adb shell wm dismiss-keyguard
adb install --no-incremental "$tmp/app.apk"
adb install --no-incremental "$tmp/check.apk"
adb shell pm grant "$app" android.permission.POST_NOTIFICATIONS
adb shell appops set "$app" SCHEDULE_EXACT_ALARM allow
if [[ "${1:-}" == installer ]]; then
  adb shell appops set "$app" REQUEST_INSTALL_PACKAGES allow
  adb logcat -c
  adb logcat -v brief ActivityTaskManager:I AndroidRuntime:E PackageInstaller:I MyDay:I '*:S' > "$tmp/system.log" &
  logpid=$!
  adb shell am instrument -w -r -e mode installer app.myday.check/.AlarmCheck > "$tmp/report" &
  testpid=$!
  seen=no
  for _ in {1..70}; do
    if ! kill -0 "$testpid" 2>/dev/null; then break; fi
    if adb shell dumpsys activity activities | grep -iE '(topResumedActivity|mResumedActivity|ResumedActivity).*packageinstaller'; then
      sleep 1
      adb shell input keyevent KEYCODE_BACK
      seen=yes
      break
    fi
    sleep 1
  done
  wait "$testpid" || true
  kill "$logpid" 2>/dev/null || true
  cat "$tmp/report"
  if [[ "$seen" != yes ]] || ! grep -Fq 'installer=Android displayed' "$tmp/report"; then
    tail -n 50 "$tmp/system.log"
    exit 1
  fi
  exit 0
fi
if [[ "${1:-}" == foreground ]]; then
  adb shell am instrument -w -r -e mode foreground app.myday.check/.AlarmCheck | tee "$tmp/foreground-report"
  grep -Fq 'foreground=Alarm playback started' "$tmp/foreground-report"
  exit 0
fi
adb shell am instrument -w -r app.myday.check/.AlarmCheck | tee "$tmp/alarm-report"
if ! grep -Fq 'verified=editor-and-schedule' "$tmp/alarm-report"; then
  adb logcat -d -t 120 AndroidRuntime:E chromium:E '*:S'
  exit 1
fi
# Ensure the alarm wakes a stopped process. Force-stop would cancel all alarms.
adb shell input keyevent KEYCODE_HOME
adb shell am kill "$app"
adb shell input keyevent KEYCODE_SLEEP
sleep 2
adb logcat -c
if [[ -n "$(adb shell pidof "$app" || true)" ]]; then
  echo 'MyDay process remained active.'
  exit 1
fi
adb shell dumpsys power | grep -E 'mWakefulness=(Asleep|Dozing)'
adb shell dumpsys alarm | grep -F "$app" | tail -n 12 || true
for _ in {1..55}; do
  if adb shell cmd notification list | grep -F "$app|304|null|" && \
     adb shell dumpsys activity services "$app" | grep -F 'AlarmService' && \
     adb logcat -d -s MyDay:I | grep -F 'Alarm playback started'; then
    pid="$(adb shell pidof "$app" | tr -d '\r')"
    if [[ -n "$pid" ]] && adb shell dumpsys audio | grep -F "/$pid " | grep -F 'state:started' | \
       grep -F 'usage=USAGE_ALARM' | grep -F 'mutedState:none'; then
      echo 'Saved task L in MyDay. Android posted notification 304 and started unmuted alarm audio with the UI closed.'
      adb logcat -d -s MyDay:W
      exit 0
    fi
  fi
  sleep 2
done
adb logcat -d | grep -E 'app.myday.reminders|AlarmService|MyDay|AndroidRuntime|ForegroundServiceStart' | tail -n 80 || true
adb shell dumpsys alarm | grep -F "$app" | tail -n 20 || true
exit 1
