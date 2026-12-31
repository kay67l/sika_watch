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

    /** Saves a file the backend makes (a month's records). The body of the reply is the file's type, or the error. */
    static Reply download(Context c, String path, String token, java.io.File to) {
        String b = base(c); if (!b.startsWith("https://") || !path.matches("/records\\?month=[0-9]{4}-[0-9]{2}&format=(pdf|xlsx)")) return new Reply(400, "");
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(b + path).openConnection(); h.setInstanceFollowRedirects(false); h.setConnectTimeout(15000); h.setReadTimeout(100000); h.setUseCaches(false);
            if (token != null) h.setRequestProperty("Authorization", "Bearer " + token);
            int s = h.getResponseCode(); if (s != 200) { InputStream in = h.getErrorStream(); return new Reply(s, in == null ? "" : new String(read(in, 65536), StandardCharsets.UTF_8)); }
            byte[] file = read(h.getInputStream(), 12 << 20); boolean pdf = path.endsWith("pdf");
            if (file.length < 4 || (pdf ? file[0] != '%' || file[1] != 'P' : file[0] != 'P' || file[1] != 'K')) return new Reply(502, "");   // not the kind of file asked for
            try (java.io.FileOutputStream o = new java.io.FileOutputStream(to)) { o.write(file); }
            return new Reply(200, pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        } catch (IOException e) { return new Reply(0, ""); } finally { if (h != null) h.disconnect(); }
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
