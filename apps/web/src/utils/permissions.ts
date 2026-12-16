import { Capacitor, registerPlugin } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

export interface StorefrontPermissionsReport {
  gps: 'granted' | 'denied';
  gpsEnabled: boolean;
  notifications: 'granted' | 'denied';
  camera: 'granted' | 'denied';
}

interface StorefrontPermissionsNativePlugin {
  checkAllPermissions(): Promise<StorefrontPermissionsReport>;
  requestLocationPermission(): Promise<StorefrontPermissionsReport>;
  requestNotificationPermission(): Promise<StorefrontPermissionsReport>;
  requestCorePermissions(): Promise<StorefrontPermissionsReport>;
  openLocationSettings(): Promise<void>;
  openAppSettings(): Promise<void>;
}

const StorefrontPermissions =
  registerPlugin<StorefrontPermissionsNativePlugin>('StorefrontPermissions');

export interface LocationPermissionResult {
  granted: boolean;
  gpsHardwareOff: boolean;
  permanentlyDenied: boolean;
  message?: string;
}

export async function checkNativePermissions(): Promise<StorefrontPermissionsReport | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await StorefrontPermissions.checkAllPermissions();
  } catch {
    return null;
  }
}

export async function requestCoreAppPermissions(): Promise<StorefrontPermissionsReport | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const report = await StorefrontPermissions.requestCorePermissions();
    if (report.gps !== 'granted') {
      await Geolocation.requestPermissions().catch(() => undefined);
      return await StorefrontPermissions.checkAllPermissions().catch(() => report);
    }
    return report;
  } catch {
    try {
      await Geolocation.requestPermissions();
      return await StorefrontPermissions.checkAllPermissions();
    } catch {
      return null;
    }
  }
}

export async function requestLocationPermissionForMap(): Promise<LocationPermissionResult> {
  if (Capacitor.isNativePlatform()) {
    try {
      const before = await Geolocation.checkPermissions().catch(() => null);
      const alreadyGranted =
        before?.location === 'granted' || before?.coarseLocation === 'granted';

      if (!alreadyGranted) {
        const requested = await Geolocation.requestPermissions().catch(() => null);
        const nowGranted =
          requested?.location === 'granted' || requested?.coarseLocation === 'granted';

        if (!nowGranted) {
          // Fallback through native StorefrontPermissions bridge
          const nativeReport = await StorefrontPermissions.requestLocationPermission().catch(
            () => null,
          );
          if (nativeReport?.gps !== 'granted') {
            return {
              granted: false,
              gpsHardwareOff: false,
              permanentlyDenied: true,
              message:
                'Location permission was denied. Enable Location for E-Shopy in App Settings to use the map.',
            };
          }
        }
      }

      const report = await checkNativePermissions();
      if (report && !report.gpsEnabled) {
        return {
          granted: true,
          gpsHardwareOff: true,
          permanentlyDenied: false,
          message: 'Device GPS is turned off. Turn on Location Services to pin your current area.',
        };
      }

      return { granted: true, gpsHardwareOff: false, permanentlyDenied: false };
    } catch {
      return {
        granted: false,
        gpsHardwareOff: false,
        permanentlyDenied: true,
        message: 'Location permission is required for map features.',
      };
    }
  }

  // Standard web browser fallback
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return {
      granted: false,
      gpsHardwareOff: false,
      permanentlyDenied: false,
      message: 'Geolocation is not supported on this browser.',
    };
  }

  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      if (status.state === 'denied') {
        return {
          granted: false,
          gpsHardwareOff: false,
          permanentlyDenied: true,
          message: 'Location permission is blocked in browser settings.',
        };
      }
    }
  } catch {
    // ignore browsers without permissions API
  }

  return { granted: true, gpsHardwareOff: false, permanentlyDenied: false };
}

export async function getCurrentCoords(): Promise<{ lat: number; lng: number } | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        maximumAge: 30_000,
        timeout: 10_000,
      });
      return {
        lat: Number(pos.coords.latitude.toFixed(6)),
        lng: Number(pos.coords.longitude.toFixed(6)),
      };
    } catch {
      return null;
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return null;
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  });
}

export async function openDeviceLocationSettings(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await StorefrontPermissions.openLocationSettings().catch(() => undefined);
}

export async function openDeviceAppSettings(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await StorefrontPermissions.openAppSettings().catch(() => undefined);
}
