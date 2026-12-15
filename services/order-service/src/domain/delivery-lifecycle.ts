import crypto from 'node:crypto';
import type {
  DeliveryAssignmentStatus,
  DeliveryDistanceBasis,
  DeliveryDistanceSlab,
  DeliveryPayoutBreakdown,
  DeliveryPayoutRulesConfig,
  DeliveryStopLocation,
  DeliverySurgeWindow,
  DeliveryVehicleRateCard,
  DeliveryVehicleType,
  OrderPricing,
} from '@ornate/types';

export const DELIVERY_ASSIGNMENT_STATUSES: readonly DeliveryAssignmentStatus[] = [
  'assigned',
  'accepted',
  'arrived_pickup',
  'picked_up',
  'in_transit',
  'arrived_customer',
  'delivered',
  'failed',
  'cancelled',
] as const;

export const PICKUP_CONFIRMED_STATUSES: readonly DeliveryAssignmentStatus[] = [
  'picked_up',
  'in_transit',
  'arrived_customer',
  'delivered',
] as const;

/**
 * Customer delivery address/phone stays hidden from the rider until pickup is confirmed.
 */
export function isDropLocationUnlocked(
  status: DeliveryAssignmentStatus,
  pickedUpAt?: Date | string | null,
): boolean {
  if ((PICKUP_CONFIRMED_STATUSES as readonly string[]).includes(status)) {
    return true;
  }
  return Boolean(pickedUpAt);
}

export function formatDropAreaLabel(drop?: Partial<DeliveryStopLocation> | null): string {
  if (!drop) return 'Delivery Area';
  return [drop.city, drop.pincode].filter(Boolean).join(' - ') || 'Delivery Area';
}

export function maskDropLocationUntilPickup(
  drop: DeliveryStopLocation,
): DeliveryStopLocation {
  return {
    name: 'Customer Drop (Unlocks after Pickup)',
    phone: '',
    line1: 'Exact delivery address unlocks after confirming pickup at store',
    line2: '',
    city: drop.city || '',
    state: drop.state || '',
    pincode: drop.pincode || '',
  };
}

export const ACTIVE_DELIVERY_STATUSES: readonly DeliveryAssignmentStatus[] = [
  'assigned',
  'accepted',
  'arrived_pickup',
  'picked_up',
  'in_transit',
  'arrived_customer',
] as const;

export const TERMINAL_DELIVERY_STATUSES: readonly DeliveryAssignmentStatus[] = [
  'delivered',
  'failed',
  'cancelled',
] as const;

const DELIVERY_TRANSITIONS: Record<DeliveryAssignmentStatus, readonly DeliveryAssignmentStatus[]> = {
  assigned: ['accepted', 'cancelled'],
  accepted: ['arrived_pickup', 'picked_up', 'failed', 'cancelled'],
  arrived_pickup: ['picked_up', 'failed', 'cancelled'],
  picked_up: ['in_transit', 'arrived_customer', 'failed', 'cancelled'],
  in_transit: ['arrived_customer', 'delivered', 'failed', 'cancelled'],
  arrived_customer: ['delivered', 'failed'],
  delivered: [],
  failed: [],
  cancelled: [],
};

export function isDeliveryAssignmentStatus(value: unknown): value is DeliveryAssignmentStatus {
  return (
    typeof value === 'string' &&
    (DELIVERY_ASSIGNMENT_STATUSES as readonly string[]).includes(value)
  );
}

export function canTransitionDelivery(
  from: DeliveryAssignmentStatus,
  to: DeliveryAssignmentStatus,
): boolean {
  if (from === to) return true;
  return DELIVERY_TRANSITIONS[from]?.includes(to) ?? false;
}

export function nextDeliveryStatuses(
  from: DeliveryAssignmentStatus,
): DeliveryAssignmentStatus[] {
  return [...(DELIVERY_TRANSITIONS[from] ?? [])];
}

export function calculateHaversineKm(
  lat1?: number | null,
  lng1?: number | null,
  lat2?: number | null,
  lng2?: number | null,
): number | undefined {
  if (
    typeof lat1 !== 'number' ||
    typeof lng1 !== 'number' ||
    typeof lat2 !== 'number' ||
    typeof lng2 !== 'number' ||
    Number.isNaN(lat1) ||
    Number.isNaN(lng1) ||
    Number.isNaN(lat2) ||
    Number.isNaN(lng2)
  ) {
    return undefined;
  }

  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(1));
}

