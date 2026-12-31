package com.adwenworks.sikawatch;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PersistableBundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Shows the screens in app/ and does what a page can't: keeps the sign-in token, talks to the backend, reads MoMo SMS, updates the app. */
public final class MainActivity extends Activity {
    private static final String HOST = "app.sikawatch.invalid";   // never a real address: the files come from inside the app
    static volatile boolean visible;
    private static MainActivity now;
    private final ExecutorService work = Executors.newFixedThreadPool(3);
    private WebView web; private Vault vault; private SharedPreferences prefs;
    private boolean loaded; private float top, bottom;

    static void poke() { MainActivity a = now; if (a != null) a.js("window.__event&&__event()"); }
    private void js(String s) { runOnUiThread(() -> { if (web != null) web.evaluateJavascript(s, null); }); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); now = this; vault = new Vault(this); prefs = Prefs.of(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);   // no screenshots, and nothing shown in the recent apps list
        web = new WebView(this); web.setBackgroundColor(0xFF1B2350); web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setSaveFormData(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW); s.setCacheMode(WebSettings.LOAD_NO_CACHE); s.setSupportZoom(false);
        if (Build.VERSION.SDK_INT >= 33) s.setAlgorithmicDarkeningAllowed(false);
        web.setWebViewClient(new Files()); web.addJavascriptInterface(new Bridge(), "Native");
        FrameLayout root = new FrameLayout(this); root.addView(web); setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false); float d = getResources().getDisplayMetrics().density;
            root.setOnApplyWindowInsetsListener((v, in) -> {
                Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()), ime = in.getInsets(WindowInsets.Type.ime());
                v.setPadding(0, 0, 0, ime.bottom); top = bars.top / d; bottom = ime.bottom > 0 ? 0 : bars.bottom / d; insets(); return WindowInsets.CONSUMED;
            });
        }
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        web.loadUrl("https://" + HOST + "/index.html");
        SyncJob.regular(this); SyncJob.soon(this); work.execute(() -> { Updater.check(this, false); poke(); });
    }

    private void insets() { if (loaded) js("window.__insets&&__insets(" + top + "," + bottom + ")"); }
    private void back() { web.evaluateJavascript("window.__back?__back():false", r -> { if (!"true".equals(r)) moveTaskToBack(true); }); }
    @SuppressWarnings("deprecation") @Override public void onBackPressed() { back(); }
    @Override protected void onStart() { super.onStart(); visible = true; SyncJob.soon(this); js("window.__resume&&__resume()"); }
    @Override protected void onStop() { visible = false; js("window.__pause&&__pause()"); super.onStop(); }
    @Override protected void onDestroy() { if (now == this) now = null; work.shutdown(); WebView w = web; web = null; w.destroy(); super.onDestroy(); }

    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        boolean ok = r.length > 0 && r[0] == PackageManager.PERMISSION_GRANTED;
        if (code == 1) { SyncJob.soon(this); if (ok) stayAwake(); prefs.edit().putBoolean("sms", ok).apply(); if (!ok && !shouldShowRequestPermissionRationale(Manifest.permission.RECEIVE_SMS)) openAppSettings(); }
        if (code == 2) prefs.edit().putBoolean("notif", ok).apply();
        poke();
    }
    /** Asks Android, once, not to put the app to sleep: a sleeping app sends payments late. */
    private void stayAwake() {
        if (SyncJob.exempt(this)) return;
        try { startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.fromParts("package", getPackageName(), null))); } catch (android.content.ActivityNotFoundException e) { /* this phone has no such screen */ }
    }

    // ----- a month's records: downloaded to a private file, then copied to where the owner chooses
    private static String saving;
    private java.io.File records() { return new java.io.File(getCacheDir(), "records"); }
    private void saved(String json) { String id = saving; saving = null; records().delete(); if (id != null) js("__done(\"" + id + "\",200," + json + ")"); }
    @Override protected void onActivityResult(int code, int result, Intent d) {
        if (code != 7) return; Uri to = result == RESULT_OK && d != null ? d.getData() : null; if (to == null) { saved("{\"saved\":false}"); return; }
        work.execute(() -> {
            try (java.io.InputStream in = new java.io.FileInputStream(records()); java.io.OutputStream out = getContentResolver().openOutputStream(to)) { byte[] b = new byte[16384]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n); }
            catch (IOException | RuntimeException e) { saved("{\"saved\":false,\"failed\":true}"); return; }
            saved("{\"saved\":true}");
        });
    }
    private void openAppSettings() { startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null))); }

    /** Serves the files inside the app. Any other address gets nothing. */
    private final class Files extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest q) {
            Uri u = q.getUrl(); String p = u.getPath();
            if (HOST.equals(u.getHost()) && p != null && p.matches("/[a-z0-9-]+(/[a-z0-9-]+)?\\.(html|css|js|woff2)")) try {
                String type = p.endsWith(".html") ? "text/html" : p.endsWith(".css") ? "text/css" : p.endsWith(".js") ? "text/javascript" : "font/woff2";
                return new WebResourceResponse(type, "utf-8", 200, "OK", Collections.singletonMap("X-Content-Type-Options", "nosniff"), getAssets().open("app" + p));
            } catch (IOException e) { /* not one of ours */ }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) { return true; }
        @Override public void onPageFinished(WebView v, String u) { loaded = true; insets(); }
    }

    /** What the page may ask for. It is never given the token. */
    private final class Bridge {
        @JavascriptInterface public void call(String id, String method, String path, String body) {
            if (!id.matches("\\d{1,9}")) return;
            work.execute(() -> {
                String token = vault.get("token"); Net.Reply r = Net.call(MainActivity.this, method, path, body, token); String json = "null";
                try { if (!r.body.isEmpty()) json = keep(path, r.status, new JSONObject(r.body)).toString(); } catch (JSONException e) { json = "null"; }
                js("__done(\"" + id + "\"," + r.status + "," + json + ")");
            });
        }
        private JSONObject keep(String path, int status, JSONObject o) throws JSONException {
            if (status < 200 || status > 299) return o;
            JSONObject s = o.optJSONObject("session");
            if (s != null && s.has("token")) { vault.put("token", s.getString("token")); vault.put("device", null); s.remove("token");
                JSONObject u = s.optJSONObject("user"); String who = u == null || !"owner".equals(u.optString("role")) ? "" : u.optString("phone");
                if (who.isEmpty() || !who.equals(prefs.getString("owner", ""))) forget();   // texts kept from before belong to someone else
                prefs.edit().putString("owner", who).remove("told.status").putBoolean("smsLinked", false).apply(); }
            if (path.equals("/devices") && o.has("device_token")) { vault.put("device", o.getString("device_token")); o.remove("device_token"); prefs.edit().putBoolean("smsLinked", o.optBoolean("sms")).apply(); SyncJob.soon(MainActivity.this); }
            return o;
        }
        private void forget() { SmsQueue.clear(MainActivity.this); prefs.edit().remove("told.permission").putBoolean("sms", false).remove("sentAt").apply(); SyncJob.tell(MainActivity.this); }
        @JavascriptInterface public String info() {
            JSONObject o = new JSONObject();
            try {
                boolean can = SyncJob.allowed(MainActivity.this);
                o.put("signedIn", vault.get("token") != null).put("linked", vault.get("device") != null).put("sms", can && prefs.getBoolean("sms", false)).put("notif", prefs.getBoolean("notif", false)).put("auto", prefs.getBoolean("auto", true));
                o.put("device", (Build.MANUFACTURER + " " + Build.MODEL).replaceAll("[^A-Za-z0-9 ._()+-]", "").trim());
                o.put("smsLost", !can && prefs.getBoolean("sms", false)).put("exempt", SyncJob.exempt(MainActivity.this));
                o.put("smsLinked", prefs.getBoolean("smsLinked", true)).put("waiting", prefs.getInt("waiting", 0)).put("sendStatus", prefs.getInt("sendStatus", 200)).put("sentAt", prefs.getLong("sentAt", 0)).put("online", SyncJob.online(MainActivity.this));
                JSONObject u = new JSONObject(); boolean ready = Updater.ready(MainActivity.this);
                u.put("state", ready && !"installing".equals(Updater.state) ? "ready" : Updater.state).put("name", prefs.getString("readyName", "")).put("notes", prefs.getString("readyNotes", "")); o.put("update", u);
                try { o.put("news", new JSONArray(prefs.getString("news", "[]"))); } catch (JSONException e) { o.put("news", new JSONArray()); }
            } catch (JSONException e) { /* leave what we have */ }
            return o.toString();
        }
        @JavascriptInterface public String odd() { return SmsQueue.odd(MainActivity.this).toString(); }
        @JavascriptInterface public void decide(String id, boolean payment) { SmsQueue.decide(MainActivity.this, id, payment); if (payment) SyncJob.soon(MainActivity.this); }
        @JavascriptInterface public String get(String k) { return prefs.getString("page." + k, ""); }
        @JavascriptInterface public void set(String k, String v) { prefs.edit().putString("page." + k, v).apply(); }
        @JavascriptInterface public void signedOut(boolean keep) {   // keep: the session ended by itself, so texts go on being saved for when the same owner signs in again
            vault.put("token", null); vault.put("device", null); prefs.edit().remove("after").putBoolean("smsLinked", false).apply();
            if (!keep) { forget(); prefs.edit().remove("owner").putBoolean("notif", false).apply(); }
        }
        @JavascriptInterface public void sendNow() { SyncJob.soon(MainActivity.this); }
        @JavascriptInterface public void setSms(boolean on) { runOnUiThread(() -> { if (on && checkSelfPermission(Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[] { Manifest.permission.RECEIVE_SMS }, 1); else { prefs.edit().putBoolean("sms", on).apply(); if (on) stayAwake(); SyncJob.soon(MainActivity.this); poke(); } }); }
        @JavascriptInterface public void setNotif(boolean on) { runOnUiThread(() -> { if (on && Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 2); else { prefs.edit().putBoolean("notif", on).apply(); poke(); } }); }
        @JavascriptInterface public void setAuto(boolean on) { prefs.edit().putBoolean("auto", on).apply(); }
        @JavascriptInterface public void checkUpdate() { Updater.state = "checking"; work.execute(() -> { Updater.check(MainActivity.this, true); poke(); }); }
        @JavascriptInterface public void install() { work.execute(() -> { Updater.install(MainActivity.this); poke(); }); }
        @JavascriptInterface public boolean openAuth(String uri) {
            if (uri == null || !uri.startsWith("otpauth://totp/")) return false;
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(uri)); if (i.resolveActivity(getPackageManager()) == null) return false;
            runOnUiThread(() -> startActivity(i)); return true;
        }
        @JavascriptInterface public void download(String id, String path, String name) {
            if (!id.matches("\\d{1,9}") || !name.matches("[a-z0-9-]{1,60}\\.(pdf|xlsx)")) return;
            work.execute(() -> {
                Net.Reply r = Net.download(MainActivity.this, path, vault.get("token"), records()); String json = "null";
                if (r.status != 200) { try { json = new JSONObject(r.body).toString(); } catch (JSONException e) { /* no message */ } js("__done(\"" + id + "\"," + r.status + "," + json + ")"); return; }
                saving = id; runOnUiThread(() -> { try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(r.body).putExtra(Intent.EXTRA_TITLE, name), 7); } catch (android.content.ActivityNotFoundException e) { saved("{\"saved\":false,\"failed\":true}"); } });
            });
        }
        @JavascriptInterface public void stayAwake() { runOnUiThread(MainActivity.this::stayAwake); }
        /** Opens the payment page or WhatsApp in their own app. No other address is opened. */
        @JavascriptInterface public boolean openLink(String url) {
            if (url == null || !url.matches("https://(checkout\\.paystack\\.com|wa\\.me)/[A-Za-z0-9_/-]{1,100}")) return false;
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE);
            runOnUiThread(() -> { try { startActivity(i); } catch (android.content.ActivityNotFoundException e) { js("toast('Install a web browser to open this.')"); } }); return true;
        }
        @JavascriptInterface public void copy(String text) {
            ClipData d = ClipData.newPlainText("Sika Watch key", text); PersistableBundle x = new PersistableBundle(); x.putBoolean(Build.VERSION.SDK_INT >= 33 ? ClipDescription.EXTRA_IS_SENSITIVE : "android.content.extra.IS_SENSITIVE", true); d.getDescription().setExtras(x);
            ((ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(d);
        }
        /** Dark or light icons in the phone's own bars, to suit the screen. */
        @JavascriptInterface public void bars(boolean lightTop) {
            if (Build.VERSION.SDK_INT < 30) return;
            runOnUiThread(() -> {
                boolean night = (getResources().getConfiguration().uiMode & 0x30) == 0x20; WindowInsetsController w = getWindow().getInsetsController(); if (w == null) return;
                int t = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS, n = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                w.setSystemBarsAppearance((lightTop && !night ? t : 0) | (night || !lightTop && !"in".equals(get("bar")) ? 0 : n), t | n);
            });
        }
    }
}
