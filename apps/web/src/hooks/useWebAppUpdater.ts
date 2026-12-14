import { useCallback, useEffect, useState } from 'react';
import { registerPlugin } from '@capacitor/core';
import { isNativeApp, STOREFRONT_APK_URL } from '../utils/platform';

export const STOREFRONT_RELEASE_MANIFEST_URL =
  'https://pub-2672d8e5cfda4a9193da020fa13dc9ac.r2.dev/Eshopy-release.json';

export interface WebAppReleaseManifest {
  appId: string;
  versionName: string;
  versionCode: number;
  apkUrl: string;
  updatedAt?: string;
}

export interface ApkDownloadProgress {
  status: 'idle' | 'downloading' | 'ready' | 'error';
  progress: number;
  error?: string;
}

interface AppUpdateNativePlugin {
  getInstalledVersion(): Promise<{ versionCode: number; versionName: string }>;
  checkForUpdate(options: { manifestUrl: string }): Promise<WebAppReleaseManifest>;
  downloadAndInstallApk(options: {
    apkUrl: string;
  }): Promise<{ started: boolean; needsPermission: boolean }>;
  addListener(
    eventName: 'apkDownloadProgress',
    listenerFunc: (state: ApkDownloadProgress) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const AppUpdateNative = registerPlugin<AppUpdateNativePlugin>('AppUpdate');

export function useWebAppUpdater(autoCheck = false) {
  const native = isNativeApp();
  const [installedVersion, setInstalledVersion] = useState<{
    versionCode: number;
    versionName: string;
  } | null>(null);
  const [remoteRelease, setRemoteRelease] = useState<WebAppReleaseManifest | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [downloadState, setDownloadState] = useState<ApkDownloadProgress>({
    status: 'idle',
    progress: 0,
  });

  useEffect(() => {
    if (!native) return;
    let active = true;

    void AppUpdateNative.getInstalledVersion()
      .then((ver) => {
        if (active) setInstalledVersion(ver);
      })
      .catch(() => {});

    const listenerPromise = AppUpdateNative.addListener('apkDownloadProgress', (state) => {
      if (active) setDownloadState(state);
    });

    return () => {
      active = false;
      void listenerPromise.then((h) => h.remove());
    };
  }, [native]);

  const checkForUpdate = useCallback(
    async (manual = false) => {
      if (!native) return null;
      setIsChecking(true);
      if (manual) {
        setCheckMessage(null);
        setDismissed(false);
      }
      try {
        const installed =
          installedVersion ?? (await AppUpdateNative.getInstalledVersion().catch(() => null));
        if (installed && !installedVersion) {
          setInstalledVersion(installed);
        }

        const manifest = await AppUpdateNative.checkForUpdate({
          manifestUrl: STOREFRONT_RELEASE_MANIFEST_URL,
        });
        if (!manifest || typeof manifest.versionCode !== 'number') {
          if (manual) setCheckMessage('Could not check for updates right now.');
          return null;
        }
        setRemoteRelease(manifest);

        const currentCode = installed?.versionCode ?? 0;
        if (manifest?.versionCode > currentCode) {
          if (manual) setCheckMessage(`New version v${manifest.versionName} is available.`);
          return manifest;
        }
        if (manual) {
          setCheckMessage(`You are on the latest version (v${installed?.versionName ?? '1.0'}).`);
        }
        return manifest;
      } catch {
        if (manual) setCheckMessage('Network error while checking for updates.');
        return null;
      } finally {
        setIsChecking(false);
      }
    },
    [native, installedVersion],
  );

  useEffect(() => {
    if (!native || !autoCheck) return;
    void checkForUpdate(false);
  }, [native, autoCheck, checkForUpdate]);

  const updateAvailable =
    native &&
    !dismissed &&
    Boolean(
      remoteRelease &&
        installedVersion &&
        remoteRelease.versionCode > installedVersion.versionCode,
    );

  const startUpdate = useCallback(async () => {
    if (!native) return;
    const url = remoteRelease?.apkUrl || STOREFRONT_APK_URL;
    setDownloadState({ status: 'downloading', progress: 0 });
    try {
      const res = await AppUpdateNative.downloadAndInstallApk({ apkUrl: url });
      if (res.needsPermission) {
        setDownloadState({
          status: 'idle',
          progress: 0,
          error: 'Allow "Install unknown apps" for E-Shopy, then tap Update Now again.',
        });
      }
    } catch (err) {
      setDownloadState({
        status: 'error',
        progress: 0,
        error: err instanceof Error ? err.message : 'Update download failed.',
      });
    }
  }, [native, remoteRelease]);

  return {
    native,
    installedVersion,
    remoteRelease,
    updateAvailable,
    isChecking,
    checkMessage,
    downloadState,
    checkForUpdate,
    startUpdate,
    dismissBanner: () => setDismissed(true),
  };
}
