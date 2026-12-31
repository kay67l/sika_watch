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
        MomoFilter.Kind kind = MomoFilter.sort(from, text.toString()); if (kind == MomoFilter.Kind.DROP) return;
        boolean odd = kind == MomoFilter.Kind.ODD, saved = SmsQueue.add(c, odd ? SmsQueue.ODD : SmsQueue.READY, from, text.toString(), parts[0].getTimestampMillis());
        if (!saved) Notes.show(c, 6, "A MoMo text was not saved", "Sika Watch could not store it. Check your messages and add the payment by hand.");
        else if (odd) { Notes.show(c, 4, "A MoMo text needs a look", "Sika Watch did not know its wording. Open the app to say if it is a payment."); MainActivity.poke(); }
        else { if (new Vault(c).get("device") == null) Notes.show(c, 3, SyncJob.OUT, SyncJob.OUT_TEXT); SyncJob.soon(c); SyncJob.tell(c); }
    }
}
