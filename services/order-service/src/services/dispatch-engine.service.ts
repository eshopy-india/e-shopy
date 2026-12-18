import type {
  DeliveryGeoPoint,
  DeliveryStopLocation,
  DeliveryVehicleType,
} from '@ornate/types';
import { calculateHaversineMeters } from '../domain/delivery-lifecycle.js';
import { isBroadCountryCentroid } from '../utils/geocode.js';

export const GPS_FRESH_MAX_AGE_MS = 20 * 60 * 1000; // 20 minutes
export const GPS_USABLE_MAX_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours
export const STALE_ONLINE_MAX_AGE_MS = Number(
  process.env.DELIVERY_STALE_ONLINE_MS ?? 15 * 60 * 1000,
);
export const OFFER_TIMEOUT_MS = Number(
  process.env.DELIVERY_OFFER_TIMEOUT_MS ?? 60 * 1000,
);
export const TIMED_OUT_PARTNER_COOLDOWN_MS = 120 * 1000;

export interface DispatchCandidatePartner {
  _id: unknown;
  partnerId: string;
  name: string;
  email?: string;
  mobileNumber: string;
  vehicleType?: DeliveryVehicleType | string;
  vehicleNumber?: string;
  city?: string;
  state?: string;
  pincode?: string;
  servicePincodes?: string[];
  status: string;
  isActive: boolean;
  kycStatus?: string;
  availabilityStatus?: string;
  rating?: number;
  totalDeliveries?: number;
  currentLocation?: DeliveryGeoPoint;
  lastActiveAt?: Date | string;
}

export interface ScoredCandidate<TPartner extends DispatchCandidatePartner> {
  partner: TPartner;
  distanceMeters: number | undefined;
  distanceKm: number | undefined;
  isFresh: boolean;
  isUsableGps: boolean;
  isOnline: boolean;
  isBusy: boolean;
  busyOrderNumber: string | null;
  isDeclined: boolean;
  isTimedOutCooldown: boolean;
  withinRadius: boolean;
  zoneTier: 0 | 1 | 2;
  gpsTier: 0 | 1 | 2;
  eligibleForAutoAssign: boolean;
}

export function normalizeVehicleType(raw?: string | null): DeliveryVehicleType {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'motorcycle' || v === 'two_wheeler' || v === '2w') return 'bike';
  if (v === 'moped') return 'scooter';
  if (v === 'auto' || v === '3w' || v === 'threewheeler') return 'three_wheeler';
  if (v === 'truck' || v === 'minitruck') return 'mini_truck';
  if (
    v === 'bike' ||
    v === 'scooter' ||
    v === 'bicycle' ||
    v === 'three_wheeler' ||
    v === 'car' ||
    v === 'van' ||
    v === 'mini_truck'
  ) {
    return v;
  }
  return 'bike';
}

export function parseTimestampMs(val?: Date | string | null): number {
  if (!val) return NaN;
  return val instanceof Date ? val.getTime() : Date.parse(String(val));
}

export function isOnlinePartnerStale(
  partner: Pick<DispatchCandidatePartner, 'availabilityStatus' | 'lastActiveAt' | 'currentLocation'>,
  nowMs = Date.now(),
): boolean {
  if (partner.availabilityStatus !== 'online') return false;
  const lastActiveMs = parseTimestampMs(partner.lastActiveAt);
  const lastGpsMs = parseTimestampMs(partner.currentLocation?.updatedAt);
  const latestMs = Math.max(
    Number.isFinite(lastActiveMs) ? lastActiveMs : -Infinity,
    Number.isFinite(lastGpsMs) ? lastGpsMs : -Infinity,
  );
  if (!Number.isFinite(latestMs)) return true;
  return nowMs - latestMs > STALE_ONLINE_MAX_AGE_MS;
}

