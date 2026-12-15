import type {
  CarrierOrderStatus,
  CarrierPackageCategory,
  CarrierVehicleOptionKey,
  CarrierVehicleRateConfig,
  DeliveryAssignmentStatus,
  DeliveryVehicleType,
} from '@ornate/types';

export const CARRIER_VEHICLE_KEYS: readonly CarrierVehicleOptionKey[] = [
  'two_wheeler',
  'three_wheeler',
  'car',
  'van',
  'mini_truck',
] as const;

export const CARRIER_PACKAGE_CATEGORIES: readonly CarrierPackageCategory[] = [
  'gift',
  'documents',
  'electronics',
  'apparel',
  'groceries',
  'household',
  'other',
] as const;

export const CARRIER_ORDER_STATUSES: readonly CarrierOrderStatus[] = [
  'payment_pending',
  'searching_rider',
  'rider_assigned',
  'rider_accepted',
  'arrived_pickup',
  'picked_up',
  'in_transit',
  'arrived_drop',
  'delivered',
  'failed',
  'cancelled',
] as const;

export const ACTIVE_CARRIER_STATUSES: readonly CarrierOrderStatus[] = [
  'searching_rider',
  'rider_assigned',
  'rider_accepted',
  'arrived_pickup',
  'picked_up',
  'in_transit',
  'arrived_drop',
] as const;

export const TERMINAL_CARRIER_STATUSES: readonly CarrierOrderStatus[] = [
  'delivered',
  'failed',
  'cancelled',
] as const;

const CARRIER_TRANSITIONS: Record<CarrierOrderStatus, readonly CarrierOrderStatus[]> = {
  payment_pending: ['searching_rider', 'cancelled', 'failed'],
  searching_rider: ['rider_assigned', 'cancelled', 'failed'],
  rider_assigned: ['rider_accepted', 'searching_rider', 'cancelled', 'failed'],
  rider_accepted: ['arrived_pickup', 'picked_up', 'searching_rider', 'cancelled', 'failed'],
  arrived_pickup: ['picked_up', 'cancelled', 'failed'],
  picked_up: ['in_transit', 'arrived_drop', 'failed', 'cancelled'],
  in_transit: ['arrived_drop', 'delivered', 'failed', 'cancelled'],
  arrived_drop: ['delivered', 'failed'],
  delivered: [],
  failed: [],
  cancelled: [],
};

