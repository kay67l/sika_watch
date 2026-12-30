package com.adwenworks.sikawatch;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;

/** A new text arrived. Keep it only if it is a MoMo payment and the owner turned this on. */
public final class SmsReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(i.getAction()) || !Prefs.of(c).getBoolean("sms", false)) return;
        SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(i);
        if (parts == null || parts.length == 0 || parts[0] == null) return;
        String from = parts[0].getOriginatingAddress(); StringBuilder text = new StringBuilder();
        for (SmsMessage m : parts) if (m != null && m.getMessageBody() != null) text.append(m.getMessageBody());
        if (!MomoFilter.isMomo(from, text.toString())) return;
        SmsQueue.add(c, from, text.toString(), parts[0].getTimestampMillis());
        SyncJob.soon(c);
    }
}
