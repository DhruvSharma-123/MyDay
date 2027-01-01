# MyDay Alarm for Android

[Download the signed APK](https://github.com/DhruvSharma-123/MyDay/releases/latest/download/MyDay.apk) · [Move your tasks and set permissions](../README.md#android-alarms-with-the-screen-off)

## On your phone

**Updating from 1.0.0** — Choose **Profile → Back up** for a safety copy, open the new APK and tap **Update**. Keep the installed app and its data. Open the bell and confirm **MyDay Alarm 1.0.1**. You only need to restore a backup when moving from a different install or recovering data.

For a quick check, choose **Repeating bell**, tap **Test in 30 seconds** and lock your phone. This uses the regular scheduler and has its own **Cancel test** button. The separate **Test alarm** button previews the sound immediately. The scheduled test requires the 30-second alarm switch and both permissions. The **Advance reminders and summaries** switch can stay off for deadline alarms.

The bell shows **Next alarm**, alarm volume, and the latest delivery result. Playback started means Android started the player. It cannot confirm the speaker was audible. Use **Task alarm notifications** to inspect alert visibility and **Battery settings** to open the app's system settings. If a test failed, check the timestamp before assuming the last result is from the test.

MyDay Alarm is a separate Android install. The Chrome shortcut keeps its own copy of your tasks. Back up your browser data before switching. Restore replaces the current data in the destination. Keep the original backup until you have checked your tasks and attachments. If the browser and Android app both ring, turn off alarms and notifications in the copy you no longer use.

The APK bundles the planner and local OCR files. It has no Internet permission or sign-in. Attachments and tasks stay on-device. External links like ChatGPT open through Android in a separate app. Removing the APK or clearing app storage deletes its data. Keep a private backup.

### If you cannot hear the alarm

- Open the bell. The app needs notification permission and **Alarms & reminders** access. Check that the **Task alarms** notification category is enabled. Confirm the bell shows **Exact alarms allowed** on supported versions.
- Set the phone's **alarm volume** to a comfortable level. Check Do Not Disturb policies, audio routing and any Samsung battery restrictions. Try **Power pulse** and press **Test alarm** for a three-second preview. MyDay respects the phone's sound settings.
- Check the date, local time and **30-second alarm at task time** for your task. A task with no time has no loud alarm. Completed and deleted tasks do not ring. The alarm notification has **Stop** and **Snooze 5 min**. Snoozing leaves the deadline unchanged.
- Turn on **Advance reminders and summaries** if you also want earlier messages. **Reminder notification sound** opens the Android **Task reminders** category. These ordinary alerts use system notification sounds.
- Closing the app normally is supported. A power-off, a force-stop, revoked access or OS restrictions can prevent delivery. Reopen after force-stop or a time zone change, and unlock the phone after restarting it. Check **Next scheduled alert**. Reopen periodically to refresh the rolling year of recurring events and the queue of up to 20,000 alerts.
- Save a task for two minutes ahead. Press Home, lock the phone and check for the notification and sound at the scheduled time. Test on the target phone before relying on it.

## How it works

The React app projects device-local dates and times into timestamps. The native bridge persists the alert queue and the selected tone in private SQLite storage. It sends only alert fields to the scheduler. Android schedules the next audible deadline with [AlarmManager.setAlarmClock](https://developer.android.com/develop/background-work/services/alarms/schedule) and the next ordinary reminder separately. A separate wake-up broadcast checks for an unclaimed alarm after five seconds. While the activity is visible it also checks the next deadline and displays Stop and Snooze controls. All paths claim the same SQLite event once. The receiver re-arms the queue after delivery, reboot, permission grants and app updates. Delivery does not require a running WebView, a server or a push subscription.

An audible deadline starts a bounded foreground media service and posts a private alarm notification. The player mixes a short alert on Android's alarm audio stream for up to 30 seconds. It leaves media controls alone and skips playback during calls. Simultaneous deadlines share a single alarm. Android may defer ordinary reminders during idle time. [Android notification permissions](https://developer.android.com/develop/ui/views/notifications/notification-permission)

## Build and verification

Use Linux, JDK 17, Node.js 24, npm, zip, unzip, Android SDK Platform 35 and Build Tools 35.0.0. Set ANDROID_HOME to the SDK directory. Use a clean checkout without cloud variables. Android 8 or newer and a current Android System WebView are required.

```sh
npm ci
npm test
BASE_PATH=/ npm run build
bash android/build.sh
(cd android/build && sha256sum --check MyDay-unsigned.apk.sha256)
```

The [Android workflow](../.github/workflows/android.yml) produces the unsigned APK and a checksum. On a disposable Linux runner with KVM, it starts an Android 15 emulator, test-signs a copy, checks that the dashboard renders and schedules a deadline. It closes the UI, checks the process has exited, turns the screen off and checks for notification 304 and the alarm service with an active audio track. The ephemeral test key is unrelated to release signing. The emulator cannot measure speaker volume on a physical phone.

Run the local waveform checks with a JDK.

```sh
mkdir -p android/build/test
javac -d android/build/test android/src/app/myday/reminders/AlarmTone.java android/test/AlarmToneTest.java
java -cp android/build/test app.myday.reminders.AlarmToneTest
```

## Release updates

Increase versionCode and versionName in the manifest. Verify the workflow commit and artifact checksums before signing. Keep the original keystore and password safe outside Git. Android updates require the same signing identity. Use Android Build Tools with the private keystore on the signing computer. The tools will prompt for its password.

```sh
tools="$ANDROID_HOME/build-tools/35.0.0"
"$tools/apksigner" sign --ks "$MYDAY_KEYSTORE" --ks-key-alias myday --out MyDay.apk android/build/MyDay-unsigned.apk
"$tools/apksigner" verify --verbose --print-certs MyDay.apk
sha256sum MyDay.apk
```

Publish the signed file as **MyDay.apk** on the latest GitHub release. Install it over the existing Android app to keep local data. Back up first.
