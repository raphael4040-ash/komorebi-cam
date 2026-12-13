package io.github.raphael4040ash.komorebi;

import android.content.Context;

final class BuildConfigInfo {
    private BuildConfigInfo() { }

    static String version(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "1";
        }
    }
}
