package com.adwenworks.sikawatch;

import android.content.Context;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** MoMo messages waiting to be sent, encrypted on the phone. They leave the queue once the backend says it has them. */
final class SmsQueue {
    /** READY waits to be sent. ODD never leaves the phone unless the owner says it is a payment. */
    static final String READY = "sms", ODD = "odd";
    private static final int MAX = 500, MAX_ODD = 20, BATCH = 20;
    private SmsQueue() {}

    private static JSONArray load(Vault v, String box) { try { String s = v.get(box); return s == null ? new JSONArray() : new JSONArray(s); } catch (JSONException e) { return new JSONArray(); } }

    /** Saves the box, and the number waiting, which the screens show. */
    private static boolean save(Context c, Vault v, String box, JSONArray q) {
        boolean ok = v.put(box, q.length() == 0 ? null : q.toString()); if (ok && box.equals(READY)) Prefs.of(c).edit().putInt("waiting", q.length()).apply(); return ok;
    }

    /** False if the phone could not store it. */
    static synchronized boolean add(Context c, String box, String from, String text, long at) {
        try {
            StringBuilder id = new StringBuilder("sms-");
            for (byte b : MessageDigest.getInstance("SHA-256").digest((from + "|" + at + "|" + text).getBytes(StandardCharsets.UTF_8))) id.append(String.format("%02x", b));
            Vault v = new Vault(c); JSONArray q = load(v, box);
            for (int i = 0; i < q.length(); i++) if (q.getJSONObject(i).getString("id").contentEquals(id)) return true;
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US); f.setTimeZone(TimeZone.getTimeZone("UTC"));
            q.put(new JSONObject().put("id", id.toString()).put("from", from).put("text", text).put("received_at", f.format(new Date(at))));
            while (q.length() > (box.equals(ODD) ? MAX_ODD : MAX)) q.remove(0);
            return save(c, v, box, q);
        } catch (Exception e) { return false; }
    }

    private static synchronized void drop(Context c, String box, Set<String> ids) throws JSONException {
        Vault v = new Vault(c); JSONArray q = load(v, box), left = new JSONArray();
        for (int i = 0; i < q.length(); i++) if (!ids.contains(q.getJSONObject(i).getString("id"))) left.put(q.get(i));
        save(c, v, box, left);
    }

    static synchronized void clear(Context c) { Vault v = new Vault(c); save(c, v, READY, new JSONArray()); save(c, v, ODD, new JSONArray()); }

    static synchronized JSONArray odd(Context c) { return load(new Vault(c), ODD); }
    /** The owner's answer about an odd one: a payment is moved to the messages to send, anything else is forgotten. */
    static synchronized void decide(Context c, String id, boolean payment) {
        try {
            Vault v = new Vault(c); JSONArray odd = load(v, ODD), q = load(v, READY);
            for (int i = 0; i < odd.length(); i++) if (odd.getJSONObject(i).getString("id").equals(id)) {
                if (payment && !save(c, v, READY, q.put(odd.get(i)))) return;
                drop(c, ODD, java.util.Collections.singleton(id)); return;
            }
        } catch (JSONException e) { /* leave it where it is */ }
    }

    /** Returns the HTTP status that stopped it (0: no internet), or 200 when the queue is empty. */
    static int send(Context c, String token) {
        boolean some = Prefs.of(c).getInt("waiting", 0) > 0; int s = push(c, token);
        android.content.SharedPreferences.Editor e = Prefs.of(c).edit().putInt("sendStatus", s); if (s == 200 && some) e.putLong("sentAt", System.currentTimeMillis()); if (s == 403) e.putBoolean("smsLinked", false); e.apply();
        return s;
    }
    private static int push(Context c, String token) {
        int size = BATCH;
        try {
            while (true) {
                JSONArray q; synchronized (SmsQueue.class) { q = load(new Vault(c), READY); }
                if (q.length() == 0) return 200;
                JSONArray some = new JSONArray(); for (int i = 0; i < Math.min(size, q.length()); i++) some.put(q.get(i));
                Net.Reply r = Net.call(c, "POST", "/sms", new JSONObject().put("messages", some).toString(), token);
                Set<String> done = new HashSet<>();
                if (r.status == 200) {
                    JSONArray a = new JSONObject(r.body).getJSONArray("accepted"); for (int i = 0; i < a.length(); i++) done.add(a.getString(i));
                    if (done.isEmpty()) return 502;
                } else if (r.status == 400 || r.status == 413) {   // one bad message must not block the rest: find it by sending one at a time
                    if (size > 1) { size = 1; continue; }
                    done.add(some.getJSONObject(0).getString("id"));
                } else return r.status;
                drop(c, READY, done);
            }
        } catch (JSONException e) { return 502; }
    }
}
