package biz.eshopy.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.plugin.WebView;
import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONObject;

@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    private static final String TAG = "EshopyAppUpdate";

    // Self-hosted OTA Web Bundle prefs & storage (mirrors Rider app)
    private static final String OTA_PREFS = "eshopy_web_ota_prefs";
    private static final String KEY_SAVED_APK_VERSION_CODE = "saved_apk_version_code";
    private static final String KEY_ACTIVE_WEB_BUILD = "active_web_build";
    private static final String KEY_ACTIVE_WEB_VERSION = "active_web_version";
    private static final String KEY_STAGED_WEB_BUILD = "staged_web_build";
    private static final String KEY_STAGED_WEB_VERSION = "staged_web_version";
    private static final String KEY_PENDING_WEB_BUILD = "pending_web_build";
    private static final String KEY_PENDING_BOOT_ATTEMPTS = "pending_boot_attempts";
    private static final String KEY_LAST_GOOD_PATH = "last_good_path";
    private static final String KEY_LAST_GOOD_BUILD = "last_good_build";
    private static final String KEY_LAST_GOOD_VERSION = "last_good_version";
    private static final String KEY_FAILED_WEB_BUILD = "failed_web_build";
    private static final long OTA_WATCHDOG_TIMEOUT_MS = 12_000L;

    private static final ExecutorService executor = Executors.newSingleThreadExecutor();
    private static final ExecutorService otaExecutor = Executors.newSingleThreadExecutor();
    private static final Handler mainHandler = new Handler(Looper.getMainLooper());
    private static Runnable watchdogRunnable;
    private static AppUpdatePlugin activeInstance;

    private static final AtomicBoolean isDownloading = new AtomicBoolean(false);
    private static final AtomicBoolean isOtaDownloading = new AtomicBoolean(false);
    private static volatile String otaStatus = "idle"; // idle | downloading | staged | incompatible | error
    private static volatile int otaTargetBuild = 0;
    private static volatile String otaTargetVersion = "";
    private static volatile String otaLastError = null;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    private static SharedPreferences getOtaPrefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(OTA_PREFS, Context.MODE_PRIVATE);
    }

    private static SharedPreferences getCapWebViewPrefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE);
    }

    private static int getInstalledApkVersionCode(Context ctx) {
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return (int) PackageInfoCompat.getLongVersionCode(info);
        } catch (Exception ex) {
            return 0;
        }
    }

    private static File getOtaRootDir(Context ctx) {
        File dir = new File(ctx.getFilesDir(), "ota");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private static void deleteRecursive(File fileOrDir) {
        if (fileOrDir == null || !fileOrDir.exists()) return;
        if (fileOrDir.isDirectory()) {
            File[] children = fileOrDir.listFiles();
            if (children != null) {
                for (File c : children) {
                    deleteRecursive(c);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        fileOrDir.delete();
    }

    /**
     * Called from MainActivity.onCreate BEFORE super.onCreate so Capacitor's Bridge reads
     * the cleanly reset or rolled-back WebView.CAP_SERVER_PATH.
     */
    public static void prepareOtaBeforeBridgeLoad(Context ctx) {
        try {
            SharedPreferences otaPrefs = getOtaPrefs(ctx);
            SharedPreferences capPrefs = getCapWebViewPrefs(ctx);

            int installedCode = getInstalledApkVersionCode(ctx);
            int savedCode = otaPrefs.getInt(KEY_SAVED_APK_VERSION_CODE, 0);

            if (installedCode > 0 && savedCode != installedCode) {
                capPrefs.edit().remove(WebView.CAP_SERVER_PATH).apply();
                otaPrefs.edit()
                    .putInt(KEY_SAVED_APK_VERSION_CODE, installedCode)
                    .putInt(KEY_ACTIVE_WEB_BUILD, 0)
                    .putString(KEY_ACTIVE_WEB_VERSION, "")
                    .putInt(KEY_STAGED_WEB_BUILD, 0)
                    .putString(KEY_STAGED_WEB_VERSION, "")
                    .putInt(KEY_PENDING_WEB_BUILD, 0)
                    .putInt(KEY_PENDING_BOOT_ATTEMPTS, 0)
                    .putString(KEY_LAST_GOOD_PATH, "")
                    .putInt(KEY_LAST_GOOD_BUILD, 0)
                    .putString(KEY_LAST_GOOD_VERSION, "")
                    .putInt(KEY_FAILED_WEB_BUILD, 0)
                    .apply();
                deleteRecursive(getOtaRootDir(ctx));
                Log.d(TAG, "New APK version " + installedCode + " detected — reset OTA bundle state");
                return;
            }

            int stagedBuild = otaPrefs.getInt(KEY_STAGED_WEB_BUILD, 0);
            String stagedVer = otaPrefs.getString(KEY_STAGED_WEB_VERSION, "");
            if (stagedBuild > 0) {
                otaPrefs.edit()
                    .putInt(KEY_ACTIVE_WEB_BUILD, stagedBuild)
                    .putString(KEY_ACTIVE_WEB_VERSION, stagedVer != null ? stagedVer : "")
                    .putInt(KEY_STAGED_WEB_BUILD, 0)
                    .putString(KEY_STAGED_WEB_VERSION, "")
                    .apply();
            }

            int pendingBuild = otaPrefs.getInt(KEY_PENDING_WEB_BUILD, 0);
            if (pendingBuild > 0) {
                int attempts = otaPrefs.getInt(KEY_PENDING_BOOT_ATTEMPTS, 0) + 1;
                if (attempts > 2) {
                    rollbackOtaPrefs(ctx, pendingBuild);
                } else {
                    otaPrefs.edit().putInt(KEY_PENDING_BOOT_ATTEMPTS, attempts).apply();
                }
            }
        } catch (Exception ex) {
            Log.w(TAG, "prepareOtaBeforeBridgeLoad warning: " + ex.getMessage());
        }
    }

    private static void rollbackOtaPrefs(Context ctx, int failedBuild) {
        SharedPreferences otaPrefs = getOtaPrefs(ctx);
        SharedPreferences capPrefs = getCapWebViewPrefs(ctx);

        String lastGoodPath = otaPrefs.getString(KEY_LAST_GOOD_PATH, "");
        int lastGoodBuild = otaPrefs.getInt(KEY_LAST_GOOD_BUILD, 0);
        String lastGoodVersion = otaPrefs.getString(KEY_LAST_GOOD_VERSION, "");

        boolean hasValidLastGood = lastGoodPath != null
            && !lastGoodPath.isEmpty()
            && new File(lastGoodPath, "index.html").exists();

        if (hasValidLastGood) {
            capPrefs.edit().putString(WebView.CAP_SERVER_PATH, lastGoodPath).apply();
            otaPrefs.edit()
                .putInt(KEY_ACTIVE_WEB_BUILD, lastGoodBuild)
                .putString(KEY_ACTIVE_WEB_VERSION, lastGoodVersion != null ? lastGoodVersion : "")
                .apply();
        } else {
            capPrefs.edit().remove(WebView.CAP_SERVER_PATH).apply();
            otaPrefs.edit()
                .putInt(KEY_ACTIVE_WEB_BUILD, 0)
                .putString(KEY_ACTIVE_WEB_VERSION, "")
                .apply();
        }

        otaPrefs.edit()
            .putInt(KEY_PENDING_WEB_BUILD, 0)
            .putInt(KEY_PENDING_BOOT_ATTEMPTS, 0)
            .putInt(KEY_FAILED_WEB_BUILD, failedBuild)
            .apply();

        Log.w(TAG, "Rolled back failed OTA build " + failedBuild + " -> " + (hasValidLastGood ? lastGoodPath : "APK assets"));
    }

    public static void startBootWatchdog(Context rawCtx, Bridge bridge) {
        final Context ctx = rawCtx.getApplicationContext();
        cancelBootWatchdog();

        int pendingBuild = getOtaPrefs(ctx).getInt(KEY_PENDING_WEB_BUILD, 0);
        if (pendingBuild <= 0 || bridge == null) return;

        watchdogRunnable = () -> {
            int stillPending = getOtaPrefs(ctx).getInt(KEY_PENDING_WEB_BUILD, 0);
            if (stillPending <= 0) return;

            Log.w(TAG, "OTA bundle " + stillPending + " timed out before notifyOtaReady — rolling back");
            rollbackOtaPrefs(ctx, stillPending);
            String fallbackPath = getCapWebViewPrefs(ctx).getString(WebView.CAP_SERVER_PATH, null);
            if (fallbackPath != null && !fallbackPath.isEmpty() && new File(fallbackPath, "index.html").exists()) {
                bridge.setServerBasePath(fallbackPath);
            } else {
                bridge.setServerAssetPath(Bridge.DEFAULT_WEB_ASSET_DIR);
            }
        };
        mainHandler.postDelayed(watchdogRunnable, OTA_WATCHDOG_TIMEOUT_MS);
    }

    private static void cancelBootWatchdog() {
        if (watchdogRunnable != null) {
            mainHandler.removeCallbacks(watchdogRunnable);
            watchdogRunnable = null;
        }
    }

    private static JSObject buildOtaStateObject(Context ctx) {
        SharedPreferences otaPrefs = getOtaPrefs(ctx);
        SharedPreferences capPrefs = getCapWebViewPrefs(ctx);
        int activeBuild = otaPrefs.getInt(KEY_ACTIVE_WEB_BUILD, 0);
        String activeVer = otaPrefs.getString(KEY_ACTIVE_WEB_VERSION, "");
        int stagedBuild = otaPrefs.getInt(KEY_STAGED_WEB_BUILD, 0);
        String stagedVer = otaPrefs.getString(KEY_STAGED_WEB_VERSION, "");
        int failedBuild = otaPrefs.getInt(KEY_FAILED_WEB_BUILD, 0);
        String serverPath = capPrefs.getString(WebView.CAP_SERVER_PATH, "");

        JSObject obj = new JSObject();
        obj.put("status", otaStatus);
        obj.put("activeWebBuild", activeBuild);
        obj.put("activeWebVersion", activeVer != null ? activeVer : "");
        obj.put("stagedWebBuild", stagedBuild > 0 ? stagedBuild : otaTargetBuild);
        obj.put("stagedWebVersion", (stagedVer != null && !stagedVer.isEmpty()) ? stagedVer : otaTargetVersion);
        obj.put("failedWebBuild", failedBuild);
        obj.put("installedApkVersionCode", getInstalledApkVersionCode(ctx));
        obj.put("hasCustomServerPath", serverPath != null && !serverPath.isEmpty());
        obj.put("error", otaLastError != null ? otaLastError : "");
        return obj;
    }

    private static void emitOtaStatus(Context ctx) {
        AppUpdatePlugin instance = activeInstance;
        if (instance != null) {
            mainHandler.post(() -> instance.notifyListeners("otaUpdateStatus", buildOtaStateObject(ctx)));
        }
    }

    private static void unzipSafely(File zipFile, File destDir) throws Exception {
        deleteRecursive(destDir);
        //noinspection ResultOfMethodCallIgnored
        destDir.mkdirs();
        String canonicalDest = destDir.getCanonicalPath();

        byte[] buffer = new byte[32 * 1024];
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                String normalized = entry.getName().replace('\\', '/');
                while (normalized.startsWith("/")) {
                    normalized = normalized.substring(1);
                }
                if (normalized.isEmpty()) {
                    zis.closeEntry();
                    continue;
                }

                File target = new File(destDir, normalized);
                String canonicalTarget = target.getCanonicalPath();
                if (!canonicalTarget.equals(canonicalDest)
                    && !canonicalTarget.startsWith(canonicalDest + File.separator)) {
                    throw new SecurityException("Blocked unsafe zip entry path: " + normalized);
                }

                if (entry.isDirectory()) {
                    //noinspection ResultOfMethodCallIgnored
                    target.mkdirs();
                } else {
                    File parent = target.getParentFile();
                    if (parent != null && !parent.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        parent.mkdirs();
                    }
                    try (FileOutputStream fos = new FileOutputStream(target)) {
                        int len;
                        while ((len = zis.read(buffer)) != -1) {
                            fos.write(buffer, 0, len);
                        }
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private static File resolveBundleWebRoot(File extractedDir) {
        if (new File(extractedDir, "index.html").exists()) {
            return extractedDir;
        }
        File nestedDist = new File(extractedDir, "dist");
        if (new File(nestedDist, "index.html").exists()) {
            return nestedDist;
        }
        return null;
    }

    private static HttpURLConnection openFollowingRedirects(String rawUrl) throws Exception {
        String currentUrl = rawUrl;
        for (int hops = 0; hops < 8; hops++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(currentUrl).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setUseCaches(false);
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setRequestProperty("User-Agent", "E-Shopy-Storefront-Updater/1.0");
            conn.setRequestProperty("Accept", "application/json,application/vnd.android.package-archive,application/octet-stream,application/zip,*/*");

            int code = conn.getResponseCode();
            if (
                code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 ||
                code == 308
            ) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.isEmpty()) {
                    throw new IllegalStateException("Redirect location missing (HTTP " + code + ")");
                }
                currentUrl = new URL(new URL(currentUrl), location).toString();
                continue;
            }
            if (code < 200 || code >= 300) {
                conn.disconnect();
                throw new IllegalStateException("HTTP " + code);
            }
            return conn;
        }
        throw new IllegalStateException("Too many redirects while downloading file");
    }

    @PluginMethod
    public void getOtaStatus(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve(new JSObject());
            return;
        }
        SharedPreferences otaPrefs = getOtaPrefs(ctx);
        int stagedBuild = otaPrefs.getInt(KEY_STAGED_WEB_BUILD, 0);
        if (stagedBuild > 0 && !isOtaDownloading.get()) {
            otaStatus = "staged";
            otaTargetBuild = stagedBuild;
            otaTargetVersion = otaPrefs.getString(KEY_STAGED_WEB_VERSION, "");
        }
        call.resolve(buildOtaStateObject(ctx));
    }

    @PluginMethod
    public void notifyOtaReady(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve();
            return;
        }
        cancelBootWatchdog();

        SharedPreferences otaPrefs = getOtaPrefs(ctx);
        SharedPreferences capPrefs = getCapWebViewPrefs(ctx);
        int stagedBuild = otaPrefs.getInt(KEY_STAGED_WEB_BUILD, 0);
        String stagedVersion = otaPrefs.getString(KEY_STAGED_WEB_VERSION, "");
        int activeBuild = stagedBuild > 0 ? stagedBuild : otaPrefs.getInt(KEY_ACTIVE_WEB_BUILD, 0);
        String activeVersion = (stagedBuild > 0 && stagedVersion != null && !stagedVersion.isEmpty())
            ? stagedVersion
            : otaPrefs.getString(KEY_ACTIVE_WEB_VERSION, "");
        String currentPath = capPrefs.getString(WebView.CAP_SERVER_PATH, "");

        otaPrefs.edit()
            .putInt(KEY_ACTIVE_WEB_BUILD, activeBuild)
            .putString(KEY_ACTIVE_WEB_VERSION, activeVersion != null ? activeVersion : "")
            .putInt(KEY_STAGED_WEB_BUILD, 0)
            .putString(KEY_STAGED_WEB_VERSION, "")
            .putInt(KEY_PENDING_WEB_BUILD, 0)
            .putInt(KEY_PENDING_BOOT_ATTEMPTS, 0)
            .putString(KEY_LAST_GOOD_PATH, currentPath != null ? currentPath : "")
            .putInt(KEY_LAST_GOOD_BUILD, activeBuild)
            .putString(KEY_LAST_GOOD_VERSION, activeVersion != null ? activeVersion : "")
            .apply();

        otaStatus = "idle";
        otaTargetBuild = 0;
        otaTargetVersion = "";

        File[] children = getOtaRootDir(ctx).listFiles();
        if (children != null) {
            for (File child : children) {
                if (currentPath == null || currentPath.isEmpty() || !currentPath.equals(child.getAbsolutePath())) {
                    deleteRecursive(child);
                }
            }
        }

        call.resolve(buildOtaStateObject(ctx));
    }

    @PluginMethod
    public void startOtaUpdate(PluginCall call) {
        Context rawCtx = getContext();
        if (rawCtx == null) {
            call.reject("Context unavailable");
            return;
        }
        final Context ctx = rawCtx.getApplicationContext();
        final String bundleUrl = call.getString("webBundleUrl", "");
        final int webBuild = call.getInt("webBuild", 0);
        final String webVersion = call.getString("webVersion", "");
        final int minNativeVersionCode = call.getInt("minNativeVersionCode", 0);

        if (bundleUrl == null || !bundleUrl.trim().startsWith("http") || webBuild <= 0) {
            call.reject("Valid webBundleUrl and positive webBuild are required");
            return;
        }

        int installedApkCode = getInstalledApkVersionCode(ctx);
        if (minNativeVersionCode > 0 && installedApkCode > 0 && installedApkCode < minNativeVersionCode) {
            otaStatus = "incompatible";
            otaLastError = "Requires native APK build " + minNativeVersionCode + "+";
            call.resolve(buildOtaStateObject(ctx));
            return;
        }

        SharedPreferences otaPrefs = getOtaPrefs(ctx);
        int activeBuild = otaPrefs.getInt(KEY_ACTIVE_WEB_BUILD, 0);
        int stagedBuild = otaPrefs.getInt(KEY_STAGED_WEB_BUILD, 0);
        int failedBuild = otaPrefs.getInt(KEY_FAILED_WEB_BUILD, 0);
        if (webBuild <= Math.max(activeBuild, stagedBuild) || webBuild == failedBuild) {
            call.resolve(buildOtaStateObject(ctx));
            return;
        }

        File existingFinalDir = new File(getOtaRootDir(ctx), "bundle_" + webBuild);
        File existingRoot = resolveBundleWebRoot(existingFinalDir);
        if (existingRoot != null) {
            otaStatus = "staged";
            otaTargetBuild = webBuild;
            otaTargetVersion = webVersion != null ? webVersion : "";
            call.resolve(buildOtaStateObject(ctx));
            return;
        }

        if (!isOtaDownloading.compareAndSet(false, true)) {
            call.resolve(buildOtaStateObject(ctx));
            return;
        }

        otaStatus = "downloading";
        otaTargetBuild = webBuild;
        otaTargetVersion = webVersion != null ? webVersion : "";
        otaLastError = null;
        emitOtaStatus(ctx);
        call.resolve(buildOtaStateObject(ctx));

        final String cleanUrl = bundleUrl.trim();
        final String safeVersion = webVersion != null ? webVersion : ("build-" + webBuild);

        otaExecutor.execute(() -> {
            HttpURLConnection conn = null;
            File tmpZip = new File(ctx.getCacheDir(), "ota-bundle-" + webBuild + ".zip.tmp");
            File stagingDir = new File(getOtaRootDir(ctx), "staging_" + webBuild);
            File finalDir = new File(getOtaRootDir(ctx), "bundle_" + webBuild);

            try {
                conn = openFollowingRedirects(cleanUrl);
                String contentType = conn.getContentType();
                if (contentType != null && contentType.toLowerCase().contains("text/html")) {
                    throw new IllegalStateException("OTA bundle URL returned HTML instead of a zip archive");
                }

                byte[] buffer = new byte[32 * 1024];
                try (
                    InputStream in = new BufferedInputStream(conn.getInputStream());
                    FileOutputStream out = new FileOutputStream(tmpZip)
                ) {
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                    }
                    out.flush();
                }

                unzipSafely(tmpZip, stagingDir);
                File webRoot = resolveBundleWebRoot(stagingDir);
                if (webRoot == null) {
                    throw new IllegalStateException("OTA zip is missing index.html");
                }

                deleteRecursive(finalDir);
                if (webRoot.equals(stagingDir)) {
                    if (!stagingDir.renameTo(finalDir)) {
                        throw new IllegalStateException("Could not finalize extracted OTA bundle");
                    }
                } else {
                    if (!webRoot.renameTo(finalDir)) {
                        throw new IllegalStateException("Could not move nested dist folder");
                    }
                    deleteRecursive(stagingDir);
                }

                getCapWebViewPrefs(ctx)
                    .edit()
                    .putString(WebView.CAP_SERVER_PATH, finalDir.getAbsolutePath())
                    .apply();

                getOtaPrefs(ctx)
                    .edit()
                    .putInt(KEY_STAGED_WEB_BUILD, webBuild)
                    .putString(KEY_STAGED_WEB_VERSION, safeVersion)
                    .putInt(KEY_PENDING_WEB_BUILD, webBuild)
                    .putInt(KEY_PENDING_BOOT_ATTEMPTS, 0)
                    .apply();

                otaStatus = "staged";
                otaTargetBuild = webBuild;
                otaTargetVersion = safeVersion;
                otaLastError = null;
                Log.d(TAG, "Staged OTA web bundle " + safeVersion + " (" + webBuild + ") at " + finalDir.getAbsolutePath());
                emitOtaStatus(ctx);
            } catch (Exception ex) {
                deleteRecursive(stagingDir);
                Log.w(TAG, "OTA bundle download failed: " + ex.getMessage(), ex);
                otaStatus = "error";
                otaLastError = ex.getMessage() != null ? ex.getMessage() : "OTA download failed";
                emitOtaStatus(ctx);
            } finally {
                //noinspection ResultOfMethodCallIgnored
                tmpZip.delete();
                if (conn != null) conn.disconnect();
                isOtaDownloading.set(false);
            }
        });
    }

    @PluginMethod
    public void applyStagedOtaNow(PluginCall call) {
        Context ctx = getContext();
        Bridge bridgeRef = getBridge();
        if (ctx == null || bridgeRef == null) {
            call.reject("Bridge unavailable");
            return;
        }
        String stagedPath = getCapWebViewPrefs(ctx).getString(WebView.CAP_SERVER_PATH, "");
        if (stagedPath == null || stagedPath.isEmpty() || !new File(stagedPath, "index.html").exists()) {
            call.reject("No staged OTA bundle found");
            return;
        }

        SharedPreferences otaPrefs = getOtaPrefs(ctx);
        int stagedBuild = otaPrefs.getInt(KEY_STAGED_WEB_BUILD, 0);
        String stagedVer = otaPrefs.getString(KEY_STAGED_WEB_VERSION, "");
        if (stagedBuild > 0) {
            otaPrefs.edit()
                .putInt(KEY_ACTIVE_WEB_BUILD, stagedBuild)
                .putString(KEY_ACTIVE_WEB_VERSION, stagedVer != null ? stagedVer : "")
                .putInt(KEY_STAGED_WEB_BUILD, 0)
                .putString(KEY_STAGED_WEB_VERSION, "")
                .apply();
        }
        otaStatus = "idle";
        otaTargetBuild = 0;
        otaTargetVersion = "";

        startBootWatchdog(ctx, bridgeRef);
        mainHandler.post(() -> bridgeRef.setServerBasePath(stagedPath));
        call.resolve();
    }

    @PluginMethod
    public void getInstalledVersion(PluginCall call) {
        try {
            PackageInfo info = getContext()
                .getPackageManager()
                .getPackageInfo(getContext().getPackageName(), 0);
            JSObject ret = new JSObject();
            ret.put("versionCode", (int) PackageInfoCompat.getLongVersionCode(info));
            ret.put("versionName", info.versionName != null ? info.versionName : "1.0");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to read installed version: " + e.getMessage());
        }
    }

    @PluginMethod
    public void checkForUpdate(PluginCall call) {
        String manifestUrl = call.getString("manifestUrl");
        if (manifestUrl == null || manifestUrl.trim().isEmpty()) {
            call.reject("Missing manifestUrl");
            return;
        }
        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                String sep = manifestUrl.contains("?") ? "&" : "?";
                conn = openFollowingRedirects(manifestUrl.trim() + sep + "t=" + System.currentTimeMillis());

                StringBuilder sb = new StringBuilder();
                try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                )) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        sb.append(line);
                    }
                }

                JSONObject json = new JSONObject(sb.toString());
                JSObject ret = new JSObject();
                ret.put("appId", json.optString("appId", "biz.eshopy.app"));
                ret.put("versionName", json.optString("versionName", "1.0"));
                ret.put("versionCode", json.optInt("versionCode", 1));
                ret.put("apkUrl", json.optString("apkUrl", ""));
                ret.put("updatedAt", json.optString("updatedAt", ""));
                ret.put("forceUpdate", json.optBoolean("forceUpdate", false));
                ret.put("webBuild", json.optInt("webBuild", 0));
                ret.put("webVersion", json.optString("webVersion", ""));
                ret.put("webBundleUrl", json.optString("webBundleUrl", ""));
                ret.put("minNativeVersionCode", json.optInt("minNativeVersionCode", 0));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Update check failed: " + e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        String apkUrl = call.getString("apkUrl");
        if (apkUrl == null || apkUrl.trim().isEmpty()) {
            call.reject("Missing apkUrl");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !getContext().getPackageManager().canRequestPackageInstalls()) {
            Intent permIntent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName())
            );
            permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(permIntent);
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("needsPermission", true);
            call.resolve(ret);
            return;
        }
        if (!isDownloading.compareAndSet(false, true)) {
            JSObject ret = new JSObject();
            ret.put("started", true);
            ret.put("needsPermission", false);
            call.resolve(ret);
            return;
        }

        JSObject initialRet = new JSObject();
        initialRet.put("started", true);
        initialRet.put("needsPermission", false);
        call.resolve(initialRet);

        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                emitProgress("downloading", 0, null);
                conn = openFollowingRedirects(apkUrl.trim());

                long total = conn.getContentLengthLong();
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists()) dir.mkdirs();
                File outFile = new File(dir, "Eshopy-update.apk");
                if (outFile.exists()) outFile.delete();

                try (
                    InputStream in = new BufferedInputStream(conn.getInputStream());
                    FileOutputStream out = new FileOutputStream(outFile)
                ) {
                    byte[] buf = new byte[16384];
                    long readTotal = 0;
                    int lastPct = -1;
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        readTotal += n;
                        if (total > 0) {
                            int pct = (int) Math.min(100, (readTotal * 100L) / total);
                            if (pct != lastPct && (pct % 5 == 0 || pct == 100)) {
                                lastPct = pct;
                                emitProgress("downloading", pct, null);
                            }
                        }
                    }
                    out.flush();
                }

                emitProgress("ready", 100, null);
                mainHandler.post(() -> launchInstaller(outFile));
            } catch (Exception e) {
                emitProgress("error", 0, e.getMessage());
            } finally {
                isDownloading.set(false);
                if (conn != null) conn.disconnect();
            }
        });
    }

    private void launchInstaller(File apkFile) {
        try {
            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                apkFile
            );
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getContext().startActivity(intent);
        } catch (Exception e) {
            emitProgress("error", 0, "Could not launch installer: " + e.getMessage());
        }
    }

    private void emitProgress(String status, int progress, String error) {
        JSObject data = new JSObject();
        data.put("status", status);
        data.put("progress", progress);
        if (error != null) data.put("error", error);
        mainHandler.post(() -> notifyListeners("apkDownloadProgress", data));
    }
}