export const DEFAULT_PICKUP_GEOFENCE_METERS = 300;

export function calculateHaversineMeters(
  lat1?: number | null,
  lng1?: number | null,
  lat2?: number | null,
  lng2?: number | null,
): number | undefined {
  if (
    typeof lat1 !== 'number' ||
    typeof lng1 !== 'number' ||
    typeof lat2 !== 'number' ||
    typeof lng2 !== 'number' ||
    Number.isNaN(lat1) ||
    Number.isNaN(lng1) ||
    Number.isNaN(lat2) ||
    Number.isNaN(lng2)
  ) {
    return undefined;
  }

  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function formatDistanceLabel(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function validateStopGeofence(params: {
  status: DeliveryAssignmentStatus;
  riderLat?: number | null;
  riderLng?: number | null;
  pickupLat?: number | null;
  pickupLng?: number | null;
  pickupName?: string;
  pickupLine1?: string;
  dropLat?: number | null;
  dropLng?: number | null;
  dropName?: string;
  dropLine1?: string;
  maxRadiusMeters?: number;
}):
  | { ok: true; distanceMeters?: number }
  | {
      ok: false;
      code: 'GPS_REQUIRED' | 'PICKUP_TOO_FAR' | 'CUSTOMER_TOO_FAR' | 'STILL_AT_PICKUP';
      message: string;
      distanceMeters?: number;
      maxRadiusMeters: number;
    } {
  const maxRadiusMeters = params.maxRadiusMeters ?? DEFAULT_PICKUP_GEOFENCE_METERS;
  const isPickupMilestone = params.status === 'arrived_pickup' || params.status === 'picked_up';
  const isCustomerMilestone = params.status === 'arrived_customer' || params.status === 'delivered';
  const requiresLiveGps = isPickupMilestone || isCustomerMilestone || params.status === 'in_transit';

  if (!requiresLiveGps) {
    return { ok: true };
  }

  const hasRiderCoords =
    typeof params.riderLat === 'number' &&
    typeof params.riderLng === 'number' &&
    !Number.isNaN(params.riderLat) &&
    !Number.isNaN(params.riderLng);

  if (!hasRiderCoords) {
    return {
      ok: false,
      code: 'GPS_REQUIRED',
      message: isPickupMilestone
        ? 'Live GPS location is required to verify you are at the pickup store.'
        : 'Live GPS location is required to update delivery transit or customer arrival.',
      maxRadiusMeters,
    };
  }

  if (isPickupMilestone) {
    const distanceMeters = calculateHaversineMeters(
      params.riderLat,
      params.riderLng,
      params.pickupLat,
      params.pickupLng,
    );
    if (distanceMeters !== undefined && distanceMeters > maxRadiusMeters) {
      const label = params.pickupName || 'the pickup store';
      return {
        ok: false,
        code: 'PICKUP_TOO_FAR',
        message: `Move within ${maxRadiusMeters} m of ${label} to update pickup status (currently ${formatDistanceLabel(distanceMeters)} away).`,
        distanceMeters,
        maxRadiusMeters,
      };
    }
    return { ok: true, distanceMeters };
  }

  if (isCustomerMilestone) {
    const dropDistanceMeters = calculateHaversineMeters(
      params.riderLat,
      params.riderLng,
      params.dropLat,
      params.dropLng,
    );
    if (dropDistanceMeters !== undefined && dropDistanceMeters > maxRadiusMeters) {
      const label = params.dropName || 'the customer address';
      return {
        ok: false,
        code: 'CUSTOMER_TOO_FAR',
        message: `Move within ${maxRadiusMeters} m of ${label} to mark arrived/delivered (currently ${formatDistanceLabel(dropDistanceMeters)} away).`,
        distanceMeters: dropDistanceMeters,
        maxRadiusMeters,
      };
    }

    // Fallback safety: if customer coordinates are unavailable, prevent marking arrived at customer while still inside pickup perimeter
    if (dropDistanceMeters === undefined) {
      const pickupDistanceMeters = calculateHaversineMeters(
        params.riderLat,
        params.riderLng,
        params.pickupLat,
        params.pickupLng,
      );
      const sameStreet =
        Boolean(params.pickupLine1 && params.dropLine1) &&
        params.pickupLine1!.trim().toLowerCase() === params.dropLine1!.trim().toLowerCase();
      if (!sameStreet && pickupDistanceMeters !== undefined && pickupDistanceMeters <= maxRadiusMeters) {
        return {
          ok: false,
          code: 'STILL_AT_PICKUP',
          message:
            'You are still at the pickup store location. Travel to the customer delivery address before marking arrived at customer.',
          distanceMeters: pickupDistanceMeters,
          maxRadiusMeters,
        };
      }
    }

    return { ok: true, distanceMeters: dropDistanceMeters };
  }

  return { ok: true };
}

export function validatePickupGeofence(params: {
  status: DeliveryAssignmentStatus;
  riderLat?: number | null;
  riderLng?: number | null;
  pickupLat?: number | null;
  pickupLng?: number | null;
  pickupName?: string;
  maxRadiusMeters?: number;
}) {
  return validateStopGeofence(params);
}

export const DELIVERY_VEHICLE_TYPES: readonly DeliveryVehicleType[] = [
  'bike',
  'scooter',
  'bicycle',
  'three_wheeler',
  'car',
  'van',
  'mini_truck',
] as const;

export const DEFAULT_DELIVERY_PAYOUT_RULES: DeliveryPayoutRulesConfig = {
  distanceBasis: 'drop_only',
  fallbackDistanceKm: 2,
  defaultBasePayPaise: 4000,
  defaultBaseDistanceKm: 2,
  defaultPerKmPaise: 800,
  highValueThresholdPaise: 200000,
  highValueBonusPaise: 1000,
  codHandlingBonusPaise: 0,
  minPayoutPaise: 2000,
  maxPayoutPaise: null,
  vehicleRates: {
    bicycle: {
      vehicleType: 'bicycle',
      label: 'Bicycle',
      enabled: true,
      basePayPaise: 3000,
      baseDistanceKm: 2,
      perKmPaise: 600,
    },
    scooter: {
      vehicleType: 'scooter',
      label: 'Scooter / EV Two-Wheeler',
      enabled: true,
      basePayPaise: 4000,
      baseDistanceKm: 2,
      perKmPaise: 800,
    },
    bike: {
      vehicleType: 'bike',
      label: 'Two-Wheeler (Motorbike)',
      enabled: true,
      basePayPaise: 4000,
      baseDistanceKm: 2,
      perKmPaise: 800,
    },
    three_wheeler: {
      vehicleType: 'three_wheeler',
      label: 'Three-Wheeler / Auto',
      enabled: true,
      basePayPaise: 6000,
      baseDistanceKm: 2,
      perKmPaise: 1200,
    },
    car: {
      vehicleType: 'car',
      label: 'Motor Vehicle (Car)',
      enabled: true,
      basePayPaise: 7500,
      baseDistanceKm: 2,
      perKmPaise: 1500,
    },
    van: {
      vehicleType: 'van',
      label: 'Delivery Van',
      enabled: true,
      basePayPaise: 10000,
      baseDistanceKm: 2,
      perKmPaise: 2000,
    },
    mini_truck: {
      vehicleType: 'mini_truck',
      label: 'Mini Truck / Tempo',
      enabled: true,
      basePayPaise: 14000,
      baseDistanceKm: 2,
      perKmPaise: 2500,
    },
  },
  surge: {
    manualActive: false,
    manualLabel: 'Peak / Rain Surge',
    manualBonusType: 'flat',
    manualFlatBonusPaise: 1500,
    manualMultiplier: 1.25,
    scheduledWindows: [],
  },
  festivalOffer: {
    enabled: false,
    title: 'Festival Special Bonus',
    bonusType: 'flat',
    flatBonusPaise: 2500,
    percentageBonus: 15,
    minOrderAmountPaise: 0,
  },
};

function nonNegInt(val: unknown, fallback: number, max = 10_000_000): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(max, Math.round(n));
}

function nonNegFloat(val: unknown, fallback: number, max = 500): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(max, Number(n.toFixed(2)));
}

