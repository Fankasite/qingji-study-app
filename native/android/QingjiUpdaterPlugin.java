package com.qingji.studyapp;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.res.AssetManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

@CapacitorPlugin(name = "QingjiUpdater")
public class QingjiUpdaterPlugin extends Plugin {
    public static final String OTA_PREFS = "QingjiOtaPrefs";
    public static final String KEY_OTA_BUILD = "ota_build";
    public static final String KEY_OTA_VERSION = "ota_version";
    public static final String KEY_OTA_PATH = "ota_path";
    public static final String KEY_OTA_PENDING = "ota_pending_confirm";
    public static final String KEY_OTA_ATTEMPTS = "ota_boot_attempts";

    public static final String CAP_WEBVIEW_PREFS = "CapWebViewSettings";
    public static final String CAP_SERVER_PATH = "serverBasePath";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void getUpdateInfo(PluginCall call) {
        Context ctx = getContext();
        long nativeCode = getNativeVersionCode(ctx);
        String nativeName = getNativeVersionName(ctx);
        SharedPreferences otaPrefs = ctx.getSharedPreferences(OTA_PREFS, Activity.MODE_PRIVATE);
        SharedPreferences capPrefs = ctx.getSharedPreferences(CAP_WEBVIEW_PREFS, Activity.MODE_PRIVATE);

        JSObject ret = new JSObject();
        ret.put("nativeVersionCode", nativeCode);
        ret.put("nativeVersionName", nativeName);
        ret.put("activeOtaBuild", otaPrefs.getInt(KEY_OTA_BUILD, 0));
        ret.put("activeOtaVersion", otaPrefs.getString(KEY_OTA_VERSION, ""));
        ret.put("activeOtaPath", capPrefs.getString(CAP_SERVER_PATH, ""));
        ret.put("supportsOta", true);
        ret.put("supportsApkInstall", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void confirmBundle(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences otaPrefs = ctx.getSharedPreferences(OTA_PREFS, Activity.MODE_PRIVATE);
        String activePath = otaPrefs.getString(KEY_OTA_PATH, "");
        otaPrefs.edit()
                .putBoolean(KEY_OTA_PENDING, false)
                .putInt(KEY_OTA_ATTEMPTS, 0)
                .apply();

        // Clean up older OTA folders in background
        executor.execute(() -> {
            File otaRoot = new File(ctx.getFilesDir(), "ota");
            if (otaRoot.exists() && otaRoot.isDirectory()) {
                File[] children = otaRoot.listFiles();
                if (children != null) {
                    for (File child : children) {
                        if (!child.getAbsolutePath().equals(activePath)) {
                            deleteRecursive(child);
                        }
                    }
                }
            }
        });

        JSObject ret = new JSObject();
        ret.put("confirmed", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void applyWebBundle(PluginCall call) {
        String urlStr = call.getString("url", "");
        int build = call.getInt("build", 0);
        String version = call.getString("version", "");

        if (urlStr == null || urlStr.trim().isEmpty() || build <= 0) {
            call.reject("缺少有效的更新包地址或版本号");
            return;
        }

        Context ctx = getContext();
        executor.execute(() -> {
            File otaRoot = new File(ctx.getFilesDir(), "ota");
            File zipFile = new File(ctx.getCacheDir(), "ota-bundle-" + build + ".zip");
            File tmpDir = new File(otaRoot, "build_" + build + "_tmp");
            File targetDir = new File(otaRoot, "build_" + build);

            try {
                if (!otaRoot.exists()) otaRoot.mkdirs();
                if (zipFile.exists()) zipFile.delete();
                if (tmpDir.exists()) deleteRecursive(tmpDir);

                // 1. Download web-bundle.zip with live progress
                downloadFileWithProgress(urlStr, zipFile, "ota", 0, 82);

                if (!zipFile.exists() || zipFile.length() < 4096) {
                    throw new IOException("更新包体积异常，可能未下载完整");
                }

                // 2. Extract zip safely
                emitProgress("ota", "extracting", 86, zipFile.length(), zipFile.length(), "正在解压更新包...");
                if (!tmpDir.mkdirs()) {
                    throw new IOException("无法创建更新目录");
                }
                unzipSafe(zipFile, tmpDir);

                File indexFile = new File(tmpDir, "index.html");
                File appJsFile = new File(tmpDir, "js/app.js");
                if (!indexFile.exists() || !appJsFile.exists()) {
                    throw new IOException("更新包校验失败：缺少核心入口文件");
                }

                // 3. Copy built-in lib/ from APK assets if bundle omitted lib/
                File libDir = new File(tmpDir, "lib");
                if (!libDir.exists()) {
                    emitProgress("ota", "preparing", 93, zipFile.length(), zipFile.length(), "正在复用本地离线库...");
                    copyAssetDir(ctx.getAssets(), "public/lib", libDir);
                }

                // 4. Atomic swap directory
                if (targetDir.exists()) deleteRecursive(targetDir);
                if (!tmpDir.renameTo(targetDir)) {
                    throw new IOException("切换更新目录失败");
                }
                zipFile.delete();

                // 5. Persist OTA metadata + Capacitor serverBasePath synchronously
                String finalPath = targetDir.getAbsolutePath();
                SharedPreferences otaPrefs = ctx.getSharedPreferences(OTA_PREFS, Activity.MODE_PRIVATE);
                otaPrefs.edit()
                        .putInt(KEY_OTA_BUILD, build)
                        .putString(KEY_OTA_VERSION, version)
                        .putString(KEY_OTA_PATH, finalPath)
                        .putBoolean(KEY_OTA_PENDING, true)
                        .putInt(KEY_OTA_ATTEMPTS, 0)
                        .commit();

                SharedPreferences capPrefs = ctx.getSharedPreferences(CAP_WEBVIEW_PREFS, Activity.MODE_PRIVATE);
                capPrefs.edit()
                        .putString(CAP_SERVER_PATH, finalPath)
                        .commit();

                emitProgress("ota", "restarting", 100, 1, 1, "更新完成，正在自动重启...");

                JSObject ret = new JSObject();
                ret.put("status", "restarting");
                ret.put("path", finalPath);
                call.resolve(ret);

                // 6. Hot-reload WebView onto the new bundle on UI thread
                Activity act = getActivity();
                if (act != null && getBridge() != null) {
                    act.runOnUiThread(() -> {
                        getBridge().getWebView().postDelayed(() -> {
                            try {
                                getBridge().setServerBasePath(finalPath);
                            } catch (Exception ignored) {
                                // Next launch will still pick up CapWebViewSettings
                            }
                        }, 280);
                    });
                }
            } catch (Exception e) {
                if (zipFile.exists()) zipFile.delete();
                if (tmpDir.exists()) deleteRecursive(tmpDir);
                call.reject("热更新失败：" + (e.getMessage() != null ? e.getMessage() : "网络异常"));
            }
        });
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        String urlStr = call.getString("url", "");
        if (urlStr == null || urlStr.trim().isEmpty()) {
            call.reject("缺少有效的 APK 下载地址");
            return;
        }

        Context ctx = getContext();
        executor.execute(() -> {
            File updateDir = new File(ctx.getCacheDir(), "updates");
            File tmpApk = new File(updateDir, "qingji-update.apk.part");
            File apkFile = new File(updateDir, "qingji-update.apk");

            try {
                if (!updateDir.exists()) updateDir.mkdirs();
                if (tmpApk.exists()) tmpApk.delete();

                downloadFileWithProgress(urlStr, tmpApk, "apk", 0, 96);

                if (!tmpApk.exists() || tmpApk.length() < 1024 * 1024) {
                    throw new IOException("APK 文件不完整，请检查网络后重试");
                }
                if (!isZipMagic(tmpApk)) {
                    throw new IOException("下载到的不是有效 APK（可能被网络劫持或返回了错误页）");
                }

                if (apkFile.exists()) apkFile.delete();
                if (!tmpApk.renameTo(apkFile)) {
                    throw new IOException("保存安装包失败");
                }

                emitProgress("apk", "ready", 100, apkFile.length(), apkFile.length(), "下载完成，正在拉起安装...");
                triggerApkInstall(apkFile, call);
            } catch (Exception e) {
                if (tmpApk.exists()) tmpApk.delete();
                call.reject("下载安装包失败：" + (e.getMessage() != null ? e.getMessage() : "网络连接超时"));
            }
        });
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        File apkFile = new File(new File(getContext().getCacheDir(), "updates"), "qingji-update.apk");
        if (!apkFile.exists() || apkFile.length() < 1024 * 1024) {
            call.reject("未找到已下载的安装包，请重新点击下载");
            return;
        }
        triggerApkInstall(apkFile, call);
    }

    private void triggerApkInstall(File apkFile, PluginCall call) {
        Context ctx = getContext();
        Activity act = getActivity();
        if (act == null) {
            call.reject("应用未处于前台");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            act.runOnUiThread(() -> {
                try {
                    Intent permIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                    permIntent.setData(Uri.parse("package:" + ctx.getPackageName()));
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(permIntent);
                    JSObject ret = new JSObject();
                    ret.put("status", "need_permission");
                    call.resolve(ret);
                } catch (Exception e) {
                    call.reject("无法打开安装权限设置：" + e.getMessage());
                }
            });
            return;
        }

        act.runOnUiThread(() -> {
            try {
                Uri apkUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apkFile);
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                act.startActivity(intent);

                JSObject ret = new JSObject();
                ret.put("status", "installer_opened");
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("拉起系统安装器失败：" + e.getMessage());
            }
        });
    }

    private void downloadFileWithProgress(String urlStr, File outFile, String mode, int minPct, int maxPct) throws IOException {
        HttpURLConnection conn = openWithRedirects(urlStr, 5);
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IOException("服务器返回 HTTP " + code);
            }
            long total = conn.getContentLengthLong();
            long downloaded = 0;
            long lastEmit = 0;

            try (InputStream in = new BufferedInputStream(conn.getInputStream());
                 FileOutputStream out = new FileOutputStream(outFile)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                    downloaded += n;
                    long now = System.currentTimeMillis();
                    if (now - lastEmit >= 120) {
                        lastEmit = now;
                        int pct = minPct;
                        if (total > 0) {
                            pct = minPct + (int) Math.round(((double) downloaded / (double) total) * (maxPct - minPct));
                            pct = Math.max(minPct, Math.min(maxPct, pct));
                        } else {
                            pct = Math.min(maxPct - 4, minPct + (int) Math.min(maxPct - minPct - 4, downloaded / 12288));
                        }
                        emitProgress(mode, "downloading", pct, downloaded, total, "正在下载更新...");
                    }
                }
                out.flush();
            }
            emitProgress(mode, "downloading", maxPct, downloaded, total > 0 ? total : downloaded, "下载完成");
        } finally {
            conn.disconnect();
        }
    }