function getPartnerGpsAgeMs(partner: Pick<DispatchCandidatePartner, 'currentLocation'>, nowMs: number): number {
  const lat = partner.currentLocation?.lat;
  const lng = partner.currentLocation?.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number' || isBroadCountryCentroid(lat, lng)) {
    return Infinity;
  }
  const ts = parseTimestampMs(partner.currentLocation?.updatedAt);
  if (!Number.isFinite(ts)) {
    // Legacy partner document without updatedAt — treat as usable (tier 1) if coordinates exist
    return GPS_FRESH_MAX_AGE_MS + 1;
  }
  return Math.max(0, nowMs - ts);
}

export function isPartnerGpsFresh(
  partner: Pick<DispatchCandidatePartner, 'currentLocation'>,
  nowMs = Date.now(),
): boolean {
  return getPartnerGpsAgeMs(partner, nowMs) <= GPS_FRESH_MAX_AGE_MS;
}

export function computePartnerZoneTier(
  partner: Pick<DispatchCandidatePartner, 'pincode' | 'servicePincodes' | 'city'>,
  pickupLocation: Partial<DeliveryStopLocation>,
): 0 | 1 | 2 {
  const pickupPin = String(pickupLocation.pincode || '').trim();
  if (pickupPin) {
    const partnerPin = String(partner.pincode || '').trim();
    const servicePins = Array.isArray(partner.servicePincodes)
      ? partner.servicePincodes.map((p) => String(p || '').trim())
      : [];
    if (partnerPin === pickupPin || servicePins.includes(pickupPin)) {
      return 0;
    }
  }
  const pickupCity = String(pickupLocation.city || '').trim().toLowerCase();
  const partnerCity = String(partner.city || '').trim().toLowerCase();
  if (pickupCity && partnerCity && pickupCity === partnerCity) {
    return 1;
  }
  return 2;
}

/**
 * Shared nearest-rider ranking algorithm used across both normal e-commerce orders
 * and E-Shopy Carrier bookings.
 *
 * Ranks strictly closest eligible riders first, while supporting zone fallback if
 * pickup geocoding or a partner's live GPS fix is temporarily absent.
 */
