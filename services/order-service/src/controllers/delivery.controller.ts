import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { Order, IOrder } from '../models/order.model.js';
import { CarrierOrder } from '../models/carrier-order.model.js';
import {
  getCarrierOrderQuery,
  syncCarrierOrderFromAssignment,
  tryAutoAssignCarrierOrder,
} from '../services/carrier-dispatch.service.js';
import { verifyFirebasePhoneIdToken } from '../domain/carrier-lifecycle.js';
import {
  DeliveryAssignment,
  IDeliveryAssignment,
  sanitizeAssignmentForPartner,
} from '../models/delivery-assignment.model.js';
import { DeliveryWithdrawal, IDeliveryWithdrawal } from '../models/delivery-withdrawal.model.js';
import { getDeliverySettings, updateDeliverySettings } from '../models/delivery-settings.model.js';
import {
  ACTIVE_DELIVERY_STATUSES,
  DEFAULT_PICKUP_GEOFENCE_METERS,
  calculateHaversineKm,
  calculateHaversineMeters,
  calculatePartnerPayout,
  canTransitionDelivery,
  formatDistanceLabel,
  formatDropAreaLabel,
  generateDeliveryOtp,
  isDeliveryAssignmentStatus,
  maskDropLocationUntilPickup,
  nextDeliveryStatuses,
  resolveCodDetails,
  validateStopGeofence,
} from '../domain/delivery-lifecycle.js';
import { geocodeStopLocation, isBroadCountryCentroid } from '../utils/geocode.js';
import {
  OFFER_TIMEOUT_MS,
  createThrottledDispatchSweeper,
  isOnlinePartnerStale,
  isPartnerGpsFresh,
  rankNearestEligiblePartners,
} from '../services/dispatch-engine.service.js';
import { buildDateRangeCondition } from '../utils/date-filter.js';
import { canTransitionOrder } from '../domain/order-lifecycle.js';
import { distributeOrderCommissions } from '../utils/commission.js';
import { triggerInvoiceGeneration } from './order.controller.js';
import {
  triggerDeliveryOtpNotification,
  triggerOrderDeliveredNotification,
  triggerOrderDispatchedNotification,
} from '../utils/notification.client.js';
import { createLogger } from '@ornate/logger';
import type {
  DeliveryAssignmentStatus,
  DeliveryBankDetails,
  DeliveryGeoPoint,
  DeliveryStopLocation,
  DeliveryVehicleType,
  DeliveryWithdrawalMethod,
  DeliveryWithdrawalRequest,
  OrderDeliveryDetails,
} from '@ornate/types';

const log = createLogger('delivery-controller');

interface PartnerDoc {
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
  totalEarningsPaise?: number;
  cashInHandPaise?: number;
  currentLocation?: DeliveryGeoPoint;
  lastActiveAt?: Date | string;
  activeSessionId?: string;
  bankDetails?: DeliveryBankDetails;
}

function getAuthDb() {
  const conn = mongoose.connection as unknown as {
    getClient?: () => { db: (name: string) => mongoose.mongo.Db };
    client?: { db: (name: string) => mongoose.mongo.Db };
    useDb: (name: string) => { db?: mongoose.mongo.Db };
  };
  const dbName = process.env.AUTH_DB_NAME ?? 'ornate_auth';
  const client = typeof conn.getClient === 'function' ? conn.getClient() : conn.client;
  return client ? client.db(dbName) : conn.useDb(dbName).db!;
}

function getOrderQuery(idOrNumber: string | string[] | undefined) {
  const id = Array.isArray(idOrNumber) ? idOrNumber[0] : String(idOrNumber || '');
  const isObjectId = mongoose.Types.ObjectId.isValid(id);
  return isObjectId ? { $or: [{ _id: new mongoose.Types.ObjectId(id) }, { orderNumber: id }] } : { orderNumber: id };
}

function getAssignmentQuery(idOrCode: string | string[] | undefined) {
  const id = Array.isArray(idOrCode) ? idOrCode[0] : String(idOrCode || '');
  const isObjectId = mongoose.Types.ObjectId.isValid(id);
  return isObjectId
    ? { $or: [{ _id: new mongoose.Types.ObjectId(id) }, { assignmentCode: id }, { orderNumber: id }] }
    : { $or: [{ assignmentCode: id }, { orderNumber: id }] };
}

async function requireActiveDeliveryPartner(
  req: Request,
  res: Response,
): Promise<PartnerDoc | null> {
  if (!req.user || req.user.role !== 'delivery_partner') {
    res.status(403).json({
      success: false,
      error: { code: 'FORBIDDEN', message: 'Delivery partner account required.' },
    });
    return null;
  }

  const authDb = getAuthDb();
  const queries: Record<string, unknown>[] = [];
  if (mongoose.Types.ObjectId.isValid(req.user.userId)) {
    queries.push({ _id: new mongoose.Types.ObjectId(req.user.userId) });
  }
  if (req.user.deliveryPartnerId) {
    queries.push({ partnerId: req.user.deliveryPartnerId });
  }

  const partner = (await authDb
    .collection('delivery_partners')
    .findOne(
      queries.length > 0 ? { $or: queries } : { partnerId: req.user.userId },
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
          totalEarningsPaise: 1,
          cashInHandPaise: 1,
          currentLocation: 1,
          activeSessionId: 1,
          bankDetails: 1,
        },
      },
    )) as PartnerDoc | null;

  if (!partner) {
    res.status(404).json({
      success: false,
      error: { code: 'PARTNER_NOT_FOUND', message: 'Delivery partner profile not found.' },
    });
    return null;
  }

  if (
    partner.activeSessionId &&
    (!req.user?.sessionId || partner.activeSessionId !== req.user.sessionId)
  ) {
    res.status(401).json({
      success: false,
      error: {
        code: 'SESSION_REVOKED',
        message: 'Your session is no longer active on this device. Please sign in again.',
      },
    });
    return null;
  }

  if (partner.status !== 'active' || !partner.isActive) {
    res.status(403).json({
      success: false,
      error: {
        code: 'ACCOUNT_NOT_ACTIVE',
        message: 'Your delivery partner account is pending approval or suspended.',
      },
    });
    return null;
  }

  return partner;
}

function ensurePartnerReadyForDispatch(partner: PartnerDoc, res: Response): boolean {
  if (partner.kycStatus !== 'verified') {
    res.status(403).json({
      success: false,
      error: {
        code: 'KYC_NOT_VERIFIED',
        message: 'Complete KYC verification before claiming or accepting delivery orders.',
      },
    });
    return false;
  }

  if (partner.availabilityStatus === 'offline') {
    res.status(403).json({
      success: false,
      error: {
        code: 'RIDER_OFFLINE',
        message: 'Switch your duty status to Online with live GPS before accepting or claiming orders.',
      },
    });
    return false;
  }

  if (
    typeof partner.currentLocation?.lat !== 'number' ||
    typeof partner.currentLocation?.lng !== 'number'
  ) {
    res.status(422).json({
      success: false,
      error: {
        code: 'GPS_REQUIRED',
        message: 'Live GPS location is required to claim or accept delivery orders.',
      },
    });
    return false;
  }

  return true;
}

type OrderStopSource = Pick<IOrder, 'items' | 'shippingAddress' | 'customerName'>;

function extractSellerIdFromOrder(order: OrderStopSource): string | undefined {
  return (
    order.items?.find((it) => it.sellerId || it.storeId)?.sellerId ||
    order.items?.[0]?.storeId
  );
}

const STORE_PICKUP_PROJECTION = {
  sellerId: 1,
  storeId: 1,
  name: 1,
  ownerName: 1,
  mobileNumber: 1,
  address: 1,
  location: 1,
};

async function fetchSellerDocsMap(sellerIds: string[]): Promise<Map<string, Record<string, any>>> {
  const map = new Map<string, Record<string, any>>();
  const uniqueIds = Array.from(new Set(sellerIds.filter(Boolean)));
  if (uniqueIds.length === 0) return map;

  try {
    const authDb = getAuthDb();
    const objectIds = uniqueIds
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    const docs = await authDb
      .collection('stores')
      .find(
        {
          $or: [
            { sellerId: { $in: uniqueIds } },
            { storeId: { $in: uniqueIds } },
            ...(objectIds.length > 0 ? [{ _id: { $in: objectIds } }] : []),
          ],
        },
        { projection: STORE_PICKUP_PROJECTION },
      )
      .toArray();

    for (const doc of docs) {
      if (doc.sellerId) map.set(String(doc.sellerId), doc);
      if (doc.storeId) map.set(String(doc.storeId), doc);
      if (doc._id) map.set(String(doc._id), doc);
    }
  } catch (err) {
    log.warn({ err, count: uniqueIds.length }, 'Could not batch-resolve seller pickup locations');
  }

  return map;
}

async function resolvePickupLocationForOrder(
  order: OrderStopSource,
  options: { geocode?: boolean; geocodeTimeoutMs?: number; prefetchedSeller?: Record<string, any> | null } = {},
): Promise<DeliveryStopLocation> {
  const firstSellerId = extractSellerIdFromOrder(order);

  let sellerDoc: Record<string, any> | null = options.prefetchedSeller ?? null;
  if (!sellerDoc && options.prefetchedSeller === undefined && firstSellerId) {
    try {
      const authDb = getAuthDb();
      sellerDoc = await authDb.collection('stores').findOne(
        {
          $or: [
            { sellerId: firstSellerId },
            { storeId: firstSellerId },
            ...(mongoose.Types.ObjectId.isValid(firstSellerId)
              ? [{ _id: new mongoose.Types.ObjectId(firstSellerId) }]
              : []),
          ],
        },
        { projection: STORE_PICKUP_PROJECTION },
      );
    } catch (err) {
      log.warn({ err, firstSellerId }, 'Could not resolve seller pickup location');
    }
  }

  const stop: DeliveryStopLocation = {
    name: sellerDoc?.name || sellerDoc?.ownerName || process.env.SELLER_NAME || 'E-Shopy Fulfillment Hub',
    phone: sellerDoc?.mobileNumber || process.env.SELLER_PHONE || '9876543210',
    line1: sellerDoc?.address?.line1 || process.env.SELLER_ADDRESS || '42 Industrial Area, Sector 5',
    line2: sellerDoc?.address?.line2 || '',
    city: sellerDoc?.address?.city || 'Bengaluru',
    state: sellerDoc?.address?.state || 'Karnataka',
    pincode: sellerDoc?.address?.pincode || '560001',
    lat: typeof sellerDoc?.location?.lat === 'number' ? sellerDoc.location.lat : undefined,
    lng: typeof sellerDoc?.location?.lng === 'number' ? sellerDoc.location.lng : undefined,
  };

  if (options.geocode && (typeof stop.lat !== 'number' || typeof stop.lng !== 'number')) {
    const resolved = await geocodeStopLocation(stop, { timeoutMs: options.geocodeTimeoutMs ?? 1200, maxQueries: 3 });
    if (resolved) {
      stop.lat = resolved.lat;
      stop.lng = resolved.lng;
      // Persist resolved coords back to stores collection so future dispatch is instant & reliable
      if (sellerDoc?._id) {
        const authDb = getAuthDb();
        authDb
          .collection('stores')
          .updateOne(
            { _id: sellerDoc._id },
            { $set: { 'location.lat': resolved.lat, 'location.lng': resolved.lng } },
          )
          .catch(() => undefined);
      }
    }
  }

  return stop;
}

async function buildDropLocationForOrder(
  order: OrderStopSource,
  options: { geocode?: boolean; geocodeTimeoutMs?: number } = {},
): Promise<DeliveryStopLocation> {
  const shipping = order.shippingAddress as unknown as Record<string, unknown> | undefined;
  const stop: DeliveryStopLocation = {
    name: order.shippingAddress?.name || order.customerName || 'Customer',
    phone: order.shippingAddress?.phone || '9999999999',
    line1: order.shippingAddress?.line1 || 'Customer Address',
    line2: order.shippingAddress?.line2 || '',
    city: order.shippingAddress?.city || '',
    state: order.shippingAddress?.state || '',
    pincode: order.shippingAddress?.pincode || '',
    lat: typeof shipping?.lat === 'number' ? shipping.lat : undefined,
    lng: typeof shipping?.lng === 'number' ? shipping.lng : undefined,
  };

  if (options.geocode && (typeof stop.lat !== 'number' || typeof stop.lng !== 'number')) {
    const resolved = await geocodeStopLocation(stop, { timeoutMs: options.geocodeTimeoutMs ?? 1200, maxQueries: 3 });
    if (resolved) {
      stop.lat = resolved.lat;
      stop.lng = resolved.lng;
    }
  }

  return stop;
}

async function ensureAssignmentStopCoords(
  assignment: IDeliveryAssignment,
  target: 'pickup' | 'drop' | 'both' = 'both',
  persist = true,
): Promise<void> {
  const pickupIsCentroid = isBroadCountryCentroid(
    assignment.pickupLocation?.lat,
    assignment.pickupLocation?.lng,
  );
  const dropIsCentroid = isBroadCountryCentroid(
    assignment.dropLocation?.lat,
    assignment.dropLocation?.lng,
  );
  const needPickup =
    (target === 'pickup' || target === 'both') &&
    (typeof assignment.pickupLocation?.lat !== 'number' ||
      typeof assignment.pickupLocation?.lng !== 'number' ||
      pickupIsCentroid);
  const needDrop =
    (target === 'drop' || target === 'both') &&
    (typeof assignment.dropLocation?.lat !== 'number' ||
      typeof assignment.dropLocation?.lng !== 'number' ||
      dropIsCentroid);

  if (!needPickup && !needDrop) return;

  if (pickupIsCentroid && assignment.pickupLocation) {
    assignment.pickupLocation.lat = undefined;
    assignment.pickupLocation.lng = undefined;
  }
  if (dropIsCentroid && assignment.dropLocation) {
    assignment.dropLocation.lat = undefined;
    assignment.dropLocation.lng = undefined;
  }

  const [pCoords, dCoords] = await Promise.all([
    needPickup ? geocodeStopLocation(assignment.pickupLocation || {}, { timeoutMs: 1100, maxQueries: 3 }) : Promise.resolve(null),
    needDrop ? geocodeStopLocation(assignment.dropLocation || {}, { timeoutMs: 1100, maxQueries: 3 }) : Promise.resolve(null),
  ]);

  let modified = pickupIsCentroid || dropIsCentroid;
  if (pCoords) {
    assignment.pickupLocation.lat = pCoords.lat;
    assignment.pickupLocation.lng = pCoords.lng;
    modified = true;
  }
  if (dCoords) {
    assignment.dropLocation.lat = dCoords.lat;
    assignment.dropLocation.lng = dCoords.lng;
    modified = true;
  }
  if (modified && persist) {
    await assignment.save();
  }
}

