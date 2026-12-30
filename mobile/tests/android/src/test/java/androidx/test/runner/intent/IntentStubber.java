// Empty stand-in so Robolectric runs without the androidx.test library
package androidx.test.runner.intent;

public interface IntentStubber { android.app.Instrumentation.ActivityResult getActivityResultForIntent(android.content.Intent i); }
