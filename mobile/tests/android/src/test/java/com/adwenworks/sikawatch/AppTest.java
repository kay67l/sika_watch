package com.adwenworks.sikawatch;

import static org.junit.Assert.*;

import android.Manifest;
import android.app.Application;
import android.app.NotificationManager;
import android.app.job.JobScheduler;
import android.content.Context;
import android.webkit.WebView;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.SecretKeySpec;
import org.json.*;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowApplication;

@RunWith(RobolectricTestRunner.class) @Config(sdk = {26, 36})
public class AppTest {
    // ----- a pretend secure key store and a pretend backend
    static final Map<String, SecretKey> KEYS = new HashMap<>();
    public static class FakeGen extends KeyGeneratorSpi { protected void engineInit(SecureRandom r) {} protected void engineInit(java.security.spec.AlgorithmParameterSpec s, SecureRandom r) {} protected void engineInit(int k, SecureRandom r) {} protected SecretKey engineGenerateKey() { SecretKey k = new SecretKeySpec(new byte[32], "AES"); KEYS.put("sika-watch", k); return k; } }
    public static class FakeStore extends KeyStoreSpi { public Key engineGetKey(String a, char[] p) { return KEYS.get(a); } public KeyStore.Entry engineGetEntry(String a, KeyStore.ProtectionParameter p) { return KEYS.containsKey(a) ? new KeyStore.SecretKeyEntry(KEYS.get(a)) : null; } public boolean engineContainsAlias(String a) { return KEYS.containsKey(a); } public void engineLoad(InputStream i, char[] p) {}
        public java.security.cert.Certificate[] engineGetCertificateChain(String a) { return null; } public java.security.cert.Certificate engineGetCertificate(String a) { return null; } public Date engineGetCreationDate(String a) { return null; } public void engineSetKeyEntry(String a, Key k, char[] p, java.security.cert.Certificate[] c) {} public void engineSetKeyEntry(String a, byte[] k, java.security.cert.Certificate[] c) {} public void engineSetCertificateEntry(String a, java.security.cert.Certificate c) {} public void engineDeleteEntry(String a) {} public Enumeration<String> engineAliases() { return Collections.enumeration(KEYS.keySet()); } public int engineSize() { return 0; } public boolean engineIsKeyEntry(String a) { return true; } public boolean engineIsCertificateEntry(String a) { return false; } public String engineGetCertificateAlias(java.security.cert.Certificate c) { return null; } public void engineStore(OutputStream o, char[] p) {} }
    static class Fake extends Provider { Fake() { super("AndroidKeyStore", "1", ""); put("KeyStore.AndroidKeyStore", FakeStore.class.getName()); put("KeyGenerator.AES", FakeGen.class.getName()); } }
    interface Backend { Object[] on(String method, String path, String auth, String body); }
    static Backend backend; static final List<String> SEEN = Collections.synchronizedList(new ArrayList<>());
    static { URL.setURLStreamHandlerFactory(p -> !p.equals("https") ? null : new URLStreamHandler() { protected URLConnection openConnection(URL u) { return new HttpURLConnection(u) {
        final ByteArrayOutputStream out = new ByteArrayOutputStream(); final Map<String, String> h = new HashMap<>(); Object[] r;
        public void setRequestProperty(String k, String v) { h.put(k, v); } public OutputStream getOutputStream() { return out; } public void connect() {} public void disconnect() {} public boolean usingProxy() { return false; }
        public int getResponseCode() throws IOException { String b = new String(out.toByteArray(), StandardCharsets.UTF_8); SEEN.add(getRequestMethod() + " " + url.getFile() + " " + h.get("Authorization")); r = backend.on(getRequestMethod(), url.getFile(), h.get("Authorization"), b); if ((int) r[0] == 0) throw new IOException("offline"); return (int) r[0]; }
        public InputStream getInputStream() { return new ByteArrayInputStream(((String) r[1]).getBytes(StandardCharsets.UTF_8)); } public InputStream getErrorStream() { return getInputStream(); } }; } }); }

    Application c;
    @Before public void start() throws Exception { c = RuntimeEnvironment.getApplication(); Security.removeProvider("AndroidKeyStore"); Security.addProvider(new Fake()); KEYS.clear(); SEEN.clear(); Updater.state = ""; java.lang.reflect.Field f = Net.class.getDeclaredField("base"); f.setAccessible(true); f.set(null, "https://api.example"); backend = (m, p, a, b) -> new Object[] { 500, "{}" }; }

