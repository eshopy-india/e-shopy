import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import type {
  CarrierOrderStatus,
  CarrierPackageCategory,
  CarrierQuoteOption,
  CarrierVehicleOptionKey,
  CarrierVehicleRateConfig,
  DeliveryStopLocation,
} from '@ornate/types';
import { CarrierOrder } from '../models/carrier-order.model.js';
import { DeliveryAssignment } from '../models/delivery-assignment.model.js';
import { getDeliverySettings, updateDeliverySettings } from '../models/delivery-settings.model.js';
import { ACTIVE_DELIVERY_STATUSES, calculateHaversineKm, generateDeliveryOtp } from '../domain/delivery-lifecycle.js';
import {
  ACTIVE_CARRIER_STATUSES,
  CARRIER_PACKAGE_CATEGORIES,
  CARRIER_VEHICLE_KEYS,
  calculateCarrierFare,
  canTransitionCarrier,
  isCarrierOrderStatus,
  isCarrierVehicleKey,
  mergeCarrierRates,
  normalizeIndianPhoneDigits,
} from '../domain/carrier-lifecycle.js';
import {
  cancelActiveAssignmentForCarrierOrder,
  createAssignmentForCarrierOrder,
  fetchEligibleCarrierPartners,
  getAuthDbForCarrier,
  getCarrierOrderQuery,
  syncCarrierOrderDeliveryDetails,
  tryAutoAssignCarrierOrder,
} from '../services/carrier-dispatch.service.js';
import { geocodeStopLocation, isBroadCountryCentroid } from '../utils/geocode.js';
import { buildDateRangeCondition } from '../utils/date-filter.js';
import { createLogger } from '@ornate/logger';

const log = createLogger('carrier-controller');

async function resolveStopCoords(
  stop: Partial<DeliveryStopLocation>,
): Promise<DeliveryStopLocation> {
  const normalized: DeliveryStopLocation = {
    name: String(stop.name || '').trim(),
    phone: String(stop.phone || '').trim(),
    line1: String(stop.line1 || '').trim(),
    line2: stop.line2 ? String(stop.line2).trim() : '',
    city: String(stop.city || '').trim(),
    state: stop.state ? String(stop.state).trim() : '',
    pincode: String(stop.pincode || '').trim(),
    lat:
      typeof stop.lat === 'number' && Number.isFinite(stop.lat) && !isBroadCountryCentroid(stop.lat, stop.lng)
        ? stop.lat
        : undefined,
    lng:
      typeof stop.lng === 'number' && Number.isFinite(stop.lng) && !isBroadCountryCentroid(stop.lat, stop.lng)
        ? stop.lng
        : undefined,
  };

  if (typeof normalized.lat !== 'number' || typeof normalized.lng !== 'number') {
    const geo = await geocodeStopLocation(normalized, { timeoutMs: 1400, maxQueries: 3 });
    if (geo) {
      normalized.lat = geo.lat;
      normalized.lng = geo.lng;
    }
  }
  return normalized;
}

async function computeRoadDistanceAndEta(
  pickup: DeliveryStopLocation,
  drop: DeliveryStopLocation,
): Promise<{ distanceKm: number; estimatedDurationMin: number }> {
  if (
    typeof pickup.lat === 'number' &&
    typeof pickup.lng === 'number' &&
    typeof drop.lat === 'number' &&
    typeof drop.lng === 'number'
  ) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      const url = `https://router.project-osrm.org/route/v1/driving/${pickup.lng},${pickup.lat};${drop.lng},${drop.lat}?overview=false`;
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (resp.ok) {
        const json = (await resp.json()) as {
          routes?: Array<{ distance?: number; duration?: number }>;
        };
        const route = json?.routes?.[0];
        if (typeof route?.distance === 'number' && route.distance > 0) {
          const distanceKm = Math.max(0.5, Number((route.distance / 1000).toFixed(1)));
          const estimatedDurationMin = Math.max(8, Math.round((route.duration || 0) / 60) + 6);
          return { distanceKm, estimatedDurationMin };
        }
      }
    } catch {
      // Fallback to Haversine below
    }

    const crowKm = calculateHaversineKm(pickup.lat, pickup.lng, drop.lat, drop.lng);
    if (typeof crowKm === 'number') {
      const roadKm = Math.max(0.8, Number((crowKm * 1.25).toFixed(1)));
      const eta = Math.max(10, Math.round(roadKm * 3.2) + 6);
      return { distanceKm: roadKm, estimatedDurationMin: eta };
    }
  }

  return { distanceKm: 5, estimatedDurationMin: 24 };
}

/**
 * POST /api/v1/carrier/quote
 * Public/Customer route: computes distance, ETA, fare per vehicle, and nearby online rider availability.
 */
