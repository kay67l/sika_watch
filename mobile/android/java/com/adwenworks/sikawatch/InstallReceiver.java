package com.adwenworks.sikawatch;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Android's answer about an update we asked it to install. */
public final class InstallReceiver extends BroadcastReceiver {
    @SuppressWarnings("deprecation") @Override public void onReceive(Context c, Intent i) {
        int s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Updater.state = "ready"; Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (MainActivity.visible && ask != null) c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            else Notes.show(c, 2, "Sika Watch has a new version", "Open the app to update it.");
        } else if (s != PackageInstaller.STATUS_SUCCESS) Updater.state = s == PackageInstaller.STATUS_FAILURE_ABORTED ? "ready" : "failed";
        MainActivity.poke();
    }
}
