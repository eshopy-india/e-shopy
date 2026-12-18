import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import api from '../api/client';
import { useDeliveryAuthStore } from '../store/auth.store';
import type { DeliveryGeoPoint } from '@ornate/types';

export interface GeolocationSyncState {
  coords: DeliveryGeoPoint | null;
  gpsStatus: 'checking' | 'tracking' | 'denied' | 'unsupported';
  isGpsReady: boolean;
  lastSyncedAt: string | null;
  permissionError: string | null;
  pingNow: () => Promise<DeliveryGeoPoint | null>;
}

const GPS_CACHE_MAX_AGE_MS = 15 * 60 * 1000;

export function isFreshGeoPoint(point?: DeliveryGeoPoint | null): point is DeliveryGeoPoint {
  if (!point || typeof point.lat !== 'number' || typeof point.lng !== 'number') {
    return false;
  }
  if (!point.updatedAt) return true;
  const parsed = Date.parse(point.updatedAt);
  if (Number.isNaN(parsed)) return true;
  return Date.now() - parsed <= GPS_CACHE_MAX_AGE_MS;
}

export function useGeolocationSync(
  activeAssignmentId?: string | null,
  options?: { deferPermissionPrompt?: boolean },
): GeolocationSyncState {
  const deferPermissionPrompt = Boolean(options?.deferPermissionPrompt);
  const { partner, isAuthenticated, updatePartnerProfile } = useDeliveryAuthStore();
  const initialCoords = isFreshGeoPoint(partner?.currentLocation) ? partner!.currentLocation : null;
  const [coords, setCoords] = useState<DeliveryGeoPoint | null>(initialCoords);
  const [gpsStatus, setGpsStatus] = useState<GeolocationSyncState['gpsStatus']>(
    initialCoords ? 'tracking' : 'checking',
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(
    initialCoords?.updatedAt || null,
  );
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const coordsRef = useRef<DeliveryGeoPoint | null>(initialCoords);
  const lastSentRef = useRef<number>(0);

  coordsRef.current = coords;

  const isNative = Capacitor.isNativePlatform();

  const syncLocationToBackend = useCallback(
    async (lat: number, lng: number, force = false) => {
      const point: DeliveryGeoPoint = {
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        updatedAt: new Date().toISOString(),
      };
      coordsRef.current = point;
      setCoords(point);
      setGpsStatus('tracking');
      setPermissionError(null);
      updatePartnerProfile({ currentLocation: point });

      const now = Date.now();
      if (!force && now - lastSentRef.current < 15_000) {
        return point;
      }
      lastSentRef.current = now;

      try {
        await api.post('/delivery/me/location', { lat: point.lat, lng: point.lng });
        if (activeAssignmentId) {
          await api
            .post(`/delivery/assignments/${activeAssignmentId}/location`, {
              lat: point.lat,
              lng: point.lng,
            })
            .catch(() => undefined);
        }
        setLastSyncedAt(point.updatedAt || new Date().toISOString());
      } catch {
        // Non-blocking telemetry
      }
      return point;
    },
    [activeAssignmentId, updatePartnerProfile],
  );

  const pingNow = useCallback(async (): Promise<DeliveryGeoPoint | null> => {
    if (!isFreshGeoPoint(coordsRef.current)) {
      setGpsStatus('checking');
    }

    if (isNative) {
      try {
        const perm = await Geolocation.checkPermissions();
        if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
          const reqPerm = await Geolocation.requestPermissions();
          if (reqPerm.location !== 'granted' && reqPerm.coarseLocation !== 'granted') {
            coordsRef.current = null;
            setCoords(null);
            setGpsStatus('denied');
            setPermissionError('Location permission denied. Enable GPS in Android settings.');
            return null;
          }
        }
        const pos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: true,
          maximumAge: 30_000,
          timeout: 10_000,
        });
        return await syncLocationToBackend(pos.coords.latitude, pos.coords.longitude, true);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to fetch GPS location. Turn on device GPS.';
        if (/denied|permission/i.test(msg) || !isFreshGeoPoint(coordsRef.current)) {
          setGpsStatus('denied');
          setPermissionError(msg);
          return null;
        }
        return coordsRef.current;
      }
    }

    if (!navigator.geolocation) {
      setGpsStatus('unsupported');
      setPermissionError('Geolocation is not supported on this browser.');
      return null;
    }

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const point = await syncLocationToBackend(
            position.coords.latitude,
            position.coords.longitude,
            true,
          );
          resolve(point);
        },
        (err) => {
          const isPermDenied = err.code === err.PERMISSION_DENIED;
          if (!isPermDenied && isFreshGeoPoint(coordsRef.current)) {
            setGpsStatus('tracking');
            resolve(coordsRef.current);
            return;
          }
          setGpsStatus('denied');
          setCoords(null);
          setPermissionError(
            isPermDenied
              ? 'Location permission is blocked. Allow GPS in browser settings to go online.'
              : err.message || 'GPS signal unavailable. Enable location services and retry.',
          );
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
      );
    });
  }, [isNative, syncLocationToBackend]);

  // Continuous watcher whenever approved & authenticated so GPS stays accurate across refreshes
  useEffect(() => {
    if (!isAuthenticated || partner?.status !== 'active' || !partner?.isActive) return;

    let cancelled = false;
    let nativeWatchId: string | null = null;
    let webWatchId: number | null = null;

    const startWatch = async () => {
      if (isNative) {
        try {
          const perm = await Geolocation.checkPermissions();
          if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
            if (deferPermissionPrompt) {
              return;
            }
            const reqPerm = await Geolocation.requestPermissions();
            if (reqPerm.location !== 'granted' && reqPerm.coarseLocation !== 'granted') {
              if (!cancelled) {
                setCoords(null);
                setGpsStatus('denied');
                setPermissionError('Location permission is required to go online.');
              }
              return;
            }
          }

          // Quick fused/cached Android fix first (<300ms) so refresh doesn't flash "GPS Off"
          Geolocation.getCurrentPosition({
            enableHighAccuracy: false,
            maximumAge: 60_000,
            timeout: 4_000,
          })
            .then((quickPos) => {
              if (!cancelled && quickPos?.coords) {
                void syncLocationToBackend(quickPos.coords.latitude, quickPos.coords.longitude);
              }
            })
            .catch(() => undefined);

          nativeWatchId = await Geolocation.watchPosition(
            { enableHighAccuracy: true, timeout: 15_000 },
            (position, err) => {
              if (cancelled) return;
              if (err || !position) {
                const msg = err?.message || 'GPS signal lost. Turn on location services.';
                const isFatal = /denied|disabled|off/i.test(msg);
                if (!isFatal && isFreshGeoPoint(coordsRef.current)) {
                  // Transient indoor timeout — retain fresh cached GPS without flashing error
                  return;
                }
                setGpsStatus('denied');
                setPermissionError(msg);
                return;
              }
              void syncLocationToBackend(position.coords.latitude, position.coords.longitude);
            },
          );
        } catch (err: unknown) {
          if (!cancelled) {
            const msg = err instanceof Error ? err.message : 'GPS unavailable.';
            if (isFreshGeoPoint(coordsRef.current) && !/denied|permission/i.test(msg)) {
              return;
            }
            setGpsStatus('denied');
            setPermissionError(msg);
          }
        }
        return;
      }

      if (!navigator.geolocation) {
        if (!cancelled) {
          setGpsStatus('unsupported');
          setPermissionError('Geolocation is not supported on this device.');
        }
        return;
      }

      // Probe initial fix immediately so UI reflects real GPS state without unnecessary error flash
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!cancelled) {
            void syncLocationToBackend(pos.coords.latitude, pos.coords.longitude);
          }
        },
        (err) => {
          if (!cancelled) {
            const isPermDenied = err.code === err.PERMISSION_DENIED;
            if (!isPermDenied && isFreshGeoPoint(coordsRef.current)) {
              setGpsStatus('tracking');
              return;
            }
            setGpsStatus('denied');
            setCoords(null);
            setPermissionError(
              isPermDenied
                ? 'Location permission blocked. Allow GPS in browser settings.'
                : 'GPS is off or unavailable. Turn on location services.',
            );
          }
        },
        { enableHighAccuracy: true, maximumAge: 60_000, timeout: 10_000 },
      );

      webWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (!cancelled) {
            void syncLocationToBackend(pos.coords.latitude, pos.coords.longitude);
          }
        },
        (err) => {
          if (!cancelled) {
            const isPermDenied = err.code === err.PERMISSION_DENIED;
            if (!isPermDenied && isFreshGeoPoint(coordsRef.current)) {
              return;
            }
            setGpsStatus('denied');
            setCoords(null);
            setPermissionError(
              isPermDenied
                ? 'Location permission blocked. Allow GPS in browser settings.'
                : err.message || 'GPS signal lost.',
            );
          }
        },
        { enableHighAccuracy: true, maximumAge: 30_000, timeout: 15_000 },
      );
    };

    startWatch();

    return () => {
      cancelled = true;
      if (nativeWatchId !== null) {
        Geolocation.clearWatch({ id: nativeWatchId }).catch(() => undefined);
      }
      if (webWatchId !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(webWatchId);
      }
    };
  }, [isAuthenticated, partner?.status, partner?.isActive, isNative, deferPermissionPrompt, syncLocationToBackend]);

  const hasFreshCoords = isFreshGeoPoint(coords);

  // Periodic 90s heartbeat while online so stationary riders don't get swept offline
  useEffect(() => {
    if (!isAuthenticated || partner?.availabilityStatus !== 'online') return;
    const interval = window.setInterval(() => {
      const pt = coordsRef.current;
      void api
        .post('/delivery/me/heartbeat', pt ? { lat: pt.lat, lng: pt.lng } : {})
        .catch(() => undefined);
    }, 90_000);
    return () => window.clearInterval(interval);
  }, [isAuthenticated, partner?.availabilityStatus]);

  return {
    coords,
    gpsStatus,
    isGpsReady:
      Boolean(coords) &&
      (gpsStatus === 'tracking' || (gpsStatus === 'checking' && hasFreshCoords)),
    lastSyncedAt,
    permissionError,
    pingNow,
  };
}
