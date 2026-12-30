package com.adwenworks.sikawatch;

/** sh tests/filter.sh */
public final class FilterTest {
    static int n;
    static void t(boolean want, String from, String text) { n++; if (MomoFilter.isMomo(from, text) != want) throw new AssertionError((want ? "should keep: " : "should ignore: ") + from + ": " + text); }
    public static void main(String[] a) {
        t(true, "MobileMoney", "Payment received for GHS 150.00 from AMA SERWAA Current Balance: GHS 842.10. Available Balance: GHS 842.10. Reference: shoes. Transaction ID: 40718264513. TRANSACTION FEE: 0.00");
        t(true, "MobileMoney", "Payment made for GHS 45.00 to KOFI RIDER. Current Balance: GHS 300.00. Transaction ID: 40718264999. Fee charged: GHS 0.45");
        t(true, "MobileMoney", "Cash Out made for GHS 200.00 to AGENT 12. Current Balance: GHS 100.00 Financial Transaction Id: 9938271. Do not share your PIN with anyone.");
        t(true, "T-CASH", "0000012345678 Confirmed. You have received GHS50.00 from 0201234567 - YAW MENSAH on 2026-12-20 at 10:12:00. Your Telecel Cash balance is GHS90.00.");
        t(true, "AT Money", "You have sent GHS 20.00 to 0271234567. Txn ID: AT99123. New balance GHS 11.50");
        t(false, "0241234567", "Payment received for GHS 150.00 from AMA. Transaction ID: 40718264513");   // a person pretending
        t(false, "+233241234567", "I sent you GHS 50, transaction ID 123");
        t(false, "MobileMoney", "Your verification code is 482913. Do not share this code. GHS 0.00 payment");
        t(false, "MTN", "Buy the GHS 10 bundle today and get 1GB free! Dial *138#");
        t(false, "MTN", "Win GHS 5000 cash in our promo. Transfer airtime to enter");
        t(false, "MobileMoney", "Your PIN has been changed. If this was not you call 100.");
        t(false, "GCB Bank", "Your account has been credited with GHS 900.00. Current balance GHS 1200");
        t(false, "Mama", "Please send GHS 100 for payment, reference food");
        t(false, null, "x"); t(false, "MTN", null); t(false, "MTN", "");
        System.out.println(n + " messages sorted correctly");
    }
}
