package com.adwenworks.sikawatch;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Just after an update: clear the download and carry on with the background work. */
public final class UpdatedReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) { if (!Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) return; Updater.ready(c); SyncJob.regular(c); SyncJob.soon(c); }
}
