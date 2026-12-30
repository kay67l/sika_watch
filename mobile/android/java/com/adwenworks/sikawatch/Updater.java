package com.adwenworks.sikawatch;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import org.json.JSONObject;

/** The app updates itself: asks the backend for the newest version, downloads it, and installs it only if it carries our own signature. */
final class Updater {
    static volatile String state = "";
    private static final long EVERY = 6 * 3600000L;
    private static final int MAX = 60 << 20;
    private Updater() {}

    private static File file(Context c) { return new File(c.getFilesDir(), "update.apk"); }

    static long mine(Context c) { try { return code(c.getPackageManager().getPackageInfo(c.getPackageName(), 0)); } catch (PackageManager.NameNotFoundException e) { return 0; } }
    @SuppressWarnings("deprecation") private static long code(PackageInfo i) { return Build.VERSION.SDK_INT >= 28 ? i.getLongVersionCode() : i.versionCode; }

    /** Is there a checked, newer version on the phone waiting to be installed? */
    static boolean ready(Context c) {
        long v = Prefs.of(c).getLong("readyCode", 0); if (v == 0) return false;
        if (v > mine(c) && file(c).exists()) return true;
        file(c).delete(); Prefs.of(c).edit().remove("readyCode").apply(); return false;
    }

    static synchronized void check(Context c, boolean asked) {
        SharedPreferences p = Prefs.of(c); if (Net.base(c).isEmpty()) { if (asked) state = "newest"; return; }
        if (!asked && (!p.getBoolean("auto", true) || Math.abs(System.currentTimeMillis() - p.getLong("checked", 0)) < EVERY)) return;
        state = "checking"; Net.Reply r = Net.call(c, "GET", "/app/version", null, null);
        if (r.status == 0) { state = "offline"; return; }
        try {
            if (r.status != 200) throw new IOException("status " + r.status);
            JSONObject o = new JSONObject(r.body); long v = o.getLong("version_code");
            p.edit().putLong("checked", System.currentTimeMillis()).putString("news", String.valueOf(o.optJSONArray("whats_new"))).apply();
            if (v <= mine(c)) { state = "newest"; return; }
            if (ready(c) && p.getLong("readyCode", 0) == v) { state = "ready"; return; }
            state = "getting"; File f = file(c), part = new File(c.getFilesDir(), "update.part");
            p.edit().remove("readyCode").apply(); f.delete();
            String hash = download(new URL(new URL(Net.base(c)), o.getString("apk_url")), part);
            if (!hash.equalsIgnoreCase(o.getString("sha256")) || !ours(c, part, v) || !part.renameTo(f)) { part.delete(); throw new IOException("not a good update"); }
            p.edit().putLong("readyCode", v).putString("readyName", o.optString("version_name")).putString("readyNotes", o.optString("notes")).apply();
            state = "ready";
        } catch (Exception e) { state = "failed"; }
    }

    private static String download(URL u, File to) throws Exception {
        if (!u.getProtocol().equals("https")) throw new IOException("https only");
        HttpURLConnection h = (HttpURLConnection) u.openConnection(); h.setConnectTimeout(15000); h.setReadTimeout(60000);
        MessageDigest d = MessageDigest.getInstance("SHA-256"); int total = 0, n; byte[] b = new byte[16384];
        try {
            if (h.getResponseCode() != 200) throw new IOException("status " + h.getResponseCode());
            try (InputStream in = h.getInputStream(); OutputStream out = new FileOutputStream(to)) { while ((n = in.read(b)) > 0) { total += n; if (total > MAX) throw new IOException("too big"); d.update(b, 0, n); out.write(b, 0, n); } }
        } finally { h.disconnect(); }
        StringBuilder s = new StringBuilder(); for (byte x : d.digest()) s.append(String.format("%02x", x)); return s.toString();
    }

    @SuppressWarnings("deprecation") private static Signature[] signers(PackageInfo i) {
        if (Build.VERSION.SDK_INT < 28) return i.signatures;
        return i.signingInfo == null ? null : i.signingInfo.getApkContentsSigners();
    }
    @SuppressWarnings("deprecation") private static boolean ours(Context c, File f, long v) throws PackageManager.NameNotFoundException {
        PackageManager pm = c.getPackageManager(); int flag = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo n = pm.getPackageArchiveInfo(f.getPath(), flag), me = pm.getPackageInfo(c.getPackageName(), flag); if (n == null) return false;
        Signature[] a = signers(n), b = signers(me);
        return c.getPackageName().equals(n.packageName) && code(n) == v && a != null && b != null && a.length > 0 && new HashSet<>(Arrays.asList(a)).equals(new HashSet<>(Arrays.asList(b)));
    }

    /** While nobody is using the app. Android allows this without a question from Android 12 on, once the owner has allowed updates. */
    static void installQuietly(Context c) {
        if (Build.VERSION.SDK_INT < 31 || MainActivity.visible || !Prefs.of(c).getBoolean("auto", true) || !ready(c)) return;
        if (c.getPackageManager().canRequestPackageInstalls()) install(c);
        else if (Prefs.of(c).getLong("told", 0) != Prefs.of(c).getLong("readyCode", 0)) { Prefs.of(c).edit().putLong("told", Prefs.of(c).getLong("readyCode", 0)).apply(); Notes.show(c, 2, "Sika Watch has a new version", "Open the app to update it."); }
    }

    static void install(Context c) {
        if (!ready(c)) return; state = "installing"; PackageInstaller pi = c.getPackageManager().getPackageInstaller(); int id = -1;
        try {
            for (PackageInstaller.SessionInfo s : pi.getMySessions()) pi.abandonSession(s.getSessionId());   // left over from an update that was not finished
            PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL); sp.setAppPackageName(c.getPackageName());
            if (Build.VERSION.SDK_INT >= 31) sp.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
            id = pi.createSession(sp); File f = file(c);
            try (PackageInstaller.Session s = pi.openSession(id)) {
                try (InputStream in = new FileInputStream(f); OutputStream out = s.openWrite("app", 0, f.length())) { byte[] b = new byte[16384]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n); s.fsync(out); }
                int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);   // Android fills in the result
                s.commit(PendingIntent.getBroadcast(c, id, new Intent(c, InstallReceiver.class), fl).getIntentSender());
            }
        } catch (Exception e) { state = "failed"; if (id >= 0) try { pi.abandonSession(id); } catch (Exception x) { /* already gone */ } }
    }
}
