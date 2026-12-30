package com.adwenworks.sikawatch;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** HTTPS calls to the Sika Watch backend, and nowhere else. */
final class Net {
    static final class Reply { final int status; final String body; Reply(int s, String b) { status = s; body = b; } }
    private static String base;

    private Net() {}

    static synchronized String base(Context c) {
        if (base == null) try (InputStream in = c.getAssets().open("backend.txt")) { base = new String(read(in, 4096), StandardCharsets.UTF_8).trim(); } catch (IOException e) { base = ""; }
        return base;
    }

    static byte[] read(InputStream in, int max) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192]; int n;
        while ((n = in.read(b)) > 0) { o.write(b, 0, n); if (o.size() > max) throw new IOException("too big"); }
        return o.toByteArray();
    }

    /** status 0 means the phone is offline. */
    static Reply call(Context c, String method, String path, String body, String token) {
        String b = base(c);
        if (b.isEmpty()) return new Reply(503, "{\"error\":{\"code\":\"not_open\",\"message\":\"Signing in is not open yet. You can look around the sample shop for now.\"}}");
        if (!b.startsWith("https://") || !path.matches("/[A-Za-z0-9/_?=&%.:~-]*") || path.contains("..") || !method.matches("GET|POST|DELETE")) return new Reply(400, "{\"error\":{\"code\":\"validation\",\"message\":\"That can't be sent.\"}}");
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(b + path).openConnection();
            h.setRequestMethod(method); h.setInstanceFollowRedirects(false); h.setConnectTimeout(15000); h.setReadTimeout(path.equals("/ask") ? 100000 : 45000); h.setUseCaches(false);
            h.setRequestProperty("Accept", "application/json");
            if (token != null) h.setRequestProperty("Authorization", "Bearer " + token);
            if (method.equals("POST")) {
                byte[] out = (body == null || body.isEmpty() ? "{}" : body).getBytes(StandardCharsets.UTF_8);
                h.setDoOutput(true); h.setRequestProperty("Content-Type", "application/json"); h.setFixedLengthStreamingMode(out.length); h.getOutputStream().write(out);
            }
            int s = h.getResponseCode(); InputStream in = s >= 400 ? h.getErrorStream() : h.getInputStream();
            return new Reply(s, in == null ? "" : new String(read(in, 2 << 20), StandardCharsets.UTF_8));
        } catch (IOException e) { return new Reply(0, ""); } finally { if (h != null) h.disconnect(); }
    }
}
