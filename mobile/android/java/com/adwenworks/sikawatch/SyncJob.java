package com.adwenworks.sikawatch;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;

/** Background work: send waiting MoMo messages, fetch alerts, look for a new version. Uses the weak device key only. */
public final class SyncJob extends JobService {
    private static final int REGULAR = 1, SOON = 2;

    static void regular(Context c) {
        JobScheduler s = c.getSystemService(JobScheduler.class);
        if (s.getPendingJob(REGULAR) == null) s.schedule(new JobInfo.Builder(REGULAR, new ComponentName(c, SyncJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15 * 60000L).setPersisted(true).build());
    }

    static void soon(Context c) {
        c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(SOON, new ComponentName(c, SyncJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setBackoffCriteria(30000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).setPersisted(true).build());
    }

    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> { boolean again = false; try { again = work(p.getJobId() == REGULAR); } finally { jobFinished(p, again); } }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }

    private static final Object LOCK = new Object();
    private boolean work(boolean regular) {
        synchronized (LOCK) {
            String token = new Vault(this).get("device"); boolean again = false;
            if (token != null) {
                int s = SmsQueue.send(this, token);
                if (s == 401) dead(token); else { again = s != 200; if (regular && Prefs.of(this).getBoolean("notif", false)) alerts(token); }
            }
            if (regular) { Updater.check(this, false); Updater.installQuietly(this); }
            return again && !regular;   // the regular job comes round by itself
        }
    }

    private void dead(String token) {
        Vault v = new Vault(this); if (!token.equals(v.get("device"))) return;   // signed in again meanwhile
        v.put("device", null);
        if (Prefs.of(this).getBoolean("sms", false)) Notes.show(this, 3, "MoMo messages are not being logged", "Open Sika Watch and sign in again. Messages received since then are kept and will be sent.");
    }

    private void alerts(String token) {
        try {
            String after = Prefs.of(this).getString("after", "");
            Net.Reply r = Net.call(this, "GET", "/alerts" + (after.isEmpty() ? "" : "?after=" + java.net.URLEncoder.encode(after, "UTF-8")), null, token);
            if (r.status != 200) return;
            JSONObject o = new JSONObject(r.body); JSONArray a = o.getJSONArray("alerts");
            if (!after.isEmpty()) for (int i = Math.max(0, a.length() - 5); i < a.length(); i++) { JSONObject x = a.getJSONObject(i); Notes.show(this, 100 + (x.optString("id").hashCode() & 0xffff), x.optString("title", "Sika Watch"), x.optString("body")); }
            if (!o.isNull("cursor")) Prefs.of(this).edit().putString("after", o.get("cursor").toString()).apply();
        } catch (Exception e) { /* next round */ }
    }
}
