package com.adwenworks.sikawatch;

import java.util.regex.Pattern;

/** Decides which text messages are MoMo payments. Everything else is dropped on the phone, unread by anyone. */
final class MomoFilter {
    // Same sender names as the Parse SMS step in n8n
    private static final Pattern SENDER = Pattern.compile("mobile ?money|momo|mtn|telecel|t-?cash|vodafone|at ?money|airtel ?tigo", Pattern.CASE_INSENSITIVE);
    private static final Pattern MONEY = Pattern.compile("(?:GHS|GH¢|GH₵|GHC|¢|₵)\\s*[0-9]|[0-9]\\s*(?:GHS|GH¢|GH₵|GHC|cedis?)", Pattern.CASE_INSENSITIVE);
    private static final Pattern MOVED = Pattern.compile("received|credited|debited|payment|paid|\\bsent\\b|transfer|cash ?(?:in|out)|withdraw|deposit|purchase|airtime|bundle|revers|confirmed", Pattern.CASE_INSENSITIVE);
    private static final Pattern TXN = Pattern.compile("transaction id|txn id|financial transaction|trans(?:action)? ?(?:id|ref|no)|reference|new balance|current balance|balance is", Pattern.CASE_INSENSITIVE);
    private static final Pattern SECRET = Pattern.compile("\\b(?:otp|one[- ]time|verification code|passcode|password|(?:your|new|secret|reset) pin|pin (?:is|has|was|reset)|do not share|login code)\\b", Pattern.CASE_INSENSITIVE);

    private MomoFilter() {}

    static boolean isMomo(String from, String text) {
        if (from == null || text == null) return false;
        // A person's number, even one saved as "MoMo", arrives as digits. Networks send from a name.
        if (!from.matches(".*[A-Za-z].*") || !SENDER.matcher(from).find()) return false;
        if (SECRET.matcher(text).find() && !text.toLowerCase(java.util.Locale.ROOT).matches("(?s).*(transaction id|txn id|financial transaction).*")) return false;   // sign-in codes and PIN notices
        return MONEY.matcher(text).find() && MOVED.matcher(text).find() && TXN.matcher(text).find();
    }
}