export function buildOrderDeliverySnapshot(assignment: IDeliveryAssignment): OrderDeliveryDetails {
  const pickupDistanceMeters = calculateHaversineMeters(
    assignment.lastKnownLocation?.lat,
    assignment.lastKnownLocation?.lng,
    assignment.pickupLocation?.lat,
    assignment.pickupLocation?.lng,
  );
  const pickupDistanceKm =
    typeof pickupDistanceMeters === 'number'
      ? Number((pickupDistanceMeters / 1000).toFixed(2))
      : undefined;

  return {
    assignmentId: String(assignment._id),
    assignmentCode: assignment.assignmentCode,
    partnerId: assignment.partnerId,
    partnerName: assignment.partnerName,
    partnerPhone: assignment.partnerPhone,
    vehicleType: assignment.vehicleType,
    vehicleNumber: assignment.vehicleNumber,
    status: assignment.status,
    deliveryOtp: assignment.deliveryOtp,
    otpVerified: assignment.otpVerified,
    pickupOtpVerified: Boolean(assignment.pickupOtpVerified),
    pickupOtpVerifiedAt: assignment.pickupOtpVerifiedAt?.toISOString(),
    pickupLocation: assignment.pickupLocation,
    pickupDistanceMeters,
    pickupDistanceKm,
    assignedAt: assignment.assignedAt?.toISOString(),
    acceptedAt: assignment.acceptedAt?.toISOString(),
    pickedUpAt: assignment.pickedUpAt?.toISOString(),
    deliveredAt: assignment.deliveredAt?.toISOString(),
    failedReason: assignment.failureReason,
    payoutPaise: assignment.payoutPaise,
    pod: assignment.otpVerified
      ? {
          otpVerified: assignment.otpVerified,
          photoUrl: assignment.podPhotoUrl,
          signatureDataUrl: assignment.podSignatureUrl,
          recipientName: assignment.podRecipientName,
          notes: assignment.podNotes,
          deliveredAt: assignment.deliveredAt?.toISOString(),
        }
      : undefined,
    cod: {
      isCod: assignment.isCod,
      expectedAmountPaise: assignment.codAmountPaise,
      collectedAmountPaise: assignment.codCollectedPaise,
      collectedAt: assignment.codCollectedPaise > 0 ? assignment.deliveredAt?.toISOString() : undefined,
      settled: assignment.codSettled,
    },
    lastKnownLocation: assignment.lastKnownLocation,
    trackingHistory: assignment.trackingHistory,
  };
}

export function syncOrderDeliveryDetails(order: IOrder, assignment: IDeliveryAssignment): void {
  order.deliveryDetails = buildOrderDeliverySnapshot(assignment);
  order.markModified('deliveryDetails');
}

async function updatePartnerStats(
  partnerMongoId: string,
  setFields: Record<string, unknown>,
  incFields?: Record<string, number>,
): Promise<void> {
  try {
    const authDb = getAuthDb();
    const filter = mongoose.Types.ObjectId.isValid(partnerMongoId)
      ? { _id: new mongoose.Types.ObjectId(partnerMongoId) }
      : { partnerId: partnerMongoId };

    const updateDoc: Record<string, unknown> = {
      $set: { ...setFields, lastActiveAt: new Date() },
    };
    if (incFields && Object.keys(incFields).length > 0) {
      updateDoc.$inc = incFields;
    }

    await authDb.collection('delivery_partners').updateOne(filter, updateDoc);
  } catch (err) {
    log.warn({ err, partnerMongoId }, 'Non-blocking partner stats update failed');
  }
}

async function syncPartnerAvailabilityAfterTaskEnd(
  partnerId: string,
  partnerMongoId: string,
  incFields?: Record<string, number>,
): Promise<void> {
  try {
    const remainingActive = await DeliveryAssignment.exists({
      partnerId,
      status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
    });
    await updatePartnerStats(
      partnerMongoId,
      { availabilityStatus: remainingActive ? 'on_delivery' : 'online' },
      incFields,
    );
  } catch (err) {
    log.warn({ err, partnerId }, 'Failed to sync partner availability after task completion');
  }
}