export async function getCarrierQuote(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawPickup = (req.body?.pickupLocation || {}) as Partial<DeliveryStopLocation>;
    const rawDrop = (req.body?.dropLocation || {}) as Partial<DeliveryStopLocation>;

    const [pickup, drop, settings] = await Promise.all([
      resolveStopCoords(rawPickup),
      resolveStopCoords(rawDrop),
      getDeliverySettings(),
    ]);

    const { distanceKm, estimatedDurationMin } = await computeRoadDistanceAndEta(pickup, drop);
    const carrierRates = mergeCarrierRates(settings.carrierRates);

    const allMatchedVehicles = Array.from(
      new Set(CARRIER_VEHICLE_KEYS.flatMap((k) => carrierRates[k].matchedPartnerVehicles)),
    );
    const { candidates } = await fetchEligibleCarrierPartners({
      matchedPartnerVehicles: allMatchedVehicles,
      pickupLocation: pickup,
      maxRadiusKm: settings.maxAutoAssignRadiusKm,
    });

    const vehicles: CarrierQuoteOption[] = CARRIER_VEHICLE_KEYS.filter(
      (k) => carrierRates[k]?.enabled !== false,
    ).map((vehicleKey) => {
      const rate = carrierRates[vehicleKey];
      const fare = calculateCarrierFare({ rate, distanceKm });
      const matchedSet = new Set(rate.matchedPartnerVehicles);
      const matchingOnline = candidates.filter(
        (c) =>
          c.isOnline &&
          !c.isBusy &&
          c.withinRadius &&
          matchedSet.has(c.partner.vehicleType || 'bike'),
      );
      const nearestKm = matchingOnline[0]?.distanceKm;
      const etaAdjustment =
        vehicleKey === 'two_wheeler' ? 0 : vehicleKey === 'car' ? 3 : vehicleKey === 'three_wheeler' ? 4 : 7;

      return {
        vehicleKey,
        label: rate.label,
        subtitle: rate.subtitle,
        capacityKg: rate.capacityKg,
        dimensionsLabel: rate.dimensionsLabel,
        matchedPartnerVehicles: rate.matchedPartnerVehicles,
        distanceKm,
        etaMinutes: estimatedDurationMin + etaAdjustment,
        nearbyRidersCount: matchingOnline.length,
        nearestRiderKm: nearestKm,
        baseFarePaise: fare.baseFarePaise,
        distanceFarePaise: fare.distanceFarePaise,
        gstPaise: fare.gstPaise,
        totalFarePaise: fare.totalFarePaise,
      };
    });

    res.json({
      success: true,
      data: {
        distanceKm,
        estimatedDurationMin,
        pickupLocation: pickup,
        dropLocation: drop,
        vehicles,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/carrier/orders
 * Creates a Carrier booking (Razorpay + Wallet only) and auto-assigns nearest matching rider when paid.
 */
const PAYMENT_PENDING_EXPIRY_MS = 30 * 60 * 1000;

async function refundCarrierWalletAndCancelDraft(
  carrierOrder: any,
  reason: string,
  actor: string,
): Promise<void> {
  const now = new Date();
  await cancelActiveAssignmentForCarrierOrder(carrierOrder, reason, actor);

  if (carrierOrder.pricing?.walletAmountPaidPaise > 0 && carrierOrder.paymentStatus !== 'refunded') {
    try {
      const authDb = getAuthDbForCarrier();
      const isObjId = mongoose.Types.ObjectId.isValid(carrierOrder.userId);
      const customer = await authDb.collection('customers').findOneAndUpdate(
        isObjId ? { _id: new mongoose.Types.ObjectId(carrierOrder.userId) } : { userId: carrierOrder.userId },
        { $inc: { walletBalance: carrierOrder.pricing.walletAmountPaidPaise } },
        { returnDocument: 'after' },
      );
      if (customer) {
        const newBal = Number((customer.walletBalance ?? customer.value?.walletBalance) ?? 0);
        await authDb.collection('wallettransactions').insertOne({
          transactionId: `txn_crr_ref_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          userId: String(customer._id || carrierOrder.userId),
          type: 'credit',
          category: 'carrier_refund',
          amount: carrierOrder.pricing.walletAmountPaidPaise,
          amountRupees: Number((carrierOrder.pricing.walletAmountPaidPaise / 100).toFixed(2)),
          balanceAfter: newBal,
          balanceAfterRupees: Number((newBal / 100).toFixed(2)),
          status: 'success',
          referenceId: carrierOrder.bookingCode,
          description: `Wallet refund for cancelled Carrier #${carrierOrder.bookingCode}`,
          createdAt: now,
          updatedAt: now,
        });
      }
    } catch (refundErr) {
      log.error({ refundErr, bookingCode: carrierOrder.bookingCode }, 'Carrier wallet refund failed');
    }
  }

  carrierOrder.status = 'cancelled';
  carrierOrder.cancellationReason = reason;
  carrierOrder.cancelledBy = actor;
  carrierOrder.cancelledAt = now;
  carrierOrder.paymentStatus =
    carrierOrder.paymentStatus === 'paid' || carrierOrder.pricing?.walletAmountPaidPaise > 0
      ? 'refunded'
      : 'failed';
  carrierOrder.trackingHistory.push({
    status: 'cancelled',
    note: reason,
    changedBy: actor,
    timestamp: now.toISOString(),
  });
  carrierOrder.statusHistory.push({
    status: 'cancelled',
    changedBy: actor,
    changedAt: now.toISOString(),
    note: reason,
  });

  await carrierOrder.save();
}

async function expireStalePendingCarrierDrafts(userId: string): Promise<void> {
  const cutoff = new Date(Date.now() - PAYMENT_PENDING_EXPIRY_MS);
  const staleDrafts = await CarrierOrder.find({
    userId,
    status: 'payment_pending',
    createdAt: { $lt: cutoff },
  });
  for (const draft of staleDrafts) {
    await refundCarrierWalletAndCancelDraft(
      draft,
      'Unpaid Carrier booking draft expired after 30 minutes without payment',
      'System',
    );
  }
}

export async function createCarrierBooking(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Please sign in to book E-Shopy Carrier.' },
      });
      return;
    }

    await expireStalePendingCarrierDrafts(userId).catch(() => undefined);

    const existingPending = await CarrierOrder.findOne({
      userId,
      status: 'payment_pending',
    })
      .sort({ createdAt: -1 })
      .lean();
    if (existingPending) {
      res.status(409).json({
        success: false,
        data: { ...existingPending, id: String(existingPending._id) },
        error: {
          code: 'PENDING_PAYMENT_EXISTS',
          message: `You already have an unpaid Carrier booking (#${existingPending.bookingCode}). Complete its payment or cancel it first.`,
        },
      });
      return;
    }

    const {
      vehicleKey,
      pickupLocation: rawPickup,
      dropLocation: rawDrop,
      packageInfo: rawPackage,
      walletAmountToUse = 0,
      paymentMode = 'razorpay',
    } = req.body || {};

    if (!isCarrierVehicleKey(vehicleKey)) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_VEHICLE', message: 'Select a valid Carrier vehicle type.' },
      });
      return;
    }

    if (String(paymentMode).toLowerCase() === 'cod') {
      res.status(422).json({
        success: false,
        error: {
          code: 'PAYMENT_METHOD_NOT_SUPPORTED',
          message: 'E-Shopy Carrier supports Online (Razorpay) and Wallet payments only.',
        },
      });
      return;
    }

    const pickup = await resolveStopCoords(rawPickup || {});
    const drop = await resolveStopCoords(rawDrop || {});

    if (!pickup.name || !pickup.phone || !pickup.line1 || !pickup.city || !pickup.pincode) {
      res.status(422).json({
        success: false,
        error: {
          code: 'INVALID_PICKUP',
          message: 'Complete pickup sender name, phone, street address, city, and pincode.',
        },
      });
      return;
    }

    const receiverDigits = normalizeIndianPhoneDigits(drop.phone);
    if (!drop.name || receiverDigits.length !== 10 || !drop.line1 || !drop.city || !drop.pincode) {
      res.status(422).json({
        success: false,
        error: {
          code: 'INVALID_DROP',
          message: 'Complete receiver name, 10-digit phone number, delivery address, city, and pincode.',
        },
      });
      return;
    }
    drop.phone = receiverDigits;

    const categoryRaw = String(rawPackage?.category || 'other').toLowerCase();
    const category: CarrierPackageCategory = (
      CARRIER_PACKAGE_CATEGORIES as readonly string[]
    ).includes(categoryRaw)
      ? (categoryRaw as CarrierPackageCategory)
      : 'other';
    const description = String(rawPackage?.description || '').trim();
    if (!description) {
      res.status(422).json({
        success: false,
        error: {
          code: 'PACKAGE_DESCRIPTION_REQUIRED',
          message: 'Describe the gift, product, or parcel you are sending.',
        },
      });
      return;
    }

    const settings = await getDeliverySettings();
    const carrierRates = mergeCarrierRates(settings.carrierRates);
    const rate = carrierRates[vehicleKey];
    if (!rate || rate.enabled === false) {
      res.status(422).json({
        success: false,
        error: { code: 'VEHICLE_DISABLED', message: 'Selected vehicle is currently unavailable.' },
      });
      return;
    }

    const { distanceKm, estimatedDurationMin } = await computeRoadDistanceAndEta(pickup, drop);
    const fare = calculateCarrierFare({ rate, distanceKm });

    const bookingCode = `CRR-${Date.now().toString().slice(-6)}-${Math.floor(1000 + Math.random() * 9000)}`;
    const pickupOtp = generateDeliveryOtp();
    const customerEmail =
      req.user?.email || `${normalizeIndianPhoneDigits(pickup.phone) || 'customer'}@customer.eshopy.biz`;
    const customerName = pickup.name || req.user?.email || 'Customer';

    // Atomic wallet deduction if requested
    const requestedWallet = Math.max(0, Math.round(Number(walletAmountToUse || 0)));
    let walletAmountPaidPaise = 0;
    let isFullyPaidByWallet = false;

    if (requestedWallet > 0) {
      try {
        const authDb = getAuthDbForCarrier();
        const isObjId = mongoose.Types.ObjectId.isValid(userId);
        const customer = await authDb.collection('customers').findOne({
          $or: [
            ...(isObjId ? [{ _id: new mongoose.Types.ObjectId(userId) }] : []),
            { userId },
            { customerId: userId },
            { email: customerEmail.toLowerCase() },
          ],
        });

        if (customer && (customer.walletBalance || 0) > 0) {
          const actualDeduction = Math.min(
            requestedWallet,
            Number(customer.walletBalance || 0),
            fare.totalFarePaise,
          );
          if (actualDeduction > 0) {
            const updateResult = await authDb.collection('customers').findOneAndUpdate(
              { _id: customer._id, walletBalance: { $gte: actualDeduction } },
              { $inc: { walletBalance: -actualDeduction } },
              { returnDocument: 'after' },
            );
            if (updateResult) {
              walletAmountPaidPaise = actualDeduction;
              const newBal = Number(
                (updateResult.walletBalance ?? updateResult.value?.walletBalance) ?? 0,
              );
              await authDb.collection('wallettransactions').insertOne({
                transactionId: `txn_crr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                userId: String(customer._id),
                customerId: customer.customerId || customer.customer_id,
                type: 'debit',
                category: 'carrier_booking',
                amount: actualDeduction,
                amountRupees: Number((actualDeduction / 100).toFixed(2)),
                balanceAfter: newBal,
                balanceAfterRupees: Number((newBal / 100).toFixed(2)),
                status: 'success',
                referenceId: bookingCode,
                description: `Payment for E-Shopy Carrier #${bookingCode}`,
                metadata: { bookingCode },
                createdAt: new Date(),
                updatedAt: new Date(),
              });
              if (walletAmountPaidPaise >= fare.totalFarePaise) {
                isFullyPaidByWallet = true;
              }
            }
          }
        }
      } catch (walletErr) {
        log.error({ walletErr, userId, bookingCode }, 'Carrier wallet deduction failed');
      }
    }

    const gatewayAmountPaise = Math.max(0, fare.totalFarePaise - walletAmountPaidPaise);
    const effectivePaymentMethod = isFullyPaidByWallet
      ? 'Wallet'
      : walletAmountPaidPaise > 0
        ? 'Razorpay + Wallet'
        : 'Razorpay';

    const initialStatus: CarrierOrderStatus = isFullyPaidByWallet
      ? 'searching_rider'
      : 'payment_pending';
    const nowIso = new Date().toISOString();

    const carrierOrder = await CarrierOrder.create({
      bookingCode,
      userId,
      customerEmail,
      customerName,
      customerPhone: normalizeIndianPhoneDigits(pickup.phone) || pickup.phone,
      vehicleKey,
      vehicleLabel: rate.label,
      matchedPartnerVehicles: rate.matchedPartnerVehicles,
      pickupLocation: pickup,
      dropLocation: drop,
      packageInfo: {
        category,
        description,
        weightLabel: String(rawPackage?.weightLabel || 'Up to 5 kg').trim(),
        isFragile: Boolean(rawPackage?.isFragile),
        deliveryInstructions: rawPackage?.deliveryInstructions
          ? String(rawPackage.deliveryInstructions).trim()
          : undefined,
        declaredValuePaise:
          typeof rawPackage?.declaredValuePaise === 'number' && rawPackage.declaredValuePaise > 0
            ? Math.round(rawPackage.declaredValuePaise)
            : undefined,
      },
      distanceKm,
      estimatedDurationMin,
      pricing: {
        baseFarePaise: fare.baseFarePaise,
        distanceFarePaise: fare.distanceFarePaise,
        gstPaise: fare.gstPaise,
        grandTotalPaise: fare.totalFarePaise,
        walletAmountPaidPaise,
        gatewayAmountPaise,
        riderPayoutPaise: fare.riderPayoutPaise,
      },
      paymentStatus: isFullyPaidByWallet ? 'paid' : 'pending',
      paymentMethod: effectivePaymentMethod,
      status: initialStatus,
      pickupOtp,
      pickupOtpVerified: false,
      deliveryOtpVerified: false,
      trackingHistory: [
        {
          status: initialStatus,
          note: isFullyPaidByWallet
            ? 'Booking paid via Wallet. Searching for nearest available rider.'
            : 'Booking created. Awaiting Razorpay payment confirmation.',
          changedBy: customerName,
          timestamp: nowIso,
        },
      ],
      statusHistory: [
        {
          status: initialStatus,
          changedBy: customerName,
          changedAt: nowIso,
          note: isFullyPaidByWallet
            ? `Paid in full via Wallet (₹${(walletAmountPaidPaise / 100).toFixed(2)}).`
            : 'Carrier booking initialized, awaiting online payment.',
        },
      ],
    });

    let autoAssignResult: { assigned: boolean; reason?: string } | null = null;
    if (isFullyPaidByWallet) {
      autoAssignResult = await tryAutoAssignCarrierOrder(carrierOrder, {
        actorLabel: 'Carrier Auto-Assign (Wallet Paid)',
      }).catch((err) => {
        log.warn({ err, bookingCode }, 'Non-blocking carrier auto-assign failed');
        return { assigned: false, reason: 'AUTO_ASSIGN_ERROR' };
      });
    }

    const freshOrder = await CarrierOrder.findById(carrierOrder._id);
    res.status(201).json({
      success: true,
      data: freshOrder || carrierOrder,
      autoAssigned: Boolean(autoAssignResult?.assigned),
      message: isFullyPaidByWallet
        ? autoAssignResult?.assigned
          ? 'Booking confirmed and closest rider assigned!'
          : 'Booking confirmed! Searching for the nearest rider.'
        : 'Booking created. Complete payment via Razorpay to dispatch a rider.',
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/carrier/orders
 * Lists authenticated customer's Carrier bookings.
 */
export async function listMyCarrierBookings(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } });
      return;
    }

    await expireStalePendingCarrierDrafts(userId).catch(() => undefined);

    const items = await CarrierOrder.find({ userId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    res.json({
      success: true,
      data: {
        items: items.map((doc) => ({ ...doc, id: String(doc._id) })),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/carrier/orders/:id
 * Returns full Carrier booking details with live assignment tracking.
 */
export async function getCarrierBookingById(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.user?.userId;
    const isAdmin = ['super_admin', 'admin', 'order_manager', 'support', 'finance_manager'].includes(
      req.user?.role || '',
    );

    const carrierOrder = await CarrierOrder.findOne(getCarrierOrderQuery(req.params.id)).lean();
    if (!carrierOrder) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Carrier booking not found.' } });
      return;
    }

    if (!isAdmin && carrierOrder.userId !== userId) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }

    const activeAssignment = await DeliveryAssignment.findOne({
      orderId: String(carrierOrder._id),
      status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
    })
      .select('assignmentCode status lastKnownLocation pickupLocation dropLocation partnerName partnerPhone vehicleType vehicleNumber pickupOtpVerified trackingHistory')
      .lean();

    res.json({
      success: true,
      data: {
        ...carrierOrder,
        id: String(carrierOrder._id),
        activeAssignment: activeAssignment
          ? {
              ...activeAssignment,
              id: String(activeAssignment._id),
            }
          : null,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/carrier/orders/:id/verify-pickup-otp
 * Sender verifies the 4-digit Pickup OTP shown by the rider to unlock transit & receiver drop address.
 */
export async function verifyCarrierPickupOtp(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.user?.userId;
    const submittedOtp = String(req.body?.otp ?? '').replace(/\D/g, '').trim();
    if (submittedOtp.length !== 4) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_OTP_FORMAT', message: 'Enter the 4-digit Pickup OTP shown on your rider’s screen.' },
      });
      return;
    }

    const carrierOrder = await CarrierOrder.findOne(getCarrierOrderQuery(req.params.id));
    if (!carrierOrder) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Carrier booking not found.' } });
      return;
    }

    if (carrierOrder.userId !== userId) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only the sender can verify pickup handover.' } });
      return;
    }

    if (['cancelled', 'delivered', 'failed'].includes(carrierOrder.status)) {
      res.status(409).json({
        success: false,
        error: { code: 'INVALID_STATE', message: `Cannot verify pickup in '${carrierOrder.status}' state.` },
      });
      return;
    }

    const assignment = await DeliveryAssignment.findOne({
      orderId: String(carrierOrder._id),
      status: { $in: [...ACTIVE_DELIVERY_STATUSES] },
    });

    if (!assignment) {
      res.status(404).json({
        success: false,
        error: { code: 'NO_ACTIVE_ASSIGNMENT', message: 'No active rider is assigned yet.' },
      });
      return;
    }

    if (assignment.status === 'assigned') {
      res.status(409).json({
        success: false,
        error: { code: 'RIDER_NOT_ACCEPTED', message: 'Wait for the rider to accept the booking first.' },
      });
      return;
    }

    if (assignment.pickupOtpVerified || ['picked_up', 'in_transit', 'arrived_customer', 'delivered'].includes(assignment.status)) {
      res.status(409).json({
        success: false,
        error: { code: 'ALREADY_PICKED_UP', message: 'Pickup handover has already been confirmed.' },
      });
      return;
    }

    const expectedOtp = String(assignment.pickupOtp || carrierOrder.pickupOtp || '').replace(/\D/g, '').trim();
    if (!expectedOtp || submittedOtp !== expectedOtp) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_PICKUP_OTP', message: 'Incorrect 4-digit Pickup OTP. Check the code on the rider’s app.' },
      });
      return;
    }

    const now = new Date();
    const actor = carrierOrder.customerName || 'Sender';
    assignment.pickupOtpVerified = true;
    assignment.pickupOtpVerifiedAt = now;
    assignment.pickupOtpVerifiedBy = actor;
    assignment.arrivedPickupAt = assignment.arrivedPickupAt || now;
    assignment.pickedUpAt = now;
    assignment.status = 'picked_up';
    assignment.trackingHistory.push({
      status: 'picked_up',
      note: `Pickup OTP verified by sender (${actor}); parcel handed over to ${assignment.partnerName}`,
      changedBy: actor,
      timestamp: now.toISOString(),
    });

    carrierOrder.pickupOtpVerified = true;
    carrierOrder.pickupOtpVerifiedAt = now;
    carrierOrder.status = 'picked_up';
    syncCarrierOrderDeliveryDetails(carrierOrder, assignment);
    carrierOrder.trackingHistory.push({
      status: 'picked_up',
      note: `Sender confirmed handover to ${assignment.partnerName}. In transit to receiver.`,
      changedBy: actor,
      timestamp: now.toISOString(),
    });
    carrierOrder.statusHistory.push({
      status: 'picked_up',
      changedBy: actor,
      changedAt: now.toISOString(),
      note: 'Pickup OTP verified by sender.',
    });

    await Promise.all([assignment.save(), carrierOrder.save()]);

    res.json({
      success: true,
      data: carrierOrder,
      message: 'Pickup handover verified! Your parcel is now on the way.',
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/carrier/orders/:id/cancel
 * Customer cancels booking before pickup; refunds wallet portion if applicable.
 */
export async function cancelCarrierBooking(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.user?.userId;
    const carrierOrder = await CarrierOrder.findOne(getCarrierOrderQuery(req.params.id));
    if (!carrierOrder) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Carrier booking not found.' } });
      return;
    }

    if (carrierOrder.userId !== userId) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }

    if (['picked_up', 'in_transit', 'arrived_drop', 'delivered'].includes(carrierOrder.status)) {
      res.status(409).json({
        success: false,
        error: {
          code: 'CANNOT_CANCEL_AFTER_PICKUP',
          message: 'Parcel has already been picked up and cannot be cancelled directly.',
        },
      });
      return;
    }

    if (carrierOrder.status === 'cancelled') {
      res.json({ success: true, data: carrierOrder, message: 'Booking already cancelled.' });
      return;
    }

    const reason = String(req.body?.reason || 'Cancelled by customer').trim();
    const actor = carrierOrder.customerName || 'Customer';

    await refundCarrierWalletAndCancelDraft(carrierOrder, reason, actor);
    res.json({ success: true, data: carrierOrder, message: 'Carrier booking cancelled.' });
  } catch (err) {
    next(err);
  }
}

