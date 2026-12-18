import type { DeliveryStopLocation } from '@ornate/types';

const NEGATIVE_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

export function isBroadCountryCentroid(lat?: number | null, lng?: number | null): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
    return false;
  }
  return Math.abs(lat - 22.3511148) < 0.08 && Math.abs(lng - 78.6677428) < 0.08;
}

interface CacheEntry {
  point: { lat: number; lng: number } | null;
  expiresAt?: number;
}

const geocodeCache = new Map<string, CacheEntry>();

function setGeocodeCache(key: string, entry: CacheEntry): void {
  if (geocodeCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = geocodeCache.keys().next().value;
    if (oldestKey) geocodeCache.delete(oldestKey);
  }
  geocodeCache.set(key, entry);
}

/**
 * Best-effort geocoding for stop addresses when store/shipping coordinates are absent.
 * Bounded by total time budget and backed by positive + short-lived negative cache.
 */
export async function geocodeStopLocation(
  stop: Partial<DeliveryStopLocation>,
  options: { timeoutMs?: number; maxQueries?: number } = {},
): Promise<{ lat: number; lng: number } | null> {
  if (
    typeof stop.lat === 'number' &&
    typeof stop.lng === 'number' &&
    !isBroadCountryCentroid(stop.lat, stop.lng)
  ) {
    return { lat: stop.lat, lng: stop.lng };
  }

  const totalBudgetMs = Math.max(250, options.timeoutMs ?? 1200);
  const maxQueries = Math.max(1, options.maxQueries ?? 3);
  const now = Date.now();

  const hasSpecificParts = Boolean(
    stop.line1?.trim() || stop.city?.trim() || stop.state?.trim() || stop.pincode?.trim(),
  );
  if (!hasSpecificParts) return null;

  const rawQueries = [
    stop.line1 && stop.city
      ? [stop.line1, stop.city, stop.state, stop.pincode, 'India'].filter(Boolean).join(', ')
      : '',
    stop.city && stop.pincode
      ? [stop.city, stop.pincode, 'India'].filter(Boolean).join(', ')
      : '',
    stop.pincode ? `${String(stop.pincode).trim()}, India` : '',
    stop.city ? [stop.city, stop.state, 'India'].filter(Boolean).join(', ') : '',
  ].filter(Boolean);

  const queries = Array.from(new Set(rawQueries)).slice(0, maxQueries);

  const deadline = now + totalBudgetMs;

  for (const query of queries) {
    const cached = geocodeCache.get(query);
    if (cached) {
      if (cached.point && !isBroadCountryCentroid(cached.point.lat, cached.point.lng)) {
        return cached.point;
      }
      if (cached.expiresAt && cached.expiresAt > Date.now()) continue;
      geocodeCache.delete(query);
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 120) break;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.min(remainingMs, 750));
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&addressdetails=1&q=${encodeURIComponent(query)}`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'E-Shopy-Delivery-Service/1.0' },
        signal: controller.signal,
      });

      if (!resp.ok) {
        setGeocodeCache(query, { point: null, expiresAt: Date.now() + NEGATIVE_CACHE_TTL_MS });
        continue;
      }
      const results = (await resp.json()) as Array<{
        lat?: string;
        lon?: string;
        type?: string;
        addresstype?: string;
        display_name?: string;
      }>;
      const first = results?.[0];
      if (first?.lat && first?.lon) {
        const lat = Number(first.lat);
        const lng = Number(first.lon);
        const isCountryMatch =
          first.addresstype === 'country' ||
          first.type === 'country' ||
          first.display_name?.trim() === 'India' ||
          isBroadCountryCentroid(lat, lng);
        if (!Number.isNaN(lat) && !Number.isNaN(lng) && !isCountryMatch) {
          const point = { lat, lng };
          setGeocodeCache(query, { point });
          return point;
        }
      }

      // Secondary fallback: Photon (Komoot) when Nominatim returns empty or rate-limits
      const photonRem = deadline - Date.now();
      if (photonRem > 200) {
        const pCtrl = new AbortController();
        const pTimer = setTimeout(() => pCtrl.abort(), Math.min(photonRem, 700));
        try {
          const pResp = await fetch(
            `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=1`,
            { signal: pCtrl.signal },
          );
          if (pResp.ok) {
            const pJson = (await pResp.json()) as {
              features?: Array<{ geometry?: { coordinates?: [number, number] }; properties?: { countrycode?: string; type?: string } }>;
            };
            const feat = pJson?.features?.[0];
            const coords = feat?.geometry?.coordinates;
            if (Array.isArray(coords) && coords.length >= 2) {
              const lng = Number(coords[0]);
              const lat = Number(coords[1]);
              const inIndiaBox = lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98;
              if (inIndiaBox && !isBroadCountryCentroid(lat, lng) && feat?.properties?.type !== 'country') {
                const point = { lat, lng };
                setGeocodeCache(query, { point });
                return point;
              }
            }
          }
        } catch {
          // ignore photon fallback error
        } finally {
          clearTimeout(pTimer);
        }
      }

      setGeocodeCache(query, { point: null, expiresAt: Date.now() + NEGATIVE_CACHE_TTL_MS });
    } catch {
      // Negative-cache transient timeouts briefly to prevent repeated multi-second stalls
      setGeocodeCache(query, { point: null, expiresAt: Date.now() + 60 * 1000 });
    } finally {
      clearTimeout(timeout);
    }
  }

  return null;
}
