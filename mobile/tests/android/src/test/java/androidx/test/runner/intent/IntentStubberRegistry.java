// Empty stand-in so Robolectric runs without the androidx.test library
package androidx.test.runner.intent;

public class IntentStubberRegistry { public static boolean isLoaded() { return false; } public static IntentStubber getInstance() { return null; } }