export async function createAssignmentForOrder(params: {
  order: IOrder;
  partner: PartnerDoc;
  mode: 'admin_assigned' | 'self_claimed';
  actorLabel: string;
  checkPartnerBusy?: boolean;
}): Promise<IDeliveryAssignment> {
  const { order, partner, mode, actorLabel, checkPartnerBusy } = params;
  const orderIdStr = String(order._id);

  const [existingActive, existingPartnerActive, pickupLocation, dropLocation, deliverySettings] = await Promise.all([
    DeliveryAssignment.findOne({
      orderId: orderIdStr,
      status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
    })
      .select('assignmentCode')
      .lean(),
    mode === 'self_claimed' || checkPartnerBusy
      ? DeliveryAssignment.findOne({
          partnerId: partner.partnerId,
          status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
        })
          .select('assignmentCode orderNumber')
          .lean()
      : Promise.resolve(null),
    resolvePickupLocationForOrder(order, { geocode: true, geocodeTimeoutMs: 700 }),
    buildDropLocationForOrder(order, { geocode: true, geocodeTimeoutMs: 700 }),
    getDeliverySettings(),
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
      `Order ${order.orderNumber} already has an active delivery assignment (${existingActive.assignmentCode}).`,
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 409;
    err.code = 'ALREADY_ASSIGNED';
    throw err;
  }
  const pickupDistanceKm = calculateHaversineKm(
    partner.currentLocation?.lat,
    partner.currentLocation?.lng,
    pickupLocation.lat,
    pickupLocation.lng,
  );
  const dropDistanceKm = calculateHaversineKm(
    pickupLocation.lat,
    pickupLocation.lng,
    dropLocation.lat,
    dropLocation.lng,
  );
  const { isCod, codAmountPaise } = resolveCodDetails(order);
  const { payoutPaise, breakdown: payoutBreakdown } = calculatePartnerPayout({
    pricing: order.pricing,
    pickupDistanceKm,
    dropDistanceKm,
    distanceKm: dropDistanceKm ?? pickupDistanceKm,
    vehicleType: partner.vehicleType || 'bike',
    isCod,
    rules: deliverySettings.payoutRules,
  });
  const distanceKm = payoutBreakdown.billableDistanceKm;

  const now = new Date();
  const initialStatus: DeliveryAssignmentStatus = mode === 'self_claimed' ? 'accepted' : 'assigned';
  const assignmentCode = `DLV-ASG-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
  const deliveryOtp = generateDeliveryOtp();
  let pickupOtp = generateDeliveryOtp();
  if (pickupOtp === deliveryOtp) {
    pickupOtp = String((Number(pickupOtp) + 1379) % 9000 + 1000);
  }

  const trackingHistory = [
    {
      status: initialStatus,
      note:
        mode === 'self_claimed'
          ? `Claimed by delivery partner ${partner.name} (${partner.partnerId})`
          : `Assigned to delivery partner ${partner.name} (${partner.partnerId}) by ${actorLabel}`,
      changedBy: actorLabel,
      timestamp: now.toISOString(),
      lat: partner.currentLocation?.lat,
      lng: partner.currentLocation?.lng,
    },
  ];

  const assignment = new DeliveryAssignment({
    assignmentCode,
    orderId: orderIdStr,
    orderNumber: order.orderNumber,
    partnerId: partner.partnerId,
    partnerMongoId: String(partner._id),
    partnerName: partner.name,
    partnerPhone: partner.mobileNumber,
    vehicleType: partner.vehicleType || 'bike',
    vehicleNumber: partner.vehicleNumber,
    assignmentMode: mode,
    status: initialStatus,
    pickupLocation,
    dropLocation,
    itemsSummary: (order.items || []).map((it) => ({
      productId: it.productId,
      name: it.name,
      sku: it.sku,
      quantity: it.quantity,
      image: it.image,
    })),
    deliveryOtp,
    otpVerified: false,
    pickupOtp,
    pickupOtpVerified: false,
    isCod,
    codAmountPaise,
    codCollectedPaise: 0,
    codSettled: false,
    payoutPaise,
    payoutBreakdown,
    tipPaise: 0,
    distanceKm,
    pickupDistanceKm,
    dropDistanceKm,
    lastKnownLocation: partner.currentLocation,
    trackingHistory,
    assignedAt: now,
    acceptedAt: mode === 'self_claimed' ? now : undefined,
  });

  await assignment.save();

  order.shippingProvider = 'E-Shopy Express';
  order.trackingNumber = assignmentCode;
  syncOrderDeliveryDetails(order, assignment);
  order.statusHistory.push({
    status: order.fulfilmentStatus,
    changedBy: actorLabel,
    changedAt: now.toISOString(),
    note:
      mode === 'self_claimed'
        ? `Delivery partner ${partner.name} (${partner.partnerId}) claimed order (${assignmentCode}).`
        : `Assigned to E-Shopy Delivery Partner ${partner.name} (${partner.partnerId}).`,
  });

  await Promise.all([
    order.save(),
    mode === 'self_claimed'
      ? updatePartnerStats(String(partner._id), { availabilityStatus: 'on_delivery' })
      : Promise.resolve(),
  ]);

  return assignment;
}

export { isOnlinePartnerStale };

export function isOrderEligibleForRiderDispatch(order: Pick<IOrder, 'fulfilmentStatus' | 'sellerAcceptanceStatus' | 'shadowfaxDetails' | 'paymentStatus' | 'paymentMethod' | 'pricing'>): boolean {
  if (['cancelled', 'delivered', 'returned'].includes(order.fulfilmentStatus)) return false;
  if (order.sellerAcceptanceStatus === 'rejected') return false;
  if (order.shadowfaxDetails?.awbNumber) return false;
  const { isCod } = resolveCodDetails(order);
  return order.paymentStatus === 'paid' || isCod;
}

async function fetchActivePartnersAndBusyMap() {
  const authDb = getAuthDb();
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
            state: 1,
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
      .toArray() as Promise<(PartnerDoc & { state?: string })[]>,
    DeliveryAssignment.find({ status: { $in: [...ACTIVE_DELIVERY_STATUSES] } })
      .select('partnerId orderNumber orderId')
      .lean(),
    getDeliverySettings(),
  ]);

  const busyByPartnerId = new Map<string, string>();
  const busyOrderIds = new Set<string>();
  for (const a of activeAssignments) {
    if (a.partnerId) busyByPartnerId.set(a.partnerId, a.orderNumber);
    if (a.orderId) busyOrderIds.add(String(a.orderId));
  }

  // Sweep stale 'online' riders whose app died / lost GPS > 15m without an active trip
  const nowMs = Date.now();
  const stalePartnerIds: mongoose.Types.ObjectId[] = [];
  for (const p of rawPartners) {
    if (p.availabilityStatus === 'online' && !busyByPartnerId.has(p.partnerId) && isOnlinePartnerStale(p, nowMs)) {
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

  return { rawPartners, busyByPartnerId, busyOrderIds, settings };
}

export async function tryAutoAssignOrder(
  order: IOrder,
  options: { actorLabel?: string; forceBypassSetting?: boolean; busyPartnerIds?: Set<string> } = {},
): Promise<{ assigned: boolean; reason?: string; assignment?: IDeliveryAssignment }> {
  const settings = await getDeliverySettings();
  if (!options.forceBypassSetting && !settings.autoAssignEnabled) {
    return { assigned: false, reason: 'AUTO_ASSIGN_DISABLED' };
  }

  if (!isOrderEligibleForRiderDispatch(order)) {
    return { assigned: false, reason: 'ORDER_NOT_ELIGIBLE' };
  }

  const orderIdStr = String(order._id);
  const [existingActive, pastCancels] = await Promise.all([
    DeliveryAssignment.findOne({
      orderId: orderIdStr,
      status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
    })
      .select('assignmentCode')
      .lean(),
    DeliveryAssignment.find({
      orderId: orderIdStr,
      status: 'cancelled',
      failureReason: { $not: /admin|seller|customer/i },
    })
      .select('partnerId failureReason cancelledAt updatedAt')
      .lean(),
  ]);

  if (existingActive) {
    return { assigned: false, reason: 'ALREADY_ASSIGNED' };
  }

  const declinedSet = new Set<string>();
  const timedOutAtByPartnerId = new Map<string, number>();
  for (const d of pastCancels) {
    if (!d.partnerId) continue;
    if (d.failureReason === 'OFFER_TIMED_OUT') {
      const ts = d.cancelledAt instanceof Date
        ? d.cancelledAt.getTime()
        : d.updatedAt instanceof Date
          ? d.updatedAt.getTime()
          : Date.now();
      const prev = timedOutAtByPartnerId.get(d.partnerId) ?? 0;
      if (ts > prev) timedOutAtByPartnerId.set(d.partnerId, ts);
    } else {
      declinedSet.add(d.partnerId);
    }
  }

  const pickupLocation = await resolvePickupLocationForOrder(order, { geocode: true, geocodeTimeoutMs: 1200 });
  const { rawPartners, busyByPartnerId } = await fetchActivePartnersAndBusyMap();

  const ranked = rankNearestEligiblePartners({
    partners: rawPartners,
    busyByPartnerId,
    declinedPartnerIds: declinedSet,
    timedOutAtByPartnerId,
    pickupLocation,
    maxRadiusKm: settings.maxAutoAssignRadiusKm || 25,
    requireMatchingVehicle: false,
  });

  const readyCandidates = ranked.filter(
    (c) => c.eligibleForAutoAssign && !options.busyPartnerIds?.has(c.partner.partnerId),
  );

  if (readyCandidates.length === 0) {
    return { assigned: false, reason: 'NO_ONLINE_RIDERS_AVAILABLE' };
  }

  for (const candidate of readyCandidates) {
    try {
      const assignment = await createAssignmentForOrder({
        order,
        partner: candidate.partner,
        mode: 'admin_assigned',
        actorLabel: options.actorLabel || 'Auto-Assign Engine',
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
      throw err;
    }
  }

  return { assigned: false, reason: 'NO_ONLINE_RIDERS_AVAILABLE' };
}

/**
 * Expires unaccepted ('assigned') offers after OFFER_TIMEOUT_MS, unlocks the order/carrier booking,
 * restores the rider's online state, and sweeps all waiting paid/COD orders & Carrier bookings to
 * the nearest eligible rider.
 */
async function expireTimedOutOffersAndCascade(): Promise<void> {
  const cutoff = new Date(Date.now() - OFFER_TIMEOUT_MS);
  const expiredCandidates = await DeliveryAssignment.find({
    status: 'assigned',
    assignedAt: { $lt: cutoff },
  })
    .limit(30)
    .lean();

  for (const item of expiredCandidates) {
    const now = new Date();
    const expired = await DeliveryAssignment.findOneAndUpdate(
      { _id: item._id, status: 'assigned' },
      {
        $set: {
          status: 'cancelled',
          cancelledAt: now,
          failureReason: 'OFFER_TIMED_OUT',
        },
        $push: {
          trackingHistory: {
            status: 'cancelled',
            note: `Offer timed out after ${Math.round(OFFER_TIMEOUT_MS / 1000)}s without acceptance — cascading to next nearest rider`,
            changedBy: 'Dispatch Engine',
            timestamp: now.toISOString(),
          },
        },
      },
      { new: true },
    );
    if (!expired) continue;

    await syncPartnerAvailabilityAfterTaskEnd(expired.partnerId, expired.partnerMongoId);

    if (expired.taskType === 'carrier') {
      const carrierOrder = await CarrierOrder.findOne(getCarrierOrderQuery(expired.orderId));
      if (carrierOrder && carrierOrder.status === 'rider_assigned') {
        carrierOrder.status = 'searching_rider';
        carrierOrder.deliveryDetails = undefined;
        carrierOrder.statusHistory.push({
          status: 'searching_rider',
          changedBy: 'Dispatch Engine',
          changedAt: now.toISOString(),
          note: `Previous rider (${expired.partnerId}) did not respond in time. Re-matching nearest rider.`,
        });
        await carrierOrder.save();
        await tryAutoAssignCarrierOrder(carrierOrder, {
          actorLabel: 'Carrier Auto-Assign (Offer Timeout Cascade)',
        }).catch(() => undefined);
      }
    } else {
      const order = await Order.findOne(getOrderQuery(expired.orderId));
      if (order) {
        order.deliveryDetails = undefined;
        order.trackingNumber = undefined;
        order.shippingProvider = undefined;
        order.statusHistory.push({
          status: order.fulfilmentStatus,
          changedBy: 'Dispatch Engine',
          changedAt: now.toISOString(),
          note: `Offer to ${expired.partnerId} timed out. Re-matching nearest rider.`,
        });
        await order.save();
        await tryAutoAssignOrder(order, {
          actorLabel: 'Auto-Assign (Offer Timeout Cascade)',
        }).catch(() => undefined);
      }
    }
  }
}

async function runDispatchSweepInternal(): Promise<void> {
  await expireTimedOutOffersAndCascade();

  const busyPartnerIds = new Set<string>();
  const activeAssignments = await DeliveryAssignment.find({
    status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
  })
    .select('orderId partnerId')
    .lean();

  const busyOrderIds = activeAssignments
    .map((a) => a.orderId)
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));
  for (const a of activeAssignments) {
    if (a.partnerId) busyPartnerIds.add(a.partnerId);
  }

  // 1. Auto-assign waiting paid Carrier orders
  const pendingCarrier = await CarrierOrder.find({
    paymentStatus: 'paid',
    status: 'searching_rider',
  })
    .sort({ createdAt: 1 })
    .limit(20);
  for (const cOrder of pendingCarrier) {
    await tryAutoAssignCarrierOrder(cOrder, {
      actorLabel: 'Carrier Dispatch Sweeper',
      busyPartnerIds,
    }).catch(() => undefined);
  }

  // 2. Auto-assign waiting E-commerce orders (respecting settings.autoAssignEnabled)
  const settings = await getDeliverySettings();
  if (settings.autoAssignEnabled) {
    const waitingOrders = await Order.find({
      _id: { $nin: busyOrderIds },
      fulfilmentStatus: { $nin: ['cancelled', 'delivered', 'returned'] },
      sellerAcceptanceStatus: { $ne: 'rejected' },
      'shadowfaxDetails.awbNumber': { $exists: false },
    })
      .sort({ createdAt: 1 })
      .limit(20);

    for (const order of waitingOrders) {
      await tryAutoAssignOrder(order, {
        actorLabel: 'Order Dispatch Sweeper',
        busyPartnerIds,
      }).catch(() => undefined);
    }
  }
}

export const triggerThrottledDispatchSweep = createThrottledDispatchSweeper(
  runDispatchSweepInternal,
  15_000,
);

export async function sweepDispatchQueue(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await triggerThrottledDispatchSweep({ force: true });
    res.json({ success: true, message: 'Dispatch sweep executed.' });
  } catch (err) {
    next(err);
  }
}

export async function cancelActiveAssignmentForOrder(
  order: IOrder,
  reason: string,
  changedBy: string,
): Promise<boolean> {
  const assignment = await DeliveryAssignment.findOne({
    orderId: String(order._id),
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

  order.deliveryDetails = undefined;
  order.trackingNumber = undefined;
  order.shippingProvider = undefined;

  await assignment.save();
  await syncPartnerAvailabilityAfterTaskEnd(assignment.partnerId, assignment.partnerMongoId);
  return true;
}

// ==========================================
// DELIVERY PARTNER ENDPOINTS
// ==========================================

/**
 * GET /api/v1/delivery/orders/available
 * Lists seller-accepted orders ready for pickup with no active courier/partner assignment.
 */
export async function getAvailableOrdersForDelivery(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    // Unassigned orders are hidden from riders until dispatched by Admin or Auto-Assign
    res.json({ success: true, data: { items: [] } });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/delivery/orders/:orderId/claim
 * Disabled: orders are dispatched exclusively by Admin or Auto-Assign.
 */
export async function claimAvailableOrder(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    res.status(403).json({
      success: false,
      error: {
        code: 'SELF_CLAIM_DISABLED',
        message: 'Self-claiming is disabled. Orders are dispatched by Admin or Auto-Assign.',
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/delivery/assignments?scope=active|history
 */
export async function listMyAssignments(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    const scope = String(req.query.scope || 'active');
    if (scope === 'active' && partner.availabilityStatus === 'online') {
      // Run throttled offer-timeout & waiting-order sweep seamlessly even in serverless runtimes
      await triggerThrottledDispatchSweep().catch(() => undefined);
    }

    const filter: Record<string, unknown> = {
      partnerId: partner.partnerId,
      status:
        scope === 'history'
          ? { $in: ['delivered', 'failed', 'cancelled'] }
          : { $in: [...ACTIVE_DELIVERY_STATUSES] },
    };

    const assignments = await DeliveryAssignment.find(filter).sort({ updatedAt: -1 }).limit(50).lean();
    res.json({
      success: true,
      data: {
        items: assignments.map((a) => sanitizeAssignmentForPartner(a)),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/delivery/assignments/:id
 */
export async function getMyAssignmentById(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    const assignment = await DeliveryAssignment.findOne({
      ...getAssignmentQuery(req.params.id),
      partnerId: partner.partnerId,
    });

    if (!assignment) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Assignment not found.' } });
      return;
    }

    if (
      typeof assignment.pickupLocation?.lat !== 'number' ||
      typeof assignment.pickupLocation?.lng !== 'number' ||
      isBroadCountryCentroid(assignment.pickupLocation?.lat, assignment.pickupLocation?.lng)
    ) {
      await ensureAssignmentStopCoords(assignment, 'pickup', true);
    }

    res.json({ success: true, data: sanitizeAssignmentForPartner(assignment) });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/delivery/assignments/:id/accept
 */
export async function acceptAssignedDelivery(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;
    if (!ensurePartnerReadyForDispatch(partner, res)) return;

    const assignment = await DeliveryAssignment.findOne({
      ...getAssignmentQuery(req.params.id),
      partnerId: partner.partnerId,
    });

    if (!assignment) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Assignment not found.' } });
      return;
    }

    const otherActiveTrip = await DeliveryAssignment.findOne({
      _id: { $ne: assignment._id },
      partnerId: partner.partnerId,
      status: { $in: ['accepted', 'arrived_pickup', 'picked_up', 'in_transit', 'arrived_customer'] },
    })
      .select('orderNumber')
      .lean();

    if (otherActiveTrip) {
      res.status(409).json({
        success: false,
        error: {
          code: 'ACTIVE_TRIP_IN_PROGRESS',
          message: `Complete your active delivery #${otherActiveTrip.orderNumber} before accepting another task.`,
        },
      });
      return;
    }

    if (!canTransitionDelivery(assignment.status, 'accepted')) {
      res.status(409).json({
        success: false,
        error: {
          code: 'INVALID_TRANSITION',
          message: `Cannot accept assignment in '${assignment.status}' status.`,
        },
      });
      return;
    }

    const now = new Date();
    assignment.status = 'accepted';
    assignment.acceptedAt = now;
    assignment.trackingHistory.push({
      status: 'accepted',
      note: `Accepted by ${partner.name} (${partner.partnerId})`,
      changedBy: partner.partnerId,
      timestamp: now.toISOString(),
    });

    const isCarrier = assignment.taskType === 'carrier';
    if (isCarrier) {
      await Promise.all([
        assignment.save(),
        syncCarrierOrderFromAssignment({
          assignment,
          nextAssignmentStatus: 'accepted',
          actor: partner.partnerId,
          note: `Accepted by ${partner.name} (${partner.partnerId})`,
        }),
        updatePartnerStats(String(partner._id), { availabilityStatus: 'on_delivery' }),
      ]);
    } else {
      const [, order] = await Promise.all([
        assignment.save(),
        Order.findOne(getOrderQuery(assignment.orderId)),
      ]);

      await Promise.all([
        order
          ? (() => {
              syncOrderDeliveryDetails(order, assignment);
              return order.save();
            })()
          : Promise.resolve(),
        updatePartnerStats(String(partner._id), { availabilityStatus: 'on_delivery' }),
      ]);
    }

    res.json({
      success: true,
      data: sanitizeAssignmentForPartner(assignment),
      message: 'Delivery task accepted.',
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/delivery/assignments/:id/reject
 */
export async function rejectAssignedDelivery(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    const assignment = await DeliveryAssignment.findOne({
      ...getAssignmentQuery(req.params.id),
      partnerId: partner.partnerId,
    });

    if (!assignment) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Assignment not found.' } });
      return;
    }

    if (assignment.status !== 'assigned') {
      res.status(409).json({
        success: false,
        error: {
          code: 'CANNOT_REJECT',
          message: 'Only newly assigned (unaccepted) tasks can be declined.',
        },
      });
      return;
    }

    const now = new Date();
    const reason = String(req.body?.reason || 'Partner unavailable').trim();
    assignment.status = 'cancelled';
    assignment.cancelledAt = now;
    assignment.failureReason = reason;
    assignment.trackingHistory.push({
      status: 'cancelled',
      note: `Declined by ${partner.name}: ${reason}`,
      changedBy: partner.partnerId,
      timestamp: now.toISOString(),
    });
    if (assignment.taskType === 'carrier') {
      await assignment.save();
      const carrierOrder = await syncCarrierOrderFromAssignment({
        assignment,
        nextAssignmentStatus: 'cancelled',
        actor: partner.partnerId,
        note: `Delivery partner ${partner.partnerId} declined assignment: ${reason}`,
      });
      if (carrierOrder) {
        tryAutoAssignCarrierOrder(carrierOrder, {
          actorLabel: 'Carrier Auto-Assign (Reassigned after Decline)',
        }).catch((err) => {
          log.warn({ err, bookingCode: carrierOrder.bookingCode }, 'Failed to cascade carrier auto-assign after rider decline');
        });
      }
    } else {
      const [, order] = await Promise.all([
        assignment.save(),
        Order.findOne(getOrderQuery(assignment.orderId)),
      ]);
      if (order) {
        order.deliveryDetails = undefined;
        order.trackingNumber = undefined;
        order.shippingProvider = undefined;
        order.statusHistory.push({
          status: order.fulfilmentStatus,
          changedBy: partner.partnerId,
          changedAt: now.toISOString(),
          note: `Delivery partner ${partner.partnerId} declined assignment: ${reason}`,
        });
        await order.save();

        // If Auto-Assign is enabled, immediately cascade to the next nearest online rider
        tryAutoAssignOrder(order, {
          actorLabel: 'Auto-Assign (Reassigned after Decline)',
        }).catch((err) => {
          log.warn({ err, orderNumber: order.orderNumber }, 'Failed to cascade auto-assign after rider decline');
        });
      }
    }

    res.json({ success: true, message: 'Assignment declined and returned to dispatch.' });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/v1/delivery/assignments/:id/status
 * Progresses delivery lifecycle: arrived_pickup -> picked_up -> in_transit -> arrived_customer | failed
 */
export async function updateDeliveryProgress(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    const { status, note, reason, lat, lng, pickupOtp } = req.body || {};
    if (!isDeliveryAssignmentStatus(status) || status === 'delivered') {
      res.status(422).json({
        success: false,
        error: {
          code: 'INVALID_STATUS',
          message:
            status === 'delivered'
              ? 'Use /complete endpoint with OTP & Proof of Delivery to mark delivered.'
              : `Invalid delivery status '${status}'.`,
        },
      });
      return;
    }

    const assignment = await DeliveryAssignment.findOne({
      ...getAssignmentQuery(req.params.id),
      partnerId: partner.partnerId,
    });

    if (!assignment) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Assignment not found.' } });
      return;
    }

    if (!canTransitionDelivery(assignment.status, status)) {
      res.status(409).json({
        success: false,
        error: {
          code: 'INVALID_TRANSITION',
          message: `Cannot move delivery from '${assignment.status}' to '${status}'.`,
          details: { allowed: nextDeliveryStatuses(assignment.status) },
        },
      });
      return;
    }

    if (status === 'picked_up' || status === 'in_transit') {
      if (assignment.taskType === 'carrier' && status === 'picked_up' && !assignment.pickupOtpVerified) {
        const submittedPickupOtp = String(pickupOtp ?? '').replace(/\D/g, '').trim();
        if (submittedPickupOtp.length !== 4) {
          res.status(422).json({
            success: false,
            error: {
              code: 'PICKUP_OTP_REQUIRED',
              message: 'Ask the sender for the 4-digit Pickup OTP and enter it below.',
            },
          });
          return;
        }
        const expectedOtp = String(assignment.pickupOtp || '').replace(/\D/g, '').trim();
        if (!expectedOtp || submittedPickupOtp !== expectedOtp) {
          res.status(400).json({
            success: false,
            error: {
              code: 'INVALID_PICKUP_OTP',
              message: 'Incorrect 4-digit Pickup OTP. Confirm the code with the sender.',
            },
          });
          return;
        }
        assignment.pickupOtpVerified = true;
        assignment.pickupOtpVerifiedAt = new Date();
        assignment.pickupOtpVerifiedBy = partner.name || partner.partnerId;
      } else if (!assignment.pickupOtpVerified) {
        res.status(403).json({
          success: false,
          error: {
            code: 'PICKUP_OTP_NOT_VERIFIED',
            message:
              assignment.taskType === 'carrier'
                ? 'Collect and verify the 4-digit Pickup OTP from the sender first.'
                : 'Share your 4-digit Pickup OTP with the seller and wait for handover confirmation first.',
          },
        });
        return;
      }
    }

    const isCarrier = assignment.taskType === 'carrier';
    const order = isCarrier ? null : await Order.findOne(getOrderQuery(assignment.orderId));
    if (order && (order.fulfilmentStatus === 'cancelled' || order.sellerAcceptanceStatus === 'rejected')) {
      res.status(409).json({
        success: false,
        error: {
          code: 'ORDER_CANCELLED',
          message: 'This order was cancelled or rejected by the seller.',
        },
      });
      return;
    }
    if (isCarrier) {
      const carrierCheck = await CarrierOrder.findOne(getCarrierOrderQuery(assignment.orderId))
        .select('status')
        .lean();
      if (carrierCheck?.status === 'cancelled') {
        res.status(409).json({
          success: false,
          error: {
            code: 'ORDER_CANCELLED',
            message: 'This carrier booking was cancelled.',
          },
        });
        return;
      }
    }

    if (status === 'failed' && !String(reason || note || '').trim()) {
      res.status(422).json({
        success: false,
        error: { code: 'REASON_REQUIRED', message: 'A reason is required when marking delivery failed.' },
      });
      return;
    }

    // Only geocode the single relevant stop when geofence validation requires coordinates.
    // Transitions like 'failed', 'cancelled', 'accepted', 'in_transit' must never stall on external geocoding.
    if (status === 'arrived_pickup' || status === 'picked_up') {
      await ensureAssignmentStopCoords(assignment, 'pickup', false);
    } else if (status === 'arrived_customer') {
      await ensureAssignmentStopCoords(assignment, 'drop', false);
    }

    const parsedLat = typeof lat === 'number' && !Number.isNaN(lat) ? lat : undefined;
    const parsedLng = typeof lng === 'number' && !Number.isNaN(lng) ? lng : undefined;
    const radiusEnv = Number(
      status === 'arrived_customer'
        ? process.env.DELIVERY_CUSTOMER_RADIUS_METERS ?? process.env.DELIVERY_PICKUP_RADIUS_METERS
        : process.env.DELIVERY_PICKUP_RADIUS_METERS,
    );
    const maxRadiusMeters =
      Number.isFinite(radiusEnv) && radiusEnv > 0
        ? radiusEnv
        : DEFAULT_PICKUP_GEOFENCE_METERS;

    const geofenceCheck = validateStopGeofence({
      status,
      riderLat: parsedLat,
      riderLng: parsedLng,
      pickupLat: assignment.pickupLocation?.lat,
      pickupLng: assignment.pickupLocation?.lng,
      pickupName: assignment.pickupLocation?.name,
      pickupLine1: assignment.pickupLocation?.line1,
      dropLat: assignment.dropLocation?.lat,
      dropLng: assignment.dropLocation?.lng,
      dropName: assignment.dropLocation?.name,
      dropLine1: assignment.dropLocation?.line1,
      maxRadiusMeters,
    });
    if (!geofenceCheck.ok) {
      res.status(422).json({
        success: false,
        error: {
          code: geofenceCheck.code,
          message: geofenceCheck.message,
          details: {
            distanceMeters: geofenceCheck.distanceMeters,
            maxRadiusMeters: geofenceCheck.maxRadiusMeters,
          },
        },
      });
      return;
    }

    const now = new Date();
    assignment.status = status;
    if (status === 'arrived_pickup') assignment.arrivedPickupAt = now;
    if (status === 'picked_up') assignment.pickedUpAt = now;
    if (status === 'arrived_customer') assignment.arrivedCustomerAt = now;
    if (status === 'failed') {
      assignment.failedAt = now;
      assignment.failureReason = String(reason || note).trim();
    }
    if (status === 'cancelled') assignment.cancelledAt = now;

    if (typeof lat === 'number' && typeof lng === 'number' && !Number.isNaN(lat) && !Number.isNaN(lng)) {
      assignment.lastKnownLocation = { lat, lng, updatedAt: now.toISOString() };
    }

    assignment.trackingHistory.push({
      status,
      note: String(note || reason || `Status updated to ${status.replace('_', ' ')}`),
      lat: typeof lat === 'number' ? lat : undefined,
      lng: typeof lng === 'number' ? lng : undefined,
      changedBy: partner.partnerId,
      timestamp: now.toISOString(),
    });

    await assignment.save();

    const followUpSaves: Promise<unknown>[] = [];
    if (isCarrier) {
      followUpSaves.push(
        syncCarrierOrderFromAssignment({
          assignment,
          nextAssignmentStatus: status,
          actor: `Delivery (${partner.partnerId})`,
          note: String(note || reason || `Carrier update: ${status.replace('_', ' ')}`),
          lat: typeof lat === 'number' ? lat : undefined,
          lng: typeof lng === 'number' ? lng : undefined,
        }),
      );
    } else if (order) {
      if ((status === 'picked_up' || status === 'in_transit') && canTransitionOrder(order.fulfilmentStatus, 'shipped')) {
        order.fulfilmentStatus = 'shipped';
        for (const it of order.items) {
          if (it.itemStatus !== 'cancelled' && it.itemStatus !== 'delivered') {
            it.itemStatus = 'dispatched';
            it.courierName = 'E-Shopy Express';
            it.trackingNumber = assignment.assignmentCode;
            it.dispatchedAt = it.dispatchedAt || now.toISOString();
          }
        }
        triggerOrderDispatchedNotification(order, {
          courierName: `E-Shopy Express (${partner.name})`,
          trackingNumber: assignment.assignmentCode,
          deliveryOtp: assignment.deliveryOtp,
        });
      }

      syncOrderDeliveryDetails(order, assignment);
      order.statusHistory.push({
        status: order.fulfilmentStatus,
        changedBy: `Delivery (${partner.partnerId})`,
        changedAt: now.toISOString(),
        note: `Delivery update: ${status.replace('_', ' ')}${assignment.failureReason ? ` (${assignment.failureReason})` : ''}`,
      });
      followUpSaves.push(order.save());
    }

    if (status === 'failed' || status === 'cancelled') {
      followUpSaves.push(syncPartnerAvailabilityAfterTaskEnd(partner.partnerId, String(partner._id)));
    }

    if (followUpSaves.length > 0) {
      await Promise.all(followUpSaves);
    }

    if (status === 'failed' || status === 'cancelled') {
      void triggerThrottledDispatchSweep({ force: true });
    }

    res.json({
      success: true,
      data: sanitizeAssignmentForPartner(assignment),
      message: `Delivery status updated to ${status.replace('_', ' ')}.`,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/delivery/assignments/:id/location
 * Streams live rider GPS coordinates for an active assignment.
 */
export async function updateAssignmentLocation(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_COORDINATES', message: 'Valid lat and lng are required.' },
      });
      return;
    }

    const point: DeliveryGeoPoint = {
      lat,
      lng,
      formattedAddress: req.body?.formattedAddress,
      updatedAt: new Date().toISOString(),
    };

    const assignment = await DeliveryAssignment.findOneAndUpdate(
      {
        ...getAssignmentQuery(req.params.id),
        partnerId: partner.partnerId,
      },
      { $set: { lastKnownLocation: point } },
      { new: true, projection: { orderId: 1, taskType: 1 } },
    ).lean();

    if (!assignment) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Assignment not found.' } });
      return;
    }

    await Promise.all([
      assignment.taskType === 'carrier'
        ? CarrierOrder.updateOne(getCarrierOrderQuery(assignment.orderId), {
            $set: { 'deliveryDetails.lastKnownLocation': point },
          })
        : Order.updateOne(getOrderQuery(assignment.orderId), {
            $set: { 'deliveryDetails.lastKnownLocation': point },
          }),
      updatePartnerStats(String(partner._id), { currentLocation: point }),
    ]);

    res.json({ success: true, data: { lastKnownLocation: point } });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/delivery/assignments/:id/complete
 * Verifies 4-digit customer OTP, saves POD (photo/signature/recipient), records COD collection, and completes order.
 */
export async function completeDeliveryWithPod(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    const { otp, firebaseIdToken, photoUrl, signatureDataUrl, recipientName, notes, codCollected, codCollectedPaise, lat, lng } =
      req.body || {};

    const assignment = await DeliveryAssignment.findOne({
      ...getAssignmentQuery(req.params.id),
      partnerId: partner.partnerId,
    });

    if (!assignment) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Assignment not found.' } });
      return;
    }

    if (!canTransitionDelivery(assignment.status, 'delivered')) {
      res.status(409).json({
        success: false,
        error: {
          code: 'INVALID_TRANSITION',
          message: `Cannot complete delivery from '${assignment.status}' status. Pick up the order first.`,
          details: { allowed: nextDeliveryStatuses(assignment.status) },
        },
      });
      return;
    }

    await ensureAssignmentStopCoords(assignment, 'drop', false);
    const parsedLat = typeof lat === 'number' && !Number.isNaN(lat) ? lat : undefined;
    const parsedLng = typeof lng === 'number' && !Number.isNaN(lng) ? lng : undefined;
    const customerRadiusEnv = Number(
      process.env.DELIVERY_CUSTOMER_RADIUS_METERS ?? process.env.DELIVERY_PICKUP_RADIUS_METERS,
    );
    const customerGeofence = validateStopGeofence({
      status: 'delivered',
      riderLat: parsedLat,
      riderLng: parsedLng,
      pickupLat: assignment.pickupLocation?.lat,
      pickupLng: assignment.pickupLocation?.lng,
      pickupName: assignment.pickupLocation?.name,
      pickupLine1: assignment.pickupLocation?.line1,
      dropLat: assignment.dropLocation?.lat,
      dropLng: assignment.dropLocation?.lng,
      dropName: assignment.dropLocation?.name,
      dropLine1: assignment.dropLocation?.line1,
      maxRadiusMeters:
        Number.isFinite(customerRadiusEnv) && customerRadiusEnv > 0
          ? customerRadiusEnv
          : DEFAULT_PICKUP_GEOFENCE_METERS,
    });
    if (!customerGeofence.ok) {
      res.status(422).json({
        success: false,
        error: {
          code: customerGeofence.code,
          message: customerGeofence.message,
          details: {
            distanceMeters: customerGeofence.distanceMeters,
            maxRadiusMeters: customerGeofence.maxRadiusMeters,
          },
        },
      });
      return;
    }

    let verifiedFirebasePhone: string | undefined;
    if (assignment.taskType === 'carrier' || assignment.firebaseOtpRequired) {
      const fbVerify = await verifyFirebasePhoneIdToken(
        String(firebaseIdToken || ''),
        assignment.dropLocation?.phone,
      );
      if (!fbVerify.ok) {
        res.status(400).json({
          success: false,
          error: {
            code: fbVerify.code || 'INVALID_FIREBASE_OTP',
            message: fbVerify.message || 'Receiver Firebase OTP verification failed.',
          },
        });
        return;
      }
      assignment.firebaseVerifiedUid = fbVerify.uid;
      assignment.firebaseVerifiedPhone = fbVerify.phoneNumber;
      verifiedFirebasePhone = fbVerify.phoneNumber;
    } else {
      const submittedOtp = String(otp ?? '').replace(/\D/g, '').trim();
      const expectedOtp = String(assignment.deliveryOtp ?? '').replace(/\D/g, '').trim();
      if (!submittedOtp || submittedOtp !== expectedOtp) {
        res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_OTP',
            message: 'Incorrect 4-digit delivery verification OTP from customer.',
          },
        });
        return;
      }
    }

    let finalCodCollected = 0;
    if (assignment.isCod) {
      if (!codCollected) {
        res.status(422).json({
          success: false,
          error: {
            code: 'COD_CONFIRMATION_REQUIRED',
            message: `Please confirm collection of ₹${(assignment.codAmountPaise / 100).toFixed(2)} Cash on Delivery.`,
          },
        });
        return;
      }
      finalCodCollected =
        codCollectedPaise !== undefined ? Number(codCollectedPaise) : assignment.codAmountPaise;
      if (finalCodCollected < assignment.codAmountPaise) {
        res.status(422).json({
          success: false,
          error: {
            code: 'COD_AMOUNT_MISMATCH',
            message: `Collected cash must match ₹${(assignment.codAmountPaise / 100).toFixed(2)}.`,
          },
        });
        return;
      }
    }

    const now = new Date();
    assignment.status = 'delivered';
    assignment.otpVerified = true;
    assignment.podPhotoUrl = photoUrl || assignment.podPhotoUrl;
    assignment.podSignatureUrl = signatureDataUrl || assignment.podSignatureUrl;
    assignment.podRecipientName = String(recipientName || assignment.dropLocation.name || '').trim();
    assignment.podNotes = notes ? String(notes).trim() : undefined;
    assignment.codCollectedPaise = finalCodCollected;
    assignment.deliveredAt = now;

    if (typeof lat === 'number' && typeof lng === 'number' && !Number.isNaN(lat) && !Number.isNaN(lng)) {
      assignment.lastKnownLocation = { lat, lng, updatedAt: now.toISOString() };
    }

    assignment.trackingHistory.push({
      status: 'delivered',
      note: `Delivered to ${assignment.podRecipientName || 'Customer'} (OTP Verified${
        assignment.isCod ? `, COD ₹${(finalCodCollected / 100).toFixed(2)} collected` : ''
      })`,
      lat: typeof lat === 'number' ? lat : undefined,
      lng: typeof lng === 'number' ? lng : undefined,
      changedBy: partner.partnerId,
      timestamp: now.toISOString(),
    });

    if (assignment.taskType === 'carrier') {
      await Promise.all([
        assignment.save(),
        syncCarrierOrderFromAssignment({
          assignment,
          nextAssignmentStatus: 'delivered',
          actor: `Delivery (${partner.partnerId})`,
          note: `Carrier parcel delivered to ${assignment.podRecipientName || 'Receiver'} (Firebase Phone OTP Verified${verifiedFirebasePhone ? ` · ${verifiedFirebasePhone}` : ''})`,
          lat: typeof lat === 'number' ? lat : undefined,
          lng: typeof lng === 'number' ? lng : undefined,
          verifiedPhone: verifiedFirebasePhone,
        }),
        syncPartnerAvailabilityAfterTaskEnd(partner.partnerId, String(partner._id), {
          totalDeliveries: 1,
          totalEarningsPaise: assignment.payoutPaise + assignment.tipPaise,
          cashInHandPaise: 0,
        }),
      ]);
    } else {
      const [, order] = await Promise.all([
        assignment.save(),
        Order.findOne(getOrderQuery(assignment.orderId)),
      ]);
      if (order) {
        const wasPaid = order.paymentStatus === 'paid';
        if (canTransitionOrder(order.fulfilmentStatus, 'delivered')) {
          order.fulfilmentStatus = 'delivered';
        }
        for (const it of order.items) {
          if (it.itemStatus !== 'cancelled') {
            it.itemStatus = 'delivered';
            it.deliveredAt = now.toISOString();
          }
        }
        if (assignment.isCod && finalCodCollected > 0 && order.paymentStatus !== 'paid') {
          order.paymentStatus = 'paid';
          order.paymentMethod = order.pricing?.walletAmountPaid
            ? 'COD + Wallet (Collected by Partner)'
            : 'COD (Collected by Partner)';
          order.paymentReference = assignment.assignmentCode;
        }

        syncOrderDeliveryDetails(order, assignment);
        order.statusHistory.push({
          status: 'delivered',
          changedBy: `Delivery (${partner.partnerId})`,
          changedAt: now.toISOString(),
          note: `Order delivered with OTP verification by ${partner.name} (${partner.partnerId}).`,
        });
        await Promise.all([
          order.save(),
          syncPartnerAvailabilityAfterTaskEnd(partner.partnerId, String(partner._id), {
            totalDeliveries: 1,
            totalEarningsPaise: assignment.payoutPaise + assignment.tipPaise,
            cashInHandPaise: finalCodCollected,
          }),
        ]);

        if (!wasPaid && order.paymentStatus === 'paid') {
          await distributeOrderCommissions(order).catch((err) => {
            log.error({ err, orderId: order._id, orderNumber: order.orderNumber }, 'Failed to distribute commission on COD delivery payment');
          });
        }
      } else {
        await syncPartnerAvailabilityAfterTaskEnd(partner.partnerId, String(partner._id), {
          totalDeliveries: 1,
          totalEarningsPaise: assignment.payoutPaise + assignment.tipPaise,
          cashInHandPaise: finalCodCollected,
        });
      }
    }

    // Rider is now free — immediately sweep waiting orders / Carrier bookings
    void triggerThrottledDispatchSweep({ force: true });

    res.json({
      success: true,
      data: sanitizeAssignmentForPartner(assignment),
      message: 'Delivery completed and Proof of Delivery recorded!',
    });
  } catch (err) {
    next(err);
  }
}

