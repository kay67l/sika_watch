package com.adwenworks.sikawatch;

import android.content.Context;
import android.content.SharedPreferences;

/** Settings that are not secret. */
final class Prefs {
    private Prefs() {}
    static SharedPreferences of(Context c) { return c.getApplicationContext().getSharedPreferences("settings", Context.MODE_PRIVATE); }
}