    private HttpURLConnection openWithRedirects(String urlStr, int maxRedirects) throws IOException {
        String current = urlStr;
        for (int i = 0; i <= maxRedirects; i++) {
            URL url = new URL(current);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(18000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "QingjiStudyApp/Android");
            conn.setRequestProperty("Accept-Encoding", "identity");
            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM ||
                    code == HttpURLConnection.HTTP_MOVED_TEMP ||
                    code == HttpURLConnection.HTTP_SEE_OTHER ||
                    code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) {
                    throw new IOException("重定向地址为空");
                }
                current = new URL(url, loc).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("重定向次数过多");
    }

    private void emitProgress(String mode, String stage, int percent, long downloaded, long total, String message) {
        JSObject data = new JSObject();
        data.put("mode", mode);
        data.put("stage", stage);
        data.put("percent", percent);
        data.put("downloaded", downloaded);
        data.put("total", total);
        data.put("message", message);
        notifyListeners("updateProgress", data);
    }

    private static void unzipSafe(File zipFile, File targetDir) throws IOException {
        String canonicalDest = targetDir.getCanonicalPath() + File.separator;
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            byte[] buf = new byte[16384];
            while ((entry = zis.getNextEntry()) != null) {
                String name = entry.getName().replace('\\', '/');
                if (name.startsWith("/")) name = name.substring(1);
                if (name.isEmpty()) continue;

                File outFile = new File(targetDir, name);
                String canonicalOut = outFile.getCanonicalPath();
                if (!canonicalOut.startsWith(canonicalDest)) {
                    throw new IOException("检测到非法压缩包路径：" + name);
                }

                if (entry.isDirectory()) {
                    if (!outFile.exists()) outFile.mkdirs();
                } else {
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        int len;
                        while ((len = zis.read(buf)) > 0) {
                            fos.write(buf, 0, len);
                        }
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private static void copyAssetDir(AssetManager am, String assetPath, File destDir) throws IOException {
        String[] children = am.list(assetPath);
        if (children != null && children.length > 0) {
            if (!destDir.exists()) destDir.mkdirs();
            for (String child : children) {
                copyAssetDir(am, assetPath + "/" + child, new File(destDir, child));
            }
        } else {
            File parent = destDir.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            try (InputStream in = am.open(assetPath);
                 FileOutputStream out = new FileOutputStream(destDir)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                }
            }
        }
    }

    private static boolean isZipMagic(File file) {
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] header = new byte[2];
            return fis.read(header) == 2 && header[0] == 0x50 && header[1] == 0x4B;
        } catch (IOException e) {
            return false;
        }
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursive(c);
            }
        }
        f.delete();
    }

    public static long getNativeVersionCode(Context ctx) {
        try {
            PackageInfo pInfo = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return pInfo.getLongVersionCode();
            }
            return pInfo.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    public static String getNativeVersionName(Context ctx) {
        try {
            PackageInfo pInfo = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return pInfo.versionName != null ? pInfo.versionName : "";
        } catch (Exception e) {
            return "";
        }
    }
}