function maskEmailAddress(email?: string | null): string | null {
  const clean = String(email || '').trim();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return null;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

function maskPhoneNumber(phone?: string | null): string | null {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 4) return null;
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

/**
 * POST /api/v1/delivery/assignments/:id/resend-otp
 * Generates a fresh 4-digit delivery confirmation OTP and dispatches it via Email & WhatsApp to the customer.
 */
export async function resendDeliveryOtp(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    const assignment = await DeliveryAssignment.findOne({
      ...getAssignmentQuery(req.params.id),
      partnerId: partner.partnerId,
    });

    if (!assignment) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Assignment not found.' } });
      return;
    }

    if (!['picked_up', 'in_transit', 'arrived_customer'].includes(assignment.status)) {
      res.status(409).json({
        success: false,
        error: {
          code: 'INVALID_STATUS',
          message: `Cannot send handover OTP while trip is '${assignment.status}'. Pick up the order first.`,
        },
      });
      return;
    }

    const shouldRegenerate = req.body?.regenerate !== false;
    let nextOtp = assignment.deliveryOtp;
    if (shouldRegenerate || !nextOtp) {
      let attempt = 0;
      do {
        nextOtp = generateDeliveryOtp();
        attempt++;
      } while (nextOtp === assignment.deliveryOtp && attempt < 6);
    }

    const now = new Date();
    assignment.deliveryOtp = nextOtp;
    assignment.otpVerified = false;
    assignment.trackingHistory.push({
      status: assignment.status,
      note: shouldRegenerate
        ? `New delivery OTP regenerated by ${partner.partnerId} and sent to customer via Email & WhatsApp`
        : `Delivery OTP resent to customer via Email & WhatsApp by ${partner.partnerId}`,
      changedBy: partner.partnerId,
      timestamp: now.toISOString(),
    });

    const [, order] = await Promise.all([
      assignment.save(),
      Order.findOne(getOrderQuery(assignment.orderId)),
    ]);

    let customerEmail = order?.customerEmail || '';
    let customerPhone =
      (order as { customerPhone?: string } | null)?.customerPhone ||
      order?.shippingAddress?.phone ||
      assignment.dropLocation?.phone ||
      '';
    const customerName =
      order?.customerName ||
      order?.shippingAddress?.name ||
      assignment.dropLocation?.name ||
      'Customer';

    if (order && (!customerEmail || !customerPhone) && order.userId && order.userId !== 'guest_user') {
      try {
        const authDb = getAuthDb();
        const isObjId = mongoose.Types.ObjectId.isValid(order.userId);
        const cust = await authDb.collection('customers').findOne(
          {
            $or: [
              ...(isObjId ? [{ _id: new mongoose.Types.ObjectId(order.userId) }] : []),
              { userId: order.userId },
              { customerId: order.userId },
            ],
          },
          { projection: { email: 1, mobileNumber: 1, phone: 1 } },
        );
        if (!customerEmail && cust?.email) customerEmail = String(cust.email);
        if (!customerPhone && (cust?.mobileNumber || cust?.phone)) {
          customerPhone = String(cust.mobileNumber || cust.phone);
        }
      } catch {
        // Non-blocking lookup fallback
      }
    }

    if (order) {
      syncOrderDeliveryDetails(order, assignment);
      order.statusHistory.push({
        status: order.fulfilmentStatus,
        changedBy: `Delivery (${partner.partnerId})`,
        changedAt: now.toISOString(),
        note: shouldRegenerate
          ? 'Delivery confirmation OTP regenerated and dispatched to customer via Email & WhatsApp.'
          : 'Delivery confirmation OTP resent to customer via Email & WhatsApp.',
      });
      await order.save();
    }

    if (!customerEmail && !customerPhone) {
      res.status(422).json({
        success: false,
        error: {
          code: 'NO_CONTACT_CHANNEL',
          message: 'No customer email or phone number is attached to this order.',
        },
      });
      return;
    }

    const notifyResult = await triggerDeliveryOtpNotification({
      to: customerEmail || undefined,
      phone: customerPhone || undefined,
      name: customerName,
      orderNumber: assignment.orderNumber,
      otp: nextOtp,
      partnerName: partner.name,
      assignmentCode: assignment.assignmentCode,
    });

    res.json({
      success: true,
      data: {
        regenerated: shouldRegenerate,
        sentAt: now.toISOString(),
        cooldownSeconds: 30,
        emailTarget: maskEmailAddress(customerEmail),
        phoneTarget: maskPhoneNumber(customerPhone),
        emailSent: notifyResult.emailSent,
        whatsappSent: notifyResult.whatsappSent,
      },
      message: notifyResult.delivered
        ? 'New OTP sent to customer via Email & WhatsApp.'
        : 'New OTP generated. Notification service is retrying delivery.',
    });
  } catch (err) {
    next(err);
  }
}

