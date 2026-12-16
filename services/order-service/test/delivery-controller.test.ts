import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { NextFunction, Request, Response } from 'express';

const mockAssignmentFindOne = vi.fn();
const mockAssignmentFind = vi.fn();
const mockAssignmentAggregate = vi.fn();
const mockAssignmentCountDocuments = vi.fn();
const mockAssignmentExists = vi.fn();
const mockWithdrawalFind = vi.fn();
const mockWithdrawalFindOne = vi.fn();
const mockWithdrawalAggregate = vi.fn();
const mockWithdrawalSave = vi.fn();
const mockOrderFindOne = vi.fn();
const mockPartnerFindOne = vi.fn();
const mockPartnerUpdateOne = vi.fn();
const mockGeocodeStopLocation = vi.fn();
const mockTriggerDeliveryOtp = vi.fn();
const mockDistributeOrderCommissions = vi.fn().mockResolvedValue(null);

vi.mock('mongoose', async (importOriginal) => {
  const actual = await importOriginal<typeof import('mongoose')>();
  return {
    ...actual,
    default: {
      ...actual.default,
      Types: actual.Types,
      connection: {
        getClient: () => ({
          db: () => ({
            collection: () => ({
              findOne: (...args: unknown[]) => mockPartnerFindOne(...args),
              updateOne: (...args: unknown[]) => mockPartnerUpdateOne(...args),
              find: () => ({ toArray: async () => [] }),
            }),
          }),
        }),
      },
    },
  };
});

vi.mock('../src/models/delivery-assignment.model.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/models/delivery-assignment.model.js')>();
  return {
    ...actual,
    DeliveryAssignment: {
      findOne: (...args: unknown[]) => mockAssignmentFindOne(...args),
      find: (...args: unknown[]) => mockAssignmentFind(...args),
      aggregate: (...args: unknown[]) => mockAssignmentAggregate(...args),
      countDocuments: (...args: unknown[]) => mockAssignmentCountDocuments(...args),
      exists: (...args: unknown[]) => mockAssignmentExists(...args),
    },
  };
});

vi.mock('../src/models/delivery-withdrawal.model.js', () => {
  class MockDeliveryWithdrawal {
    _id = '507f1f77bcf86cd799439888';
    createdAt = new Date();
    updatedAt = new Date();
    requestedAt = new Date();
    timeline: unknown[] = [];
    [key: string]: unknown;
    constructor(data: Record<string, unknown>) {
      Object.assign(this, data);
    }
    save = (...args: unknown[]) => mockWithdrawalSave(...args).then(() => this);
    static find = (...args: unknown[]) => mockWithdrawalFind(...args);
    static findOne = (...args: unknown[]) => mockWithdrawalFindOne(...args);
    static aggregate = (...args: unknown[]) => mockWithdrawalAggregate(...args);
  }
  return {
    DeliveryWithdrawal: MockDeliveryWithdrawal,
  };
});

vi.mock('../src/models/order.model.js', () => ({
  Order: {
    findOne: (...args: unknown[]) => mockOrderFindOne(...args),
  },
}));

vi.mock('../src/utils/geocode.js', () => ({
  geocodeStopLocation: (...args: unknown[]) => mockGeocodeStopLocation(...args),
  isBroadCountryCentroid: (lat?: number | null, lng?: number | null) =>
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Math.abs(lat - 22.3511148) < 0.08 &&
    Math.abs(lng - 78.6677428) < 0.08,
}));

vi.mock('../src/utils/notification.client.js', () => ({
  triggerOrderDeliveredNotification: vi.fn(),
  triggerOrderDispatchedNotification: vi.fn(),
  triggerDeliveryOtpNotification: (...args: unknown[]) => mockTriggerDeliveryOtp(...args),
}));

vi.mock('../src/utils/commission.js', () => ({
  distributeOrderCommissions: (...args: unknown[]) => mockDistributeOrderCommissions(...args),
}));