// ==========================================
// ADMIN CARRIER MANAGEMENT ENDPOINTS
// ==========================================

export async function adminListCarrierOrders(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const status = String(req.query.status || '').trim();
    const vehicleKey = String(req.query.vehicleKey || '').trim();
    const paymentStatus = String(req.query.paymentStatus || '').trim();
    const search = String(req.query.search || '').trim();
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 100)));

    const filter: Record<string, unknown> = {};
    if (status && status !== 'all' && isCarrierOrderStatus(status)) {
      filter.status = status;
    } else if (!status || status === 'all') {
      filter.status = { $ne: 'payment_pending' };
    }
    if (vehicleKey && vehicleKey !== 'all' && isCarrierVehicleKey(vehicleKey)) {
      filter.vehicleKey = vehicleKey;
    }
    if (paymentStatus && paymentStatus !== 'all') {
      filter.paymentStatus = paymentStatus;
    }
    const dateCond = buildDateRangeCondition(
      req.query.dateFrom ?? req.query.startDate,
      req.query.dateTo ?? req.query.endDate,
    );
    if (dateCond) {
      filter.createdAt = dateCond;
    }
    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { bookingCode: regex },
        { customerName: regex },
        { customerPhone: regex },
        { 'pickupLocation.name': regex },
        { 'pickupLocation.phone': regex },
        { 'dropLocation.name': regex },
        { 'dropLocation.phone': regex },
        { 'deliveryDetails.partnerId': regex },
        { 'deliveryDetails.partnerName': regex },
      ];
    }

    const [items, allCounts] = await Promise.all([
      CarrierOrder.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
      CarrierOrder.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            revenuePaise: {
              $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, '$pricing.grandTotalPaise', 0] },
            },
          },
        },
      ]),
    ]);

    const summary = {
      total: 0,
      paymentPending: 0,
      searchingRider: 0,
      activeInTransit: 0,
      delivered: 0,
      cancelled: 0,
      totalRevenuePaise: 0,
    };
    for (const row of allCounts as Array<{ _id: string; count: number; revenuePaise: number }>) {
      if (row._id === 'payment_pending') {
        summary.paymentPending += row.count;
        continue;
      }
      summary.total += row.count;
      summary.totalRevenuePaise += row.revenuePaise || 0;
      if (row._id === 'searching_rider') summary.searchingRider += row.count;
      if (['rider_assigned', 'rider_accepted', 'arrived_pickup', 'picked_up', 'in_transit', 'arrived_drop'].includes(row._id)) {
        summary.activeInTransit += row.count;
      }
      if (row._id === 'delivered') summary.delivered += row.count;
      if (row._id === 'cancelled' || row._id === 'failed') summary.cancelled += row.count;
    }

    res.json({
      success: true,
      data: {
        items: items.map((doc) => ({ ...doc, id: String(doc._id) })),
        summary,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function adminGetCarrierCandidates(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const carrierOrder = await CarrierOrder.findOne(getCarrierOrderQuery(req.params.id)).lean();
    if (!carrierOrder) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Carrier booking not found.' } });
      return;
    }

    const { candidates } = await fetchEligibleCarrierPartners({
      matchedPartnerVehicles: carrierOrder.matchedPartnerVehicles,
      pickupLocation: carrierOrder.pickupLocation,
      maxRadiusKm: 100,
    });

    res.json({
      success: true,
      data: {
        bookingCode: carrierOrder.bookingCode,
        vehicleKey: carrierOrder.vehicleKey,
        vehicleLabel: carrierOrder.vehicleLabel,
        pickupLocation: carrierOrder.pickupLocation,
        candidates: candidates.map((c) => ({
          id: String(c.partner._id),
          partnerId: c.partner.partnerId,
          name: c.partner.name,
          mobileNumber: c.partner.mobileNumber,
          vehicleType: c.partner.vehicleType || 'bike',
          vehicleNumber: c.partner.vehicleNumber || '',
          availabilityStatus: c.partner.availabilityStatus || 'offline',
          rating: c.partner.rating ?? 5,
          totalDeliveries: c.partner.totalDeliveries ?? 0,
          distanceKm: c.distanceKm,
          isOnline: c.isOnline,
          isBusy: c.isBusy,
          busyOrderNumber: c.busyOrderNumber,
          isGpsFresh: c.isFresh,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function adminAssignCarrierRider(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const requestedPartnerId = String(req.body?.partnerId || '').trim();
    if (!requestedPartnerId) {
      res.status(422).json({ success: false, error: { code: 'PARTNER_REQUIRED', message: 'partnerId is required.' } });
      return;
    }

    const carrierOrder = await CarrierOrder.findOne(getCarrierOrderQuery(req.params.id));
    if (!carrierOrder) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Carrier booking not found.' } });
      return;
    }

    if (['delivered', 'cancelled', 'failed'].includes(carrierOrder.status)) {
      res.status(409).json({
        success: false,
        error: { code: 'TERMINAL_STATE', message: `Cannot assign rider in '${carrierOrder.status}' status.` },
      });
      return;
    }

    const authDb = getAuthDbForCarrier();
    const partner = await authDb.collection('delivery_partners').findOne({
      $or: [
        { partnerId: requestedPartnerId },
        ...(mongoose.Types.ObjectId.isValid(requestedPartnerId)
          ? [{ _id: new mongoose.Types.ObjectId(requestedPartnerId) }]
          : []),
      ],
    });

    if (!partner) {
      res.status(404).json({ success: false, error: { code: 'PARTNER_NOT_FOUND', message: 'Rider not found.' } });
      return;
    }

    const actor = req.user?.email || 'Admin';
    await cancelActiveAssignmentForCarrierOrder(
      carrierOrder,
      `Reassigned by ${actor}`,
      actor,
    );

    const assignment = await createAssignmentForCarrierOrder({
      carrierOrder,
      partner: partner as any,
      actorLabel: actor,
      checkPartnerBusy: true,
    });

    res.json({
      success: true,
      data: {
        carrierOrder,
        assignment,
      },
      message: `Assigned ${partner.name} (${partner.partnerId}) to ${carrierOrder.bookingCode}.`,
    });
  } catch (err: any) {
    if (err?.statusCode) {
      res.status(err.statusCode).json({
        success: false,
        error: { code: err.code || 'ASSIGN_FAILED', message: err.message },
      });
      return;
    }
    next(err);
  }
}

export async function adminAutoAssignCarrierOrders(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const pendingOrders = await CarrierOrder.find({
      paymentStatus: 'paid',
      status: 'searching_rider',
    }).sort({ createdAt: 1 });

    const busyPartnerIds = new Set<string>();
    let assignedCount = 0;
    const failures: Array<{ bookingCode: string; reason: string }> = [];

    for (const order of pendingOrders) {
      const result = await tryAutoAssignCarrierOrder(order, {
        actorLabel: 'Admin Batch Carrier Auto-Assign',
        busyPartnerIds,
      });
      if (result.assigned) {
        assignedCount++;
      } else {
        failures.push({ bookingCode: order.bookingCode, reason: result.reason || 'UNAVAILABLE' });
      }
    }

    res.json({
      success: true,
      data: {
        processed: pendingOrders.length,
        assignedCount,
        failures,
      },
      message: `Auto-assigned ${assignedCount} of ${pendingOrders.length} pending Carrier booking(s).`,
    });
  } catch (err) {
    next(err);
  }
}

export async function adminUpdateCarrierStatus(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { status, note } = req.body || {};
    if (!isCarrierOrderStatus(status)) {
      res.status(422).json({ success: false, error: { code: 'INVALID_STATUS', message: 'Invalid Carrier status.' } });
      return;
    }

    const carrierOrder = await CarrierOrder.findOne(getCarrierOrderQuery(req.params.id));
    if (!carrierOrder) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Carrier booking not found.' } });
      return;
    }

    if (!canTransitionCarrier(carrierOrder.status, status)) {
      res.status(409).json({
        success: false,
        error: {
          code: 'INVALID_TRANSITION',
          message: `Cannot move Carrier booking from '${carrierOrder.status}' to '${status}'.`,
        },
      });
      return;
    }

    const actor = req.user?.email || 'Admin';
    const now = new Date();
    if (status === 'cancelled' || status === 'failed') {
      await cancelActiveAssignmentForCarrierOrder(
        carrierOrder,
        String(note || `Marked ${status} by ${actor}`),
        actor,
      );
      carrierOrder.cancelledBy = actor;
      carrierOrder.cancelledAt = now;
      carrierOrder.cancellationReason = String(note || `Marked ${status} by Admin`);
    }

    carrierOrder.status = status;
    if (status === 'delivered') carrierOrder.deliveredAt = now;
    carrierOrder.statusHistory.push({
      status,
      changedBy: actor,
      changedAt: now.toISOString(),
      note: String(note || `Status updated to ${status.replace(/_/g, ' ')} by ${actor}`),
    });
    carrierOrder.trackingHistory.push({
      status,
      note: String(note || `Admin updated status to ${status.replace(/_/g, ' ')}`),
      changedBy: actor,
      timestamp: now.toISOString(),
    });

    await carrierOrder.save();
    res.json({ success: true, data: carrierOrder, message: 'Carrier status updated.' });
  } catch (err) {
    next(err);
  }
}

export async function adminGetCarrierSettings(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const settings = await getDeliverySettings();
    res.json({
      success: true,
      data: {
        carrierRates: mergeCarrierRates(settings.carrierRates),
        maxAutoAssignRadiusKm: settings.maxAutoAssignRadiusKm,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function adminUpdateCarrierSettings(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const carrierRates = req.body?.carrierRates as
      | Partial<Record<CarrierVehicleOptionKey, Partial<CarrierVehicleRateConfig>>>
      | undefined;

    const updated = await updateDeliverySettings({
      carrierRates,
      maxAutoAssignRadiusKm: req.body?.maxAutoAssignRadiusKm,
      updatedBy: req.user?.email || 'Admin',
    });

    res.json({
      success: true,
      data: {
        carrierRates: updated.carrierRates,
        maxAutoAssignRadiusKm: updated.maxAutoAssignRadiusKm,
      },
      message: 'Carrier vehicle rates updated.',
    });
  } catch (err) {
    next(err);
  }
}
