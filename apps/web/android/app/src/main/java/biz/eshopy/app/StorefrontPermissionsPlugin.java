package biz.eshopy.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "StorefrontPermissions",
    permissions = {
        @Permission(
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            },
            alias = "location"
        ),
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications"),
        @Permission(strings = { Manifest.permission.CAMERA }, alias = "camera")
    }
)
public class StorefrontPermissionsPlugin extends Plugin {
    private boolean isGranted(Context ctx, String perm) {
        return ContextCompat.checkSelfPermission(ctx, perm) == PackageManager.PERMISSION_GRANTED;
    }

    private JSObject buildPermissionReport(Context ctx) {
        boolean gps =
            isGranted(ctx, Manifest.permission.ACCESS_FINE_LOCATION) ||
            isGranted(ctx, Manifest.permission.ACCESS_COARSE_LOCATION);
        boolean notifications =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            isGranted(ctx, Manifest.permission.POST_NOTIFICATIONS);
        boolean camera = isGranted(ctx, Manifest.permission.CAMERA);

        boolean gpsHardwareOn = false;
        LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
        if (lm != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                gpsHardwareOn = lm.isLocationEnabled();
            } else {
                gpsHardwareOn =
                    lm.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
                    lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            }
        }

        JSObject obj = new JSObject();
        obj.put("gps", gps ? "granted" : "denied");
        obj.put("gpsEnabled", gpsHardwareOn);
        obj.put("notifications", notifications ? "granted" : "denied");
        obj.put("camera", camera ? "granted" : "denied");
        return obj;
    }

    @PluginMethod
    public void checkAllPermissions(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }
        call.resolve(buildPermissionReport(ctx));
    }

    @PluginMethod
    public void requestLocationPermission(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }
        if (
            isGranted(ctx, Manifest.permission.ACCESS_FINE_LOCATION) ||
            isGranted(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)
        ) {
            call.resolve(buildPermissionReport(ctx));
            return;
        }
        requestPermissionForAlias("location", call, "permissionsCallback");
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            Context ctx = getContext();
            call.resolve(ctx != null ? buildPermissionReport(ctx) : new JSObject());
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            Context ctx = getContext();
            call.resolve(ctx != null ? buildPermissionReport(ctx) : new JSObject());
            return;
        }
        requestPermissionForAlias("notifications", call, "permissionsCallback");
    }

    @PluginMethod
    public void requestCorePermissions(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            requestPermissionForAliases(
                new String[] { "location", "notifications" },
                call,
                "permissionsCallback"
            );
        } else {
            requestPermissionForAlias("location", call, "permissionsCallback");
        }
    }

    @PermissionCallback
    private void permissionsCallback(PluginCall call) {
        Context ctx = getContext();
        call.resolve(ctx != null ? buildPermissionReport(ctx) : new JSObject());
    }

    @PluginMethod
    public void openLocationSettings(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
            getActivity().startActivity(intent);
        } catch (Exception ignored) {
        }
        call.resolve();
    }
}
