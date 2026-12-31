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

    static synchronized void add(Context c, String box, String from, String text, long at) {
        try {
            StringBuilder id = new StringBuilder("sms-");
            for (byte b : MessageDigest.getInstance("SHA-256").digest((from + "|" + at + "|" + text).getBytes(StandardCharsets.UTF_8))) id.append(String.format("%02x", b));
            Vault v = new Vault(c); JSONArray q = load(v, box);
            for (int i = 0; i < q.length(); i++) if (q.getJSONObject(i).getString("id").contentEquals(id)) return;
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US); f.setTimeZone(TimeZone.getTimeZone("UTC"));
            q.put(new JSONObject().put("id", id.toString()).put("from", from).put("text", text).put("received_at", f.format(new Date(at))));
            while (q.length() > (box.equals(ODD) ? MAX_ODD : MAX)) q.remove(0);
            v.put(box, q.toString());
        } catch (Exception e) { /* nothing safe to do: the message is still in the phone's own inbox */ }
    }

    private static synchronized void drop(Context c, String box, Set<String> ids) throws JSONException {
        Vault v = new Vault(c); JSONArray q = load(v, box), left = new JSONArray();
        for (int i = 0; i < q.length(); i++) if (!ids.contains(q.getJSONObject(i).getString("id"))) left.put(q.get(i));
        v.put(box, left.length() == 0 ? null : left.toString());
    }

    static synchronized void clear(Context c) { Vault v = new Vault(c); v.put(READY, null); v.put(ODD, null); }

    static synchronized JSONArray odd(Context c) { return load(new Vault(c), ODD); }
    /** The owner's answer about an odd one: a payment is moved to the messages to send, anything else is forgotten. */
    static synchronized void decide(Context c, String id, boolean payment) {
        try {
            Vault v = new Vault(c); JSONArray odd = load(v, ODD), q = load(v, READY);
            for (int i = 0; i < odd.length(); i++) if (odd.getJSONObject(i).getString("id").equals(id)) {
                if (payment && !v.put(READY, q.put(odd.get(i)).toString())) return;
                drop(c, ODD, java.util.Collections.singleton(id)); return;
            }
        } catch (JSONException e) { /* leave it where it is */ }
    }

    /** Returns the HTTP status that stopped it, or 200 when the queue is empty. */
    static int send(Context c, String token) {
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
