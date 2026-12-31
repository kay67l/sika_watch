package com.adwenworks.sikawatch;

import java.util.regex.Pattern;

/** Decides which text messages are MoMo payments. Everything else is dropped on the phone, unread by anyone. */
final class MomoFilter {
    // Same sender names as the Parse SMS step in n8n
    private static final Pattern SENDER = Pattern.compile("mobile ?money|momo|mtn|telecel|t-?cash|vodafone|at ?money|airtel ?tigo", Pattern.CASE_INSENSITIVE);
    private static final Pattern MONEY = Pattern.compile("(?:GHS|GH¢|GH₵|GHC|¢|₵)\\s*[0-9]|[0-9]\\s*(?:GHS|GH¢|GH₵|GHC|cedis?)", Pattern.CASE_INSENSITIVE);
    private static final Pattern MOVED = Pattern.compile("received|credited|debited|payment|paid|bought|\\bsent\\b|transfer|cash ?(?:in|out)|withdraw|deposit|purchase|airtime|bundle|revers|confirmed", Pattern.CASE_INSENSITIVE);
    private static final Pattern TXN = Pattern.compile("transaction id|txn id|financial transaction|trans(?:action)? ?(?:id|ref|no)|reference|new balance|current balance|\\bbal(?:ance)?:|balance is", Pattern.CASE_INSENSITIVE);
    private static final Pattern SECRET = Pattern.compile("\\b(?:otp|one[- ]time|verification code|passcode|password|(?:your|new|secret|reset) pin|pin (?:is|has|was|reset)|do not share|login code)\\b", Pattern.CASE_INSENSITIVE);
    // "Never share your PIN or OTP with anyone": the networks add this to real payments. A sentence with a number in it is never treated as a warning, so a code stays a code
    private static final Pattern WARNING = Pattern.compile("\\b(?:never|do not|don['’]?t)\\b[^.!?0-9]*\\b(?:pin|otp|password|passcode|code)\\b[^.!?0-9]*(?![0-9])", Pattern.CASE_INSENSITIVE);
    private static final Pattern PROOF = Pattern.compile("^\\s*[0-9]{8,}\\s+confirmed|\\b(?:transaction|trans|txn) ?id\\b|\\bbal(?:ance)?\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern CODE = Pattern.compile("\\b(?:otp|code|passcode|password|pin)\\b[^.]{0,25}\\b[0-9]{4,8}\\b|\\b[0-9]{4,8}\\b (?:is|as) (?:your|the|an?)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern NO_MONEY = Pattern.compile("received airtime|wait for confirmation|\\b(?:failed|unsuccessful|declined|insufficient)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern DONE = Pattern.compile("\\byou have\\b|\\bhas been\\b|\\b(?:received|credited|debited|withdrawn|confirmed)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern ADVERT = Pattern.compile("\\b(?:win|won|promo|dial|offer|bonus|loan|get|buy|enjoy)\\b", Pattern.CASE_INSENSITIVE);

    /** KEEP: a payment, send it. ODD: from the wallet and about money, but not worded in a way we know: the owner decides. DROP: none of our business. */
    enum Kind { KEEP, ODD, DROP }

    private MomoFilter() {}

    static boolean isMomo(String from, String text) { return sort(from, text) == Kind.KEEP; }

    static Kind sort(String from, String text) {
        if (from == null || text == null) return Kind.DROP;
        // A person's number, even one saved as "MoMo", arrives as digits. Networks send from a name.
        if (!from.matches(".*[A-Za-z].*") || !SENDER.matcher(from).find()) return Kind.DROP;
        String t = WARNING.matcher(text).replaceAll(" "); boolean warned = !t.equals(text), proof = PROOF.matcher(t).find(), secret = SECRET.matcher(t).find();
        if (!MONEY.matcher(t).find() || NO_MONEY.matcher(t).find() || secret && (!proof || CODE.matcher(t).find())) return Kind.DROP;   // sign-in codes, PIN notices, payments that did not happen
        if (!secret && MOVED.matcher(t).find() && TXN.matcher(t).find() && (proof || !warned)) return Kind.KEEP;
        return proof || DONE.matcher(t).find() && !ADVERT.matcher(t).find() ? Kind.ODD : Kind.DROP;
    }
}