function sanitizeSlabs(slabs?: DeliveryDistanceSlab[] | null): DeliveryDistanceSlab[] | undefined {
  if (!Array.isArray(slabs) || slabs.length === 0) return undefined;
  const cleaned = slabs
    .map((s) => ({
      upToKm:
        s?.upToKm === null || s?.upToKm === undefined || s?.upToKm === ('' as unknown)
          ? null
          : nonNegFloat(s.upToKm, 5, 1000),
      ratePerKmPaise: nonNegInt(s?.ratePerKmPaise, 800, 100_000),
    }))
    .sort((a, b) => {
      if (a.upToKm === null && b.upToKm === null) return 0;
      if (a.upToKm === null) return 1;
      if (b.upToKm === null) return -1;
      return a.upToKm - b.upToKm;
    });
  return cleaned.length > 0 ? cleaned : undefined;
}

export function mergeDeliveryPayoutRules(
  partial?: Partial<DeliveryPayoutRulesConfig> | null,
): DeliveryPayoutRulesConfig {
  const base = DEFAULT_DELIVERY_PAYOUT_RULES;
  if (!partial) {
    return {
      ...base,
      vehicleRates: { ...base.vehicleRates },
      surge: { ...base.surge, scheduledWindows: [...base.surge.scheduledWindows] },
      festivalOffer: { ...base.festivalOffer },
    };
  }

  const distanceBasis: DeliveryDistanceBasis =
    partial.distanceBasis === 'total_route' ||
    partial.distanceBasis === 'pickup_only' ||
    partial.distanceBasis === 'drop_only'
      ? partial.distanceBasis
      : base.distanceBasis;

  const vehicleRates: Partial<Record<DeliveryVehicleType, DeliveryVehicleRateCard>> = {};
  for (const vt of DELIVERY_VEHICLE_TYPES) {
    const defCard = base.vehicleRates[vt]!;
    const rawCard = partial.vehicleRates?.[vt];
    vehicleRates[vt] = {
      vehicleType: vt,
      label: typeof rawCard?.label === 'string' && rawCard.label.trim() ? rawCard.label.trim() : defCard.label,
      enabled: typeof rawCard?.enabled === 'boolean' ? rawCard.enabled : defCard.enabled,
      basePayPaise: nonNegInt(rawCard?.basePayPaise, defCard.basePayPaise),
      baseDistanceKm: nonNegFloat(rawCard?.baseDistanceKm, defCard.baseDistanceKm, 100),
      perKmPaise: nonNegInt(rawCard?.perKmPaise, defCard.perKmPaise, 100_000),
      slabs: sanitizeSlabs(rawCard?.slabs),
      minPayoutPaise:
        rawCard?.minPayoutPaise !== undefined ? nonNegInt(rawCard.minPayoutPaise, 0) : undefined,
      maxPayoutPaise:
        rawCard?.maxPayoutPaise !== undefined && rawCard.maxPayoutPaise !== null
          ? nonNegInt(rawCard.maxPayoutPaise, 0)
          : null,
    };
  }

  const rawWindows = Array.isArray(partial.surge?.scheduledWindows)
    ? partial.surge!.scheduledWindows
    : [];
  const scheduledWindows: DeliverySurgeWindow[] = rawWindows
    .filter((w) => w && typeof w.startTime === 'string' && typeof w.endTime === 'string')
    .slice(0, 12)
    .map((w, idx) => ({
      id: String(w.id || `surge-${idx + 1}`),
      label: String(w.label || 'Peak Hour Surge').trim() || 'Peak Hour Surge',
      startTime: /^\d{2}:\d{2}$/.test(w.startTime) ? w.startTime : '18:00',
      endTime: /^\d{2}:\d{2}$/.test(w.endTime) ? w.endTime : '22:00',
      daysOfWeek: Array.isArray(w.daysOfWeek)
        ? w.daysOfWeek.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        : [0, 1, 2, 3, 4, 5, 6],
      bonusType: w.bonusType === 'multiplier' ? 'multiplier' : 'flat',
      flatBonusPaise: nonNegInt(w.flatBonusPaise, 1500, 100_000),
      multiplier: Math.max(1, Math.min(5, Number(w.multiplier) || 1.25)),
      enabled: Boolean(w.enabled),
    }));

  const maxCapRaw = partial.maxPayoutPaise;
  const maxPayoutPaise =
    maxCapRaw !== undefined && maxCapRaw !== null && Number(maxCapRaw) > 0
      ? nonNegInt(maxCapRaw, 0)
      : null;

  return {
    distanceBasis,
    fallbackDistanceKm: nonNegFloat(partial.fallbackDistanceKm, base.fallbackDistanceKm, 100),
    defaultBasePayPaise: nonNegInt(partial.defaultBasePayPaise, base.defaultBasePayPaise),
    defaultBaseDistanceKm: nonNegFloat(partial.defaultBaseDistanceKm, base.defaultBaseDistanceKm, 100),
    defaultPerKmPaise: nonNegInt(partial.defaultPerKmPaise, base.defaultPerKmPaise, 100_000),
    highValueThresholdPaise: nonNegInt(partial.highValueThresholdPaise, base.highValueThresholdPaise),
    highValueBonusPaise: nonNegInt(partial.highValueBonusPaise, base.highValueBonusPaise),
    codHandlingBonusPaise: nonNegInt(partial.codHandlingBonusPaise, base.codHandlingBonusPaise),
    minPayoutPaise: nonNegInt(partial.minPayoutPaise, base.minPayoutPaise),
    maxPayoutPaise,
    vehicleRates,
    surge: {
      manualActive: Boolean(partial.surge?.manualActive),
      manualLabel:
        typeof partial.surge?.manualLabel === 'string' && partial.surge.manualLabel.trim()
          ? partial.surge.manualLabel.trim()
          : base.surge.manualLabel,
      manualBonusType: partial.surge?.manualBonusType === 'multiplier' ? 'multiplier' : 'flat',
      manualFlatBonusPaise: nonNegInt(partial.surge?.manualFlatBonusPaise, base.surge.manualFlatBonusPaise, 100_000),
      manualMultiplier: Math.max(
        1,
        Math.min(5, Number(partial.surge?.manualMultiplier) || base.surge.manualMultiplier),
      ),
      scheduledWindows,
    },
    festivalOffer: {
      enabled: Boolean(partial.festivalOffer?.enabled),
      title:
        typeof partial.festivalOffer?.title === 'string' && partial.festivalOffer.title.trim()
          ? partial.festivalOffer.title.trim()
          : base.festivalOffer.title,
      bonusType: partial.festivalOffer?.bonusType === 'percentage' ? 'percentage' : 'flat',
      flatBonusPaise: nonNegInt(partial.festivalOffer?.flatBonusPaise, base.festivalOffer.flatBonusPaise, 500_000),
      percentageBonus: nonNegFloat(partial.festivalOffer?.percentageBonus, base.festivalOffer.percentageBonus, 200),
      minOrderAmountPaise: nonNegInt(partial.festivalOffer?.minOrderAmountPaise, 0),
      startAt: partial.festivalOffer?.startAt || undefined,
      endAt: partial.festivalOffer?.endAt || undefined,
    },
  };
}

function parseMinutesOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => Number(n));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
  return h * 60 + m;
}

function isWindowActiveIst(window: DeliverySurgeWindow, now: Date): boolean {
  if (!window.enabled) return false;
  const istMs = now.getTime() + 330 * 60 * 1000;
  const ist = new Date(istMs);
  const day = ist.getUTCDay();
  if (window.daysOfWeek.length > 0 && !window.daysOfWeek.includes(day)) {
    return false;
  }
  const minutesNow = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const startMin = parseMinutesOfDay(window.startTime);
  const endMin = parseMinutesOfDay(window.endTime);
  if (startMin < 0 || endMin < 0) return false;
  if (startMin <= endMin) {
    return minutesNow >= startMin && minutesNow <= endMin;
  }
  // Overnight window e.g. 22:00 -> 02:00
  return minutesNow >= startMin || minutesNow <= endMin;
}

function computeDistancePayPaise(
  billableDistanceKm: number,
  baseDistanceKm: number,
  perKmPaise: number,
  slabs?: DeliveryDistanceSlab[],
): number {
  if (billableDistanceKm <= baseDistanceKm) return 0;

  if (!slabs || slabs.length === 0) {
    const extraKm = billableDistanceKm - baseDistanceKm;
    return Math.round(extraKm * perKmPaise);
  }

  let total = 0;
  let cursor = baseDistanceKm;
  for (const slab of slabs) {
    if (billableDistanceKm <= cursor) break;
    const upper = slab.upToKm === null ? Infinity : Math.max(cursor, slab.upToKm);
    if (upper <= cursor) continue;
    const kmInSlab = Math.min(billableDistanceKm, upper) - cursor;
    if (kmInSlab > 0) {
      total += kmInSlab * slab.ratePerKmPaise;
      cursor += kmInSlab;
    }
  }
  if (billableDistanceKm > cursor) {
    total += (billableDistanceKm - cursor) * perKmPaise;
  }
  return Math.round(total);
}