export function rankNearestEligiblePartners<TPartner extends DispatchCandidatePartner>(params: {
  partners: TPartner[];
  busyByPartnerId: Map<string, string>;
  declinedPartnerIds?: Set<string>;
  timedOutAtByPartnerId?: Map<string, number>;
  pickupLocation: Partial<DeliveryStopLocation>;
  maxRadiusKm?: number;
  allowedVehicles?: readonly DeliveryVehicleType[];
  requireMatchingVehicle?: boolean;
  nowMs?: number;
}): ScoredCandidate<TPartner>[] {
  const {
    partners,
    busyByPartnerId,
    declinedPartnerIds,
    timedOutAtByPartnerId,
    pickupLocation,
    maxRadiusKm = 25,
    allowedVehicles,
    requireMatchingVehicle = false,
    nowMs = Date.now(),
  } = params;

  const maxMeters = Math.max(1, maxRadiusKm) * 1000;
  const hasPickupCoords =
    typeof pickupLocation.lat === 'number' &&
    typeof pickupLocation.lng === 'number' &&
    !Number.isNaN(pickupLocation.lat) &&
    !Number.isNaN(pickupLocation.lng) &&
    !isBroadCountryCentroid(pickupLocation.lat, pickupLocation.lng);

  const allowedVehicleSet =
    allowedVehicles && allowedVehicles.length > 0
      ? new Set(allowedVehicles.map((v) => normalizeVehicleType(v)))
      : null;

  const scored: ScoredCandidate<TPartner>[] = [];

  for (const p of partners) {
    if (p.status !== 'active' || !p.isActive) continue;
    if (p.kycStatus !== 'verified') continue;

    if (allowedVehicleSet && requireMatchingVehicle) {
      const normalizedVehicle = normalizeVehicleType(p.vehicleType);
      if (!allowedVehicleSet.has(normalizedVehicle)) {
        continue;
      }
    }

    const gpsAgeMs = getPartnerGpsAgeMs(p, nowMs);
    const isFresh = gpsAgeMs <= GPS_FRESH_MAX_AGE_MS;
    const isUsableGps = gpsAgeMs <= GPS_USABLE_MAX_AGE_MS;

    const distMeters =
      hasPickupCoords && isUsableGps
        ? calculateHaversineMeters(
            p.currentLocation?.lat,
            p.currentLocation?.lng,
            pickupLocation.lat,
            pickupLocation.lng,
          )
        : undefined;

    const distanceKm =
      typeof distMeters === 'number' ? Number((distMeters / 1000).toFixed(2)) : undefined;

    const isOnline = p.availabilityStatus === 'online';
    const isBusy = busyByPartnerId.has(p.partnerId);
    const isDeclined = Boolean(declinedPartnerIds?.has(p.partnerId));
    const timedOutMs = timedOutAtByPartnerId?.get(p.partnerId);
    const isTimedOutCooldown =
      typeof timedOutMs === 'number' && nowMs - timedOutMs < TIMED_OUT_PARTNER_COOLDOWN_MS;

    const zoneTier = computePartnerZoneTier(p, pickupLocation);
    const withinRadius = hasPickupCoords
      ? typeof distMeters === 'number'
        ? distMeters <= maxMeters
        : zoneTier === 0 // Allow exact-pincode partner without live GPS only as last-resort fallback
      : zoneTier <= 1; // Without pickup coords, restrict to same pincode or same city

    const gpsTier: 0 | 1 | 2 =
      typeof distMeters === 'number' && isFresh
        ? 0
        : typeof distMeters === 'number' && isUsableGps
          ? 1
          : 2;

    const eligibleForAutoAssign =
      isOnline && !isBusy && !isDeclined && !isTimedOutCooldown && withinRadius;

    scored.push({
      partner: p,
      distanceMeters: distMeters,
      distanceKm,
      isFresh,
      isUsableGps,
      isOnline,
      isBusy,
      busyOrderNumber: busyByPartnerId.get(p.partnerId) || null,
      isDeclined,
      isTimedOutCooldown,
      withinRadius,
      zoneTier,
      gpsTier,
      eligibleForAutoAssign,
    });
  }

  scored.sort((a, b) => {
    if (a.eligibleForAutoAssign !== b.eligibleForAutoAssign) {
      return a.eligibleForAutoAssign ? -1 : 1;
    }
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    if (a.isBusy !== b.isBusy) return a.isBusy ? 1 : -1;
    if (a.gpsTier !== b.gpsTier) return a.gpsTier - b.gpsTier;

    const distA = a.distanceMeters ?? Number.MAX_SAFE_INTEGER;
    const distB = b.distanceMeters ?? Number.MAX_SAFE_INTEGER;
    if (distA !== distB) return distA - distB;

    if (a.zoneTier !== b.zoneTier) return a.zoneTier - b.zoneTier;
    const ratingDiff = Number(b.partner.rating ?? 5) - Number(a.partner.rating ?? 5);
    if (ratingDiff !== 0) return ratingDiff;
    return Number(b.partner.totalDeliveries ?? 0) - Number(a.partner.totalDeliveries ?? 0);
  });

  return scored;
}

/**
 * Throttled single-flight sweep coordinator so multiple simultaneous Rider polls or
 * order webhooks coalesce into a single DB sweep without stampeding MongoDB.
 */
export function createThrottledDispatchSweeper(
  sweepFn: () => Promise<void>,
  minIntervalMs = 15_000,
) {
  let lastSweepAt = 0;
  let inFlight: Promise<void> | null = null;

  return function triggerSweep(options: { force?: boolean } = {}): Promise<void> {
    const now = Date.now();
    if (inFlight) return inFlight;
    if (!options.force && now - lastSweepAt < minIntervalMs) {
      return Promise.resolve();
    }
    lastSweepAt = now;
    inFlight = sweepFn()
      .catch(() => undefined)
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
}
