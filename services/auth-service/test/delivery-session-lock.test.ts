import { describe, it, expect, vi, beforeEach } from 'vitest';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';

const mockPartnerSave = vi.fn();
const mockFindPartnerById = vi.fn();
const mockFindPartnerOne = vi.fn();

vi.mock('../src/models/delivery-partner.model.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/models/delivery-partner.model.js')>();
  return {
    ...actual,
    DeliveryPartner: {
      findById: (...args: unknown[]) => mockFindPartnerById(...args),
      findOne: (...args: unknown[]) => mockFindPartnerOne(...args),
    },
  };
});

import {
  loginDeliveryPartner,
  logoutDeliveryPartner,
  refreshDeliveryPartner,
  getDeliveryPartnerMe,
  adminResetDeliveryPartnerSession,
} from '../src/controllers/delivery-partner.controller.js';
import { signRefreshToken } from '../src/utils/jwt.js';

function createMockRes() {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const cookie = vi.fn();
  const clearCookie = vi.fn();
  return {
    res: { status, json, cookie, clearCookie } as unknown as Response,
    status,
    json,
  };
}

describe('Delivery Partner Single-Device Session & Sign-Out Lock', () => {
  let passwordHash = '';

  beforeEach(async () => {
    vi.clearAllMocks();
    mockPartnerSave.mockResolvedValue(undefined);
    if (!passwordHash) {
      passwordHash = await bcrypt.hash('pass1234', 4);
    }
  });

  it('allows login on first phone and blocks login on a second phone', async () => {
    const partnerDoc: Record<string, unknown> = {
      _id: 'p1',
      partnerId: 'DLV00001',
      name: 'Test Rider',
      email: 'rider1@delivery.eshopy.biz',
      mobileNumber: '9876543210',
      passwordHash,
      status: 'active',
      isActive: true,
      availabilityStatus: 'on_delivery',
      activeSessionId: undefined,
      activeDeviceId: undefined,
      activeDeviceLabel: undefined,
      activeSessionPlatform: undefined,
      save: mockPartnerSave,
      toJSON: function () {
        return {
          id: this._id,
          partnerId: this.partnerId,
          hasActiveSession: Boolean(this.activeSessionId),
        };
      },
    };
    mockFindPartnerOne.mockResolvedValue(partnerDoc);

    // Phone 1 logs in cleanly
    const req1 = {
      headers: {},
      body: {
        identifier: 'DLV00001',
        password: 'pass1234',
        deviceId: 'phone-1-uuid',
        deviceLabel: 'Android (Pixel 7)',
        clientPlatform: 'native',
      },
    } as unknown as Request;
    const res1 = createMockRes();
    await loginDeliveryPartner(req1, res1.res);

    expect(res1.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    expect(partnerDoc.activeDeviceId).toBe('phone-1-uuid');
    expect(typeof partnerDoc.activeSessionId).toBe('string');

    // Phone 2 tries logging into the same account -> 409 conflict
    const req2 = {
      headers: {},
      body: {
        identifier: 'DLV00001',
        password: 'pass1234',
        deviceId: 'phone-2-uuid',
        deviceLabel: 'Android (Galaxy S23)',
        clientPlatform: 'native',
      },
    } as unknown as Request;
    const res2 = createMockRes();
    await loginDeliveryPartner(req2, res2.res);

    expect(res2.status).toHaveBeenCalledWith(409);
    const conflictPayload = res2.json.mock.calls[0]?.[0] as {
      success: boolean;
      error: { code: string; message: string };
    };
    expect(conflictPayload.success).toBe(false);
    expect(conflictPayload.error.code).toBe('ACCOUNT_ACTIVE_ON_OTHER_DEVICE');
    expect(conflictPayload.error.message).not.toMatch(/Pixel 7|Galaxy|Android|Web Browser/i);
    expect(conflictPayload.error.message).toMatch(/logged in on another device/i);
    expect(conflictPayload.error.message).toMatch(/sign out there to log in here/i);
  });

  it('releases lock via refreshToken when access token is expired and allows login on another phone', async () => {
    const partnerDoc: Record<string, unknown> = {
      _id: 'p1',
      partnerId: 'DLV00001',
      name: 'Test Rider',
      email: 'testrider@gmail.com',
      passwordHash,
      status: 'active',
      isActive: true,
      availabilityStatus: 'offline',
      activeSessionId: 'sess-1',
      activeDeviceId: 'phone-1-uuid',
      activeDeviceLabel: 'Android (Pixel 7)',
      activeSessionPlatform: 'native',
      save: mockPartnerSave,
      toJSON: function () {
        return {
          id: this._id,
          partnerId: this.partnerId,
          hasActiveSession: Boolean(this.activeSessionId),
        };
      },
    };
    mockFindPartnerById.mockResolvedValue(partnerDoc);
    mockFindPartnerOne.mockResolvedValue(partnerDoc);

    const refreshToken = signRefreshToken({ userId: 'p1', sessionId: 'sess-1' });
    const logoutReq = {
      headers: {},
      cookies: {},
      body: { refreshToken },
    } as unknown as Request;
    const logoutRes = createMockRes();
    await logoutDeliveryPartner(logoutReq, logoutRes.res);

    expect(logoutRes.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    expect(partnerDoc.activeSessionId).toBeUndefined();
    expect(partnerDoc.activeDeviceId).toBeUndefined();

    // Refresh token from signed-out session is rejected
    const refreshReq = {
      headers: {},
      cookies: {},
      body: { refreshToken },
    } as unknown as Request;
    const refreshRes = createMockRes();
    await refreshDeliveryPartner(refreshReq, refreshRes.res);
    expect(refreshRes.status).toHaveBeenCalledWith(401);

    // Another device can now log in cleanly
    const loginReq2 = {
      headers: {},
      body: {
        identifier: 'testrider@gmail.com',
        password: 'pass1234',
        deviceId: 'phone-2-uuid',
        deviceLabel: 'Android (OnePlus 12)',
        clientPlatform: 'native',
      },
    } as unknown as Request;
    const loginRes2 = createMockRes();
    await loginDeliveryPartner(loginReq2, loginRes2.res);

    expect(loginRes2.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    expect(partnerDoc.activeDeviceId).toBe('phone-2-uuid');
  });

  it('blocks sign out while on_delivery or online, and releases lock once offline', async () => {
    const partnerDoc: Record<string, unknown> = {
      _id: 'p1',
      partnerId: 'DLV00001',
      name: 'Test Rider',
      availabilityStatus: 'on_delivery',
      activeSessionId: 'sess-1',
      activeDeviceId: 'phone-1-uuid',
      save: mockPartnerSave,
    };
    mockFindPartnerById.mockResolvedValue(partnerDoc);

    const req = {
      headers: {},
      user: { userId: 'p1', role: 'delivery_partner', sessionId: 'sess-1' },
    } as unknown as Request;

    // 1. On delivery -> blocked
    const rTrip = createMockRes();
    await logoutDeliveryPartner(req, rTrip.res);
    expect(rTrip.status).toHaveBeenCalledWith(409);
    expect(partnerDoc.activeSessionId).toBe('sess-1');

    // 2. Online -> blocked
    partnerDoc.availabilityStatus = 'online';
    const rOnline = createMockRes();
    await logoutDeliveryPartner(req, rOnline.res);
    expect(rOnline.status).toHaveBeenCalledWith(409);
    expect(partnerDoc.activeSessionId).toBe('sess-1');

    // 3. Offline -> allowed & releases lock
    partnerDoc.availabilityStatus = 'offline';
    const rOffline = createMockRes();
    await logoutDeliveryPartner(req, rOffline.res);
    expect(rOffline.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    expect(partnerDoc.activeSessionId).toBeUndefined();
    expect(partnerDoc.activeDeviceId).toBeUndefined();
  });

  it('rejects requests carrying an old/revoked sessionId and lets admin reset lock', async () => {
    const partnerDoc: Record<string, unknown> = {
      _id: 'p1',
      partnerId: 'DLV00001',
      name: 'Test Rider',
      availabilityStatus: 'online',
      activeSessionId: 'sess-live',
      activeDeviceId: 'phone-1',
      save: mockPartnerSave,
      toJSON: function () {
        return { id: 'p1', hasActiveSession: Boolean(this.activeSessionId) };
      },
    };
    mockFindPartnerById.mockResolvedValue(partnerDoc);

    const staleReq = {
      user: { userId: 'p1', role: 'delivery_partner', sessionId: 'sess-old' },
    } as unknown as Request;
    const staleRes = createMockRes();
    await getDeliveryPartnerMe(staleReq, staleRes.res);

    expect(staleRes.status).toHaveBeenCalledWith(401);
    expect(staleRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: 'SESSION_REVOKED' }),
      }),
    );

    // Admin resets device lock
    const adminReq = { params: { id: 'p1' } } as unknown as Request;
    const adminRes = createMockRes();
    await adminResetDeliveryPartnerSession(adminReq, adminRes.res);

    expect(adminRes.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    expect(partnerDoc.activeSessionId).toBeUndefined();
    expect(partnerDoc.availabilityStatus).toBe('offline');
  });
});
