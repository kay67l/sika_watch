package com.adwenworks.sikawatch;

/** sh tests/filter.sh. "real" came from a phone of ours; "published" was posted by other developers as real (names and numbers replaced); the rest is written by us. */
public final class FilterTest {
    static int n;
    static void t(boolean want, String from, String text) { n++; if (MomoFilter.isMomo(from, text) != want) throw new AssertionError((want ? "should keep: " : "should ignore: ") + from + ": " + text); }
    static void kind(MomoFilter.Kind k, String from, String text) { n++; if (MomoFilter.sort(from, text) != k) throw new AssertionError("should be " + k + ": " + text); }
    static void odd(String from, String text) { kind(MomoFilter.Kind.ODD, from, text); }
    static void drop(String from, String text) { kind(MomoFilter.Kind.DROP, from, text); }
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
        t(true, "T-CASH", "0000015900000001 Confirmed. You have received GHS1.00 from MTN MOBILE MONEY with transaction reference: Transfer From: 233240000000-AMA SERWAA MENSAH on 2026-12-31 at 00:01:43. Your Telecel Cash balance is GHS2.00. Ref: H. Stay alert. Never share your PIN or OTP with anyone or click unknow");   // real
        t(true, "T-CASH", "0000013800000002 Confirmed. You have received GHS250.00 from MTN MOBILE MONEY with transaction reference: Transfer From: 233550000000-KOJO ANTWI on 2026-07-23 at 19:57:15. Your Telecel Cash balance is GHS251.48.\n.\nStay alert. Never share your PIN or OTP with anyone or click unknown links. Protect your personal information.");   // published
        t(true, "T-CASH", "0000015700000003 Confirmed. You have received GHS1.00 from 233500000000 - ESI OWUSU on 2026-12-21 at 09:50:30. Your Telecel Cash balance is GHS1.78.\nReference: T.\n.\nStay alert. Never share your PIN or OTP with anyone or click unknown links. Protect your personal information.");   // published
        t(true, "T-CASH", "0000014200000004 Confirmed. You have received GHS68.95 from YAW BOATENG on TELECEL CASH on 2025-08-29 at 08:47:14. Your Telecel Cash balance is GHS1001.02. Ref: electricity");   // published
        t(true, "T-CASH", "0000013800000005 Confirmed. GHS30.00 sent to 0530000000 EFUA DARKO on MTN MOBILE MONEY on 2026-07-23 at 21:36:30. Your Telecel Cash balance is GHS100.28. You were charged GHS0.94. Your E-levy charge is GHS0.00. Sending money from Telecel Cash to Telecel Cash remains FREE on the Telecel Play App. Download the App https://bit.ly/x and continue to enjoy the convenience.\nReference: 2450. \nSendi k3k3!");   // published
        t(true, "T-CASH", "0000013300000006 Confirmed. GHS31.00 paid to 172001 - Airtime Purchase on 2026-06-11 at 12:27:56. Your new Telecel Cash balance is GHS8.07. You were charged GHS0.00. Your E-levy charge is GHS0.00. Reference: Your bundle purchase request of GHS31.00 was used to pay off your GHS28.5 loan... Sendi k3k3!");   // published
        t(true, "T-CASH", "0000014200000007 Confirmed. GHS350.00 paid to 400200 - SHOPRITE GHANA on 2026-01-10 at 14:30:00. Your new Telecel Cash balance is GHS3100.00. You were charged GHS0.00. Your E-levy charge is GHS0.00. Reference: food.");   // published
        t(true, "T-CASH", "0000013100000008 Confirmed. You bought GHS25.00 of airtime for 0200000000 on 2026-05-24 at 20:32:52. Your Telecel Cash balance is GHS59.60.");   // published
        t(true, "T-CASH", "0000013100000009 Confirmed. You have withdrawn GHS100.00 from W00001 - Adom Enterprise on 2026-05-30 at 11:03:57. Your Telecel Cash balance is GHS489.57.");   // published
        t(true, "T-CASH", "0000012000000010 Confirmed. You have transferred GHS40.00 to STANBIC BANK ACCOUNT - 9040000000000 - KOFI ADDO on 2026-02-11 at 12:27:52. Your Telecel Cash balance is GHS1.53. You were charged GHS0.50 (Telecel Cash fee GHS0.50 + E-levy GHS0.00). Reference: Apple Music. Sendi k3k3!");   // published
        t(true, "T-CASH", "0000013700000011 confirmed. You have received GHS100.00 Ready Loan, from CBG on 2026-07-13 at 19:26:54. Your new Telecel Cash balance is GHS192.72.\nYour Loan Processing Fee:GHS0.00");   // published
        t(false, "T-CASH", "Transaction ID: 0000013000000012 confirmed from 555. You have received airtime of GHS31.00 from 233200000000 - KWAME ASARE on 2026-05-20 at 10:28:48.");   // published
        t(false, "T-CASH", "MP210901.1234.A12345 confirmed. Your bundle purchase request of GHS25.00 to 233024000000 on 2024-01-15 at 10:30 has been received. Kindly wait for confirmation. Your Telecel Cash balance is GHS 200.00.");   // published
        t(true, "MobileMoney", "Payment received for GHS 60.00 from ABENA SARPONG Current Balance: GHS 1162.40 . Available Balance: GHS 1162.40. Reference: Rice. Transaction ID: 51170000001. TRANSACTION FEE: 0.00");   // published
        t(true, "MobileMoney", "Payment made for GHS 62.50 to ROYAL VENTURES 233240000000. Current Balance: GHS 7,411.57. Available Balance: GHS 7,411.57. Reference: 2. Transaction ID: 76910000001. Fee charged: GHS 0.62 TAX charged: GHS 0.00.");   // published
        t(true, "MobileMoney", "Payment for GHS438.00 to KUMASI WHOLESALE PROVISIONS .Current Balance: GHS 292.40. Transaction Id: 51170000002. Fee charged: GHS0.00,Tax Charged 0.Download the MoMo App for a Faster & Easier Experience. Click here: https://mtnmymomo.onelink.me/x");   // published
        t(true, "MobileMoney", "Your payment of GHS 1.00 to TELECEL PUSH has been completed at 2026-01-03 23:01:22. Your new balance: GHS 1.79. Fee was GHS 0.38 Tax was GHS -. Reference: -. Financial Transaction Id: 72370000001. External Transaction Id: 72370000001.");   // published
        t(true, "MobileMoney", "Y'ello. You have Paid GHS 85.47 to Merchant 000001 on your mobile money account at 200000000014. Message from sender: melcom. Your new balance: GHS 240.72 . Fee was GHS 0.85 . Financial Transaction Id: 70000000002.");   // published
        t(true, "MobileMoney", "Cash In received for GHS 220.00 from ADOM ELECTRICALS . Current Balance GHS 300.00 Available Balance GHS 300.00. Transaction ID: 51170000003. Fee charged: GHS 0. Cash in (Deposit) is a free transaction on MTN Mobile Money. Please do not pay any fees for it.");   // published
        t(true, "MobileMoney", "Cash Out made for GHS30.00 to AFRI VENTURES. Current Balance: GHS70.00 Financial Transaction Id: 51170000004. Cash-out fee is charged automatically from your MTN MoMo wallet. Please do not pay any fees to the Agent. Thank you for using MTN MobileMoney. Fee charged: GHS0.30.");   // published
        t(true, "ATMoney", "Dear Customer, you have received GH¢ 50.00 from AMA OWUSU 0240000001 in reference to school fees. Your Curr Bal:GH¢ 70.00, Avail Bal: GH¢ 70.00 Trans ID: GW230805.1447.A06574, GHIPSS ID:02687890000");   // published
        t(true, "ATMoney", "Dear Customer, you have sent GHS 20.00 to KOFI MENSAH, mobile money wallet 0270000001. Charge: GHS 0.20 ELevy:GHS 0.00. Your Curr Bal: GHS 100.00, Avail Bal: GHS 100.00. Trans ID: GM260328.1028.C04014, GHIPSS ID:400270390000");   // published
        t(true, "ATMoney", "You have paid GHS5.00 to DATA in reference to 111MB. Your new balance is GHS15.00. Trans ID: MM260401.1914.D05432 E-Levy:GHS 0.00");   // published
        t(true, "MobileMoney", "You have received 700.00 GHS from XTRACASH. Your new balance: GHS 710.00. Financial Transaction Id: 51170000005.");   // assumed
        t(false, "MobileMoney", "Your OTP is 482913. Use it to approve a payment of GHS 50.00. Reference: 12. Never share your PIN or OTP with anyone.");   // assumed
        t(false, "MobileMoney", "Your verification code is 482913 for a payment of GHS 50.00. Transaction ID: 991. Do not share this code.");   // assumed
        t(false, "MobileMoney", "Payment of GHS 50.00 to KOFI failed. Current Balance: GHS 5.00. Transaction ID: 51170000006");   // assumed
        odd("MobileMoney", "GHS 50.00 don enter your wallet. New bal is GHS 70.00");
        odd("T-CASH", "You have gotten GHS5.00. Thank you.");
        t(false, "MobileMoney", "Need cash now? Get a MoMo Loan of GHS 200 in minutes. Dial *170#"); drop("MobileMoney", "Need cash now? Get a MoMo Loan of GHS 200 in minutes. Dial *170#");
        drop("MobileMoney", "Your OTP is 482913 to pay GHS 50.00. Transaction ID 991. Never share your PIN or OTP with anyone.");
        drop("MobileMoney", "Use 482913 as your code to approve GHS 50.00. New balance GHS 1.00. Your password is safe");
        drop("0241234567", "You have received GHS 50.00. New balance GHS 70.00");
        System.out.println(n + " messages sorted correctly");
    }
}