import {
  adminProcessWithdrawalRequest,
  cancelMyWithdrawalRequest,
  claimAvailableOrder,
  completeDeliveryWithPod,
  createWithdrawalRequest,
  getMyEarnings,
  isOnlinePartnerStale,
  resendDeliveryOtp,
  updateDeliveryProgress,
} from '../src/controllers/delivery.controller.js';

function createMockRes() {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  return {
    res: { status, json } as unknown as Response,
    status,
    json,
  };
}

function makeQueryResult<T>(value: T) {
  return {
    select: () => ({
      lean: async () => value,
    }),
    then: (resolve: (val: T) => void, reject: (err: unknown) => void) =>
      Promise.resolve(value).then(resolve, reject),
  };
}

function makeFindChain<T>(rows: T[]) {
  const chain = {
    select: () => chain,
    sort: () => chain,
    limit: () => chain,
    lean: async () => rows,
  };
  return chain;
}

const activePartner = {
  _id: '507f1f77bcf86cd799439011',
  partnerId: 'DLV00001',
  name: 'Ramesh',
  mobileNumber: '9876543210',
  vehicleType: 'bike',
  vehicleNumber: 'KA01AB1234',
  status: 'active',
  isActive: true,
  kycStatus: 'verified',
  availabilityStatus: 'on_delivery',
  currentLocation: { lat: 12.9716, lng: 77.5946, updatedAt: new Date().toISOString() },
};

