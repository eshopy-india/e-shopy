import { Capacitor } from '@capacitor/core';

export const DEFAULT_STOREFRONT_APK_URL =
  'https://pub-2672d8e5cfda4a9193da020fa13dc9ac.r2.dev/Eshopy.apk';

export const STOREFRONT_APK_URL =
  (import.meta.env.VITE_STOREFRONT_APK_URL as string | undefined)?.trim() ||
  DEFAULT_STOREFRONT_APK_URL;

/** Returns true when running inside the Capacitor native Android/iOS shell. */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}