/**
 * Rule-driven delivery partner trip payout calculator (returns integer paise + itemized breakdown).
 */
export function calculatePartnerPayout(params: {
  pricing?: Partial<OrderPricing> | null;
  pickupDistanceKm?: number;
  dropDistanceKm?: number;
  distanceKm?: number;
  vehicleType?: DeliveryVehicleType;
  isCod?: boolean;
  rules?: Partial<DeliveryPayoutRulesConfig> | null;
  now?: Date;
}): { payoutPaise: number; breakdown: DeliveryPayoutBreakdown } {
  const rules = mergeDeliveryPayoutRules(params.rules);
  const vehicleType: DeliveryVehicleType = params.vehicleType || 'bike';
  const now = params.now ?? new Date();

  let billableDistanceKm = rules.fallbackDistanceKm;
  if (rules.distanceBasis === 'drop_only') {
    billableDistanceKm =
      typeof params.dropDistanceKm === 'number'
        ? params.dropDistanceKm
        : typeof params.distanceKm === 'number'
          ? params.distanceKm
          : rules.fallbackDistanceKm;
  } else if (rules.distanceBasis === 'pickup_only') {
    billableDistanceKm =
      typeof params.pickupDistanceKm === 'number'
        ? params.pickupDistanceKm
        : typeof params.distanceKm === 'number'
          ? params.distanceKm
          : rules.fallbackDistanceKm;
  } else {
    // total_route
    const hasPickup = typeof params.pickupDistanceKm === 'number';
    const hasDrop = typeof params.dropDistanceKm === 'number';
    if (hasPickup || hasDrop) {
      billableDistanceKm = Number(
        ((params.pickupDistanceKm ?? 0) + (params.dropDistanceKm ?? 0)).toFixed(1),
      );
    } else if (typeof params.distanceKm === 'number') {
      billableDistanceKm = params.distanceKm;
    }
  }
  billableDistanceKm = Math.max(0, Number(billableDistanceKm.toFixed(1)));

  const card = rules.vehicleRates[vehicleType];
  const useCard = card && card.enabled;
  const basePayPaise = useCard ? card.basePayPaise : rules.defaultBasePayPaise;
  const baseDistanceKm = useCard ? card.baseDistanceKm : rules.defaultBaseDistanceKm;
  const perKmPaise = useCard ? card.perKmPaise : rules.defaultPerKmPaise;

  const distancePayPaise = computeDistancePayPaise(
    billableDistanceKm,
    baseDistanceKm,
    perKmPaise,
    useCard ? card.slabs : undefined,
  );
  const coreTripPay = basePayPaise + distancePayPaise;

  // Surge (take highest applicable among manual surge & active IST windows)
  let surgeBonusPaise = 0;
  let surgeLabel: string | undefined;
  const evaluateSurge = (type: 'flat' | 'multiplier', flatPaise: number, multiplier: number) =>
    type === 'multiplier'
      ? Math.max(0, Math.round(coreTripPay * (Math.max(1, multiplier) - 1)))
      : Math.max(0, flatPaise);

  if (rules.surge.manualActive) {
    const amt = evaluateSurge(
      rules.surge.manualBonusType,
      rules.surge.manualFlatBonusPaise,
      rules.surge.manualMultiplier,
    );
    if (amt > surgeBonusPaise) {
      surgeBonusPaise = amt;
      surgeLabel = rules.surge.manualLabel || 'Surge Bonus';
    }
  }
  for (const w of rules.surge.scheduledWindows) {
    if (isWindowActiveIst(w, now)) {
      const amt = evaluateSurge(w.bonusType, w.flatBonusPaise, w.multiplier);
      if (amt > surgeBonusPaise) {
        surgeBonusPaise = amt;
        surgeLabel = w.label;
      }
    }
  }

  // Festival / Special Offer bonus
  let festivalBonusPaise = 0;
  let festivalLabel: string | undefined;
  const grandTotalPaise = Number(params.pricing?.grandTotal ?? 0);
  if (rules.festivalOffer.enabled) {
    const startMs = rules.festivalOffer.startAt ? Date.parse(rules.festivalOffer.startAt) : NaN;
    const endMs = rules.festivalOffer.endAt ? Date.parse(rules.festivalOffer.endAt) : NaN;
    const withinStart = Number.isNaN(startMs) || now.getTime() >= startMs;
    const withinEnd = Number.isNaN(endMs) || now.getTime() <= endMs;
    const meetsMinOrder = grandTotalPaise >= (rules.festivalOffer.minOrderAmountPaise || 0);
    if (withinStart && withinEnd && meetsMinOrder) {
      festivalBonusPaise =
        rules.festivalOffer.bonusType === 'percentage'
          ? Math.round((coreTripPay * rules.festivalOffer.percentageBonus) / 100)
          : rules.festivalOffer.flatBonusPaise;
      if (festivalBonusPaise > 0) {
        festivalLabel = rules.festivalOffer.title || 'Festival Offer';
      }
    }
  }

  const highValueBonusPaise =
    rules.highValueBonusPaise > 0 && grandTotalPaise >= rules.highValueThresholdPaise
      ? rules.highValueBonusPaise
      : 0;
  const codBonusPaise = params.isCod && rules.codHandlingBonusPaise > 0 ? rules.codHandlingBonusPaise : 0;

  let totalPayoutPaise =
    coreTripPay + surgeBonusPaise + festivalBonusPaise + highValueBonusPaise + codBonusPaise;

  const minFloor = Math.max(rules.minPayoutPaise || 0, useCard && card.minPayoutPaise ? card.minPayoutPaise : 0);
  if (minFloor > 0) {
    totalPayoutPaise = Math.max(minFloor, totalPayoutPaise);
  }
  const maxCap =
    useCard && card.maxPayoutPaise && card.maxPayoutPaise > 0
      ? card.maxPayoutPaise
      : rules.maxPayoutPaise && rules.maxPayoutPaise > 0
        ? rules.maxPayoutPaise
        : null;
  if (maxCap !== null) {
    totalPayoutPaise = Math.min(maxCap, totalPayoutPaise);
  }

  return {
    payoutPaise: Math.round(totalPayoutPaise),
    breakdown: {
      vehicleType,
      distanceBasis: rules.distanceBasis,
      pickupDistanceKm: params.pickupDistanceKm,
      dropDistanceKm: params.dropDistanceKm,
      billableDistanceKm,
      basePayPaise,
      distancePayPaise,
      surgeBonusPaise,
      surgeLabel,
      festivalBonusPaise,
      festivalLabel,
      highValueBonusPaise,
      codBonusPaise,
      totalPayoutPaise: Math.round(totalPayoutPaise),
    },
  };
}

/**
 * Legacy helper preserved for compatibility; delegates to `calculatePartnerPayout`.
 */
export function calculatePartnerPayoutPaise(
  pricing?: Partial<OrderPricing> | null,
  distanceKm?: number,
): number {
  return calculatePartnerPayout({ pricing, distanceKm }).payoutPaise;
}

export function generateDeliveryOtp(): string {
  return String(crypto.randomInt(1000, 10000));
}

export function resolveCodDetails(order: {
  paymentStatus?: string;
  paymentMethod?: string;
  pricing?: Partial<OrderPricing>;
}): { isCod: boolean; codAmountPaise: number } {
  const method = String(order.paymentMethod || '').trim().toLowerCase();
  const isCodMethod = method === 'cod' || method.includes('cash');
  if (!isCodMethod || order.paymentStatus === 'paid') {
    return { isCod: false, codAmountPaise: 0 };
  }

  const grandTotal = Number(order.pricing?.grandTotal || 0);
  const walletPaid = Number(order.pricing?.walletAmountPaid || 0);
  const codAmountPaise = Math.max(0, grandTotal - walletPaid);
  return { isCod: codAmountPaise > 0, codAmountPaise };
}