export function canTransitionCarrier(
  from: CarrierOrderStatus,
  to: CarrierOrderStatus,
): boolean {
  if (from === to) return true;
  return CARRIER_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isCarrierOrderStatus(value: unknown): value is CarrierOrderStatus {
  return (
    typeof value === 'string' &&
    (CARRIER_ORDER_STATUSES as readonly string[]).includes(value)
  );
}

export function isCarrierVehicleKey(value: unknown): value is CarrierVehicleOptionKey {
  return (
    typeof value === 'string' &&
    (CARRIER_VEHICLE_KEYS as readonly string[]).includes(value)
  );
}

export function mapAssignmentStatusToCarrierStatus(
  status: DeliveryAssignmentStatus,
): CarrierOrderStatus {
  switch (status) {
    case 'assigned':
      return 'rider_assigned';
    case 'accepted':
      return 'rider_accepted';
    case 'arrived_pickup':
      return 'arrived_pickup';
    case 'picked_up':
      return 'picked_up';
    case 'in_transit':
      return 'in_transit';
    case 'arrived_customer':
      return 'arrived_drop';
    case 'delivered':
      return 'delivered';
    case 'failed':
      return 'failed';
    case 'cancelled':
      return 'searching_rider';
    default:
      return 'rider_assigned';
  }
}

export const DEFAULT_CARRIER_VEHICLE_RATES: Record<
  CarrierVehicleOptionKey,
  CarrierVehicleRateConfig
> = {
  two_wheeler: {
    vehicleKey: 'two_wheeler',
    label: 'Two-Wheeler',
    subtitle: 'Bike / Scooter · Gifts, documents & compact parcels',
    capacityKg: 20,
    dimensionsLabel: '40 × 40 × 40 cm',
    matchedPartnerVehicles: ['bike', 'scooter'],
    enabled: true,
    baseFarePaise: 3900,
    baseDistanceKm: 2,
    perKmPaise: 1100,
    minFarePaise: 3900,
    gstPercent: 5,
    riderSharePercent: 80,
  },
  three_wheeler: {
    vehicleKey: 'three_wheeler',
    label: 'Auto (3-Wheeler)',
    subtitle: '3-Wheeler · Appliances, cartons & medium loads',
    capacityKg: 250,
    dimensionsLabel: '140 × 110 × 100 cm',
    matchedPartnerVehicles: ['three_wheeler'],
    enabled: true,
    baseFarePaise: 12900,
    baseDistanceKm: 2,
    perKmPaise: 2200,
    minFarePaise: 12900,
    gstPercent: 5,
    riderSharePercent: 80,
  },
  car: {
    vehicleKey: 'car',
    label: 'Car',
    subtitle: 'Hatchback / Sedan · Fragile goods & weatherproof drops',
    capacityKg: 150,
    dimensionsLabel: '90 × 70 × 60 cm',
    matchedPartnerVehicles: ['car'],
    enabled: true,
    baseFarePaise: 14900,
    baseDistanceKm: 2,
    perKmPaise: 2400,
    minFarePaise: 14900,
    gstPercent: 5,
    riderSharePercent: 80,
  },
  van: {
    vehicleKey: 'van',
    label: 'Van',
    subtitle: 'Delivery Van · Bulk boxes, catering & multi-carton shifts',
    capacityKg: 500,
    dimensionsLabel: '210 × 135 × 125 cm',
    matchedPartnerVehicles: ['van'],
    enabled: true,
    baseFarePaise: 29900,
    baseDistanceKm: 3,
    perKmPaise: 3200,
    minFarePaise: 29900,
    gstPercent: 5,
    riderSharePercent: 80,
  },
  mini_truck: {
    vehicleKey: 'mini_truck',
    label: 'Mini Truck',
    subtitle: 'Commercial Mini Truck · Furniture, pallets & heavy cargo',
    capacityKg: 1000,
    dimensionsLabel: '250 × 155 × 150 cm',
    matchedPartnerVehicles: ['mini_truck'],
    enabled: true,
    baseFarePaise: 44900,
    baseDistanceKm: 3,
    perKmPaise: 4200,
    minFarePaise: 44900,
    gstPercent: 5,
    riderSharePercent: 80,
  },
};

export function mergeCarrierRates(
  raw?: Partial<Record<CarrierVehicleOptionKey, Partial<CarrierVehicleRateConfig>>> | null,
): Record<CarrierVehicleOptionKey, CarrierVehicleRateConfig> {
  const result = {} as Record<CarrierVehicleOptionKey, CarrierVehicleRateConfig>;
  for (const key of CARRIER_VEHICLE_KEYS) {
    const base = DEFAULT_CARRIER_VEHICLE_RATES[key];
    const override = raw?.[key];
    result[key] = {
      ...base,
      ...(override || {}),
      vehicleKey: key,
      matchedPartnerVehicles:
        Array.isArray(override?.matchedPartnerVehicles) &&
        override.matchedPartnerVehicles.length > 0
          ? (override.matchedPartnerVehicles as DeliveryVehicleType[])
          : base.matchedPartnerVehicles,
      baseFarePaise:
        typeof override?.baseFarePaise === 'number' && override.baseFarePaise >= 0
          ? Math.round(override.baseFarePaise)
          : base.baseFarePaise,
      baseDistanceKm:
        typeof override?.baseDistanceKm === 'number' && override.baseDistanceKm >= 0
          ? Number(override.baseDistanceKm)
          : base.baseDistanceKm,
      perKmPaise:
        typeof override?.perKmPaise === 'number' && override.perKmPaise >= 0
          ? Math.round(override.perKmPaise)
          : base.perKmPaise,
      minFarePaise:
        typeof override?.minFarePaise === 'number' && override.minFarePaise >= 0
          ? Math.round(override.minFarePaise)
          : base.minFarePaise,
      gstPercent:
        typeof override?.gstPercent === 'number' && override.gstPercent >= 0
          ? Number(override.gstPercent)
          : base.gstPercent,
      riderSharePercent:
        typeof override?.riderSharePercent === 'number' &&
        override.riderSharePercent > 0 &&
        override.riderSharePercent <= 100
          ? Number(override.riderSharePercent)
          : base.riderSharePercent,
    };
  }
  return result;
}

export function calculateCarrierFare(params: {
  rate: CarrierVehicleRateConfig;
  distanceKm: number;
}): {
  baseFarePaise: number;
  distanceFarePaise: number;
  gstPaise: number;
  totalFarePaise: number;
  riderPayoutPaise: number;
} {
  const { rate } = params;
  const safeDistance = Math.max(0.5, Number(params.distanceKm || 1));
  const extraKm = Math.max(0, safeDistance - rate.baseDistanceKm);
  const rawDistanceFarePaise = Math.round(extraKm * rate.perKmPaise);
  const preTaxSubtotal = Math.max(rate.minFarePaise, rate.baseFarePaise + rawDistanceFarePaise);
  const baseFarePaise = Math.min(preTaxSubtotal, rate.baseFarePaise);
  const distanceFarePaise = Math.max(0, preTaxSubtotal - baseFarePaise);
  const gstPaise = Math.round((preTaxSubtotal * rate.gstPercent) / 100);
  const totalFarePaise = preTaxSubtotal + gstPaise;
  const riderPayoutPaise = Math.max(
    1500,
    Math.round((preTaxSubtotal * rate.riderSharePercent) / 100),
  );

  return {
    baseFarePaise,
    distanceFarePaise,
    gstPaise,
    totalFarePaise,
    riderPayoutPaise,
  };
}

export function normalizeIndianPhoneDigits(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export async function verifyFirebasePhoneIdToken(
  idToken: string,
  expectedPhone?: string | null,
): Promise<{
  ok: boolean;
  uid?: string;
  phoneNumber?: string;
  code?: string;
  message?: string;
}> {
  const cleanToken = String(idToken || '').trim();
  if (!cleanToken) {
    return {
      ok: false,
      code: 'FIREBASE_TOKEN_REQUIRED',
      message: 'Receiver Firebase OTP verification token is required.',
    };
  }

  const apiKey = (
    process.env.FIREBASE_WEB_API_KEY ||
    process.env.VITE_FIREBASE_API_KEY ||
    ''
  ).trim();
  if (!apiKey) {
    return {
      ok: false,
      code: 'FIREBASE_NOT_CONFIGURED',
      message: 'Firebase Web API key is not configured on order-service.',
    };
  }

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: cleanToken }),
      },
    );

    if (!resp.ok) {
      const errBody = await resp.json().catch(() => ({}));
      const msg =
        (errBody as { error?: { message?: string } })?.error?.message ||
        'Invalid or expired Firebase OTP verification token.';
      return { ok: false, code: 'INVALID_FIREBASE_OTP_TOKEN', message: msg };
    }

    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; phoneNumber?: string }>;
    };
    const user = data?.users?.[0];
    if (!user?.phoneNumber) {
      return {
        ok: false,
        code: 'FIREBASE_PHONE_MISSING',
        message: 'Verified Firebase session does not contain a phone number.',
      };
    }

    const verifiedDigits = normalizeIndianPhoneDigits(user.phoneNumber);
    const expectedDigits = normalizeIndianPhoneDigits(expectedPhone);
    if (expectedDigits && verifiedDigits !== expectedDigits) {
      return {
        ok: false,
        code: 'RECEIVER_PHONE_MISMATCH',
        message: 'OTP was verified for a different phone number than the receiver phone.',
      };
    }

    return {
      ok: true,
      uid: user.localId,
      phoneNumber: user.phoneNumber,
    };
  } catch (err) {
    return {
      ok: false,
      code: 'FIREBASE_VERIFY_ERROR',
      message: err instanceof Error ? err.message : 'Could not verify Firebase OTP token.',
    };
  }
}