    static boolean until(java.util.concurrent.Callable<Boolean> t) throws Exception { for (int i = 0; i < 200; i++) { org.robolectric.shadows.ShadowLooper.idleMainLooper(); if (t.call()) return true; Thread.sleep(10); } return false; }
    void add(String text, long at) { SmsQueue.add(c, SmsQueue.READY, "MobileMoney", text, at); }

    @Test public void vaultKeepsNothingReadable() { Vault v = new Vault(c); assertTrue(v.put("token", "secret-token")); assertEquals("secret-token", new Vault(c).get("token")); assertFalse(c.getSharedPreferences("vault", 0).getAll().toString().contains("secret")); v.put("token", null); assertNull(v.get("token")); }

    @Test public void queueSendsOnceAndSurvivesBeingOffline() throws Exception {
        add("one", 1); add("one", 1); add("two", 2); List<String> got = new ArrayList<>(); int[] calls = {0};
        backend = (m, p, a, b) -> { assertEquals("Bearer dev", a); assertEquals("/sms", p); if (calls[0]++ == 0) return new Object[] {0, ""}; try { JSONArray q = new JSONObject(b).getJSONArray("messages"), ok = new JSONArray(); for (int i = 0; i < q.length(); i++) { JSONObject o = q.getJSONObject(i); got.add(o.getString("text")); assertTrue(o.getString("id").matches("[A-Za-z0-9_:.-]{1,100}")); assertTrue(o.getString("received_at").endsWith("Z")); ok.put(o.getString("id")); } return new Object[] {200, new JSONObject().put("accepted", ok).toString()}; } catch (JSONException e) { throw new RuntimeException(e); } };
        assertEquals(0, SmsQueue.send(c, "dev")); assertEquals(200, SmsQueue.send(c, "dev")); assertEquals(Arrays.asList("one", "two"), got); assertEquals(200, SmsQueue.send(c, "dev")); assertEquals(2, calls[0]); }