const MIN_WITHDRAWAL_PAISE = 100; // ₹1.00 minimum withdrawal
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function safeIsoString(value?: Date | string | null): string | undefined {
  if (!value) return undefined;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export function resolvePartnerBankChannels(bankDetails?: DeliveryBankDetails | null): {
  hasBankAccount: boolean;
  hasUpi: boolean;
  hasBankDetails: boolean;
  sanitizedBankDetails: DeliveryBankDetails;
} {
  const accountHolderName = String(bankDetails?.accountHolderName || '').trim();
  const accountNumber = String(bankDetails?.accountNumber || '').trim();
  const ifscCode = String(bankDetails?.ifscCode || '').trim().toUpperCase();
  const upiId = String(bankDetails?.upiId || '').trim();
  const hasBankAccount = Boolean(accountHolderName && accountNumber && ifscCode);
  const hasUpi = Boolean(upiId);

  return {
    hasBankAccount,
    hasUpi,
    hasBankDetails: hasBankAccount || hasUpi,
    sanitizedBankDetails: {
      ...(accountHolderName ? { accountHolderName } : {}),
      ...(accountNumber ? { accountNumber } : {}),
      ...(ifscCode ? { ifscCode } : {}),
      ...(upiId ? { upiId } : {}),
    },
  };
}

function serializeWithdrawal(
  w: IDeliveryWithdrawal | (Record<string, any> & { _id: unknown }),
): DeliveryWithdrawalRequest {
  const createdIso = safeIsoString(w.createdAt) || safeIsoString(w.requestedAt) || new Date().toISOString();
  return {
    id: String(w.id || w._id),
    requestCode: String(w.requestCode || ''),
    partnerId: String(w.partnerId || ''),
    partnerMongoId: w.partnerMongoId ? String(w.partnerMongoId) : undefined,
    partnerName: String(w.partnerName || ''),
    partnerPhone: w.partnerPhone ? String(w.partnerPhone) : undefined,
    partnerEmail: w.partnerEmail ? String(w.partnerEmail) : undefined,
    amountPaise: Number(w.amountPaise || 0),
    payoutMethod: w.payoutMethod === 'upi' ? 'upi' : 'bank_transfer',
    bankDetailsSnapshot: {
      ...(w.bankDetailsSnapshot?.accountHolderName
        ? { accountHolderName: String(w.bankDetailsSnapshot.accountHolderName) }
        : {}),
      ...(w.bankDetailsSnapshot?.accountNumber ? { accountNumber: String(w.bankDetailsSnapshot.accountNumber) } : {}),
      ...(w.bankDetailsSnapshot?.ifscCode ? { ifscCode: String(w.bankDetailsSnapshot.ifscCode) } : {}),
      ...(w.bankDetailsSnapshot?.upiId ? { upiId: String(w.bankDetailsSnapshot.upiId) } : {}),
    },
    status: w.status,
    riderNote: w.riderNote ? String(w.riderNote) : undefined,
    adminNote: w.adminNote ? String(w.adminNote) : undefined,
    transactionRef: w.transactionRef ? String(w.transactionRef) : undefined,
    requestedAt: safeIsoString(w.requestedAt) || createdIso,
    reviewedAt: safeIsoString(w.reviewedAt),
    paidAt: safeIsoString(w.paidAt),
    reviewedByName: w.reviewedByName ? String(w.reviewedByName) : undefined,
    createdAt: createdIso,
    updatedAt: safeIsoString(w.updatedAt) || createdIso,
  };
}

async function computePartnerEarningsSnapshot(partner: PartnerDoc) {
  const istShifted = new Date(Date.now() + IST_OFFSET_MS);
  const startOfToday = new Date(
    Date.UTC(istShifted.getUTCFullYear(), istShifted.getUTCMonth(), istShifted.getUTCDate()) - IST_OFFSET_MS,
  );
  const startOfWeek = new Date(startOfToday.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [recentAssignments, aggEarningsRows, activeCount, withdrawalAggRows, recentWithdrawals] = await Promise.all([
    DeliveryAssignment.find({
      partnerId: partner.partnerId,
      status: 'delivered',
    })
      .select(
        'assignmentCode orderNumber status payoutPaise payoutBreakdown tipPaise distanceKm dropDistanceKm codCollectedPaise codSettled dropLocation deliveredAt updatedAt createdAt',
      )
      .sort({ deliveredAt: -1, updatedAt: -1 })
      .limit(50)
      .lean(),
    DeliveryAssignment.aggregate<{ _id: null; count: number; totalEarned: number }>([
      { $match: { partnerId: partner.partnerId, status: 'delivered' } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          totalEarned: {
            $sum: { $add: [{ $ifNull: ['$payoutPaise', 0] }, { $ifNull: ['$tipPaise', 0] }] },
          },
        },
      },
    ]),
    DeliveryAssignment.countDocuments({
      partnerId: partner.partnerId,
      status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
    }),
    DeliveryWithdrawal.aggregate<{ _id: string; total: number }>([
      { $match: { partnerId: partner.partnerId, status: { $in: ['pending', 'approved', 'paid'] } } },
      { $group: { _id: '$status', total: { $sum: '$amountPaise' } } },
    ]),
    DeliveryWithdrawal.find({ partnerId: partner.partnerId }).sort({ createdAt: -1 }).limit(20).lean(),
  ]);

  let todayEarningsPaise = 0;
  let weekEarningsPaise = 0;

  for (const trip of recentAssignments) {
    const earning = (trip.payoutPaise || 0) + (trip.tipPaise || 0);
    const rawDate = trip.deliveredAt || trip.updatedAt || trip.createdAt;
    const deliveredDate = rawDate instanceof Date ? rawDate : new Date(rawDate);
    if (!Number.isNaN(deliveredDate.getTime())) {
      if (deliveredDate >= startOfToday) {
        todayEarningsPaise += earning;
      }
      if (deliveredDate >= startOfWeek) {
        weekEarningsPaise += earning;
      }
    }
  }

  const aggSummary = aggEarningsRows?.[0];
  const totalEarningsPaise = Math.max(partner.totalEarningsPaise ?? 0, Number(aggSummary?.totalEarned || 0));
  const completedTrips = Math.max(partner.totalDeliveries ?? 0, Number(aggSummary?.count || 0), recentAssignments.length);

  const wdTotals = new Map<string, number>();
  for (const row of withdrawalAggRows || []) {
    wdTotals.set(row._id, Number(row.total || 0));
  }
  const pendingWithdrawalPaise = (wdTotals.get('pending') || 0) + (wdTotals.get('approved') || 0);
  const withdrawnPaise = wdTotals.get('paid') || 0;
  // Wallet balance only reflects money actually paid out by Admin (pending requests remain in wallet until paid)
  const availableBalancePaise = Math.max(0, totalEarningsPaise - withdrawnPaise);
  const bankChannels = resolvePartnerBankChannels(partner.bankDetails);

  return {
    todayEarningsPaise,
    weekEarningsPaise,
    totalEarningsPaise,
    availableBalancePaise,
    pendingWithdrawalPaise,
    withdrawnPaise,
    minWithdrawalPaise: MIN_WITHDRAWAL_PAISE,
    hasBankAccount: bankChannels.hasBankAccount,
    hasUpi: bankChannels.hasUpi,
    hasBankDetails: bankChannels.hasBankDetails,
    bankDetails: bankChannels.sanitizedBankDetails,
    cashInHandPaise: partner.cashInHandPaise ?? 0,
    completedTrips,
    activeTrips: activeCount,
    rating: partner.rating ?? 5.0,
    recentTrips: recentAssignments.slice(0, 20).map((t) => ({
      id: String(t._id),
      assignmentCode: t.assignmentCode || '',
      orderNumber: t.orderNumber || '',
      status: t.status || 'delivered',
      payoutPaise: t.payoutPaise || 0,
      payoutBreakdown: t.payoutBreakdown,
      tipPaise: t.tipPaise || 0,
      distanceKm: t.distanceKm,
      dropDistanceKm: t.dropDistanceKm,
      codCollectedPaise: t.codCollectedPaise || 0,
      codSettled: Boolean(t.codSettled),
      dropCity: t.dropLocation?.city || '',
      deliveredAt: safeIsoString(t.deliveredAt),
      createdAt: safeIsoString(t.createdAt) || safeIsoString(t.deliveredAt) || new Date().toISOString(),
    })),
    recentWithdrawals: (recentWithdrawals || []).map(serializeWithdrawal),
  };
}

/**
 * GET /api/v1/delivery/earnings
 */
export async function getMyEarnings(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    const snapshot = await computePartnerEarningsSnapshot(partner);
    res.json({
      success: true,
      data: snapshot,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/delivery/earnings/withdrawals
 */
export async function listMyWithdrawals(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    const items = await DeliveryWithdrawal.find({ partnerId: partner.partnerId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    res.json({
      success: true,
      data: items.map(serializeWithdrawal),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/delivery/earnings/withdraw
 * Creates a rider withdrawal request after verifying bank/UPI details and withdrawable ledger balance.
 */
export async function createWithdrawalRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    const bankChannels = resolvePartnerBankChannels(partner.bankDetails);
    if (!bankChannels.hasBankDetails) {
      res.status(422).json({
        success: false,
        error: {
          code: 'BANK_DETAILS_REQUIRED',
          message: 'Please update your Bank Account or UPI details in Profile before requesting a withdrawal.',
        },
      });
      return;
    }

    const body = (req.body || {}) as {
      amountPaise?: number;
      amountRupees?: number;
      payoutMethod?: DeliveryWithdrawalMethod;
      riderNote?: string;
    };

    const rawAmountPaise =
      body.amountPaise !== undefined
        ? Math.round(Number(body.amountPaise))
        : body.amountRupees !== undefined
          ? Math.round(Number(body.amountRupees) * 100)
          : NaN;

    if (!Number.isFinite(rawAmountPaise) || rawAmountPaise < MIN_WITHDRAWAL_PAISE) {
      res.status(422).json({
        success: false,
        error: {
          code: 'INVALID_AMOUNT',
          message: `Minimum withdrawal amount is ₹${(MIN_WITHDRAWAL_PAISE / 100).toFixed(2)}.`,
        },
      });
      return;
    }

    let payoutMethod: DeliveryWithdrawalMethod = body.payoutMethod === 'upi' ? 'upi' : 'bank_transfer';
    if (body.payoutMethod === undefined) {
      payoutMethod = bankChannels.hasBankAccount ? 'bank_transfer' : 'upi';
    } else if (payoutMethod === 'bank_transfer' && !bankChannels.hasBankAccount) {
      res.status(422).json({
        success: false,
        error: {
          code: 'BANK_ACCOUNT_REQUIRED',
          message: 'Bank account details are missing. Add Account Number & IFSC in Profile or withdraw via UPI.',
        },
      });
      return;
    } else if (payoutMethod === 'upi' && !bankChannels.hasUpi) {
      res.status(422).json({
        success: false,
        error: {
          code: 'UPI_REQUIRED',
          message: 'UPI ID is missing. Add your UPI ID in Profile or withdraw via Bank Transfer.',
        },
      });
      return;
    }

    const beforeSnapshot = await computePartnerEarningsSnapshot(partner);
    const remainingRequestablePaise = Math.max(
      0,
      beforeSnapshot.availableBalancePaise - beforeSnapshot.pendingWithdrawalPaise,
    );
    if (rawAmountPaise > remainingRequestablePaise) {
      res.status(422).json({
        success: false,
        error: {
          code: 'INSUFFICIENT_BALANCE',
          message:
            beforeSnapshot.pendingWithdrawalPaise > 0
              ? `You already have ₹${(beforeSnapshot.pendingWithdrawalPaise / 100).toFixed(2)} in pending payout requests (paid within 3 business days). Remaining requestable amount: ₹${(remainingRequestablePaise / 100).toFixed(2)}.`
              : `Requested amount exceeds wallet balance of ₹${(beforeSnapshot.availableBalancePaise / 100).toFixed(2)}.`,
        },
      });
      return;
    }

    const now = new Date();
    const requestCode = `WD-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
    const riderNote = body.riderNote ? String(body.riderNote).trim().slice(0, 240) : undefined;

    const withdrawal = new DeliveryWithdrawal({
      requestCode,
      partnerId: partner.partnerId,
      partnerMongoId: String(partner._id),
      partnerName: partner.name,
      partnerPhone: partner.mobileNumber,
      partnerEmail: partner.email,
      amountPaise: rawAmountPaise,
      payoutMethod,
      bankDetailsSnapshot: bankChannels.sanitizedBankDetails,
      status: 'pending',
      riderNote,
      requestedAt: now,
      timeline: [
        {
          status: 'pending',
          note: `Withdrawal request for ₹${(rawAmountPaise / 100).toFixed(2)} via ${
            payoutMethod === 'upi' ? 'UPI' : 'Bank Transfer'
          } submitted by ${partner.partnerId}`,
          changedBy: partner.partnerId,
          timestamp: now.toISOString(),
        },
      ],
    });

    await withdrawal.save();

    const refreshedSnapshot = await computePartnerEarningsSnapshot(partner);
    res.status(201).json({
      success: true,
      data: {
        withdrawal: serializeWithdrawal(withdrawal),
        summary: refreshedSnapshot,
      },
      message: `Withdrawal request ${requestCode} for ₹${(rawAmountPaise / 100).toFixed(2)} submitted. Pending — will be paid within 3 business days after Admin transfer.`,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/delivery/earnings/withdrawals/:id/cancel
 * Allows rider to cancel their own pending withdrawal request and immediately restore withdrawable balance.
 */
export async function cancelMyWithdrawalRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const partner = await requireActiveDeliveryPartner(req, res);
    if (!partner) return;

    const rawId = String(req.params.id || '').trim();
    const filter = mongoose.Types.ObjectId.isValid(rawId)
      ? { $or: [{ _id: new mongoose.Types.ObjectId(rawId) }, { requestCode: rawId }], partnerId: partner.partnerId }
      : { requestCode: rawId, partnerId: partner.partnerId };

    const doc = await DeliveryWithdrawal.findOne(filter);
    if (!doc) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Withdrawal request not found.' },
      });
      return;
    }

    if (doc.status !== 'pending') {
      res.status(409).json({
        success: false,
        error: {
          code: 'INVALID_STATUS',
          message: `Cannot cancel a withdrawal request that is already '${doc.status}'.`,
        },
      });
      return;
    }

    const now = new Date();
    doc.status = 'cancelled';
    doc.reviewedAt = now;
    doc.timeline.push({
      status: 'cancelled',
      note: `Cancelled by rider ${partner.partnerId}`,
      changedBy: partner.partnerId,
      timestamp: now.toISOString(),
    });
    await doc.save();

    const refreshedSnapshot = await computePartnerEarningsSnapshot(partner);
    res.json({
      success: true,
      data: {
        withdrawal: serializeWithdrawal(doc),
        summary: refreshedSnapshot,
      },
      message: `Withdrawal request ${doc.requestCode} cancelled.`,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/admin/delivery/withdrawals
 * Lists all rider withdrawal requests with status counts & total amounts for ops admin console.
 */
export async function adminListWithdrawalRequests(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const statusParam = String(req.query.status || '').trim();
    const partnerIdParam = String(req.query.partnerId || '').trim();
    const payoutMethodParam = String(req.query.payoutMethod || '').trim();
    const searchParam = String(req.query.search || '').trim();
    const dateRange = buildDateRangeCondition(req.query.dateFrom, req.query.dateTo);

    const filter: Record<string, unknown> = {};
    if (statusParam && ['pending', 'approved', 'paid', 'rejected', 'cancelled'].includes(statusParam)) {
      filter.status = statusParam;
    }
    if (partnerIdParam) {
      filter.partnerId = partnerIdParam;
    }
    if (payoutMethodParam && ['bank_transfer', 'upi'].includes(payoutMethodParam)) {
      filter.payoutMethod = payoutMethodParam;
    }
    if (dateRange) {
      filter.requestedAt = dateRange;
    }
    if (searchParam) {
      const escaped = searchParam.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [
        { requestCode: regex },
        { partnerId: regex },
        { partnerName: regex },
        { partnerPhone: regex },
        { transactionRef: regex },
      ];
    }

    const [items, statusAgg] = await Promise.all([
      DeliveryWithdrawal.find(filter).sort({ createdAt: -1 }).limit(150).lean(),
      DeliveryWithdrawal.aggregate<{ _id: string; count: number; total: number }>([
        { $group: { _id: '$status', count: { $sum: 1 }, total: { $sum: '$amountPaise' } } },
      ]),
    ]);

    const summary = {
      pendingCount: 0,
      pendingPaise: 0,
      approvedCount: 0,
      approvedPaise: 0,
      paidCount: 0,
      paidPaise: 0,
      rejectedCount: 0,
    };

    for (const row of statusAgg || []) {
      if (row._id === 'pending') {
        summary.pendingCount = Number(row.count || 0);
        summary.pendingPaise = Number(row.total || 0);
      } else if (row._id === 'approved') {
        summary.approvedCount = Number(row.count || 0);
        summary.approvedPaise = Number(row.total || 0);
      } else if (row._id === 'paid') {
        summary.paidCount = Number(row.count || 0);
        summary.paidPaise = Number(row.total || 0);
      } else if (row._id === 'rejected') {
        summary.rejectedCount = Number(row.count || 0);
      }
    }

    res.json({
      success: true,
      data: {
        items: (items || []).map(serializeWithdrawal),
        summary,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/v1/admin/delivery/withdrawals/:id
 * Admin reviews, approves, records UTR payout, or rejects a rider withdrawal request.
 */
export async function adminProcessWithdrawalRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawId = String(req.params.id || '').trim();
    const filter = mongoose.Types.ObjectId.isValid(rawId)
      ? { $or: [{ _id: new mongoose.Types.ObjectId(rawId) }, { requestCode: rawId }] }
      : { requestCode: rawId };

    const doc = await DeliveryWithdrawal.findOne(filter);
    if (!doc) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Withdrawal request not found.' },
      });
      return;
    }

    const { action, transactionRef, adminNote } = (req.body || {}) as {
      action?: 'approve' | 'mark_paid' | 'reject';
      transactionRef?: string;
      adminNote?: string;
    };

    if (!action || !['approve', 'mark_paid', 'reject'].includes(action)) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_ACTION', message: 'action must be approve, mark_paid, or reject.' },
      });
      return;
    }

    const now = new Date();
    const actorName = String(req.user?.email || 'Admin');
    const actorId = String(req.user?.userId || 'admin');
    const cleanNote = adminNote ? String(adminNote).trim().slice(0, 400) : undefined;
    const cleanRef = transactionRef ? String(transactionRef).trim().slice(0, 120) : undefined;

    if (action === 'approve') {
      if (doc.status !== 'pending') {
        res.status(409).json({
          success: false,
          error: { code: 'INVALID_STATUS', message: `Only pending requests can be approved (current: ${doc.status}).` },
        });
        return;
      }
      doc.status = 'approved';
      doc.reviewedAt = now;
      doc.reviewedBy = actorId;
      doc.reviewedByName = actorName;
      if (cleanNote) doc.adminNote = cleanNote;
      doc.timeline.push({
        status: 'approved',
        note: cleanNote ? `Approved by ${actorName}: ${cleanNote}` : `Approved by ${actorName} — queued for payout transfer`,
        changedBy: actorName,
        timestamp: now.toISOString(),
      });
    } else if (action === 'mark_paid') {
      if (!['pending', 'approved'].includes(doc.status)) {
        res.status(409).json({
          success: false,
          error: { code: 'INVALID_STATUS', message: `Cannot mark request paid from '${doc.status}' status.` },
        });
        return;
      }
      if (!cleanRef || cleanRef.length < 3) {
        res.status(422).json({
          success: false,
          error: {
            code: 'TRANSACTION_REF_REQUIRED',
            message: 'Enter a valid bank UTR / UPI transaction reference (min 3 characters).',
          },
        });
        return;
      }
      doc.status = 'paid';
      doc.reviewedAt = doc.reviewedAt || now;
      doc.paidAt = now;
      doc.reviewedBy = actorId;
      doc.reviewedByName = actorName;
      doc.transactionRef = cleanRef;
      if (cleanNote) doc.adminNote = cleanNote;
      doc.timeline.push({
        status: 'paid',
        note: `Marked Paid by ${actorName} • Ref: ${cleanRef}${cleanNote ? ` (${cleanNote})` : ''}`,
        changedBy: actorName,
        timestamp: now.toISOString(),
      });
    } else if (action === 'reject') {
      if (!['pending', 'approved'].includes(doc.status)) {
        res.status(409).json({
          success: false,
          error: { code: 'INVALID_STATUS', message: `Cannot reject request in '${doc.status}' status.` },
        });
        return;
      }
      if (!cleanNote || cleanNote.length < 3) {
        res.status(422).json({
          success: false,
          error: {
            code: 'REJECTION_REASON_REQUIRED',
            message: 'Please provide a rejection reason (min 3 characters) for the rider.',
          },
        });
        return;
      }
      doc.status = 'rejected';
      doc.reviewedAt = now;
      doc.reviewedBy = actorId;
      doc.reviewedByName = actorName;
      doc.adminNote = cleanNote;
      doc.timeline.push({
        status: 'rejected',
        note: `Rejected by ${actorName}: ${cleanNote}`,
        changedBy: actorName,
        timestamp: now.toISOString(),
      });
    }

    await doc.save();
    res.json({
      success: true,
      data: serializeWithdrawal(doc),
      message:
        action === 'mark_paid'
          ? `Payout ${doc.requestCode} marked as Paid (Ref: ${cleanRef}).`
          : action === 'approve'
            ? `Withdrawal request ${doc.requestCode} approved.`
            : `Withdrawal request ${doc.requestCode} rejected.`,
    });
  } catch (err) {
    next(err);
  }
}

// ==========================================
// ADMIN DISPATCH & TRACKING ENDPOINTS
// ==========================================

/**
 * POST /api/v1/admin/orders/:id/delivery/assign
 */
export async function adminAssignDeliveryPartner(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { partnerId, allowUnpaid, allowBusy } = req.body || {};
    if (!partnerId) {
      res.status(422).json({
        success: false,
        error: { code: 'PARTNER_ID_REQUIRED', message: 'partnerId is required.' },
      });
      return;
    }

    const order = await Order.findOne(getOrderQuery(req.params.id));
    if (!order) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found.' } });
      return;
    }

    if (order.sellerAcceptanceStatus === 'rejected') {
      res.status(400).json({
        success: false,
        error: { code: 'SELLER_REJECTED', message: 'Cannot assign a rider to a seller-rejected order.' },
      });
      return;
    }

    if (['cancelled', 'delivered', 'returned'].includes(order.fulfilmentStatus)) {
      res.status(409).json({
        success: false,
        error: { code: 'ORDER_CLOSED', message: `Cannot assign partner to ${order.fulfilmentStatus} order.` },
      });
      return;
    }

    if (order.shadowfaxDetails?.awbNumber) {
      res.status(409).json({
        success: false,
        error: { code: 'ALREADY_DISPATCHED', message: 'Order is already booked with Shadowfax.' },
      });
      return;
    }

    const { isCod } = resolveCodDetails(order);
    if (order.paymentStatus !== 'paid' && !isCod && !allowUnpaid) {
      res.status(400).json({
        success: false,
        error: {
          code: 'PAYMENT_PENDING',
          message: 'Order payment is still pending (non-COD). Confirm payment before assigning a rider.',
        },
      });
      return;
    }

    const authDb = getAuthDb();
    const partner = (await authDb.collection('delivery_partners').findOne({
      $or: [
        { partnerId: String(partnerId).trim() },
        ...(mongoose.Types.ObjectId.isValid(String(partnerId))
          ? [{ _id: new mongoose.Types.ObjectId(String(partnerId)) }]
          : []),
      ],
    })) as PartnerDoc | null;

    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'PARTNER_NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }

    if (partner.status !== 'active' || !partner.isActive) {
      res.status(400).json({
        success: false,
        error: { code: 'PARTNER_INACTIVE', message: 'Selected delivery partner is not active.' },
      });
      return;
    }

    if (partner.kycStatus !== 'verified') {
      res.status(400).json({
        success: false,
        error: {
          code: 'PARTNER_KYC_NOT_VERIFIED',
          message: 'Selected delivery partner has not completed KYC verification.',
        },
      });
      return;
    }

    const assignment = await createAssignmentForOrder({
      order,
      partner,
      mode: 'admin_assigned',
      actorLabel: req.user?.email || 'Admin',
      checkPartnerBusy: !allowBusy,
    });

    res.status(201).json({
      success: true,
      data: {
        assignment: assignment.toJSON(),
        order,
      },
      message: `Assigned order #${order.orderNumber} to ${partner.name} (${partner.partnerId}).`,
    });
  } catch (err: unknown) {
    const statusErr = err as { statusCode?: number; code?: number | string; message?: string };
    if (statusErr?.statusCode === 409 || statusErr?.code === 11000) {
      const errCode = statusErr?.code === 'ACTIVE_TRIP_IN_PROGRESS' ? 'ACTIVE_TRIP_IN_PROGRESS' : 'ALREADY_ASSIGNED';
      res.status(409).json({
        success: false,
        error: {
          code: errCode,
          message: statusErr.message || 'Order already has an active delivery partner.',
        },
      });
      return;
    }
    next(err);
  }
}

/**
 * GET /api/v1/admin/orders/:id/delivery/candidates
 * Lists active riders sorted by online status & least distance from pickup location.
 */
export async function adminGetDeliveryCandidates(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const order = await Order.findOne(getOrderQuery(req.params.id)).lean();
    if (!order) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found.' } });
      return;
    }

    const pickupLocation = await resolvePickupLocationForOrder(order as OrderStopSource, {
      geocode: true,
      geocodeTimeoutMs: 900,
    });

    const [{ rawPartners, busyByPartnerId }, pastDeclines] = await Promise.all([
      fetchActivePartnersAndBusyMap(),
      DeliveryAssignment.find({
        orderId: String(order._id),
        status: 'cancelled',
        failureReason: { $not: /admin|seller|customer/i },
      })
        .select('partnerId')
        .lean(),
    ]);

    const declinedSet = new Set(pastDeclines.map((d) => d.partnerId).filter(Boolean));

    const candidates = rawPartners.map((p) => {
      const hasLiveGps =
        typeof p.currentLocation?.lat === 'number' && typeof p.currentLocation?.lng === 'number';
      const distMeters = hasLiveGps
        ? calculateHaversineMeters(
            p.currentLocation?.lat,
            p.currentLocation?.lng,
            pickupLocation.lat,
            pickupLocation.lng,
          )
        : undefined;
      const distKm =
        typeof distMeters === 'number' ? Number((distMeters / 1000).toFixed(2)) : undefined;
      const activeOrderNumber = busyByPartnerId.get(p.partnerId);
      const hasActiveTrip = Boolean(activeOrderNumber);
      const isVerified = p.kycStatus === 'verified';
      const isOnline = p.availabilityStatus === 'online';
      const hasDeclinedOrder = declinedSet.has(p.partnerId);

      return {
        id: String(p._id),
        partnerId: p.partnerId,
        name: p.name,
        mobileNumber: p.mobileNumber,
        vehicleType: p.vehicleType || 'bike',
        vehicleNumber: p.vehicleNumber || '',
        city: p.city || '',
        state: p.state || '',
        pincode: p.pincode || '',
        status: p.status,
        isActive: Boolean(p.isActive),
        kycStatus: p.kycStatus || 'unverified',
        availabilityStatus: p.availabilityStatus || 'offline',
        rating: Number(p.rating ?? 5.0),
        totalDeliveries: Number(p.totalDeliveries ?? 0),
        currentLocation: p.currentLocation,
        lastActiveAt:
          p.lastActiveAt instanceof Date
            ? p.lastActiveAt.toISOString()
            : p.lastActiveAt
              ? String(p.lastActiveAt)
              : undefined,
        distanceMeters: distMeters,
        distanceKm: distKm,
        distanceLabel:
          typeof distMeters === 'number' ? `${formatDistanceLabel(distMeters)} away` : 'GPS unavailable',
        hasLiveGps,
        isGpsFresh: isPartnerGpsFresh(p),
        hasActiveTrip,
        activeAssignmentOrderNumber: activeOrderNumber,
        hasDeclinedOrder,
        isEligibleToAssign: isVerified && Boolean(p.isActive) && p.status === 'active' && !hasActiveTrip,
        _rankBucket:
          isVerified && isOnline && !hasActiveTrip && typeof distMeters === 'number'
            ? 0
            : isVerified && isOnline && !hasActiveTrip
              ? 1
              : isVerified && !hasActiveTrip
                ? 2
                : isVerified
                  ? 3
                  : 4,
      };
    });

    candidates.sort((a, b) => {
      if (a._rankBucket !== b._rankBucket) return a._rankBucket - b._rankBucket;
      if (typeof a.distanceMeters === 'number' && typeof b.distanceMeters === 'number') {
        if (a.distanceMeters !== b.distanceMeters) return a.distanceMeters - b.distanceMeters;
      } else if (typeof a.distanceMeters === 'number') {
        return -1;
      } else if (typeof b.distanceMeters === 'number') {
        return 1;
      }
      return b.rating - a.rating;
    });

    res.json({
      success: true,
      data: {
        orderId: String(order._id),
        orderNumber: order.orderNumber,
        pickupLocation,
        partners: candidates.map(({ _rankBucket, ...rest }) => rest),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/admin/orders/delivery/auto-assign
 * Auto-assigns all unassigned eligible orders to the nearest verified online rider.
 */
export async function adminAutoAssignOrders(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const activeAssignments = await DeliveryAssignment.find({
      status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
    })
      .select('orderId partnerId')
      .lean();

    const busyOrderIds = activeAssignments
      .map((a) => a.orderId)
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    const busyPartnerIds = new Set(activeAssignments.map((a) => a.partnerId).filter(Boolean));

    const candidateOrders = await Order.find({
      _id: { $nin: busyOrderIds },
      fulfilmentStatus: { $nin: ['cancelled', 'delivered', 'returned'] },
      sellerAcceptanceStatus: { $ne: 'rejected' },
      'shadowfaxDetails.awbNumber': { $exists: false },
    })
      .sort({ createdAt: 1 })
      .limit(100);

    const assignedOrders: Array<{ orderNumber: string; partnerId: string; partnerName: string }> = [];
    const skippedOrders: Array<{ orderNumber: string; reason: string }> = [];

    for (const order of candidateOrders) {
      if (!isOrderEligibleForRiderDispatch(order)) {
        skippedOrders.push({ orderNumber: order.orderNumber, reason: 'PAYMENT_PENDING' });
        continue;
      }

      const result = await tryAutoAssignOrder(order, {
        actorLabel: req.user?.email ? `Auto-Assign (${req.user.email})` : 'Admin Batch Auto-Assign',
        forceBypassSetting: true,
        busyPartnerIds,
      });

      if (result.assigned && result.assignment) {
        assignedOrders.push({
          orderNumber: order.orderNumber,
          partnerId: result.assignment.partnerId,
          partnerName: result.assignment.partnerName,
        });
      } else {
        skippedOrders.push({
          orderNumber: order.orderNumber,
          reason: result.reason || 'NO_ONLINE_RIDERS_AVAILABLE',
        });
      }
    }

    res.json({
      success: true,
      data: {
        assignedCount: assignedOrders.length,
        skippedCount: skippedOrders.length,
        assignedOrders,
        skippedOrders,
      },
      message:
        assignedOrders.length > 0
          ? `Auto-assigned ${assignedOrders.length} order(s) to nearest online riders.`
          : 'No orders could be auto-assigned (check online riders with live GPS or order payment status).',
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/admin/delivery/settings
 */
export async function adminGetDeliverySettings(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const settings = await getDeliverySettings();
    res.json({ success: true, data: settings });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/v1/admin/delivery/settings
 */
export async function adminUpdateDeliverySettings(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { autoAssignEnabled, maxAutoAssignRadiusKm, payoutRules } = req.body || {};
    const updated = await updateDeliverySettings({
      autoAssignEnabled: typeof autoAssignEnabled === 'boolean' ? autoAssignEnabled : undefined,
      maxAutoAssignRadiusKm:
        typeof maxAutoAssignRadiusKm === 'number' ? maxAutoAssignRadiusKm : undefined,
      payoutRules: payoutRules && typeof payoutRules === 'object' ? payoutRules : undefined,
      updatedBy: req.user?.email || 'Admin',
    });

    res.json({
      success: true,
      data: updated,
      message: payoutRules
        ? 'Rider payout rates & incentive rules saved.'
        : `Auto Assign is now ${updated.autoAssignEnabled ? 'ON (Automatic)' : 'OFF (Manual)'}.`,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/admin/delivery/settings/preview-payout
 * Simulates rider trip payout using draft or saved payout rules.
 */
export async function adminPreviewRiderPayout(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const {
      distanceKm,
      pickupDistanceKm,
      dropDistanceKm,
      vehicleType,
      orderGrandTotalPaise,
      isCod,
      payoutRules,
      simulateAtIso,
    } = req.body || {};
    const settings = payoutRules ? null : await getDeliverySettings();
    const rules = payoutRules || settings?.payoutRules;
    const simulatedNow = simulateAtIso && !Number.isNaN(Date.parse(simulateAtIso)) ? new Date(simulateAtIso) : new Date();

    const result = calculatePartnerPayout({
      pricing: { grandTotal: Number(orderGrandTotalPaise || 0) },
      pickupDistanceKm: typeof pickupDistanceKm === 'number' ? pickupDistanceKm : undefined,
      dropDistanceKm: typeof dropDistanceKm === 'number' ? dropDistanceKm : typeof distanceKm === 'number' ? distanceKm : undefined,
      distanceKm: typeof distanceKm === 'number' ? distanceKm : undefined,
      vehicleType: vehicleType || 'bike',
      isCod: Boolean(isCod),
      rules,
      now: simulatedNow,
    });

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/admin/orders/:id/delivery/track
 */
export async function adminTrackOrderDelivery(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const order = await Order.findOne(getOrderQuery(req.params.id)).select('_id').lean();
    if (!order) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found.' } });
      return;
    }

    const [activeAssignment, latestAssignment] = await Promise.all([
      DeliveryAssignment.findOne({
        orderId: String(order._id),
        status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
      }),
      DeliveryAssignment.findOne({ orderId: String(order._id) }).sort({ createdAt: -1 }),
    ]);
    const assignment = activeAssignment || latestAssignment;
    if (!assignment) {
      res.status(404).json({
        success: false,
        error: { code: 'NO_ASSIGNMENT', message: 'No E-Shopy delivery assignment exists for this order.' },
      });
      return;
    }

    res.json({
      success: true,
      data: assignment.toJSON(),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/admin/orders/:id/delivery/cancel
 */
export async function adminCancelOrderDelivery(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const order = await Order.findOne(getOrderQuery(req.params.id));
    if (!order) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found.' } });
      return;
    }

    const assignment = await DeliveryAssignment.findOne({
      orderId: String(order._id),
      status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
    });

    if (!assignment) {
      res.status(404).json({
        success: false,
        error: { code: 'NO_ACTIVE_ASSIGNMENT', message: 'No active delivery assignment found for this order.' },
      });
      return;
    }

    const now = new Date();
    const reason = String(req.body?.reason || 'Cancelled by admin').trim();
    assignment.status = 'cancelled';
    assignment.cancelledAt = now;
    assignment.failureReason = reason;
    assignment.trackingHistory.push({
      status: 'cancelled',
      note: `Assignment cancelled by admin: ${reason}`,
      changedBy: req.user?.email || 'Admin',
      timestamp: now.toISOString(),
    });
    order.deliveryDetails = undefined;
    order.trackingNumber = undefined;
    order.shippingProvider = undefined;
    order.statusHistory.push({
      status: order.fulfilmentStatus,
      changedBy: req.user?.email || 'Admin',
      changedAt: now.toISOString(),
      note: `E-Shopy delivery assignment ${assignment.assignmentCode} cancelled: ${reason}`,
    });

    await Promise.all([assignment.save(), order.save()]);
    await syncPartnerAvailabilityAfterTaskEnd(assignment.partnerId, assignment.partnerMongoId);

    res.json({ success: true, message: 'Delivery assignment cancelled.' });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/admin/delivery/assignments
 */
export async function adminListDeliveryAssignments(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const status = String(req.query.status || '').trim();
    const partnerId = String(req.query.partnerId || '').trim();
    const filter: Record<string, unknown> = {};
    if (status) filter.status = status;
    if (partnerId) filter.partnerId = partnerId;

    const rawItems = await DeliveryAssignment.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    const items = rawItems.map((i) => ({
      ...i,
      id: String(i._id),
      otpRequired: Boolean(i.deliveryOtp),
    }));
    res.json({ success: true, data: { items } });
  } catch (err) {
    next(err);
  }
}

function getProductDb() {
  const conn = mongoose.connection as unknown as {
    getClient?: () => { db: (name: string) => mongoose.mongo.Db };
    client?: { db: (name: string) => mongoose.mongo.Db };
    useDb: (name: string) => { db?: mongoose.mongo.Db };
  };
  const dbName = process.env.PRODUCT_DB_NAME ?? 'ornate_products';
  const client = typeof conn.getClient === 'function' ? conn.getClient() : conn.client;
  return client ? client.db(dbName) : conn.useDb(dbName).db!;
}

const DEFAULT_RIDER_TEST_SLUG =
  'cubegrid-9-cubby-modular-toy-and-file-organizer-frn-str-004';

async function resolveTestProductDoc(slug?: string) {
  const productDb = getProductDb();
  const cleanSlug = (slug || DEFAULT_RIDER_TEST_SLUG).trim();
  const bySlug = await productDb.collection('products').findOne({ slug: cleanSlug });
  if (bySlug) return bySlug;

  // Allow matching by trailing SKU fragment (e.g., FRN-STR-004) if slug differs slightly
  const maybeSku = cleanSlug.split('-').slice(-3).join('-').toUpperCase();
  if (maybeSku) {
    const bySku = await productDb.collection('products').findOne({ sku: maybeSku });
    if (bySku) return bySku;
  }
  return null;
}

async function resolveApprovedStoreForProduct(product: Record<string, any>) {
  const authDb = getAuthDb();
  const storesCol = authDb.collection('stores');

  const sellerOrStoreId = product.sellerId || product.storeId;
  let storeDoc: Record<string, any> | null = null;

  if (sellerOrStoreId) {
    storeDoc = await storesCol.findOne({
      $or: [
        { sellerId: sellerOrStoreId },
        { storeId: sellerOrStoreId },
        ...(mongoose.Types.ObjectId.isValid(String(sellerOrStoreId))
          ? [{ _id: new mongoose.Types.ObjectId(String(sellerOrStoreId)) }]
          : []),
      ],
    });
  }

  if (!storeDoc && product.subcategoryId) {
    storeDoc = await storesCol.findOne({
      $or: [
        { subcategoryId: String(product.subcategoryId) },
        { subcategoryIds: String(product.subcategoryId) },
      ],
    });
  }
  if (!storeDoc && product.category) {
    storeDoc = await storesCol.findOne({ categoryId: String(product.category) });
  }
  if (!storeDoc) {
    storeDoc = await storesCol.findOne({}, { sort: { isActive: -1, createdAt: 1 } });
  }

  if (storeDoc && (storeDoc.status !== 'active' || !storeDoc.isActive)) {
    await storesCol.updateOne(
      { _id: storeDoc._id },
      { $set: { status: 'active', isActive: true, updatedAt: new Date() } },
    );
    storeDoc = { ...storeDoc, status: 'active', isActive: true };
  }

  return storeDoc;
}

/**
 * GET /api/v1/admin/delivery/rider-test/context
 * Returns product preview, resolved store status, eligible riders, and recent assignments for quick rider testing.
 */
export async function getAdminRiderTestContext(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const slug = String(req.query.slug || DEFAULT_RIDER_TEST_SLUG).trim();
    const authDb = getAuthDb();
    const [product, rawPartners, rawRecentAssignments] = await Promise.all([
      resolveTestProductDoc(slug),
      authDb
        .collection('delivery_partners')
        .find(
          {},
          {
            projection: {
              _id: 1,
              partnerId: 1,
              name: 1,
              mobileNumber: 1,
              city: 1,
              pincode: 1,
              status: 1,
              isActive: 1,
              kycStatus: 1,
              availabilityStatus: 1,
              currentLocation: 1,
            },
          },
        )
        .sort({ availabilityStatus: -1, lastActiveAt: -1, createdAt: -1 })
        .toArray(),
      DeliveryAssignment.find({}).sort({ createdAt: -1 }).limit(20).lean(),
    ]);
    const store = product ? await resolveApprovedStoreForProduct(product) : null;

    const partners = (rawPartners as PartnerDoc[]).map((p) => ({
      id: String(p._id),
      partnerId: p.partnerId,
      name: p.name,
      mobileNumber: p.mobileNumber,
      city: p.city || 'Bengaluru',
      pincode: p.pincode || '560001',
      status: p.status,
      isActive: Boolean(p.isActive),
      kycStatus: p.kycStatus || 'unverified',
      availabilityStatus: p.availabilityStatus || 'offline',
      currentLocation: p.currentLocation || null,
    }));

    // Rank: active + verified + online > active + verified > active > rest
    partners.sort((a, b) => {
      const score = (p: (typeof partners)[number]) =>
        (p.availabilityStatus === 'online' ? 100 : p.availabilityStatus === 'on_delivery' ? 40 : 0) +
        (p.kycStatus === 'verified' ? 20 : 0) +
        (p.status === 'active' && p.isActive ? 10 : 0);
      return score(b) - score(a);
    });

    // Keep active assignments ordered first above cancelled/completed historical attempts
    const activeSet = new Set<string>(ACTIVE_DELIVERY_STATUSES);
    const recentAssignments = rawRecentAssignments
      .sort((a, b) => Number(activeSet.has(b.status)) - Number(activeSet.has(a.status)))
      .slice(0, 10)
      .map((a: any) => ({ ...a, id: String(a._id) }));

    res.json({
      success: true,
      data: {
        slug,
        product: product
          ? {
              id: String(product._id),
              name: product.name,
              slug: product.slug,
              sku: product.sku,
              stock: product.stock ?? 0,
              status: product.status,
              isPublished: Boolean(product.isPublished),
              sellerId: product.sellerId || product.storeId || store?.sellerId || null,
              sellerName: product.sellerName || product.storeName || store?.name || null,
              image: product.images?.[0]?.url || '',
              pricing: product.pricing || {},
            }
          : null,
        store: store
          ? {
              id: String(store._id),
              sellerId: store.sellerId || store.storeId,
              name: store.name,
              ownerName: store.ownerName,
              status: store.status,
              isActive: Boolean(store.isActive),
              city: store.address?.city || 'Bengaluru',
              pincode: store.address?.pincode || '560001',
            }
          : null,
        partners,
        recentAssignments: recentAssignments.map((a) => a.toJSON()),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/admin/delivery/rider-test/assign
 * Creates an already-paid, store-accepted, packed order for the CubeGrid product and assigns it to a rider immediately.
 */
export async function adminCreateAndAssignTestOrder(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const slug = String(req.body?.productSlug || DEFAULT_RIDER_TEST_SLUG).trim();
    const requestedPartnerId = String(req.body?.partnerId || '').trim();
    const quantity = Math.max(1, Math.min(5, Number(req.body?.quantity || 1)));

    const product = await resolveTestProductDoc(slug);
    if (!product) {
      res.status(404).json({
        success: false,
        error: {
          code: 'PRODUCT_NOT_FOUND',
          message: `Product "${slug}" was not found in ornate_products.`,
        },
      });
      return;
    }

    const productDb = getProductDb();
    if (product.status !== 'active' || !product.isPublished || (product.stock ?? 0) < quantity) {
      await productDb.collection('products').updateOne(
        { _id: product._id },
        {
          $set: {
            status: 'active',
            isPublished: true,
            stock: Math.max(Number(product.stock || 0), 25),
            updatedAt: new Date(),
          },
        },
      );
    }

    const store = await resolveApprovedStoreForProduct(product);
    const resolvedSellerId =
      store?.sellerId || store?.storeId || product.sellerId || product.storeId || 'SLR-TEST-001';
    const resolvedSellerName =
      store?.name || product.sellerName || product.storeName || process.env.SELLER_NAME || 'E-Shopy Fulfillment Hub';

    // Keep product linked to the resolved approved store if unassigned
    if (!product.sellerId && store) {
      await productDb.collection('products').updateOne(
        { _id: product._id },
        {
          $set: {
            sellerId: resolvedSellerId,
            sellerName: resolvedSellerName,
            storeId: resolvedSellerId,
            storeName: resolvedSellerName,
            assignmentStatus: 'assigned',
          },
        },
      );
    }

    const authDb = getAuthDb();
    const partnersCol = authDb.collection('delivery_partners');
    let partner: PartnerDoc | null = null;

    if (requestedPartnerId) {
      partner = (await partnersCol.findOne({
        $or: [
          { partnerId: requestedPartnerId },
          ...(mongoose.Types.ObjectId.isValid(requestedPartnerId)
            ? [{ _id: new mongoose.Types.ObjectId(requestedPartnerId) }]
            : []),
        ],
      })) as PartnerDoc | null;
    } else {
      partner = (await partnersCol.findOne(
        { status: 'active', isActive: true, kycStatus: 'verified', availabilityStatus: 'online' },
        { sort: { lastActiveAt: -1 } },
      )) as PartnerDoc | null;

      if (!partner) {
        partner = (await partnersCol.findOne(
          { status: 'active', isActive: true, kycStatus: 'verified' },
          { sort: { lastActiveAt: -1 } },
        )) as PartnerDoc | null;
      }

      if (!partner) {
        partner = (await partnersCol.findOne({}, { sort: { lastActiveAt: -1, createdAt: 1 } })) as PartnerDoc | null;
      }
    }

    if (!partner) {
      res.status(404).json({
        success: false,
        error: {
          code: 'NO_DELIVERY_PARTNER',
          message: 'No delivery partner account exists yet. Register a rider in the Delivery App first.',
        },
      });
      return;
    }

    // Ensure partner is approved/verified so assignment test works smoothly without KYC/status blocks
    const partnerFix: Record<string, unknown> = {};
    if (partner.status !== 'active' || !partner.isActive) {
      partnerFix.status = 'active';
      partnerFix.isActive = true;
    }
    if (partner.kycStatus !== 'verified') {
      partnerFix.kycStatus = 'verified';
      partnerFix.kycVerifiedAt = new Date();
    }
    if (Object.keys(partnerFix).length > 0) {
      await partnersCol.updateOne({ _id: partner._id }, { $set: partnerFix });
      partner = { ...partner, ...partnerFix } as PartnerDoc;
    }

    const customer = await authDb.collection('customers').findOne({}, { sort: { createdAt: -1 } });
    const customerId = customer ? String(customer._id) : 'test_customer_rider_dispatch';
    const customerName = customer?.name || customer?.fullName || 'Test Customer';
    const customerEmail = customer?.email || 'testcustomer@eshopy.biz';
    const customerPhone = customer?.mobileNumber || customer?.phone || '9876543210';

    const shippingAddress = {
      name: customerName,
      phone: customerPhone,
      line1: customer?.address?.line1 || '100 Feet Road, Indiranagar',
      line2: customer?.address?.line2 || 'Near Metro Station',
      city: customer?.city || store?.address?.city || 'Bengaluru',
      state: customer?.state || store?.address?.state || 'Karnataka',
      pincode: customer?.pincode || '560038',
      country: 'India',
    };

    const rawPricing = product.pricing || {};
    const dealActive = Boolean(rawPricing.deal?.isActive && rawPricing.dealPrice);
    const unitSelling = Number(rawPricing.sellingPrice ?? rawPricing.mrp ?? 199900);
    const unitMrp = Number(rawPricing.mrp ?? unitSelling);
    const unitApplicable = Number(dealActive ? rawPricing.dealPrice : unitSelling);
    const discountPerUnit = Math.max(0, unitMrp - unitApplicable);
    const lineTotal = unitApplicable * quantity;
    const taxAmount = Math.round((lineTotal * 0.18) / 1.18);
    const now = new Date();

    const orderNumber = `ORD-${Date.now().toString().slice(-6)}-${Math.floor(1000 + Math.random() * 9000)}`;
    const order = await Order.create({
      orderNumber,
      userId: customerId,
      customerEmail,
      customerName,
      shippingAddress,
      billingAddress: shippingAddress,
      items: [
        {
          productId: String(product._id),
          variantId: null,
          name: product.name,
          sku: product.sku || 'FRN-STR-004',
          image: product.images?.[0]?.url || '',
          categoryId: product.category ? String(product.category) : undefined,
          categoryName: product.categoryName || 'Furniture',
          subcategoryId: product.subcategoryId || undefined,
          subcategoryName: product.subcategoryName || undefined,
          sellerId: resolvedSellerId,
          sellerName: resolvedSellerName,
          storeId: resolvedSellerId,
          storeName: resolvedSellerName,
          itemStatus: 'packed',
          sellerAcceptanceStatus: 'accepted',
          sellerAcceptedAt: now.toISOString(),
          quantity,
          unitMrp,
          unitSellingPrice: unitSelling,
          unitApplicablePrice: unitApplicable,
          discount: discountPerUnit,
          taxRate: 18,
          taxAmount,
          lineTotal,
        },
      ],
      pricing: {
        subtotal: lineTotal,
        couponDiscount: 0,
        shippingCharge: 0,
        tax: taxAmount,
        grandTotal: lineTotal,
        walletAmountPaid: 0,
        gatewayAmount: lineTotal,
      },
      paymentStatus: 'paid',
      fulfilmentStatus: 'packed',
      sellerAcceptanceStatus: 'accepted',
      sellerAcceptedAt: now,
      paymentMethod: 'Razorpay (Admin Rider Test)',
      paymentReference: `PAY-TEST-${Date.now().toString().slice(-8)}`,
      statusHistory: [
        {
          status: 'confirmed',
          changedBy: req.user?.email || 'Admin Rider Test',
          changedAt: now.toISOString(),
          note: 'Test order payment approved (paid).',
        },
        {
          status: 'packed',
          changedBy: `${resolvedSellerName} (${resolvedSellerId})`,
          changedAt: now.toISOString(),
          note: 'Store approved, packed, and marked ready for rider pickup.',
        },
      ],
    });

    await distributeOrderCommissions(order).catch((err) => {
      log.error({ err, orderId: order._id, orderNumber: order.orderNumber }, 'Failed to distribute commission on admin test order');
    });

    const assignment = await createAssignmentForOrder({
      order,
      partner,
      mode: 'admin_assigned',
      actorLabel: req.user?.email || 'Admin Rider Test',
    });

    res.status(201).json({
      success: true,
      data: {
        order,
        assignment: assignment.toJSON(),
        partner: {
          partnerId: partner.partnerId,
          name: partner.name,
          availabilityStatus: partner.availabilityStatus,
        },
      },
      message: `Test order #${order.orderNumber} assigned to ${partner.name} (${partner.partnerId}).`,
    });
  } catch (err) {
    next(err);
  }
}

// ==========================================
// CUSTOMER TRACKING ENDPOINT
// ==========================================

/**
 * GET /api/v1/orders/:id/delivery
 * Returns live delivery status, rider info, and the 4-digit delivery OTP for the order owner.
 */
export async function getCustomerOrderDelivery(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const order = await Order.findOne(getOrderQuery(req.params.id))
      .select('_id userId deliveryDetails')
      .lean();
    if (!order) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found.' } });
      return;
    }

    if (req.user && req.user.role === 'customer' && order.userId !== req.user.userId) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }

    const [activeAssignment, latestAssignment] = await Promise.all([
      DeliveryAssignment.findOne({
        orderId: String(order._id),
        status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
      }).lean<IDeliveryAssignment | null>(),
      DeliveryAssignment.findOne({ orderId: String(order._id) })
        .sort({ createdAt: -1 })
        .lean<IDeliveryAssignment | null>(),
    ]);
    const assignment = activeAssignment || latestAssignment;
    if (!assignment) {
      res.json({ success: true, data: order.deliveryDetails || null });
      return;
    }

    res.json({
      success: true,
      data: buildOrderDeliverySnapshot(assignment),
    });
  } catch (err) {
    next(err);
  }
}
