import { useCallback, useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { registerPlugin } from '@capacitor/core';
import { useLocation } from 'react-router';
import { isNativeApp } from '../utils/platform';

export const STOREFRONT_RELEASE_MANIFEST_URL =
  'https://pub-2672d8e5cfda4a9193da020fa13dc9ac.r2.dev/Eshopy-release.json';

export interface RemoteAppRelease {
  appId: string;
  versionName: string;
  versionCode: number;
  apkUrl: string;
  updatedAt?: string;
  forceUpdate?: boolean;
  webBuild?: number;
  webVersion?: string;
  webBundleUrl?: string;
  minNativeVersionCode?: number;
}

export interface DownloadState {
  status: 'idle' | 'downloading' | 'ready' | 'error';
  progress: number;
  error?: string;
}

export interface OtaBundleState {
  status: 'idle' | 'downloading' | 'staged' | 'incompatible' | 'error';
  activeWebBuild: number;
  activeWebVersion: string;
  stagedWebBuild: number;
  stagedWebVersion: string;
  failedWebBuild: number;
  installedApkVersionCode: number;
  hasCustomServerPath: boolean;
  error: string;
}

interface AppUpdatePluginNative {
  getInstalledVersion(): Promise<{ versionCode: number; versionName: string }>;
  checkForUpdate(options: { manifestUrl: string }): Promise<RemoteAppRelease>;
  downloadAndInstallApk(options: {
    apkUrl: string;
  }): Promise<{ started: boolean; needsPermission: boolean }>;
  getOtaStatus(): Promise<OtaBundleState>;
  notifyOtaReady(): Promise<OtaBundleState>;
  startOtaUpdate(options: {
    webBundleUrl: string;
    webBuild: number;
    webVersion: string;
    minNativeVersionCode: number;
  }): Promise<OtaBundleState>;
  applyStagedOtaNow(): Promise<void>;
  addListener(
    eventName: 'apkDownloadProgress',
    listener: (data: DownloadState) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'otaUpdateStatus',
    listener: (data: OtaBundleState) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const AppUpdateNative = registerPlugin<AppUpdatePluginNative>('AppUpdate');

const INITIAL_OTA_STATE: OtaBundleState = {
  status: 'idle',
  activeWebBuild: 0,
  activeWebVersion: '',
  stagedWebBuild: 0,
  stagedWebVersion: '',
  failedWebBuild: 0,
  installedApkVersionCode: 0,
  hasCustomServerPath: false,
  error: '',
};

const APPLIED_OTA_KEY = 'eshopy_web_ota_applied_build';
let otaReadySignaled = false;
let autoApplyInFlightForBuild: number | null = null;
let lastResumeCheckAt = 0;

function getAppliedBuildMarker(): number {
  try {
    return Number(localStorage.getItem(APPLIED_OTA_KEY) || '0') || 0;
  } catch {
    return 0;
  }
}

function setAppliedBuildMarker(buildNum: number): void {
  try {
    if (buildNum <= 0) {
      localStorage.removeItem(APPLIED_OTA_KEY);
    } else {
      localStorage.setItem(APPLIED_OTA_KEY, String(buildNum));
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Confirms the mounted storefront JS/OTA bundle booted cleanly and cancels the native rollback watchdog.
 */
export async function notifyNativeStorefrontOtaReady(): Promise<void> {
  if (!isNativeApp() || otaReadySignaled) return;
  otaReadySignaled = true;
  try {
    const next = await AppUpdateNative.notifyOtaReady();
    if (next.activeWebBuild === 0 && next.status === 'idle') {
      setAppliedBuildMarker(0);
    } else if (next.activeWebBuild > 0 && next.status === 'staged') {
      setAppliedBuildMarker(next.activeWebBuild);
    }
  } catch {
    // Older native shells without OTA support ignore safely
  }
}

export function useWebAppUpdater(autoCheck = true) {
  const native = isNativeApp();
  const location = useLocation();
  const [installedVersionCode, setInstalledVersionCode] = useState<number | null>(null);
  const [installedVersionName, setInstalledVersionName] = useState<string>('');
  const [remoteRelease, setRemoteRelease] = useState<RemoteAppRelease | null>(null);
  const [otaState, setOtaState] = useState<OtaBundleState>(INITIAL_OTA_STATE);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);
  const [dismissedCode, setDismissedCode] = useState<number | null>(() => {
    try {
      const saved = sessionStorage.getItem('eshopy_dismissed_update_code');
      return saved ? Number(saved) : null;
    } catch {
      return null;
    }
  });
  const [downloadState, setDownloadState] = useState<DownloadState>({
    status: 'idle',
    progress: 0,
  });
  const [isChecking, setIsChecking] = useState(false);

  const checkForUpdate = useCallback(async (manual = false) => {
    if (!native) return null;
    setIsChecking(true);
    if (manual) setCheckMessage(null);
    try {
      const [installed, remote, currentOta] = await Promise.all([
        AppUpdateNative.getInstalledVersion(),
        AppUpdateNative.checkForUpdate({ manifestUrl: STOREFRONT_RELEASE_MANIFEST_URL }),
        AppUpdateNative.getOtaStatus().catch(() => INITIAL_OTA_STATE),
      ]);
      setInstalledVersionCode(installed.versionCode);
      setInstalledVersionName(installed.versionName);
      setRemoteRelease(remote);
      setOtaState(currentOta);
      if (manual) {
        if (remote.versionCode > installed.versionCode) {
          setCheckMessage(`Update v${remote.versionName} is available.`);
        } else if (
          remote.webBuild &&
          remote.webBundleUrl &&
          remote.webBuild > Math.max(currentOta.activeWebBuild, currentOta.stagedWebBuild)
        ) {
          setCheckMessage('Downloading silent update in background...');
        } else {
          setCheckMessage(`You're on the latest version (v${installed.versionName}).`);
        }
      }
      return { installed, remote };
    } catch {
      if (manual) {
        setCheckMessage('Could not check for updates right now. Please try again.');
      }
      return null;
    } finally {
      setIsChecking(false);
    }
  }, [native]);

  useEffect(() => {
    if (!native) return;
    let progressHandle: { remove: () => Promise<void> } | null = null;
    let otaHandle: { remove: () => Promise<void> } | null = null;
    let appStateHandle: { remove: () => Promise<void> } | null = null;

    AppUpdateNative.addListener('apkDownloadProgress', (data) => {
      setDownloadState(data);
    })
      .then((h) => {
        progressHandle = h;
      })
      .catch(() => {});

    AppUpdateNative.addListener('otaUpdateStatus', (data) => {
      setOtaState(data);
    })
      .then((h) => {
        otaHandle = h;
      })
      .catch(() => {});

    if (autoCheck) {
      void checkForUpdate();
      appStateHandle = null;
      CapApp.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) return;
        const now = Date.now();
        if (now - lastResumeCheckAt > 30_000) {
          lastResumeCheckAt = now;
          void checkForUpdate();
        }
      })
        .then((h) => {
          appStateHandle = h;
        })
        .catch(() => {});
    }

    const interval = autoCheck
      ? window.setInterval(() => {
          void checkForUpdate();
        }, 3 * 60_000)
      : null;

    return () => {
      if (interval !== null) window.clearInterval(interval);
      void progressHandle?.remove();
      void otaHandle?.remove();
      void appStateHandle?.remove();
    };
  }, [native, autoCheck, checkForUpdate]);

  // Silent OTA Web Bundle download (no user prompt)
  useEffect(() => {
    if (!native || !remoteRelease?.webBundleUrl || !remoteRelease.webBuild) return;
    const minNative = remoteRelease.minNativeVersionCode ?? 0;
    if (installedVersionCode !== null && minNative > 0 && installedVersionCode < minNative) {
      return;
    }
    if (
      remoteRelease.webBuild <= Math.max(otaState.activeWebBuild, otaState.stagedWebBuild) ||
      remoteRelease.webBuild === otaState.failedWebBuild ||
      otaState.status === 'downloading'
    ) {
      return;
    }

    AppUpdateNative.startOtaUpdate({
      webBundleUrl: remoteRelease.webBundleUrl,
      webBuild: remoteRelease.webBuild,
      webVersion: remoteRelease.webVersion || `build-${remoteRelease.webBuild}`,
      minNativeVersionCode: minNative,
    })
      .then((next) => setOtaState(next))
      .catch(() => {});
  }, [
    native,
    installedVersionCode,
    remoteRelease?.webBundleUrl,
    remoteRelease?.webBuild,
    remoteRelease?.webVersion,
    remoteRelease?.minNativeVersionCode,
    otaState.activeWebBuild,
    otaState.stagedWebBuild,
    otaState.failedWebBuild,
    otaState.status,
  ]);

  const stagedBuildNum = otaState.stagedWebBuild || 0;
  const alreadyAppliedThisSession =
    stagedBuildNum > 0 && getAppliedBuildMarker() === stagedBuildNum;
  const hasNativeApkUpdate = Boolean(
    native &&
      installedVersionCode !== null &&
      remoteRelease &&
      remoteRelease.versionCode > installedVersionCode,
  );
  // Defer reload only while actively paying so Razorpay flows aren't interrupted
  const canAutoApplyOta =
    !location.pathname.startsWith('/checkout') &&
    !location.pathname.startsWith('/payment/return');

  // Silently apply newly staged OTA bundle without showing a popup banner
  useEffect(() => {
    if (
      !native ||
      !canAutoApplyOta ||
      hasNativeApkUpdate ||
      otaState.status !== 'staged' ||
      stagedBuildNum <= 0 ||
      alreadyAppliedThisSession
    ) {
      return;
    }
    if (autoApplyInFlightForBuild === stagedBuildNum) return;

    autoApplyInFlightForBuild = stagedBuildNum;
    setAppliedBuildMarker(stagedBuildNum);
    AppUpdateNative.applyStagedOtaNow().catch(() => {
      autoApplyInFlightForBuild = null;
      setAppliedBuildMarker(0);
    });
  }, [native, canAutoApplyOta, hasNativeApkUpdate, otaState.status, stagedBuildNum, alreadyAppliedThisSession]);

  const updateAvailable = Boolean(
    hasNativeApkUpdate &&
      remoteRelease &&
      remoteRelease.versionCode !== dismissedCode,
  );

  const startUpdate = useCallback(async () => {
    if (!remoteRelease?.apkUrl) return;
    setDownloadState({ status: 'downloading', progress: 0 });
    try {
      const res = await AppUpdateNative.downloadAndInstallApk({
        apkUrl: remoteRelease.apkUrl,
      });
      if (res.needsPermission) {
        setDownloadState({
          status: 'idle',
          progress: 0,
          error: 'Enable "Install unknown apps" for E-Shopy, then tap Update again.',
        });
      }
    } catch {
      await Browser.open({ url: remoteRelease.apkUrl }).catch(() => {
        window.open(remoteRelease.apkUrl, '_blank', 'noopener');
      });
      setDownloadState({ status: 'idle', progress: 0 });
    }
  }, [remoteRelease]);

  const dismissBanner = useCallback(() => {
    if (!remoteRelease) return;
    setDismissedCode(remoteRelease.versionCode);
    try {
      sessionStorage.setItem('eshopy_dismissed_update_code', String(remoteRelease.versionCode));
    } catch {
      // ignore
    }
  }, [remoteRelease]);

  const installedVersion =
    installedVersionCode !== null
      ? { versionCode: installedVersionCode, versionName: installedVersionName }
      : null;

  return {
    native,
    installedVersion,
    installedVersionCode,
    installedVersionName,
    remoteRelease,
    otaState,
    updateAvailable,
    downloadState,
    isChecking,
    checkMessage,
    checkForUpdate,
    startUpdate,
    dismissBanner,
  };
}