    @Test public void oddTextsStayUntilTheOwnerDecides() throws Exception {
        List<String> got = new ArrayList<>(); backend = (m, p, a, b) -> { try { org.json.JSONArray in = new JSONObject(b).getJSONArray("messages"), ids = new org.json.JSONArray(); for (int i = 0; i < in.length(); i++) { got.add(in.getJSONObject(i).getString("text")); ids.put(in.getJSONObject(i).getString("id")); } return new Object[] {200, "{\"accepted\":" + ids + "}"}; } catch (org.json.JSONException e) { throw new AssertionError(e); } };
        SmsQueue.add(c, SmsQueue.ODD, "T-CASH", "yes", 1); SmsQueue.add(c, SmsQueue.ODD, "T-CASH", "no", 2); assertEquals(200, SmsQueue.send(c, "dev")); assertTrue(got.isEmpty());
        SmsQueue.decide(c, SmsQueue.odd(c).getJSONObject(1).getString("id"), false); SmsQueue.decide(c, SmsQueue.odd(c).getJSONObject(0).getString("id"), true); assertEquals(0, SmsQueue.odd(c).length());
        assertEquals(200, SmsQueue.send(c, "dev")); assertEquals(Arrays.asList("yes"), got); }
    // ----- offline: the real receiver, the real queue, then a "restart" (everything read back from storage)
    void text(String from, String body) throws Exception {
        android.content.Intent i = new android.content.Intent(android.provider.Telephony.Sms.Intents.SMS_RECEIVED_ACTION);
        i.putExtra("pdus", new Object[] {pdu(from, body)}); i.putExtra("format", "3gpp"); new SmsReceiver().onReceive(c, i); }
    static byte[] pdu(String from, String body) {   // an SMS as it comes over the air: a named sender, and text in UCS-2
        try { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] name = gsm7(from), t = body.getBytes("UTF-16BE"); o.write(0); o.write(4); o.write((from.length() * 7 + 3) / 4); o.write(0xD0); o.write(name); o.write(0); o.write(8); o.write(new byte[] {0x62, 0x21, 0x13, 0x00, 0x10, 0x34, 0x00}); o.write(t.length); o.write(t); return o.toByteArray(); } catch (IOException e) { throw new AssertionError(e); } }
    static byte[] gsm7(String s) { byte[] r = new byte[(s.length() * 7 + 7) / 8]; for (int i = 0; i < s.length(); i++) for (int b = 0; b < 7; b++) if ((s.charAt(i) >> b & 1) == 1) r[(i * 7 + b) / 8] |= 1 << ((i * 7 + b) % 8); return r; }

    @Test public void paymentsThatArriveOfflineAreSentLater() throws Exception {
        Prefs.of(c).edit().putBoolean("sms", true).putBoolean("notif", true).commit(); new Vault(c).put("device", "dev"); Shadows.shadowOf((android.net.ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE)).setDefaultNetworkActive(false);
        text("T-CASH", "0000015 GHS1.00 received. New balance GHS2.00"); text("MobileMoney", "Payment received for GHS 5.00. Current Balance: GHS 9.00"); text("Mama", "I sent you GHS 5.00, balance is 2");
        assertEquals(2, Prefs.of(c).getInt("waiting", 0)); android.app.job.JobInfo job = c.getSystemService(JobScheduler.class).getPendingJob(2); assertTrue("survives a restart", job.isPersisted()); assertEquals("waits for internet", android.app.job.JobInfo.NETWORK_TYPE_ANY, job.getNetworkType());
        backend = (m, p, a, b) -> new Object[] {0, ""}; assertEquals(0, SmsQueue.send(c, "dev")); assertEquals(2, Prefs.of(c).getInt("waiting", 0)); assertEquals(0, Prefs.of(c).getInt("sendStatus", -1));
        backend = (m, p, a, b) -> new Object[] {502, "{}"}; assertEquals(502, SmsQueue.send(c, "dev")); assertEquals(2, Prefs.of(c).getInt("waiting", 0));
        List<String> got = new ArrayList<>(); backend = (m, p, a, b) -> { try { JSONArray q = new JSONObject(b).getJSONArray("messages"), ok = new JSONArray(); for (int i = 0; i < q.length(); i++) { got.add(q.getJSONObject(i).getString("from")); ok.put(q.getJSONObject(i).getString("id")); } return new Object[] {200, new JSONObject().put("accepted", ok).toString()}; } catch (JSONException e) { throw new AssertionError(e); } };
        assertEquals(200, SmsQueue.send(c, "dev")); SyncJob.tell(c); assertEquals(Arrays.asList("T-CASH", "MobileMoney"), got); assertEquals(0, Prefs.of(c).getInt("waiting", -1)); assertTrue(Prefs.of(c).getLong("sentAt", 0) > 0);
        assertNull(Shadows.shadowOf((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).getNotification(5)); }

    @Test public void endedSessionKeepsPaymentsForTheSameOwnerOnly() throws Exception {
        String[] phone = {"+233241234567"}; backend = (m, p, a, b) -> p.equals("/auth/2fa") ? new Object[] {200, "{\"session\":{\"token\":\"T\",\"user\":{\"role\":\"owner\",\"phone\":\"" + phone[0] + "\"}}}"} : new Object[] {404, "{}"};
        MainActivity a = Robolectric.buildActivity(MainActivity.class).setup().get(); WebView w = (WebView) ((android.view.ViewGroup) ((android.view.ViewGroup) a.findViewById(android.R.id.content)).getChildAt(0)).getChildAt(0);
        Object n = Shadows.shadowOf(w).getJavascriptInterface("Native"); java.lang.reflect.Method call = n.getClass().getMethod("call", String.class, String.class, String.class, String.class), out = n.getClass().getMethod("signedOut", boolean.class); call.setAccessible(true); out.setAccessible(true);
        call.invoke(n, "1", "POST", "/auth/2fa", "{}"); assertTrue(until(() -> "T".equals(new Vault(c).get("token")) && !Prefs.of(c).getString("owner", "").isEmpty()));
        Prefs.of(c).edit().putBoolean("sms", true).commit(); add("one", 1); out.invoke(n, true); assertNull(new Vault(c).get("token")); text("MobileMoney", "Payment received for GHS 5.00. Current Balance: GHS 9.00"); assertEquals(2, Prefs.of(c).getInt("waiting", 0));
        call.invoke(n, "2", "POST", "/auth/2fa", "{}"); assertTrue(until(() -> "T".equals(new Vault(c).get("token")))); Thread.sleep(50); assertEquals(2, Prefs.of(c).getInt("waiting", 0)); assertTrue(Prefs.of(c).getBoolean("sms", false));
        out.invoke(n, true); phone[0] = "+233550000000"; call.invoke(n, "3", "POST", "/auth/2fa", "{}"); assertTrue(until(() -> Prefs.of(c).getInt("waiting", -1) == 0)); assertFalse(Prefs.of(c).getBoolean("sms", true)); }

    @Test public void thePhoneChecksInAndSaysWhenPermissionIsLost() throws Exception {
        List<String> got = new ArrayList<>(); backend = (m, p, a, b) -> { if (p.equals("/devices/status")) got.add(b); return new Object[] {200, "{\"ok\":true}"}; }; ShadowApplication app = Shadows.shadowOf(c); NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        SyncJob.checkIn(c, "dev", true); assertTrue("nothing to say while reading was never on", got.isEmpty());
        app.grantPermissions(android.Manifest.permission.RECEIVE_SMS); Prefs.of(c).edit().putBoolean("sms", true).commit(); SyncJob.checkIn(c, "dev", false); SyncJob.checkIn(c, "dev", false); assertEquals("only when something changed", 1, got.size()); SyncJob.checkIn(c, "dev", true); assertEquals(2, got.size()); assertTrue(new JSONObject(got.get(1)).getBoolean("permission"));
        app.denyPermissions(android.Manifest.permission.RECEIVE_SMS); SyncJob.checkIn(c, "dev", false); assertEquals(3, got.size()); assertFalse(new JSONObject(got.get(2)).getBoolean("permission")); assertNotNull(Shadows.shadowOf(nm).getNotification(7));
        Prefs.of(c).edit().putBoolean("sms", false).commit(); SyncJob.checkIn(c, "dev", false); assertFalse(new JSONObject(got.get(3)).getBoolean("sms")); assertNull(Shadows.shadowOf(nm).getNotification(7)); SyncJob.checkIn(c, "dev", true); assertEquals(4, got.size()); }

    @Test public void recordsAreOnlyKeptWhenTheyAreTheRightFile() throws Exception {
        File f = new File(c.getCacheDir(), "records"); String ok = "/records?month=2026-12&format=pdf"; backend = (m, p, a, b) -> new Object[] {200, "%PDF-1.7 x"};
        assertEquals("application/pdf", Net.download(c, ok, "t", f).body); assertTrue(f.delete()); assertEquals(502, Net.download(c, ok.replace("pdf", "xlsx"), "t", f).status); assertFalse(f.exists()); assertEquals(400, Net.download(c, "/summary", "t", f).status);
        backend = (m, p, a, b) -> new Object[] {403, "{\"error\":{\"code\":\"pin_required\"}}"}; assertTrue(Net.download(c, ok, "t", f).body.contains("pin_required")); }

    @Test public void oneBadMessageDoesNotBlockTheRest() throws Exception {
        for (int i = 0; i < 25; i++) add("m" + i, i); List<String> got = new ArrayList<>();
        backend = (m, p, a, b) -> { try { JSONArray q = new JSONObject(b).getJSONArray("messages"), ok = new JSONArray(); assertTrue(q.length() <= 20); if (b.contains("\"m3\"")) return new Object[] {400, "{}"}; for (int i = 0; i < q.length(); i++) { got.add(q.getJSONObject(i).getString("text")); ok.put(q.getJSONObject(i).getString("id")); } return new Object[] {200, new JSONObject().put("accepted", ok).toString()}; } catch (JSONException e) { throw new RuntimeException(e); } };
        assertEquals(200, SmsQueue.send(c, "dev")); assertEquals(24, got.size()); }

    @Test public void onlyOurOwnBackendPaths() { for (String p : new String[] {"//evil.example/x", "/../x", "/a b", "http://evil"}) { int n = SEEN.size(); int s = Net.call(c, "GET", p, null, "t").status; if (s != 400) assertTrue(p, SEEN.size() == n + 1 && !SEEN.get(n).contains("evil.example/x null")); } assertEquals(400, Net.call(c, "GET", "/../x", null, "t").status); assertEquals(400, Net.call(c, "PUT", "/x", null, "t").status); }

    @Test public void updateIsRefusedWhenItIsNotOurs() {
        backend = (m, p, a, b) -> p.equals("/app/version") ? new Object[] {200, "{\"version_code\":9,\"version_name\":\"9\",\"apk_url\":\"/x.apk\",\"sha256\":\"00\"}"} : new Object[] {200, "not an app"};
        Updater.check(c, true); assertEquals("failed", Updater.state); assertFalse(Updater.ready(c)); assertFalse(new File(c.getFilesDir(), "update.apk").exists());
        String hash = "6a9bd1b2f7a5d0d0"; try { StringBuilder s = new StringBuilder(); for (byte x : MessageDigest.getInstance("SHA-256").digest("not an app".getBytes())) s.append(String.format("%02x", x)); hash = s.toString(); } catch (Exception e) { fail(); }
        String h = hash; backend = (m, p, a, b) -> p.equals("/app/version") ? new Object[] {200, "{\"version_code\":9,\"version_name\":\"9\",\"apk_url\":\"/x.apk\",\"sha256\":\"" + h + "\"}"} : new Object[] {200, "not an app"};
        Updater.check(c, true); assertEquals("failed", Updater.state); assertFalse(Updater.ready(c)); }

    @Test public void theAppOpensAndHidesTheTokenFromThePage() throws Exception {
        backend = (m, p, a, b) -> p.equals("/auth/2fa") ? new Object[] {200, "{\"session\":{\"token\":\"TOP-SECRET\",\"user\":{\"name\":\"Ama\"}}}"} : p.equals("/devices") ? new Object[] {200, "{\"device_token\":\"DEV-SECRET\"}"} : new Object[] {404, "{}"};
        MainActivity a = Robolectric.buildActivity(MainActivity.class).setup().get(); assertTrue((a.getWindow().getAttributes().flags & android.view.WindowManager.LayoutParams.FLAG_SECURE) != 0);
        WebView w = (WebView) ((android.view.ViewGroup) ((android.view.ViewGroup) a.findViewById(android.R.id.content)).getChildAt(0)).getChildAt(0); org.robolectric.shadows.ShadowWebView s = Shadows.shadowOf(w); assertTrue(s.getLastLoadedUrl().endsWith("/index.html"));
        android.webkit.WebResourceRequest q = req("https://app.sikawatch.invalid/fonts/outfit.woff2"); assertEquals(200, s.getWebViewClient().shouldInterceptRequest(w, q).getStatusCode());
        for (String u : new String[] {"https://evil.example/a.js", "https://app.sikawatch.invalid/../backend.txt", "https://app.sikawatch.invalid/backend.txt"}) assertEquals(404, s.getWebViewClient().shouldInterceptRequest(w, req(u)).getStatusCode()); assertTrue(s.getWebViewClient().shouldOverrideUrlLoading(w, req("https://evil.example")));
        Object n = s.getJavascriptInterface("Native"); java.lang.reflect.Method call = n.getClass().getMethod("call", String.class, String.class, String.class, String.class), info = n.getClass().getMethod("info"); call.setAccessible(true); info.setAccessible(true);
        call.invoke(n, "1", "POST", "/auth/2fa", "{}"); assertTrue(until(() -> s.getLastEvaluatedJavascript() != null && s.getLastEvaluatedJavascript().startsWith("__done(\"1\",200"))); assertFalse(s.getLastEvaluatedJavascript().contains("SECRET")); assertEquals("TOP-SECRET", new Vault(c).get("token"));
        call.invoke(n, "2", "POST", "/devices", "{}"); assertTrue(until(() -> s.getLastEvaluatedJavascript().startsWith("__done(\"2\""))); assertFalse(s.getLastEvaluatedJavascript().contains("SECRET")); JSONObject o = new JSONObject((String) info.invoke(n)); assertTrue(o.getBoolean("signedIn") && o.getBoolean("linked")); assertFalse(o.toString().contains("SECRET"));
        assertNotNull(c.getSystemService(JobScheduler.class).getPendingJob(1));
        java.lang.reflect.Method open = n.getClass().getMethod("openLink", String.class); open.setAccessible(true);
        for (String u : new String[] {"https://evil.example/a", "https://checkout.paystack.com.evil.example/a", "https://checkout.paystack.com@evil.example/a", "http://wa.me/233", "javascript:alert(1)", "intent://wa.me/1"}) assertEquals(u, false, open.invoke(n, u));
        assertEquals(true, open.invoke(n, "https://checkout.paystack.com/abc_1-2")); assertTrue(until(() -> { android.content.Intent i = Shadows.shadowOf(a).getNextStartedActivity(); return i != null && i.getDataString().equals("https://checkout.paystack.com/abc_1-2"); }));
        java.lang.reflect.Method out = n.getClass().getMethod("signedOut", boolean.class); out.setAccessible(true); out.invoke(n, false); assertNull(new Vault(c).get("token")); assertNull(new Vault(c).get("device"));
    }
    static android.webkit.WebResourceRequest req(String u) { return (android.webkit.WebResourceRequest) java.lang.reflect.Proxy.newProxyInstance(AppTest.class.getClassLoader(), new Class<?>[] {android.webkit.WebResourceRequest.class}, (p, m, a) -> m.getName().equals("getUrl") ? android.net.Uri.parse(u) : m.getReturnType() == boolean.class ? false : null); }

    @Test public void notificationsShow() { Notes.show(c, 5, "Sika Watch", "New activity in your shop"); assertEquals(1, Shadows.shadowOf((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).size()); }
}
