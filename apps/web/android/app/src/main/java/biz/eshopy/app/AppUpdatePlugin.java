package biz.eshopy.app;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    private static final ExecutorService executor = Executors.newSingleThreadExecutor();
    private static final Handler mainHandler = new Handler(Looper.getMainLooper());
    private static final AtomicBoolean isDownloading = new AtomicBoolean(false);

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
                URL url = new URL(manifestUrl.trim() + sep + "t=" + System.currentTimeMillis());
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(15000);
                conn.setUseCaches(false);
                conn.setRequestProperty("Cache-Control", "no-cache");
                conn.connect();

                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    call.reject("HTTP " + code);
                    return;
                }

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
                URL url = new URL(apkUrl.trim());
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setInstanceFollowRedirects(true);
                conn.connect();

                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    throw new Exception("HTTP " + code);
                }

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
