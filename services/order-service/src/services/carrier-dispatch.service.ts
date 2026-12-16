import mongoose from 'mongoose';
import type {
  CarrierAssignedRiderSnapshot,
  CarrierOrderStatus,
  DeliveryAssignmentStatus,
  DeliveryGeoPoint,
  DeliveryStopLocation,
  DeliveryVehicleType,
} from '@ornate/types';
import { CarrierOrder, ICarrierOrder } from '../models/carrier-order.model.js';
import { DeliveryAssignment, IDeliveryAssignment } from '../models/delivery-assignment.model.js';
import { getDeliverySettings } from '../models/delivery-settings.model.js';
import {
  ACTIVE_DELIVERY_STATUSES,
  calculateHaversineKm,
  calculateHaversineMeters,
  generateDeliveryOtp,
} from '../domain/delivery-lifecycle.js';
import {
  canTransitionCarrier,
  mapAssignmentStatusToCarrierStatus,
  mergeCarrierRates,
} from '../domain/carrier-lifecycle.js';
import { geocodeStopLocation, isBroadCountryCentroid } from '../utils/geocode.js';
import { createLogger } from '@ornate/logger';

const log = createLogger('carrier-dispatch');

export interface CarrierPartnerDoc {
  _id: mongoose.Types.ObjectId;
  partnerId: string;
  name: string;
  email?: string;
  mobileNumber: string;
  vehicleType?: DeliveryVehicleType;
  vehicleNumber?: string;
  city?: string;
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

const GPS_FRESH_MAX_AGE_MS = 60 * 60 * 1000;
const STALE_ONLINE_MAX_AGE_MS = Number(process.env.DELIVERY_STALE_ONLINE_MS ?? 15 * 60 * 1000);

export function getAuthDbForCarrier() {
  const conn = mongoose.connection as unknown as {
    getClient?: () => { db: (name: string) => mongoose.mongo.Db };
    client?: { db: (name: string) => mongoose.mongo.Db };
    useDb: (name: string) => { db?: mongoose.mongo.Db };
  };
  const dbName = process.env.AUTH_DB_NAME ?? 'ornate_auth';
  const client = typeof conn.getClient === 'function' ? conn.getClient() : conn.client;
  return client ? client.db(dbName) : conn.useDb(dbName).db!;
}

export function getCarrierOrderQuery(idOrCode: string | string[] | undefined) {
  const id = Array.isArray(idOrCode) ? idOrCode[0] : String(idOrCode || '');
  const isObjectId = mongoose.Types.ObjectId.isValid(id);
  return isObjectId
    ? { $or: [{ _id: new mongoose.Types.ObjectId(id) }, { bookingCode: id }] }
    : { bookingCode: id };
}

function parseIsoOrDateMs(val?: Date | string | null): number {
  if (!val) return NaN;
  return val instanceof Date ? val.getTime() : Date.parse(String(val));
}

function isOnlinePartnerStale(
  partner: Pick<CarrierPartnerDoc, 'availabilityStatus' | 'lastActiveAt' | 'currentLocation'>,
  nowMs = Date.now(),
): boolean {
  if (partner.availabilityStatus !== 'online') return false;
  const lastActiveMs = parseIsoOrDateMs(partner.lastActiveAt);
  const lastGpsMs = parseIsoOrDateMs(partner.currentLocation?.updatedAt);
  const latestMs = Math.max(
    Number.isFinite(lastActiveMs) ? lastActiveMs : -Infinity,
    Number.isFinite(lastGpsMs) ? lastGpsMs : -Infinity,
  );
  if (!Number.isFinite(latestMs)) return true;
  return nowMs - latestMs > STALE_ONLINE_MAX_AGE_MS;
}

function isPartnerGpsFresh(partner: CarrierPartnerDoc): boolean {
  if (
    typeof partner.currentLocation?.lat !== 'number' ||
    typeof partner.currentLocation?.lng !== 'number'
  ) {
    return false;
  }
  const ts = partner.currentLocation.updatedAt ? Date.parse(partner.currentLocation.updatedAt) : NaN;
  if (Number.isNaN(ts)) return true;
  return Date.now() - ts <= GPS_FRESH_MAX_AGE_MS;
}

export function buildCarrierDeliverySnapshot(
  assignment: IDeliveryAssignment,
): CarrierAssignedRiderSnapshot {
  return {
    assignmentId: String(assignment._id),
    assignmentCode: assignment.assignmentCode,
    partnerId: assignment.partnerId,
    partnerName: assignment.partnerName,
    partnerPhone: assignment.partnerPhone,
    vehicleType: assignment.vehicleType,
    vehicleNumber: assignment.vehicleNumber,
    assignmentStatus: assignment.status,
    lastKnownLocation: assignment.lastKnownLocation,
    assignedAt: assignment.assignedAt?.toISOString(),
    acceptedAt: assignment.acceptedAt?.toISOString(),
    arrivedPickupAt: assignment.arrivedPickupAt?.toISOString(),
    pickedUpAt: assignment.pickedUpAt?.toISOString(),
    arrivedCustomerAt: assignment.arrivedCustomerAt?.toISOString(),
    deliveredAt: assignment.deliveredAt?.toISOString(),
    podPhotoUrl: assignment.podPhotoUrl,
    podSignatureUrl: assignment.podSignatureUrl,
    podRecipientName: assignment.podRecipientName,
    podNotes: assignment.podNotes,
  };
}

export function syncCarrierOrderDeliveryDetails(
  carrierOrder: ICarrierOrder,
  assignment: IDeliveryAssignment,
): void {
  carrierOrder.deliveryDetails = buildCarrierDeliverySnapshot(assignment);
  carrierOrder.markModified('deliveryDetails');
}

export async function fetchEligibleCarrierPartners(options: {
  matchedPartnerVehicles: DeliveryVehicleType[];
  pickupLocation: DeliveryStopLocation;
  maxRadiusKm?: number;
  declinedPartnerIds?: Set<string>;
}) {
  const authDb = getAuthDbForCarrier();
  const [rawPartners, activeAssignments, settings] = await Promise.all([
    authDb
      .collection('delivery_partners')
      .find(
        { status: 'active', isActive: true },
        {
          projection: {
            _id: 1,
            partnerId: 1,
            name: 1,
            email: 1,
            mobileNumber: 1,
            vehicleType: 1,
            vehicleNumber: 1,
            city: 1,
            pincode: 1,
            servicePincodes: 1,
            status: 1,
            isActive: 1,
            kycStatus: 1,
            availabilityStatus: 1,
            rating: 1,
            totalDeliveries: 1,
            currentLocation: 1,
            lastActiveAt: 1,
          },
        },
      )
      .toArray() as Promise<CarrierPartnerDoc[]>,
    DeliveryAssignment.find({ status: { $in: [...ACTIVE_DELIVERY_STATUSES] } })
      .select('partnerId orderNumber orderId')
      .lean(),
    getDeliverySettings(),
  ]);

  const busyByPartnerId = new Map<string, string>();
  for (const a of activeAssignments) {
    if (a.partnerId) busyByPartnerId.set(a.partnerId, a.orderNumber);
  }

  const nowMs = Date.now();
  const stalePartnerIds: mongoose.Types.ObjectId[] = [];
  for (const p of rawPartners) {
    if (
      p.availabilityStatus === 'online' &&
      !busyByPartnerId.has(p.partnerId) &&
      isOnlinePartnerStale(p, nowMs)
    ) {
      p.availabilityStatus = 'offline';
      stalePartnerIds.push(p._id);
    }
  }
  if (stalePartnerIds.length > 0) {
    await authDb
      .collection('delivery_partners')
      .updateMany(
        { _id: { $in: stalePartnerIds }, availabilityStatus: 'online' },
        { $set: { availabilityStatus: 'offline' } },
      )
      .catch(() => undefined);
  }

  const maxMeters = (options.maxRadiusKm || settings.maxAutoAssignRadiusKm || 25) * 1000;
  const vehicleSet = new Set(options.matchedPartnerVehicles);

  const candidates = rawPartners
    .filter((p) => {
      if (p.kycStatus !== 'verified') return false;
      if (p.vehicleType && !vehicleSet.has(p.vehicleType)) return false;
      if (!p.vehicleType && !vehicleSet.has('bike')) return false;
      return true;
    })
    .map((p) => {
      const distMeters = calculateHaversineMeters(
        p.currentLocation?.lat,
        p.currentLocation?.lng,
        options.pickupLocation.lat,
        options.pickupLocation.lng,
      );
      const distanceKm =
        typeof distMeters === 'number' ? Number((distMeters / 1000).toFixed(2)) : undefined;
      const isOnline = p.availabilityStatus === 'online';
      const isBusy = busyByPartnerId.has(p.partnerId);
      const isDeclined = Boolean(options.declinedPartnerIds?.has(p.partnerId));
      const withinRadius =
        typeof options.pickupLocation.lat !== 'number' ||
        (typeof distMeters === 'number' && distMeters <= maxMeters);

      return {
        partner: p,
        distanceMeters: distMeters,
        distanceKm,
        isFresh: isPartnerGpsFresh(p),
        isOnline,
        isBusy,
        busyOrderNumber: busyByPartnerId.get(p.partnerId) || null,
        isDeclined,
        withinRadius,
      };
    });

  candidates.sort((a, b) => {
    const aReady = a.isOnline && !a.isBusy && !a.isDeclined && a.withinRadius;
    const bReady = b.isOnline && !b.isBusy && !b.isDeclined && b.withinRadius;
    if (aReady !== bReady) return aReady ? -1 : 1;
    if (a.isFresh !== b.isFresh) return a.isFresh ? -1 : 1;
    const distA = a.distanceMeters ?? Number.MAX_SAFE_INTEGER;
    const distB = b.distanceMeters ?? Number.MAX_SAFE_INTEGER;
    if (distA !== distB) return distA - distB;
    return Number(b.partner.rating ?? 5) - Number(a.partner.rating ?? 5);
  });

  return { candidates, busyByPartnerId, settings };
}

export async function createAssignmentForCarrierOrder(params: {
  carrierOrder: ICarrierOrder;
  partner: CarrierPartnerDoc;
  actorLabel: string;
  checkPartnerBusy?: boolean;
}): Promise<IDeliveryAssignment> {
  const { carrierOrder, partner, actorLabel, checkPartnerBusy } = params;
  const orderIdStr = String(carrierOrder._id);

  const [existingActive, existingPartnerActive] = await Promise.all([
    DeliveryAssignment.findOne({
      orderId: orderIdStr,
      status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
    })
      .select('assignmentCode')
      .lean(),
    checkPartnerBusy
      ? DeliveryAssignment.findOne({
          partnerId: partner.partnerId,
          status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
        })
          .select('assignmentCode orderNumber')
          .lean()
      : Promise.resolve(null),
  ]);

  if (existingPartnerActive) {
    const err = new Error(
      `Partner ${partner.partnerId} already has an active delivery (#${existingPartnerActive.orderNumber}).`,
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 409;
    err.code = 'ACTIVE_TRIP_IN_PROGRESS';
    throw err;
  }

  if (existingActive) {
    const err = new Error(
      `Carrier booking ${carrierOrder.bookingCode} already has an active rider assignment (${existingActive.assignmentCode}).`,
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 409;
    err.code = 'ALREADY_ASSIGNED';
    throw err;
  }

  const pickupLocation = { ...carrierOrder.pickupLocation };
  const dropLocation = { ...carrierOrder.dropLocation };

  if (
    typeof pickupLocation.lat !== 'number' ||
    typeof pickupLocation.lng !== 'number' ||
    isBroadCountryCentroid(pickupLocation.lat, pickupLocation.lng)
  ) {
    pickupLocation.lat = undefined;
    pickupLocation.lng = undefined;
    const geo = await geocodeStopLocation(pickupLocation, { timeoutMs: 1000, maxQueries: 3 });
    if (geo) {
      pickupLocation.lat = geo.lat;
      pickupLocation.lng = geo.lng;
    }
  }
  if (
    typeof dropLocation.lat !== 'number' ||
    typeof dropLocation.lng !== 'number' ||
    isBroadCountryCentroid(dropLocation.lat, dropLocation.lng)
  ) {
    dropLocation.lat = undefined;
    dropLocation.lng = undefined;
    const geo = await geocodeStopLocation(dropLocation, { timeoutMs: 1000, maxQueries: 3 });
    if (geo) {
      dropLocation.lat = geo.lat;
      dropLocation.lng = geo.lng;
    }
  }

  const pickupDistanceKm = calculateHaversineKm(
    partner.currentLocation?.lat,
    partner.currentLocation?.lng,
    pickupLocation.lat,
    pickupLocation.lng,
  );
  const dropDistanceKm =
    calculateHaversineKm(
      pickupLocation.lat,
      pickupLocation.lng,
      dropLocation.lat,
      dropLocation.lng,
    ) ?? carrierOrder.distanceKm;

  const settings = await getDeliverySettings();
  const carrierRates = mergeCarrierRates(settings.carrierRates);
  const vehicleRate = carrierRates[carrierOrder.vehicleKey];
  const payoutPaise =
    carrierOrder.pricing.riderPayoutPaise ||
    Math.max(
      1500,
      Math.round(
        ((carrierOrder.pricing.baseFarePaise + carrierOrder.pricing.distanceFarePaise) *
          (vehicleRate?.riderSharePercent ?? 80)) /
          100,
      ),
    );

  const now = new Date();
  const assignmentCode = `CRR-ASG-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
  const deliveryOtp = generateDeliveryOtp();
  const pickupOtp = carrierOrder.pickupOtp || generateDeliveryOtp();

  const trackingHistory = [
    {
      status: 'assigned',
      note: `Carrier trip assigned to ${partner.name} (${partner.partnerId}) by ${actorLabel}`,
      changedBy: actorLabel,
      timestamp: now.toISOString(),
      lat: partner.currentLocation?.lat,
      lng: partner.currentLocation?.lng,
    },
  ];

  const assignment = new DeliveryAssignment({
    assignmentCode,
    taskType: 'carrier',
    orderId: orderIdStr,
    orderNumber: carrierOrder.bookingCode,
    partnerId: partner.partnerId,
    partnerMongoId: String(partner._id),
    partnerName: partner.name,
    partnerPhone: partner.mobileNumber,
    vehicleType: partner.vehicleType || carrierOrder.matchedPartnerVehicles?.[0] || 'bike',
    vehicleNumber: partner.vehicleNumber,
    assignmentMode: 'admin_assigned',
    status: 'assigned',
    pickupLocation,
    dropLocation,
    itemsSummary: [
      {
        productId: carrierOrder.packageInfo.category,
        name: `${carrierOrder.vehicleLabel} Carrier · ${carrierOrder.packageInfo.description}`,
        sku: carrierOrder.packageInfo.weightLabel || carrierOrder.packageInfo.category.toUpperCase(),
        quantity: 1,
      },
    ],
    deliveryOtp,
    otpVerified: false,
    pickupOtp,
    pickupOtpVerified: Boolean(carrierOrder.pickupOtpVerified),
    isCod: false,
    codAmountPaise: 0,
    codCollectedPaise: 0,
    codSettled: true,
    carrierPackageInfo: carrierOrder.packageInfo,
    firebaseOtpRequired: true,
    payoutPaise,
    tipPaise: 0,
    distanceKm: carrierOrder.distanceKm,
    pickupDistanceKm,
    dropDistanceKm,
    lastKnownLocation: partner.currentLocation,
    trackingHistory,
    assignedAt: now,
  });

  await assignment.save();

  carrierOrder.status = 'rider_assigned';
  syncCarrierOrderDeliveryDetails(carrierOrder, assignment);
  carrierOrder.trackingHistory.push({
    status: 'rider_assigned',
    note: `Assigned to ${partner.name} (${partner.partnerId}) · ${partner.vehicleNumber || carrierOrder.vehicleLabel}`,
    changedBy: actorLabel,
    timestamp: now.toISOString(),
    lat: partner.currentLocation?.lat,
    lng: partner.currentLocation?.lng,
  });
  carrierOrder.statusHistory.push({
    status: 'rider_assigned',
    changedBy: actorLabel,
    changedAt: now.toISOString(),
    note: `Assigned closest ${carrierOrder.vehicleLabel} rider ${partner.name} (${partner.partnerId}).`,
  });

  await carrierOrder.save();
  return assignment;
}

export async function tryAutoAssignCarrierOrder(
  carrierOrder: ICarrierOrder,
  options: { actorLabel?: string; busyPartnerIds?: Set<string> } = {},
): Promise<{ assigned: boolean; reason?: string; assignment?: IDeliveryAssignment }> {
  if (carrierOrder.paymentStatus !== 'paid') {
    return { assigned: false, reason: 'PAYMENT_NOT_CONFIRMED' };
  }
  if (['cancelled', 'delivered', 'failed'].includes(carrierOrder.status)) {
    return { assigned: false, reason: 'TERMINAL_STATUS' };
  }

  const orderIdStr = String(carrierOrder._id);
  const [existingActive, pastDeclines] = await Promise.all([
    DeliveryAssignment.findOne({
      orderId: orderIdStr,
      status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
    })
      .select('assignmentCode')
      .lean(),
    DeliveryAssignment.find({
      orderId: orderIdStr,
      status: 'cancelled',
      failureReason: { $not: /admin|customer/i },
    })
      .select('partnerId')
      .lean(),
  ]);

  if (existingActive) {
    return { assigned: false, reason: 'ALREADY_ASSIGNED' };
  }

  const declinedSet = new Set(pastDeclines.map((d) => d.partnerId).filter(Boolean));
  const { candidates } = await fetchEligibleCarrierPartners({
    matchedPartnerVehicles: carrierOrder.matchedPartnerVehicles,
    pickupLocation: carrierOrder.pickupLocation,
    declinedPartnerIds: declinedSet,
  });

  const readyCandidates = candidates.filter(
    (c) =>
      c.isOnline &&
      !c.isBusy &&
      !options.busyPartnerIds?.has(c.partner.partnerId) &&
      !c.isDeclined &&
      c.withinRadius &&
      typeof c.distanceMeters === 'number',
  );

  if (readyCandidates.length === 0) {
    return { assigned: false, reason: 'NO_MATCHING_ONLINE_RIDERS' };
  }

  for (const candidate of readyCandidates) {
    try {
      const assignment = await createAssignmentForCarrierOrder({
        carrierOrder,
        partner: candidate.partner,
        actorLabel: options.actorLabel || 'Carrier Auto-Assign Engine',
        checkPartnerBusy: true,
      });
      options.busyPartnerIds?.add(candidate.partner.partnerId);
      return { assigned: true, assignment };
    } catch (err: unknown) {
      const e = err as { code?: string | number };
      if (e?.code === 'ALREADY_ASSIGNED' || e?.code === 11000) {
        return { assigned: false, reason: 'ALREADY_ASSIGNED' };
      }
      if (e?.code === 'ACTIVE_TRIP_IN_PROGRESS') {
        continue;
      }
      log.error({ err, bookingCode: carrierOrder.bookingCode }, 'Carrier auto-assign error');
      throw err;
    }
  }

  return { assigned: false, reason: 'NO_MATCHING_ONLINE_RIDERS' };
}

export async function syncCarrierOrderFromAssignment(params: {
  assignment: IDeliveryAssignment;
  nextAssignmentStatus: DeliveryAssignmentStatus;
  actor: string;
  note?: string;
  lat?: number;
  lng?: number;
  verifiedPhone?: string;
}): Promise<ICarrierOrder | null> {
  const { assignment, nextAssignmentStatus, actor, note, lat, lng, verifiedPhone } = params;
  const carrierOrder = await CarrierOrder.findOne(getCarrierOrderQuery(assignment.orderId));
  if (!carrierOrder) return null;

  const targetStatus: CarrierOrderStatus = mapAssignmentStatusToCarrierStatus(nextAssignmentStatus);
  const now = new Date();

  if (canTransitionCarrier(carrierOrder.status, targetStatus)) {
    carrierOrder.status = targetStatus;
  }

  if (assignment.pickupOtpVerified) {
    carrierOrder.pickupOtpVerified = true;
    carrierOrder.pickupOtpVerifiedAt =
      carrierOrder.pickupOtpVerifiedAt || assignment.pickupOtpVerifiedAt || now;
  }

  if (nextAssignmentStatus === 'delivered') {
    carrierOrder.deliveryOtpVerified = true;
    if (verifiedPhone) {
      carrierOrder.deliveryOtpVerifiedPhone = verifiedPhone;
    }
    carrierOrder.deliveredAt = now;
  }

  if (nextAssignmentStatus === 'cancelled') {
    carrierOrder.deliveryDetails = undefined;
  } else {
    syncCarrierOrderDeliveryDetails(carrierOrder, assignment);
  }

  carrierOrder.trackingHistory.push({
    status: targetStatus,
    note: note || `Carrier update: ${targetStatus.replace(/_/g, ' ')}`,
    lat,
    lng,
    changedBy: actor,
    timestamp: now.toISOString(),
  });
  carrierOrder.statusHistory.push({
    status: targetStatus,
    changedBy: actor,
    changedAt: now.toISOString(),
    note: note || `Carrier status updated to ${targetStatus.replace(/_/g, ' ')}`,
  });

  await carrierOrder.save();
  return carrierOrder;
}

export async function cancelActiveAssignmentForCarrierOrder(
  carrierOrder: ICarrierOrder,
  reason: string,
  changedBy: string,
): Promise<boolean> {
  const assignment = await DeliveryAssignment.findOne({
    orderId: String(carrierOrder._id),
    status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
  });

  if (!assignment) return false;

  const now = new Date();
  assignment.status = 'cancelled';
  assignment.cancelledAt = now;
  assignment.failureReason = reason;
  assignment.trackingHistory.push({
    status: 'cancelled',
    note: reason,
    changedBy,
    timestamp: now.toISOString(),
  });

  carrierOrder.deliveryDetails = undefined;
  await assignment.save();

  const authDb = getAuthDbForCarrier();
  const remainingActive = await DeliveryAssignment.exists({
    partnerId: assignment.partnerId,
    status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
  });
  await authDb
    .collection('delivery_partners')
    .updateOne(
      mongoose.Types.ObjectId.isValid(assignment.partnerMongoId)
        ? { _id: new mongoose.Types.ObjectId(assignment.partnerMongoId) }
        : { partnerId: assignment.partnerId },
      {
        $set: {
          availabilityStatus: remainingActive ? 'on_delivery' : 'online',
          lastActiveAt: now,
        },
      },
    )
    .catch(() => undefined);

  return true;
}
