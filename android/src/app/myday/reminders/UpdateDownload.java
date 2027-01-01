package app.myday.reminders;

import javax.net.ssl.HttpsURLConnection;
import java.io.*;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.function.IntConsumer;

/** Fixed public endpoints only. No credentials, planner content or user IDs. */
final class UpdateDownload {
    static final String REPO = "DhruvSharma-123/MyDay";
    static final String LATEST = "https://api.github.com/repos/" + REPO + "/releases/latest";
    static final long LIMIT = 64L * 1024 * 1024;
    private static final String VERSION = "[0-9]{1,8}[.][0-9]{1,8}[.][0-9]{1,8}";

    private UpdateDownload() {}

    static boolean newer(String version, String current) {
        if (version == null || current == null || !version.matches(VERSION) || !current.matches(VERSION))
            throw new IllegalArgumentException("Invalid release version");
        String[] offered = version.split("[.]"), local = current.split("[.]");
        for (int i=0; i<3; i++) {
            int diff = Integer.parseInt(offered[i]) - Integer.parseInt(local[i]);
            if (diff != 0) return diff > 0;
        }
        return false;
    }

    static String assetUrl(String version) {
        if (!version.matches(VERSION)) throw new IllegalArgumentException("Invalid version");
        return "https://github.com/" + REPO + "/releases/download/android-v" + version + "/MyDay.apk";
    }

    private static HttpsURLConnection open(String endpoint) throws IOException {
        URL url = new URL(endpoint);
        for (int i=0; i<5; i++) {
            String host = url.getHost();
            if (!"https".equals(url.getProtocol()) || url.getUserInfo()!=null ||
                    (url.getPort()!=-1 && url.getPort()!=443) ||
                    !("api.github.com".equals(host) || "github.com".equals(host) ||
                      "release-assets.githubusercontent.com".equals(host) ||
                      "objects.githubusercontent.com".equals(host))) {
                throw new SecurityException("Unexpected download host");
            }
            HttpsURLConnection conn = (HttpsURLConnection)url.openConnection();
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(20000);
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("User-Agent","MyDay-Android-Updater");
            conn.setRequestProperty("Accept-Encoding","identity");
            conn.setRequestProperty("Accept",endpoint.equals(LATEST) ? "application/vnd.github+json" : "application/octet-stream");
            try {
                int code = conn.getResponseCode();
                if (code==200) return conn;
                if (code!=301 && code!=302 && code!=303 && code!=307 && code!=308)
                    throw new IOException("HTTP " + code);
                String redirect = conn.getHeaderField("Location");
                if (redirect==null) throw new IOException("Missing redirect");
                url = new URL(url,redirect);
            } catch (IOException | RuntimeException failure) {
                conn.disconnect();
                throw failure;
            }
            conn.disconnect();
        }
        throw new IOException("Too many redirects");
    }

    static String release() throws IOException {
        HttpsURLConnection conn = open(LATEST);
        try (InputStream in = conn.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] b = new byte[8192];
            int count;
            while ((count=in.read(b))!=-1) {
                if (out.size()+count > 512*1024) throw new IOException("Unexpected metadata size");
                out.write(b,0,count);
            }
            return out.toString("UTF-8");
        } finally { conn.disconnect(); }
    }

    static void download(String version, File apk, long expected, String digest, IntConsumer progress) throws Exception {
        if (expected<=0 || expected>LIMIT || !digest.matches("sha256:[a-fA-F0-9]{64}"))
            throw new SecurityException("Unverified release metadata");
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        HttpsURLConnection conn = open(assetUrl(version));
        try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(apk)) {
            byte[] buf = new byte[32768];
            int count, last=-1;
            long total=0;
            while ((count=in.read(buf))!=-1) {
                total+=count;
                if (total>expected) throw new SecurityException("Oversized update");
                sha.update(buf,0,count);
                out.write(buf,0,count);
                int percent=(int)(total*100L/expected);
                if (percent!=last) { progress.accept(percent); last=percent; }
            }
            if (total!=expected) throw new IOException("Incomplete update");
            out.getFD().sync();
        } finally { conn.disconnect(); }
        StringBuilder check = new StringBuilder("sha256:");
        for (byte b:sha.digest()) check.append(String.format(Locale.ROOT,"%02x",b&255));
        if (!check.toString().equalsIgnoreCase(digest)) throw new SecurityException("Update digest mismatch");
    }
}
