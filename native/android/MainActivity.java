package com.qingji.studyapp;

import android.app.Activity;
import android.content.SharedPreferences;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

import java.io.File;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        guardOtaBundleBeforeBoot();
        registerPlugin(QingjiUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
    }

    private void guardOtaBundleBeforeBoot() {
        try {
            SharedPreferences otaPrefs = getSharedPreferences(QingjiUpdaterPlugin.OTA_PREFS, Activity.MODE_PRIVATE);
            SharedPreferences capPrefs = getSharedPreferences(QingjiUpdaterPlugin.CAP_WEBVIEW_PREFS, Activity.MODE_PRIVATE);

            String currentPath = capPrefs.getString(QingjiUpdaterPlugin.CAP_SERVER_PATH, "");
            if (currentPath == null || currentPath.isEmpty()) {
                return;
            }

            long nativeCode = QingjiUpdaterPlugin.getNativeVersionCode(this);
            int otaBuild = otaPrefs.getInt(QingjiUpdaterPlugin.KEY_OTA_BUILD, 0);
            boolean pendingConfirm = otaPrefs.getBoolean(QingjiUpdaterPlugin.KEY_OTA_PENDING, false);
            int attempts = otaPrefs.getInt(QingjiUpdaterPlugin.KEY_OTA_ATTEMPTS, 0);

            File indexFile = new File(currentPath, "index.html");

            // 1. If a newer APK was installed, always prefer the APK's built-in newer web assets
            // 2. If the OTA folder is missing/corrupt, roll back immediately
            if (nativeCode >= otaBuild || !indexFile.exists()) {
                capPrefs.edit().putString(QingjiUpdaterPlugin.CAP_SERVER_PATH, "").commit();
                otaPrefs.edit()
                        .putBoolean(QingjiUpdaterPlugin.KEY_OTA_PENDING, false)
                        .putInt(QingjiUpdaterPlugin.KEY_OTA_ATTEMPTS, 0)
                        .commit();
                return;
            }

            // 3. Anti-brick guard: if the new OTA bundle failed to confirm on previous boot, roll back
            if (pendingConfirm) {
                if (attempts >= 1) {
                    capPrefs.edit().putString(QingjiUpdaterPlugin.CAP_SERVER_PATH, "").commit();
                    otaPrefs.edit()
                            .putBoolean(QingjiUpdaterPlugin.KEY_OTA_PENDING, false)
                            .putInt(QingjiUpdaterPlugin.KEY_OTA_ATTEMPTS, 0)
                            .commit();
                } else {
                    otaPrefs.edit().putInt(QingjiUpdaterPlugin.KEY_OTA_ATTEMPTS, attempts + 1).commit();
                }
            }
        } catch (Exception ignored) {
            // Never block app startup
        }
    }
}
