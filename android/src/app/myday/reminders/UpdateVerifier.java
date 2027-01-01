package app.myday.reminders;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import java.io.File;

/** Only this install's signing identity may publish a higher version of this app. */
final class UpdateVerifier {
    private UpdateVerifier() {}

    @SuppressWarnings("deprecation")
    private static Signature signer(PackageInfo info) {
        Signature[] signers = Build.VERSION.SDK_INT >= 28
            ? (info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners())
            : info.signatures;
        if (signers == null || signers.length != 1)
            throw new SecurityException("Missing or ambiguous APK signature");
        return signers[0];
    }

    @SuppressWarnings("deprecation")
    static void verify(Context context, File apk, String expectedVersion) throws Exception {
        PackageManager pm = context.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28
            ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo installed = pm.getPackageInfo(context.getPackageName(), flags);
        PackageInfo candidate = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (candidate == null || !installed.packageName.equals(candidate.packageName)
                || !expectedVersion.equals(candidate.versionName)
                || !UpdateDownload.newer(candidate.versionName, installed.versionName)
                || !signer(installed).equals(signer(candidate)))
            throw new SecurityException("APK identity mismatch");
        boolean upgrade = Build.VERSION.SDK_INT >= 28
            ? candidate.getLongVersionCode() > installed.getLongVersionCode()
            : candidate.versionCode > installed.versionCode;
        if (!upgrade) throw new SecurityException("Update must increase the version code");
    }
}