describe('Delivery Controller: Double-Claim Guard & Fast Undelivered Transition', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPartnerFindOne.mockResolvedValue(activePartner);
    mockPartnerUpdateOne.mockResolvedValue({ acknowledged: true });
    mockGeocodeStopLocation.mockResolvedValue({ lat: 12.97, lng: 77.59 });
    mockTriggerDeliveryOtp.mockResolvedValue({ delivered: true, emailSent: true, whatsappSent: true });
    mockAssignmentFind.mockReturnValue(makeFindChain([]));
    mockAssignmentAggregate.mockResolvedValue([]);
    mockAssignmentCountDocuments.mockResolvedValue(0);
    mockWithdrawalFind.mockReturnValue(makeFindChain([]));
    mockWithdrawalAggregate.mockResolvedValue([]);
    mockWithdrawalSave.mockResolvedValue(undefined);
  });

  it('rejects claimAvailableOrder with 403 SELF_CLAIM_DISABLED since orders require admin or auto-assign', async () => {
    const req = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
      params: { orderId: 'ORD-875972-7042' },
    } as unknown as Request;
    const { res, status, json } = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await claimAvailableOrder(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({
          code: 'SELF_CLAIM_DISABLED',
        }),
      }),
    );
    expect(mockGeocodeStopLocation).not.toHaveBeenCalled();
  });

  it('blocks rider from marking picked_up until seller verifies the Pickup OTP', async () => {
    const assignmentDoc = {
      _id: '507f1f77bcf86cd799439031',
      assignmentCode: 'DLV-ASG-OTP1',
      orderId: '507f1f77bcf86cd799439032',
      orderNumber: 'ORD-875972-OTP1',
      partnerId: 'DLV00001',
      status: 'arrived_pickup',
      pickupOtp: '4829',
      pickupOtpVerified: false,
      pickupLocation: { name: 'Store', line1: 'Line 1', city: 'Bengaluru', pincode: '560040' },
      dropLocation: { name: 'Customer', line1: 'Balpa', city: 'Balpa', pincode: '574232' },
      trackingHistory: [] as unknown[],
      save: vi.fn().mockResolvedValue(undefined),
    };
    mockAssignmentFindOne.mockReturnValue(makeQueryResult(assignmentDoc));

    const req = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
      params: { id: '507f1f77bcf86cd799439031' },
      body: { status: 'picked_up', lat: 12.9716, lng: 77.5946 },
    } as unknown as Request;
    const { res, status, json } = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await updateDeliveryProgress(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({ code: 'PICKUP_OTP_NOT_VERIFIED' }),
      }),
    );
    expect(assignmentDoc.save).not.toHaveBeenCalled();
  });

  it('marks delivery failed without external geocoding and keeps availability on_delivery when another task remains', async () => {
    const assignmentDoc = {
      _id: '507f1f77bcf86cd799439033',
      assignmentCode: 'DLV-ASG-7042',
      orderId: '507f1f77bcf86cd799439044',
      orderNumber: 'ORD-875972-7042',
      partnerId: 'DLV00001',
      status: 'accepted',
      pickupLocation: { name: 'Store', line1: 'Line 1', city: 'Bengaluru', pincode: '560040' },
      dropLocation: { name: 'Customer', line1: 'Balpa', city: 'Balpa', pincode: '574232' },
      trackingHistory: [] as unknown[],
      save: vi.fn().mockResolvedValue(undefined),
      toJSON: function () {
        return { ...this, id: String(this._id) };
      },
    };
    const orderDoc = {
      _id: '507f1f77bcf86cd799439044',
      orderNumber: 'ORD-875972-7042',
      fulfilmentStatus: 'confirmed',
      statusHistory: [] as unknown[],
      markModified: vi.fn(),
      save: vi.fn().mockResolvedValue(undefined),
    };

    mockAssignmentFindOne.mockReturnValue(makeQueryResult(assignmentDoc));
    mockOrderFindOne.mockResolvedValue(orderDoc);
    mockAssignmentExists.mockResolvedValue({ _id: 'other_active_assignment' });

    const req = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
      params: { id: '507f1f77bcf86cd799439033' },
      body: { status: 'failed', reason: 'Customer unavailable / phone unreachable' },
    } as unknown as Request;
    const { res, json } = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await updateDeliveryProgress(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(mockGeocodeStopLocation).not.toHaveBeenCalled();
    expect(assignmentDoc.save).toHaveBeenCalledTimes(1);
    expect(assignmentDoc.status).toBe('failed');
    expect(mockPartnerUpdateOne).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        $set: expect.objectContaining({ availabilityStatus: 'on_delivery' }),
      }),
    );
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        message: 'Delivery status updated to failed.',
      }),
    );
  });

  it('sets partner availability to online on failed delivery when no other active task remains', async () => {
    const assignmentDoc = {
      _id: '507f1f77bcf86cd799439055',
      assignmentCode: 'DLV-ASG-7799',
      orderId: '507f1f77bcf86cd799439066',
      orderNumber: 'ORD-523548-7799',
      partnerId: 'DLV00001',
      status: 'accepted',
      pickupLocation: { name: 'Store', line1: 'Line 1', city: 'Bengaluru', pincode: '560040' },
      dropLocation: { name: 'Customer', line1: 'Area', city: 'Bengaluru', pincode: '560001' },
      trackingHistory: [] as unknown[],
      save: vi.fn().mockResolvedValue(undefined),
      toJSON: function () {
        return { ...this, id: String(this._id) };
      },
    };
    mockAssignmentFindOne.mockReturnValue(makeQueryResult(assignmentDoc));
    mockOrderFindOne.mockResolvedValue(null);
    mockAssignmentExists.mockResolvedValue(null);

    const req = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
      params: { id: '507f1f77bcf86cd799439055' },
      body: { status: 'failed', reason: 'Premises closed / gate locked' },
    } as unknown as Request;
    const { res, json } = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await updateDeliveryProgress(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(mockGeocodeStopLocation).not.toHaveBeenCalled();
    expect(mockPartnerUpdateOne).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        $set: expect.objectContaining({ availabilityStatus: 'online' }),
      }),
    );
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it('resendDeliveryOtp generates a new 4-digit OTP, syncs order, and dispatches Email & WhatsApp notification', async () => {
    const assignmentDoc = {
      _id: '507f1f77bcf86cd799439077',
      assignmentCode: 'DLV-ASG-7457',
      orderId: '507f1f77bcf86cd799439088',
      orderNumber: 'ORD-745713-6564',
      partnerId: 'DLV00001',
      status: 'picked_up',
      deliveryOtp: '5833',
      otpVerified: false,
      pickupLocation: { name: 'Store', line1: 'Line 1', city: 'Bengaluru', pincode: '560040' },
      dropLocation: { name: 'Suresh', line1: '100 Feet Rd', city: 'Bengaluru', pincode: '560038', phone: '9876543210' },
      trackingHistory: [] as unknown[],
      save: vi.fn().mockResolvedValue(undefined),
      toJSON: function () {
        return { ...this, id: String(this._id) };
      },
    };
    const orderDoc = {
      _id: '507f1f77bcf86cd799439088',
      orderNumber: 'ORD-745713-6564',
      fulfilmentStatus: 'out_for_delivery',
      customerName: 'Suresh',
      customerEmail: 'suresh@example.com',
      shippingAddress: { name: 'Suresh', phone: '9876543210' },
      deliveryDetails: { deliveryOtp: '5833' },
      statusHistory: [] as unknown[],
      markModified: vi.fn(),
      save: vi.fn().mockResolvedValue(undefined),
    };

    mockAssignmentFindOne.mockReturnValue(makeQueryResult(assignmentDoc));
    mockOrderFindOne.mockResolvedValue(orderDoc);

    const req = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
      params: { id: '507f1f77bcf86cd799439077' },
      body: { regenerate: true },
    } as unknown as Request;
    const { res, json } = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await resendDeliveryOtp(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(assignmentDoc.deliveryOtp).toMatch(/^\d{4}$/);
    expect(assignmentDoc.deliveryOtp).not.toBe('5833');
    expect(orderDoc.deliveryDetails.deliveryOtp).toBe(assignmentDoc.deliveryOtp);
    expect(mockTriggerDeliveryOtp).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'suresh@example.com',
        phone: '9876543210',
        orderNumber: 'ORD-745713-6564',
        otp: assignmentDoc.deliveryOtp,
      }),
    );
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          regenerated: true,
          cooldownSeconds: 30,
          emailTarget: 'su***@example.com',
          phoneTarget: '******3210',
          emailSent: true,
          whatsappSent: true,
        }),
      }),
    );
  });

  it('completeDeliveryWithPod rejects incorrect OTP and accepts normalized matching 4-digit OTP', async () => {
    const baseAssignment = {
      _id: '507f1f77bcf86cd799439099',
      assignmentCode: 'DLV-ASG-9999',
      orderId: '507f1f77bcf86cd799439100',
      orderNumber: 'ORD-745713-6564',
      partnerId: 'DLV00001',
      status: 'in_transit',
      deliveryOtp: '5833',
      otpVerified: false,
      isCod: false,
      payoutPaise: 5000,
      tipPaise: 0,
      pickupLocation: { name: 'Store', line1: 'Line 1', city: 'Bengaluru', pincode: '560040', lat: 12.9716, lng: 77.5946 },
      dropLocation: { name: 'Suresh', line1: '100 Feet Rd', city: 'Bengaluru', pincode: '560038', lat: 12.9716, lng: 77.5946 },
      trackingHistory: [] as unknown[],
      save: vi.fn().mockResolvedValue(undefined),
      toJSON: function () {
        return { ...this, id: String(this._id) };
      },
    };
    const orderDoc = {
      _id: '507f1f77bcf86cd799439100',
      orderNumber: 'ORD-745713-6564',
      fulfilmentStatus: 'out_for_delivery',
      paymentStatus: 'paid',
      items: [{ itemStatus: 'out_for_delivery' }],
      deliveryDetails: {},
      statusHistory: [] as unknown[],
      markModified: vi.fn(),
      save: vi.fn().mockResolvedValue(undefined),
    };

    mockAssignmentFindOne.mockReturnValue(makeQueryResult(baseAssignment));
    const wrongReq = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
      params: { id: '507f1f77bcf86cd799439099' },
      body: { otp: '0000', recipientName: 'Suresh', lat: 12.9716, lng: 77.5946 },
    } as unknown as Request;
    const wrongRes = createMockRes();
    await completeDeliveryWithPod(wrongReq, wrongRes.res, vi.fn() as unknown as NextFunction);
    expect(wrongRes.status).toHaveBeenCalledWith(400);
    expect(wrongRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({ code: 'INVALID_OTP' }),
      }),
    );

    mockAssignmentFindOne.mockReturnValue(makeQueryResult(baseAssignment));
    mockOrderFindOne.mockResolvedValue(orderDoc);
    mockAssignmentExists.mockResolvedValue(null);
    const okReq = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
      params: { id: '507f1f77bcf86cd799439099' },
      body: { otp: ' 5833 ', recipientName: 'Suresh', lat: 12.9716, lng: 77.5946 },
    } as unknown as Request;
    const okRes = createMockRes();
    const okNext = vi.fn() as unknown as NextFunction;
    await completeDeliveryWithPod(okReq, okRes.res, okNext);

    expect(okNext).not.toHaveBeenCalled();
    expect(baseAssignment.status).toBe('delivered');
    expect(baseAssignment.otpVerified).toBe(true);
    expect(mockDistributeOrderCommissions).not.toHaveBeenCalled();
    expect(okRes.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it('completeDeliveryWithPod automatically triggers commission distribution when COD payment is collected', async () => {
    const codAssignment = {
      _id: '507f1f77bcf86cd799439098',
      assignmentCode: 'DLV-ASG-8888',
      orderId: '507f1f77bcf86cd799439101',
      orderNumber: 'ORD-888888-1111',
      partnerId: 'DLV00001',
      status: 'in_transit',
      deliveryOtp: '4242',
      otpVerified: false,
      isCod: true,
      codAmountPaise: 829900,
      payoutPaise: 5000,
      tipPaise: 0,
      pickupLocation: { name: 'Store', line1: 'Line 1', city: 'Bengaluru', pincode: '560040', lat: 12.9716, lng: 77.5946 },
      dropLocation: { name: 'Customer', line1: '100 Feet Rd', city: 'Bengaluru', pincode: '560038', lat: 12.9716, lng: 77.5946 },
      trackingHistory: [] as unknown[],
      save: vi.fn().mockResolvedValue(undefined),
      toJSON: function () {
        return { ...this, id: String(this._id) };
      },
    };
    const codOrderDoc = {
      _id: '507f1f77bcf86cd799439101',
      orderNumber: 'ORD-888888-1111',
      fulfilmentStatus: 'out_for_delivery',
      paymentStatus: 'pending',
      pricing: { walletAmountPaid: 0 },
      items: [{ itemStatus: 'out_for_delivery' }],
      deliveryDetails: {},
      statusHistory: [] as unknown[],
      markModified: vi.fn(),
      save: vi.fn().mockResolvedValue(undefined),
    };

    mockAssignmentFindOne.mockReturnValue(makeQueryResult(codAssignment));
    mockOrderFindOne.mockResolvedValue(codOrderDoc);
    mockAssignmentExists.mockResolvedValue(null);

    const req = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
      params: { id: '507f1f77bcf86cd799439098' },
      body: { otp: '4242', recipientName: 'Customer', codCollected: true, codCollectedPaise: 829900, lat: 12.9716, lng: 77.5946 },
    } as unknown as Request;
    const res = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await completeDeliveryWithPod(req, res.res, next);

    expect(next).not.toHaveBeenCalled();
    expect(codOrderDoc.paymentStatus).toBe('paid');
    expect(mockDistributeOrderCommissions).toHaveBeenCalledTimes(1);
    expect(mockDistributeOrderCommissions).toHaveBeenCalledWith(codOrderDoc);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it('getMyEarnings computes today/lifetime payouts accurately and signals missing bank details', async () => {
    const now = new Date();
    mockAssignmentFind.mockReturnValue(
      makeFindChain([
        {
          _id: 'trip1',
          assignmentCode: 'DLV-ASG-2821',
          orderNumber: 'ORD-844812-2821',
          status: 'delivered',
          payoutPaise: 12440,
          tipPaise: 0,
          codCollectedPaise: 0,
          codSettled: true,
          dropLocation: { city: 'Bengaluru' },
          deliveredAt: now,
          createdAt: now,
        },
      ]),
    );
    mockAssignmentAggregate.mockResolvedValue([{ _id: null, count: 1, totalEarned: 12440 }]);
    mockWithdrawalAggregate.mockResolvedValue([]);

    const req = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
    } as unknown as Request;
    const { res, json } = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await getMyEarnings(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          todayEarningsPaise: 12440,
          totalEarningsPaise: 12440,
          availableBalancePaise: 12440,
          completedTrips: 1,
          hasBankDetails: false,
          recentTrips: [
            expect.objectContaining({
              orderNumber: 'ORD-844812-2821',
              payoutPaise: 12440,
            }),
          ],
        }),
      }),
    );
  });

  it('createWithdrawalRequest blocks missing bank details with 422 BANK_DETAILS_REQUIRED and succeeds once added', async () => {
    const next = vi.fn() as unknown as NextFunction;
    const reqNoBank = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
      body: { amountPaise: 5000 },
    } as unknown as Request;
    const resNoBank = createMockRes();
    await createWithdrawalRequest(reqNoBank, resNoBank.res, next);

    expect(resNoBank.status).toHaveBeenCalledWith(422);
    expect(resNoBank.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({ code: 'BANK_DETAILS_REQUIRED' }),
      }),
    );

    mockPartnerFindOne.mockResolvedValue({
      ...activePartner,
      totalEarningsPaise: 12440,
      bankDetails: {
        accountHolderName: 'Ramesh Kumar',
        accountNumber: '123456789012',
        ifscCode: 'HDFC0001234',
      },
    });
    mockAssignmentAggregate.mockResolvedValue([{ _id: null, count: 1, totalEarned: 12440 }]);

    const reqWithBank = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
      body: { amountPaise: 10000, payoutMethod: 'bank_transfer' },
    } as unknown as Request;
    const resWithBank = createMockRes();
    await createWithdrawalRequest(reqWithBank, resWithBank.res, next);

    expect(next).not.toHaveBeenCalled();
    expect(mockWithdrawalSave).toHaveBeenCalledTimes(1);
    expect(resWithBank.status).toHaveBeenCalledWith(201);
    expect(resWithBank.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          withdrawal: expect.objectContaining({
            amountPaise: 10000,
            payoutMethod: 'bank_transfer',
            status: 'pending',
          }),
        }),
      }),
    );
  });

  it('keeps wallet availableBalancePaise unchanged while withdrawal is pending and deducts only when paid', async () => {
    mockAssignmentAggregate.mockResolvedValue([{ _id: null, count: 2, totalEarned: 20000 }]);
    mockWithdrawalAggregate.mockResolvedValue([
      { _id: 'pending', total: 12000 },
      { _id: 'paid', total: 5000 },
    ]);

    const req = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
    } as unknown as Request;
    const { res, json } = createMockRes();
    const next = vi.fn() as unknown as NextFunction;

    await getMyEarnings(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          totalEarningsPaise: 20000,
          pendingWithdrawalPaise: 12000,
          withdrawnPaise: 5000,
          availableBalancePaise: 15000, // 20000 - 5000 (paid only; pending 12000 not deducted yet)
        }),
      }),
    );
  });

  it('cancelMyWithdrawalRequest & adminProcessWithdrawalRequest enforce state and UTR rules', async () => {
    const wdDoc = {
      _id: '507f1f77bcf86cd799439777',
      requestCode: 'WD-100200-345',
      partnerId: 'DLV00001',
      partnerName: 'Ramesh',
      amountPaise: 10000,
      payoutMethod: 'bank_transfer',
      bankDetailsSnapshot: { accountHolderName: 'Ramesh', accountNumber: '1234', ifscCode: 'HDFC0001' },
      status: 'pending',
      requestedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      timeline: [] as unknown[],
      save: vi.fn().mockResolvedValue(undefined),
    };
    mockWithdrawalFindOne.mockResolvedValue(wdDoc);

    // Admin cannot mark_paid without UTR
    const adminNoRefReq = {
      user: { userId: 'admin1', role: 'admin', name: 'Ops Admin' },
      params: { id: wdDoc._id },
      body: { action: 'mark_paid', transactionRef: '' },
    } as unknown as Request;
    const adminNoRefRes = createMockRes();
    await adminProcessWithdrawalRequest(adminNoRefReq, adminNoRefRes.res, vi.fn() as unknown as NextFunction);
    expect(adminNoRefRes.status).toHaveBeenCalledWith(422);
    expect(adminNoRefRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: 'TRANSACTION_REF_REQUIRED' }),
      }),
    );

    // Rider cancels while still pending
    const cancelReq = {
      user: { userId: activePartner._id, role: 'delivery_partner', deliveryPartnerId: 'DLV00001' },
      params: { id: wdDoc._id },
    } as unknown as Request;
    const cancelRes = createMockRes();
    await cancelMyWithdrawalRequest(cancelReq, cancelRes.res, vi.fn() as unknown as NextFunction);
    expect(wdDoc.status).toBe('cancelled');
    expect(cancelRes.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));

    // Admin marks a pending request as paid with UTR
    wdDoc.status = 'pending';
    const adminPayReq = {
      user: { userId: 'admin1', role: 'admin', name: 'Ops Admin' },
      params: { id: wdDoc._id },
      body: { action: 'mark_paid', transactionRef: 'UTR9988776655' },
    } as unknown as Request;
    const adminPayRes = createMockRes();
    await adminProcessWithdrawalRequest(adminPayReq, adminPayRes.res, vi.fn() as unknown as NextFunction);
    expect(wdDoc.status).toBe('paid');
    expect(adminPayRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({ status: 'paid', transactionRef: 'UTR9988776655' }),
      }),
    );
  });

  it('detects stale idle online riders while preserving active/recent riders', () => {
    const now = Date.now();
    const freshIso = new Date(now - 3 * 60 * 1000).toISOString();
    const staleIso = new Date(now - 25 * 60 * 1000).toISOString();

    expect(
      isOnlinePartnerStale(
        {
          availabilityStatus: 'online',
          lastActiveAt: new Date(now - 25 * 60 * 1000),
          currentLocation: { lat: 12.97, lng: 77.59, updatedAt: staleIso },
        },
        now,
      ),
    ).toBe(true);

    expect(
      isOnlinePartnerStale(
        {
          availabilityStatus: 'online',
          lastActiveAt: new Date(now - 2 * 60 * 1000),
          currentLocation: { lat: 12.97, lng: 77.59, updatedAt: freshIso },
        },
        now,
      ),
    ).toBe(false);

    expect(
      isOnlinePartnerStale(
        {
          availabilityStatus: 'on_delivery',
          lastActiveAt: new Date(now - 45 * 60 * 1000),
          currentLocation: { lat: 12.97, lng: 77.59, updatedAt: staleIso },
        },
        now,
      ),
    ).toBe(false);
  });
});
