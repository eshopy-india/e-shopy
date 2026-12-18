import { Request, Response } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import {
  DeliveryPartner,
  generateNextPartnerId,
  isPartnerKycComplete,
} from '../models/delivery-partner.model.js';
import {
  AppRelease,
  AppReleaseHistory,
  getDeliveryAppReleaseHistory,
  getDeliveryAppReleaseInfo,
  rollbackDeliveryAppRelease,
} from '../models/app-release.model.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
  extractRefreshToken,
} from '../utils/jwt.js';
import { uploadToImageKit } from '../utils/imagekit.js';
import { buildDateRangeCondition } from '../utils/date-filter.js';
import { createLogger } from '@ornate/logger';

const log = createLogger('delivery-partner-controller');
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS ?? 12);

const VEHICLE_TYPES = ['bike', 'scooter', 'bicycle', 'three_wheeler', 'car', 'van', 'mini_truck'] as const;
const KYC_FIELDS = [
  'drivingLicenseUrl',
  'vehicleRcUrl',
  'idProofUrl',
  'profilePhotoUrl',
] as const;

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters.'),
  mobileNumber: z.string().trim().min(10, 'Valid 10-digit mobile number is required.'),
  email: z.string().trim().email('Invalid email address.').optional().or(z.literal('')),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
  partnerProgram: z.enum(['rider', 'vaygo']).optional().default('rider'),
  vehicleType: z.enum(VEHICLE_TYPES).default('bike'),
  vehicleModel: z.string().trim().optional(),
  vehicleNumber: z.string().trim().min(2, 'Vehicle registration number is required.'),
  commercialPermitNumber: z.string().trim().optional(),
  city: z.string().trim().min(2, 'City is required.'),
  state: z.string().trim().min(2, 'State is required.'),
  pincode: z.string().trim().min(4, 'Pincode is required.'),
  servicePincodes: z.union([z.array(z.string()), z.string()]).optional(),
  drivingLicenseNumber: z.string().trim().optional(),
  drivingLicenseUrl: z.string().trim().optional(),
  vehicleRcUrl: z.string().trim().optional(),
  idProofUrl: z.string().trim().optional(),
  lat: z.coerce.number().optional(),
  lng: z.coerce.number().optional(),
});

function normalizeTenDigitMobile(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function parseServicePincodes(raw: string[] | string | undefined, fallbackPincode: string): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,\s]+/)
      : [];
  const cleaned = list.map((p) => String(p).trim()).filter(Boolean);
  if (fallbackPincode && !cleaned.includes(fallbackPincode)) {
    cleaned.unshift(fallbackPincode);
  }
  return Array.from(new Set(cleaned));
}

export async function uploadImageWithFallback(
  file: Express.Multer.File,
  folder: string,
): Promise<{ url: string; fileId: string }> {
  try {
    const result = await uploadToImageKit(file.buffer, file.originalname, folder);
    return { url: result.url, fileId: result.fileId };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn({ err: message, folder }, 'ImageKit upload failed; using inline data URL fallback if within size limit');
    if (file.buffer.length <= 1_500_000) {
      const mime = file.mimetype || 'image/jpeg';
      return {
        url: `data:${mime};base64,${file.buffer.toString('base64')}`,
        fileId: `local_${Date.now()}`,
      };
    }
    throw new Error('Image upload service unavailable and file exceeds 1.5MB fallback limit.');
  }
}

function buildPartnerTokens(
  partner: {
    _id: unknown;
    email: string;
    partnerId: string;
  },
  sessionId?: string,
) {
  const accessToken = signAccessToken({
    userId: String(partner._id),
    email: partner.email,
    role: 'delivery_partner',
    deliveryPartnerId: partner.partnerId,
    ...(sessionId ? { sessionId } : {}),
  });
  const refreshToken = signRefreshToken({
    userId: String(partner._id),
    ...(sessionId ? { sessionId } : {}),
  });
  return { accessToken, refreshToken };
}

export function assertValidPartnerSession(
  partner: { activeSessionId?: string | null },
  req: Request,
  res: Response,
): boolean {
  if (
    partner.activeSessionId &&
    (!req.user?.sessionId || partner.activeSessionId !== req.user.sessionId)
  ) {
    res.status(401).json({
      success: false,
      error: {
        code: 'SESSION_REVOKED',
        message: 'Your session was signed out or is active on another device. Please sign in again.',
      },
    });
    return false;
  }
  return true;
}

/**
 * POST /api/v1/delivery/register
 */
export async function registerDeliveryPartner(req: Request, res: Response): Promise<void> {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message || 'Invalid registration data.',
          details: parsed.error.issues,
        },
      });
      return;
    }

    const data = parsed.data;
    const cleanMobile = normalizeTenDigitMobile(data.mobileNumber);
    if (cleanMobile.length < 10) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_MOBILE', message: 'Please provide a valid 10-digit mobile number.' },
      });
      return;
    }

    const cleanEmail = (data.email || `${cleanMobile}@delivery.eshopy.biz`).toLowerCase().trim();

    const [existingMobile, existingEmail] = await Promise.all([
      DeliveryPartner.findOne({ mobileNumber: cleanMobile }),
      DeliveryPartner.findOne({ email: cleanEmail }),
    ]);

    if (existingMobile) {
      res.status(409).json({
        success: false,
        error: { code: 'MOBILE_EXISTS', message: 'A delivery partner with this mobile number already exists.' },
      });
      return;
    }

    if (existingEmail) {
      res.status(409).json({
        success: false,
        error: { code: 'EMAIL_EXISTS', message: 'A delivery partner with this email already exists.' },
      });
      return;
    }

    const partnerId = await generateNextPartnerId();
    const passwordHash = await bcrypt.hash(data.password, BCRYPT_ROUNDS);
    const isAdminActor = Boolean(
      req.user &&
        (req.user.role === 'admin' ||
          req.user.role === 'super_admin' ||
          req.user.role === 'order_manager'),
    );
    const isCreatedByAdmin = Boolean(isAdminActor && req.body.createdByAdmin);
    const verifyKycOnCreate = Boolean(isCreatedByAdmin && req.body.verifyKyc);
    const incomingDeviceId = String(req.body?.deviceId || '').trim() || undefined;
    const incomingDeviceLabel = String(req.body?.deviceLabel || '').trim().slice(0, 80) || undefined;
    const incomingPlatform: 'native' | 'web' = req.body?.clientPlatform === 'native' ? 'native' : 'web';
    const initialSessionId = !isCreatedByAdmin ? crypto.randomUUID() : undefined;
    const kycDocs = {
      drivingLicenseNumber: data.drivingLicenseNumber || '',
      drivingLicenseUrl: data.drivingLicenseUrl || '',
      vehicleRcUrl: data.vehicleRcUrl || '',
      idProofUrl: data.idProofUrl || '',
    };
    const docsComplete = isPartnerKycComplete({
      vehicleType: data.vehicleType,
      kycDocuments: kycDocs,
    });

    const partner = new DeliveryPartner({
      partnerId,
      partnerProgram: data.partnerProgram || 'rider',
      name: data.name,
      email: cleanEmail,
      mobileNumber: cleanMobile,
      passwordHash,
      role: 'delivery_partner',
      vehicleType: data.vehicleType,
      vehicleModel: data.vehicleModel || undefined,
      vehicleNumber: data.vehicleNumber.toUpperCase(),
      commercialPermitNumber: data.commercialPermitNumber
        ? data.commercialPermitNumber.toUpperCase()
        : undefined,
      city: data.city,
      state: data.state,
      pincode: data.pincode,
      servicePincodes: parseServicePincodes(data.servicePincodes, data.pincode),
      status: isCreatedByAdmin ? 'active' : 'pending_approval',
      isActive: isCreatedByAdmin,
      kycStatus: verifyKycOnCreate ? 'verified' : docsComplete ? 'submitted' : 'unverified',
      kycVerifiedAt: verifyKycOnCreate ? new Date() : undefined,
      availabilityStatus: 'offline',
      currentLocation:
        typeof data.lat === 'number' && typeof data.lng === 'number' && !Number.isNaN(data.lat) && !Number.isNaN(data.lng)
          ? { lat: data.lat, lng: data.lng, updatedAt: new Date().toISOString() }
          : undefined,
      kycDocuments: kycDocs,
      ...(initialSessionId
        ? {
            activeSessionId: initialSessionId,
            activeDeviceId: incomingDeviceId || crypto.randomUUID(),
            activeDeviceLabel: incomingDeviceLabel || (incomingPlatform === 'native' ? 'Android App' : 'Web Portal'),
            activeSessionPlatform: incomingPlatform,
            activeSessionAt: new Date(),
          }
        : {}),
    });

    await partner.save();

    const tokens = buildPartnerTokens(partner, initialSessionId);
    setRefreshCookie(res, tokens.refreshToken, 'deliveryRefreshToken', req);
    log.info({ partnerId: partner.partnerId, status: partner.status }, 'Delivery partner registered');

    res.status(201).json({
      success: true,
      data: {
        ...tokens,
        partner: partner.toJSON(),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to register delivery partner.';
    log.error({ err: message }, 'Delivery partner registration failed');
    res.status(500).json({
      success: false,
      error: { code: 'REGISTRATION_FAILED', message },
    });
  }
}

/**
 * POST /api/v1/delivery/login
 */
export async function loginDeliveryPartner(req: Request, res: Response): Promise<void> {
  try {
    const { identifier, mobileNumber, partnerId, password, deviceId, deviceLabel, clientPlatform } = req.body || {};
    const loginKey = String(identifier || partnerId || mobileNumber || '').trim();

    if (!loginKey || !password) {
      res.status(400).json({
        success: false,
        error: { code: 'MISSING_CREDENTIALS', message: 'Partner ID / Mobile number and password are required.' },
      });
      return;
    }

    const cleanDigits = loginKey.replace(/\D/g, '');
    const conditions: Record<string, unknown>[] = [
      { partnerId: loginKey.trim().toUpperCase() },
      { email: loginKey.toLowerCase() },
    ];

    if (cleanDigits.length >= 10) {
      const tenDigits = cleanDigits.slice(-10);
      conditions.push(
        { mobileNumber: tenDigits },
        { mobileNumber: `+91${tenDigits}` },
        { mobileNumber: `91${tenDigits}` },
      );
    }

    const partner = await DeliveryPartner.findOne({ $or: conditions });
    if (!partner) {
      res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid delivery partner credentials.' },
      });
      return;
    }

    if (partner.status === 'suspended') {
      res.status(403).json({
        success: false,
        error: {
          code: 'ACCOUNT_SUSPENDED',
          message: 'Your delivery partner account has been suspended. Please contact dispatch support.',
        },
      });
      return;
    }

    const isMatch = await bcrypt.compare(String(password), partner.passwordHash);
    if (!isMatch) {
      res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid delivery partner credentials.' },
      });
      return;
    }

    const incomingDeviceId = String(deviceId || '').trim();
    const incomingPlatform: 'native' | 'web' = clientPlatform === 'native' ? 'native' : 'web';
    const incomingDeviceLabel =
      String(deviceLabel || '').trim().slice(0, 80) ||
      (incomingPlatform === 'native' ? 'Android App' : 'Web Browser');

    if (partner.activeSessionId) {
      const sameDevice = Boolean(
        incomingDeviceId && partner.activeDeviceId && partner.activeDeviceId === incomingDeviceId,
      );
      const isOfflineWebUpgradeToApp =
        partner.activeSessionPlatform === 'web' &&
        incomingPlatform === 'native' &&
        partner.availabilityStatus === 'offline';

      if (!sameDevice && !isOfflineWebUpgradeToApp) {
        let conflictMessage =
          'Logged in on another device. Sign out there to log in here.';
        if (partner.availabilityStatus === 'on_delivery') {
          conflictMessage =
            'Logged in on another device with an ongoing delivery. Complete the delivery and sign out there to log in here.';
        } else if (partner.availabilityStatus === 'online') {
          conflictMessage =
            'Logged in on another device and currently Online. Switch Offline and sign out there to log in here.';
        }
        res.status(409).json({
          success: false,
          error: {
            code: 'ACCOUNT_ACTIVE_ON_OTHER_DEVICE',
            message: conflictMessage,
          },
        });
        return;
      }
    }

    const nextSessionId = crypto.randomUUID();
    partner.activeSessionId = nextSessionId;
    partner.activeDeviceId = incomingDeviceId || partner.activeDeviceId || crypto.randomUUID();
    partner.activeDeviceLabel = incomingDeviceLabel;
    partner.activeSessionPlatform = incomingPlatform;
    partner.activeSessionAt = new Date();
    partner.lastActiveAt = new Date();
    await partner.save();

    const tokens = buildPartnerTokens(partner, nextSessionId);
    setRefreshCookie(res, tokens.refreshToken, 'deliveryRefreshToken', req);
    log.info({ partnerId: partner.partnerId }, 'Delivery partner logged in');

    res.json({
      success: true,
      data: {
        ...tokens,
        partner: partner.toJSON(),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Login failed.';
    log.error({ err: message }, 'Error logging in delivery partner');
    res.status(500).json({
      success: false,
      error: { code: 'LOGIN_FAILED', message: 'Login failed. Please try again.' },
    });
  }
}

/**
 * POST /api/v1/delivery/refresh
 */
export async function refreshDeliveryPartner(req: Request, res: Response): Promise<void> {
  try {
    const token = extractRefreshToken(req, ['deliveryRefreshToken', 'refreshToken']);
    if (!token) {
      res.status(401).json({
        success: false,
        error: { code: 'NO_REFRESH_TOKEN', message: 'Delivery partner refresh token missing.' },
      });
      return;
    }

    let payload: { userId: string; sessionId?: string };
    try {
      payload = verifyRefreshToken(token);
    } catch {
      clearRefreshCookie(res, 'deliveryRefreshToken', req);
      res.status(401).json({
        success: false,
        error: { code: 'INVALID_REFRESH_TOKEN', message: 'Invalid or expired delivery refresh token.' },
      });
      return;
    }

    const partner = await DeliveryPartner.findById(payload.userId);
    if (!partner || partner.status === 'suspended') {
      clearRefreshCookie(res, 'deliveryRefreshToken', req);
      res.status(401).json({
        success: false,
        error: { code: 'PARTNER_INACTIVE', message: 'Delivery partner account not found or suspended.' },
      });
      return;
    }

    if (
      (partner.activeSessionId &&
        (!payload.sessionId || payload.sessionId !== partner.activeSessionId)) ||
      (!partner.activeSessionId && Boolean(payload.sessionId))
    ) {
      clearRefreshCookie(res, 'deliveryRefreshToken', req);
      res.status(401).json({
        success: false,
        error: {
          code: 'SESSION_REVOKED',
          message: 'Session was signed out or transferred to another device. Please sign in again.',
        },
      });
      return;
    }

    const tokens = buildPartnerTokens(partner, partner.activeSessionId || payload.sessionId);
    setRefreshCookie(res, tokens.refreshToken, 'deliveryRefreshToken', req);

    res.json({
      success: true,
      data: tokens,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to refresh delivery session.';
    log.error({ err: message }, 'Error refreshing delivery partner token');
    res.status(500).json({
      success: false,
      error: { code: 'REFRESH_FAILED', message },
    });
  }
}

/**
 * GET /api/v1/delivery/me
 */
export async function getDeliveryPartnerMe(req: Request, res: Response): Promise<void> {
  try {
    if (req.user?.role !== 'delivery_partner') {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Delivery partner access required.' },
      });
      return;
    }

    const partner = await DeliveryPartner.findById(req.user.userId);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }
    if (!assertValidPartnerSession(partner, req, res)) return;

    res.json({ success: true, data: partner.toJSON() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load profile.';
    res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message } });
  }
}

/**
 * POST /api/v1/delivery/logout
 * Releases single-device session lock. Blocked while rider is Online or On Delivery.
 */
export async function logoutDeliveryPartner(req: Request, res: Response): Promise<void> {
  try {
    let targetUserId: string | undefined;
    let callerSessionId: string | undefined;

    if (req.user) {
      if (req.user.role !== 'delivery_partner') {
        res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'Delivery partner access required.' },
        });
        return;
      }
      targetUserId = req.user.userId;
      callerSessionId = req.user.sessionId;
    } else {
      const refreshToken = extractRefreshToken(req, ['deliveryRefreshToken', 'refreshToken']);
      if (refreshToken) {
        try {
          const payload = verifyRefreshToken(refreshToken);
          targetUserId = payload.userId;
          callerSessionId = payload.sessionId;
        } catch {
          // Invalid or expired refresh token
        }
      }
    }

    if (!targetUserId) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      });
      return;
    }

    const partner = await DeliveryPartner.findById(targetUserId);
    if (!partner) {
      clearRefreshCookie(res, 'deliveryRefreshToken', req);
      res.json({ success: true, message: 'Signed out.' });
      return;
    }

    if (
      partner.activeSessionId &&
      (!callerSessionId || partner.activeSessionId !== callerSessionId)
    ) {
      clearRefreshCookie(res, 'deliveryRefreshToken', req);
      res.status(401).json({
        success: false,
        error: {
          code: 'SESSION_REVOKED',
          message: 'Your session was signed out or is active on another device. Please sign in again.',
        },
      });
      return;
    }

    if (partner.availabilityStatus === 'on_delivery') {
      res.status(409).json({
        success: false,
        error: {
          code: 'LOGOUT_BLOCKED_ON_TRIP',
          message: 'You cannot sign out while an active delivery is in progress. Complete your delivery first.',
        },
      });
      return;
    }

    if (partner.availabilityStatus === 'online') {
      res.status(409).json({
        success: false,
        error: {
          code: 'LOGOUT_BLOCKED_ONLINE',
          message: 'You are currently Online. Switch your duty toggle to Offline before signing out.',
        },
      });
      return;
    }

    partner.activeSessionId = undefined;
    partner.activeDeviceId = undefined;
    partner.activeDeviceLabel = undefined;
    partner.activeSessionPlatform = undefined;
    partner.activeSessionAt = undefined;
    partner.lastActiveAt = new Date();
    await partner.save();

    clearRefreshCookie(res, 'deliveryRefreshToken', req);
    res.json({ success: true, message: 'Signed out cleanly.' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to sign out.';
    res.status(500).json({ success: false, error: { code: 'LOGOUT_FAILED', message } });
  }
}

/**
 * PATCH /api/v1/delivery/me
 */
export async function updateDeliveryPartnerMe(req: Request, res: Response): Promise<void> {
  try {
    if (req.user?.role !== 'delivery_partner') {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Delivery partner access required.' },
      });
      return;
    }

    const partner = await DeliveryPartner.findById(req.user.userId);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }
    if (!assertValidPartnerSession(partner, req, res)) return;

    const {
      name,
      email,
      vehicleType,
      vehicleNumber,
      city,
      state,
      pincode,
      servicePincodes,
      kycDocuments,
      bankDetails,
    } = req.body || {};

    const lockedAttempts: string[] = [];
    const checkImmutableString = (
      fieldLabel: string,
      existingVal: string | undefined,
      incomingVal: unknown,
      normalize: (s: string) => string = (s) => s.trim(),
    ): string | undefined => {
      if (incomingVal === undefined || incomingVal === null) return undefined;
      const incomingStr = normalize(String(incomingVal));
      if (!incomingStr) return undefined;
      const currentStr = normalize(String(existingVal || ''));
      if (currentStr) {
        if (currentStr !== incomingStr) {
          lockedAttempts.push(fieldLabel);
        }
        return undefined;
      }
      return incomingStr;
    };

    const nextName = checkImmutableString('Full Name', partner.name, name);
    const nextEmail = checkImmutableString('Email Address', partner.email, email, (s) =>
      s.trim().toLowerCase(),
    );
    const nextVehicleType = checkImmutableString(
      'Vehicle Type',
      partner.vehicleType,
      vehicleType && VEHICLE_TYPES.includes(vehicleType) ? vehicleType : undefined,
    );
    const nextVehicleNumber = checkImmutableString(
      'Vehicle Number',
      partner.vehicleNumber,
      vehicleNumber,
      (s) => s.trim().toUpperCase(),
    );
    const nextCity = checkImmutableString('City', partner.city, city);
    const nextState = checkImmutableString('State', partner.state, state);
    const nextPincode = checkImmutableString('Home Pincode', partner.pincode, pincode);

    let nextServicePincodes: string[] | undefined;
    if (servicePincodes !== undefined) {
      const parsed = parseServicePincodes(servicePincodes, partner.pincode);
      const existingPincodes = Array.isArray(partner.servicePincodes) ? partner.servicePincodes : [];
      if (existingPincodes.length > 0) {
        const currentSorted = [...existingPincodes].sort().join(',');
        const incomingSorted = [...parsed].sort().join(',');
        if (currentSorted !== incomingSorted) {
          lockedAttempts.push('Service Pincodes');
        }
      } else if (parsed.length > 0) {
        nextServicePincodes = parsed;
      }
    }

    const nextDlNumber =
      kycDocuments && typeof kycDocuments === 'object'
        ? checkImmutableString(
            'Driving License Number',
            partner.kycDocuments?.drivingLicenseNumber,
            kycDocuments.drivingLicenseNumber,
            (s) => s.trim().toUpperCase(),
          )
        : undefined;

    if (nextDlNumber && partner.kycStatus === 'verified') {
      lockedAttempts.push('Driving License Number');
    }

    // Disallow arbitrary URL overwrite via JSON PATCH; documents go through POST /delivery/me/documents
    if (kycDocuments && typeof kycDocuments === 'object') {
      for (const docField of KYC_FIELDS) {
        const incomingDoc = kycDocuments[docField];
        if (incomingDoc !== undefined) {
          const existingDoc = String(partner.kycDocuments?.[docField] || '').trim();
          const incomingStr = String(incomingDoc || '').trim();
          if (existingDoc !== incomingStr) {
            lockedAttempts.push(docField);
          }
        }
      }
    }

    const nextBankHolder =
      bankDetails && typeof bankDetails === 'object'
        ? checkImmutableString(
            'Account Holder Name',
            partner.bankDetails?.accountHolderName,
            bankDetails.accountHolderName,
          )
        : undefined;
    const nextBankAccount =
      bankDetails && typeof bankDetails === 'object'
        ? checkImmutableString(
            'Bank Account Number',
            partner.bankDetails?.accountNumber,
            bankDetails.accountNumber,
            (s) => s.replace(/\s+/g, ''),
          )
        : undefined;
    const nextBankIfsc =
      bankDetails && typeof bankDetails === 'object'
        ? checkImmutableString('IFSC Code', partner.bankDetails?.ifscCode, bankDetails.ifscCode, (s) =>
            s.trim().toUpperCase(),
          )
        : undefined;
    const nextUpiId =
      bankDetails && typeof bankDetails === 'object'
        ? checkImmutableString('UPI ID', partner.bankDetails?.upiId, bankDetails.upiId, (s) =>
            s.trim().toLowerCase(),
          )
        : undefined;

    if (lockedAttempts.length > 0) {
      const uniqueLocked = Array.from(new Set(lockedAttempts));
      res.status(403).json({
        success: false,
        error: {
          code: 'FIELD_LOCKED',
          fields: uniqueLocked,
          message: `Locked field(s) cannot be edited once saved: ${uniqueLocked.join(', ')}. Raise a Support Query to request changes.`,
        },
      });
      return;
    }

    // Prevent saving a half-filled bank account (all 3 bank account fields must be present together)
    const resultingHolder = nextBankHolder ?? String(partner.bankDetails?.accountHolderName || '').trim();
    const resultingAccount = nextBankAccount ?? String(partner.bankDetails?.accountNumber || '').trim();
    const resultingIfsc = nextBankIfsc ?? String(partner.bankDetails?.ifscCode || '').trim();
    const anyBankAccountStarted = Boolean(resultingHolder || resultingAccount || resultingIfsc);
    if (anyBankAccountStarted && (!resultingHolder || !resultingAccount || !resultingIfsc)) {
      res.status(422).json({
        success: false,
        error: {
          code: 'INCOMPLETE_BANK_DETAILS',
          message:
            'Enter Account Holder Name, Account Number, and IFSC Code together before saving (fields lock permanently once saved).',
        },
      });
      return;
    }

    if (nextName) partner.name = nextName;
    if (nextEmail) partner.email = nextEmail;
    if (nextVehicleType) partner.vehicleType = nextVehicleType as typeof partner.vehicleType;
    if (nextVehicleNumber) partner.vehicleNumber = nextVehicleNumber;
    if (nextCity) partner.city = nextCity;
    if (nextState) partner.state = nextState;
    if (nextPincode) partner.pincode = nextPincode;
    if (nextServicePincodes) partner.servicePincodes = nextServicePincodes;

    if (nextDlNumber) {
      partner.kycDocuments = {
        ...partner.kycDocuments,
        drivingLicenseNumber: nextDlNumber,
      };
      if (isPartnerKycComplete(partner) && partner.kycStatus === 'unverified') {
        partner.kycStatus = 'submitted';
        partner.kycRejectionReason = undefined;
      }
    }

    if (nextBankHolder || nextBankAccount || nextBankIfsc || nextUpiId) {
      partner.bankDetails = {
        ...partner.bankDetails,
        ...(nextBankHolder ? { accountHolderName: nextBankHolder } : {}),
        ...(nextBankAccount ? { accountNumber: nextBankAccount } : {}),
        ...(nextBankIfsc ? { ifscCode: nextBankIfsc } : {}),
        ...(nextUpiId ? { upiId: nextUpiId } : {}),
      };
    }

    partner.lastActiveAt = new Date();
    await partner.save();

    res.json({ success: true, data: partner.toJSON(), message: 'Profile updated successfully.' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update profile.';
    res.status(500).json({ success: false, error: { code: 'UPDATE_FAILED', message } });
  }
}

/**
 * POST /api/v1/delivery/me/documents
 * Upload KYC or profile document for the authenticated delivery partner.
 * Already-uploaded documents cannot be replaced unless KYC was explicitly rejected by Admin.
 */
export async function uploadDeliveryPartnerDocument(req: Request, res: Response): Promise<void> {
  try {
    if (req.user?.role !== 'delivery_partner') {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Delivery partner access required.' },
      });
      return;
    }

    const docType = String(req.body?.docType || 'drivingLicenseUrl') as (typeof KYC_FIELDS)[number];
    if (!KYC_FIELDS.includes(docType)) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_DOC_TYPE', message: `docType must be one of: ${KYC_FIELDS.join(', ')}` },
      });
      return;
    }

    const partner = await DeliveryPartner.findById(req.user.userId);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }
    if (!assertValidPartnerSession(partner, req, res)) return;

    if (partner.kycStatus === 'verified') {
      res.status(403).json({
        success: false,
        error: {
          code: 'KYC_VERIFIED_LOCKED',
          message:
            'Your KYC is already verified. Documents cannot be replaced — raise a Support Query if a document update is required.',
        },
      });
      return;
    }

    const existingDocUrl = String(partner.kycDocuments?.[docType] || '').trim();
    if (existingDocUrl && partner.kycStatus !== 'rejected') {
      res.status(403).json({
        success: false,
        error: {
          code: 'KYC_DOCUMENT_LOCKED',
          message:
            'This document is already uploaded and locked. Raise a Support Query if you need an Admin to replace it.',
        },
      });
      return;
    }

    const files = (req as unknown as { files?: Express.Multer.File[] }).files;
    const file = req.file || (Array.isArray(files) ? files[0] : undefined);
    if (!file) {
      res.status(400).json({
        success: false,
        error: { code: 'NO_FILE', message: 'Please attach an image file.' },
      });
      return;
    }

    const uploaded = await uploadImageWithFallback(file, '/ornate/delivery-kyc');
    partner.kycDocuments = {
      ...partner.kycDocuments,
      [docType]: uploaded.url,
    };
    partner.lastActiveAt = new Date();

    // Only auto-submit when moving from initial unverified onboarding.
    // While 'rejected', stay 'rejected' until all corrected docs are uploaded and rider taps Resubmit KYC.
    if (partner.kycStatus === 'unverified' && isPartnerKycComplete(partner)) {
      partner.kycStatus = 'submitted';
      partner.kycRejectionReason = undefined;
    }

    await partner.save();

    res.json({
      success: true,
      data: {
        docType,
        url: uploaded.url,
        fileId: uploaded.fileId,
        partner: partner.toJSON(),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Document upload failed.';
    res.status(500).json({ success: false, error: { code: 'UPLOAD_FAILED', message } });
  }
}

/**
 * POST /api/v1/delivery/me/resubmit-kyc
 * Transitions KYC from 'rejected' (or complete 'unverified') -> 'submitted' once corrected docs are uploaded.
 */
export async function resubmitDeliveryPartnerKyc(req: Request, res: Response): Promise<void> {
  try {
    if (req.user?.role !== 'delivery_partner') {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Delivery partner access required.' },
      });
      return;
    }

    const partner = await DeliveryPartner.findById(req.user.userId);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }
    if (!assertValidPartnerSession(partner, req, res)) return;

    if (partner.kycStatus === 'verified') {
      res.json({ success: true, data: partner.toJSON(), message: 'KYC is already verified.' });
      return;
    }

    if (!isPartnerKycComplete(partner)) {
      res.status(422).json({
        success: false,
        error: {
          code: 'KYC_INCOMPLETE',
          message: 'Please upload Driving License, Vehicle RC, and Government ID first.',
        },
      });
      return;
    }

    partner.kycStatus = 'submitted';
    partner.kycRejectionReason = undefined;
    partner.lastActiveAt = new Date();
    await partner.save();

    res.json({
      success: true,
      data: partner.toJSON(),
      message: 'KYC documents resubmitted for admin review.',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to resubmit KYC.';
    res.status(500).json({ success: false, error: { code: 'UPDATE_FAILED', message } });
  }
}

/**
 * POST /api/v1/delivery/upload-pod
 * Uploads a Proof of Delivery (POD) photo to ImageKit CDN (with safe fallback).
 */
export async function uploadDeliveryPodPhoto(req: Request, res: Response): Promise<void> {
  try {
    if (req.user?.role !== 'delivery_partner') {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Delivery partner access required.' },
      });
      return;
    }

    const files = (req as unknown as { files?: Express.Multer.File[] }).files;
    const file = req.file || (Array.isArray(files) ? files[0] : undefined);
    if (!file) {
      res.status(400).json({
        success: false,
        error: { code: 'NO_FILE', message: 'Please provide a Proof of Delivery photo.' },
      });
      return;
    }

    const uploaded = await uploadImageWithFallback(file, '/ornate/delivery-pod');
    res.json({
      success: true,
      data: uploaded,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'POD photo upload failed.';
    res.status(500).json({ success: false, error: { code: 'UPLOAD_FAILED', message } });
  }
}

/**
 * PATCH /api/v1/delivery/me/availability
 */
export async function updateDeliveryAvailability(req: Request, res: Response): Promise<void> {
  try {
    if (req.user?.role !== 'delivery_partner') {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Delivery partner access required.' },
      });
      return;
    }

    const { availabilityStatus, lat, lng, formattedAddress } = req.body || {};
    if (!['offline', 'online', 'on_delivery'].includes(availabilityStatus)) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_STATUS', message: 'availabilityStatus must be offline, online, or on_delivery.' },
      });
      return;
    }

    const partner = await DeliveryPartner.findById(req.user.userId);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }
    if (!assertValidPartnerSession(partner, req, res)) return;

    if (partner.status !== 'active' || !partner.isActive) {
      res.status(403).json({
        success: false,
        error: { code: 'ACCOUNT_NOT_ACTIVE', message: 'Your account must be approved by admin before going online.' },
      });
      return;
    }

    if (availabilityStatus === 'offline') {
      if (partner.availabilityStatus === 'on_delivery') {
        res.status(409).json({
          success: false,
          error: {
            code: 'ACTIVE_DELIVERY_IN_PROGRESS',
            message: 'Complete or cancel your active delivery before going offline.',
          },
        });
        return;
      }
      partner.availabilityStatus = 'offline';
      partner.lastActiveAt = new Date();
      await partner.save();
      res.json({ success: true, data: partner.toJSON() });
      return;
    }

    if (partner.kycStatus !== 'verified') {
      res.status(403).json({
        success: false,
        error: {
          code: 'KYC_NOT_VERIFIED',
          message:
            partner.kycStatus === 'rejected'
              ? `KYC was rejected (${partner.kycRejectionReason || 're-upload documents'}).`
              : 'Complete KYC uploads and wait for admin verification before going online.',
        },
      });
      return;
    }

    const hasIncomingCoords =
      typeof lat === 'number' && typeof lng === 'number' && !Number.isNaN(lat) && !Number.isNaN(lng);
    const recentStoredTimestamp = partner.currentLocation?.updatedAt
      ? Date.parse(partner.currentLocation.updatedAt)
      : NaN;
    const hasFreshStoredCoords =
      typeof partner.currentLocation?.lat === 'number' &&
      typeof partner.currentLocation?.lng === 'number' &&
      !Number.isNaN(recentStoredTimestamp) &&
      Date.now() - recentStoredTimestamp <= 15 * 60_000;

    if (!hasIncomingCoords && !hasFreshStoredCoords) {
      res.status(422).json({
        success: false,
        error: {
          code: 'GPS_REQUIRED',
          message: 'Live GPS location is required to go online. Enable location services and retry.',
        },
      });
      return;
    }

    partner.availabilityStatus = availabilityStatus;
    partner.lastActiveAt = new Date();
    if (hasIncomingCoords) {
      partner.currentLocation = {
        lat,
        lng,
        formattedAddress: formattedAddress || partner.currentLocation?.formattedAddress,
        updatedAt: new Date().toISOString(),
      };
    }

    await partner.save();
    res.json({ success: true, data: partner.toJSON() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update availability.';
    res.status(500).json({ success: false, error: { code: 'UPDATE_FAILED', message } });
  }
}

/**
 * POST /api/v1/delivery/me/heartbeat
 * Lightweight keep-alive ping sent while rider is online so stationary GPS doesn't cause stale offline sweep.
 */
export async function heartbeatDeliveryPartner(req: Request, res: Response): Promise<void> {
  try {
    if (req.user?.role !== 'delivery_partner') {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Delivery partner access required.' },
      });
      return;
    }

    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    const hasCoords =
      req.body?.lat !== undefined &&
      req.body?.lng !== undefined &&
      !Number.isNaN(lat) &&
      !Number.isNaN(lng);

    const existingForSession = await DeliveryPartner.findById(req.user.userId).select('activeSessionId availabilityStatus');
    if (!existingForSession) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }
    if (!assertValidPartnerSession(existingForSession, req, res)) return;

    const now = new Date();
    const setFields: Record<string, unknown> = { lastActiveAt: now };
    if (hasCoords) {
      setFields.currentLocation = {
        lat,
        lng,
        formattedAddress: req.body?.formattedAddress || undefined,
        updatedAt: now.toISOString(),
      };
    }

    const updated = await DeliveryPartner.findByIdAndUpdate(
      req.user.userId,
      { $set: setFields },
      { new: true },
    );

    res.json({ success: true, data: updated ? updated.toJSON() : { lastActiveAt: now.toISOString() } });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Heartbeat failed.';
    res.status(500).json({ success: false, error: { code: 'HEARTBEAT_FAILED', message } });
  }
}

/**
 * POST /api/v1/delivery/me/location
 */
export async function updateDeliveryLocation(req: Request, res: Response): Promise<void> {
  try {
    if (req.user?.role !== 'delivery_partner') {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Delivery partner access required.' },
      });
      return;
    }

    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_COORDINATES', message: 'Valid numeric lat and lng are required.' },
      });
      return;
    }

    const existingForSession = await DeliveryPartner.findById(req.user.userId).select('activeSessionId');
    if (!existingForSession) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }
    if (!assertValidPartnerSession(existingForSession, req, res)) return;

    const updated = await DeliveryPartner.findByIdAndUpdate(
      req.user.userId,
      {
        $set: {
          currentLocation: {
            lat,
            lng,
            formattedAddress: req.body?.formattedAddress || undefined,
            updatedAt: new Date().toISOString(),
          },
          lastActiveAt: new Date(),
        },
      },
      { new: true },
    );

    if (!updated) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }

    res.json({ success: true, data: updated.toJSON() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update location.';
    res.status(500).json({ success: false, error: { code: 'UPDATE_FAILED', message } });
  }
}

// ==========================================
// ADMIN DELIVERY PARTNER CONTROLLERS
// ==========================================

const STALE_ONLINE_MAX_AGE_MS = Number(process.env.DELIVERY_STALE_ONLINE_MS ?? 15 * 60 * 1000);
let lastStaleSweepAt = 0;

/**
 * Automatically switches idle 'online' riders offline when their GPS & activity pings
 * have been silent for >15 minutes (e.g., phone died or app was uninstalled while Online).
 */
export async function sweepStaleOnlinePartners(nowMs = Date.now(), force = false): Promise<number> {
  if (!force && nowMs - lastStaleSweepAt < 30_000) return 0;
  lastStaleSweepAt = nowMs;
  const cutoffDate = new Date(nowMs - STALE_ONLINE_MAX_AGE_MS);
  const cutoffIso = cutoffDate.toISOString();
  try {
    const result = await DeliveryPartner.updateMany(
      {
        availabilityStatus: 'online',
        $and: [
          {
            $or: [
              { lastActiveAt: { $lt: cutoffDate } },
              { lastActiveAt: null },
              { lastActiveAt: { $exists: false } },
            ],
          },
          {
            $or: [
              { 'currentLocation.updatedAt': { $lt: cutoffIso } },
              { 'currentLocation.updatedAt': null },
              { 'currentLocation.updatedAt': { $exists: false } },
            ],
          },
        ],
      },
      { $set: { availabilityStatus: 'offline' } },
    );
    return Number((result as { modifiedCount?: number })?.modifiedCount || 0);
  } catch {
    return 0;
  }
}

/**
 * GET /api/v1/admin/delivery-partners
 */
export async function adminListDeliveryPartners(req: Request, res: Response): Promise<void> {
  try {
    await sweepStaleOnlinePartners();
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim();
    const availability = String(req.query.availability || '').trim();
    const kycStatus = String(req.query.kycStatus || '').trim();
    const vehicleType = String(req.query.vehicleType || '').trim();
    const partnerProgram = String(req.query.partnerProgram || '').trim();
    const dateRange = buildDateRangeCondition(req.query.dateFrom, req.query.dateTo);

    const filter: Record<string, unknown> = {};
    const andClauses: Record<string, unknown>[] = [];
    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      andClauses.push({
        $or: [
          { partnerId: regex },
          { name: regex },
          { mobileNumber: regex },
          { email: regex },
          { vehicleNumber: regex },
          { vehicleModel: regex },
          { city: regex },
          { pincode: regex },
        ],
      });
    }
    if (partnerProgram === 'vaygo') {
      andClauses.push({ partnerProgram: 'vaygo' });
    } else if (partnerProgram === 'rider') {
      andClauses.push({
        $or: [
          { partnerProgram: 'rider' },
          { partnerProgram: { $exists: false } },
          { partnerProgram: null },
        ],
      });
    }
    if (andClauses.length > 0) {
      filter.$and = andClauses;
    }
    if (status && status !== 'all') filter.status = status;
    if (availability && availability !== 'all') filter.availabilityStatus = availability;
    if (kycStatus && kycStatus !== 'all') filter.kycStatus = kycStatus;
    if (vehicleType && vehicleType !== 'all') filter.vehicleType = vehicleType;
    if (dateRange) filter.createdAt = dateRange;

    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));

    const partnersQuery = DeliveryPartner.find(filter)
      .select('-passwordHash -__v')
      .sort({ createdAt: -1 });
    if (hasPagination) {
      partnersQuery.skip((page - 1) * limit).limit(limit);
    }

    const [partners, total] = await Promise.all([
      partnersQuery.lean(),
      hasPagination ? DeliveryPartner.countDocuments(filter) : Promise.resolve(0),
    ]);
    res.json({
      success: true,
      data: partners.map((p) => {
        const { activeSessionId, ...rest } = p as typeof p & { activeSessionId?: string };
        return {
          ...rest,
          id: String(p._id),
          isKycComplete: isPartnerKycComplete(p),
          hasActiveSession: Boolean(activeSessionId),
        };
      }),
      total: hasPagination ? total : partners.length,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to list delivery partners.';
    res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message } });
  }
}

/**
 * POST /api/v1/admin/delivery-partners
 */
export async function adminCreateDeliveryPartner(req: Request, res: Response): Promise<void> {
  req.body.createdByAdmin = true;
  return registerDeliveryPartner(req, res);
}

/**
 * PATCH /api/v1/admin/delivery-partners/:id/status
 */
export async function adminUpdateDeliveryPartnerStatus(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const { status, isActive } = req.body || {};

    const partner = await DeliveryPartner.findById(id);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }

    if (status && ['active', 'pending_approval', 'suspended'].includes(status)) {
      partner.status = status;
      partner.isActive = status === 'active';
      if (status !== 'active') {
        partner.availabilityStatus = 'offline';
        partner.activeSessionId = undefined;
        partner.activeDeviceId = undefined;
        partner.activeDeviceLabel = undefined;
        partner.activeSessionPlatform = undefined;
        partner.activeSessionAt = undefined;
      }
    }

    if (typeof isActive === 'boolean') {
      partner.isActive = isActive;
      partner.status = isActive ? 'active' : 'pending_approval';
      if (!isActive) {
        partner.availabilityStatus = 'offline';
        partner.activeSessionId = undefined;
        partner.activeDeviceId = undefined;
        partner.activeDeviceLabel = undefined;
        partner.activeSessionPlatform = undefined;
        partner.activeSessionAt = undefined;
      }
    }

    await partner.save();
    res.json({ success: true, data: partner.toJSON() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update status.';
    res.status(500).json({ success: false, error: { code: 'UPDATE_FAILED', message } });
  }
}

/**
 * PATCH /api/v1/admin/delivery-partners/:id/password
 */
export async function adminResetDeliveryPartnerPassword(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const { password } = req.body || {};
    if (!password || String(password).length < 6) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_PASSWORD', message: 'Password must be at least 6 characters.' },
      });
      return;
    }

    const partner =
      (await DeliveryPartner.findById(id).catch(() => null)) ||
      (await DeliveryPartner.findOne({ $or: [{ partnerId: id }, { mobileNumber: id }] }));

    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }

    partner.passwordHash = await bcrypt.hash(String(password), BCRYPT_ROUNDS);
    await partner.save();

    res.json({ success: true, message: 'Delivery partner password reset successfully.' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to reset password.';
    res.status(500).json({ success: false, error: { code: 'RESET_FAILED', message } });
  }
}

/**
 * POST /api/v1/admin/delivery-partners/:id/reset-session
 * Clears the single-device lock so the rider can sign in on a replacement phone.
 */
export async function adminResetDeliveryPartnerSession(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const partner =
      (await DeliveryPartner.findById(id).catch(() => null)) ||
      (await DeliveryPartner.findOne({ $or: [{ partnerId: id }, { mobileNumber: id }] }));

    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }

    partner.activeSessionId = undefined;
    partner.activeDeviceId = undefined;
    partner.activeDeviceLabel = undefined;
    partner.activeSessionPlatform = undefined;
    partner.activeSessionAt = undefined;
    if (partner.availabilityStatus === 'online') {
      partner.availabilityStatus = 'offline';
    }
    await partner.save();

    res.json({
      success: true,
      data: partner.toJSON(),
      message: `Device lock reset for ${partner.name} (${partner.partnerId}). They can now sign in on a phone.`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to reset device lock.';
    res.status(500).json({ success: false, error: { code: 'RESET_SESSION_FAILED', message } });
  }
}

/**
 * POST /api/v1/admin/delivery-partners/:id/settle-cod
 * Reduces cashInHandPaise after partner deposits COD cash to the hub.
 */
export async function adminSettleDeliveryPartnerCod(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const partner = await DeliveryPartner.findById(id);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }

    const amountPaise =
      req.body?.amountPaise !== undefined
        ? Math.max(0, Math.round(Number(req.body.amountPaise)))
        : partner.cashInHandPaise;

    const settledAmount = Math.min(partner.cashInHandPaise, amountPaise);
    partner.cashInHandPaise = Math.max(0, partner.cashInHandPaise - settledAmount);
    await partner.save();

    res.json({
      success: true,
      data: partner.toJSON(),
      message: `Settled ₹${(settledAmount / 100).toFixed(2)} COD cash in hand.`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to settle COD cash.';
    res.status(500).json({ success: false, error: { code: 'SETTLE_FAILED', message } });
  }
}

/**
 * DELETE /api/v1/admin/delivery-partners/:id
 */
export async function adminDeleteDeliveryPartner(req: Request, res: Response): Promise<void> {
  try {
    const partner = await DeliveryPartner.findByIdAndDelete(req.params.id);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }
    res.json({ success: true, message: 'Delivery partner deleted successfully.' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to delete delivery partner.';
    res.status(500).json({ success: false, error: { code: 'DELETE_FAILED', message } });
  }
}

/**
 * PATCH /api/v1/admin/delivery-partners/:id/kyc
 * Admin verifies or rejects partner KYC documents.
 */
export async function adminUpdateDeliveryPartnerKyc(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const { kycStatus, reason } = req.body || {};

    if (!['unverified', 'submitted', 'verified', 'rejected'].includes(kycStatus)) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_KYC_STATUS', message: 'Invalid kycStatus value.' },
      });
      return;
    }

    if (kycStatus === 'rejected' && !String(reason || '').trim()) {
      res.status(422).json({
        success: false,
        error: { code: 'REASON_REQUIRED', message: 'Provide a rejection reason when rejecting KYC.' },
      });
      return;
    }

    const partner = await DeliveryPartner.findById(id);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }

    partner.kycStatus = kycStatus;
    if (kycStatus === 'verified') {
      partner.kycVerifiedAt = new Date();
      partner.kycRejectionReason = undefined;
      if (partner.status === 'pending_approval') {
        partner.status = 'active';
        partner.isActive = true;
      }
    } else {
      partner.kycVerifiedAt = undefined;
      partner.availabilityStatus = 'offline';
      partner.kycRejectionReason = kycStatus === 'rejected' ? String(reason).trim() : undefined;
    }

    await partner.save();
    res.json({ success: true, data: partner.toJSON() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update KYC status.';
    res.status(500).json({ success: false, error: { code: 'UPDATE_FAILED', message } });
  }
}

/**
 * PATCH /api/v1/admin/delivery-partners/:id
 * Admin override to update locked profile details, bank info, or clear/unlock KYC docs.
 */
export async function adminUpdateDeliveryPartnerDetails(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const partner = await DeliveryPartner.findById(id);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Delivery partner not found.' },
      });
      return;
    }

    const {
      name,
      email,
      mobileNumber,
      vehicleType,
      vehicleNumber,
      city,
      state,
      pincode,
      servicePincodes,
      drivingLicenseNumber,
      bankDetails,
      clearKycDocuments,
      kycStatus,
      kycRejectionReason,
    } = req.body || {};

    if (typeof name === 'string' && name.trim()) partner.name = name.trim();
    if (typeof email === 'string') partner.email = email.trim().toLowerCase();
    if (typeof mobileNumber === 'string' && mobileNumber.trim()) {
      const normalizedMobile = normalizeTenDigitMobile(mobileNumber);
      if (normalizedMobile.length < 10) {
        res.status(422).json({
          success: false,
          error: { code: 'INVALID_MOBILE', message: 'Valid 10-digit mobile number is required.' },
        });
        return;
      }
      partner.mobileNumber = normalizedMobile;
    }
    if (vehicleType && VEHICLE_TYPES.includes(vehicleType)) {
      partner.vehicleType = vehicleType;
    }
    if (typeof vehicleNumber === 'string' && vehicleNumber.trim()) {
      partner.vehicleNumber = vehicleNumber.trim().toUpperCase();
    }
    if (typeof city === 'string' && city.trim()) partner.city = city.trim();
    if (typeof state === 'string' && state.trim()) partner.state = state.trim();
    if (typeof pincode === 'string' && pincode.trim()) partner.pincode = pincode.trim();
    if (servicePincodes !== undefined) {
      partner.servicePincodes = parseServicePincodes(servicePincodes, partner.pincode);
    }

    if (drivingLicenseNumber !== undefined) {
      partner.kycDocuments = {
        ...partner.kycDocuments,
        drivingLicenseNumber: String(drivingLicenseNumber || '').trim().toUpperCase(),
      };
    }

    if (Array.isArray(clearKycDocuments) && clearKycDocuments.length > 0) {
      const nextDocs = { ...(partner.kycDocuments || {}) };
      for (const field of clearKycDocuments) {
        if (KYC_FIELDS.includes(field as (typeof KYC_FIELDS)[number])) {
          delete nextDocs[field as (typeof KYC_FIELDS)[number]];
        }
      }
      partner.kycDocuments = nextDocs;
      if (!kycStatus && partner.kycStatus === 'verified') {
        partner.kycStatus = 'rejected';
        partner.kycVerifiedAt = undefined;
        partner.availabilityStatus = 'offline';
        partner.kycRejectionReason =
          String(kycRejectionReason || '').trim() || 'Document unlocked by admin for re-upload.';
      }
    }

    if (bankDetails && typeof bankDetails === 'object') {
      partner.bankDetails = {
        ...partner.bankDetails,
        ...(bankDetails.accountHolderName !== undefined
          ? { accountHolderName: String(bankDetails.accountHolderName || '').trim() }
          : {}),
        ...(bankDetails.accountNumber !== undefined
          ? { accountNumber: String(bankDetails.accountNumber || '').replace(/\s+/g, '') }
          : {}),
        ...(bankDetails.ifscCode !== undefined
          ? { ifscCode: String(bankDetails.ifscCode || '').trim().toUpperCase() }
          : {}),
        ...(bankDetails.upiId !== undefined
          ? { upiId: String(bankDetails.upiId || '').trim().toLowerCase() }
          : {}),
      };
    }

    if (kycStatus && ['unverified', 'submitted', 'verified', 'rejected'].includes(kycStatus)) {
      partner.kycStatus = kycStatus;
      if (kycStatus === 'verified') {
        partner.kycVerifiedAt = new Date();
        partner.kycRejectionReason = undefined;
      } else {
        partner.kycVerifiedAt = undefined;
        partner.availabilityStatus = 'offline';
        partner.kycRejectionReason =
          kycStatus === 'rejected' ? String(kycRejectionReason || '').trim() : undefined;
      }
    }

    await partner.save();
    res.json({
      success: true,
      data: partner.toJSON(),
      message: 'Partner profile updated by admin.',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update partner details.';
    res.status(500).json({ success: false, error: { code: 'UPDATE_FAILED', message } });
  }
}

// ==========================================
// DELIVERY ANDROID APK RELEASE & REDIRECT ENDPOINTS
// ==========================================

/**
 * GET /api/v1/delivery/app-release
 */
export async function getDeliveryAppRelease(_req: Request, res: Response): Promise<void> {
  try {
    const info = await getDeliveryAppReleaseInfo();
    res.json({ success: true, data: info });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load app release info.';
    res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message } });
  }
}

/**
 * GET /api/v1/delivery/app-download
 * Redirects browser or native downloader to whichever hosted APK link (GitHub Releases / Cloudflare R2 / Play Store) is configured.
 */
export async function downloadDeliveryAppApk(_req: Request, res: Response): Promise<void> {
  try {
    const info = await getDeliveryAppReleaseInfo();
    const targetUrl = info.apkUrl || info.playStoreUrl || '';

    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      res.status(404).json({
        success: false,
        error: {
          code: 'APK_NOT_CONFIGURED',
          message: 'Android APK download link has not been configured yet. Set it in Admin Portal or DELIVERY_APK_URL.',
        },
      });
      return;
    }

    res.redirect(302, targetUrl);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to resolve download link.';
    res.status(500).json({ success: false, error: { code: 'DOWNLOAD_ERROR', message } });
  }
}

/**
 * PUT /api/v1/admin/delivery-app-release
 */
export async function adminUpdateDeliveryAppRelease(req: Request, res: Response): Promise<void> {
  try {
    const existing = await AppRelease.findOne({ key: 'delivery_android' }).lean().catch(() => null);

    const {
      versionName,
      versionCode,
      minSupportedVersionCode,
      apkUrl,
      playStoreUrl,
      releaseNotes,
      forceUpdate,
      webVersion,
      webBuild,
      webBundleUrl,
      minNativeVersionCode,
    } = req.body || {};

    const cleanApkUrl =
      apkUrl !== undefined ? String(apkUrl || '').trim() : existing?.apkUrl || '';
    const cleanPlayStoreUrl =
      playStoreUrl !== undefined ? String(playStoreUrl || '').trim() : existing?.playStoreUrl || '';
    const cleanWebBundleUrl =
      webBundleUrl !== undefined ? String(webBundleUrl || '').trim() : existing?.webBundleUrl || '';

    if (cleanApkUrl && !/^https?:\/\//i.test(cleanApkUrl)) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_URL', message: 'apkUrl must start with http:// or https://' },
      });
      return;
    }
    if (cleanPlayStoreUrl && !/^https?:\/\//i.test(cleanPlayStoreUrl)) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_URL', message: 'playStoreUrl must start with http:// or https://' },
      });
      return;
    }
    if (cleanWebBundleUrl && !/^https?:\/\//i.test(cleanWebBundleUrl)) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_URL', message: 'webBundleUrl must start with http:// or https://' },
      });
      return;
    }

    const codeNum = Number(versionCode ?? existing?.versionCode ?? 104);
    const minNum = Number(minSupportedVersionCode ?? existing?.minSupportedVersionCode ?? 100);
    const webBuildNum = Number(webBuild ?? existing?.webBuild ?? 0);
    const minNativeNum = Number(minNativeVersionCode ?? existing?.minNativeVersionCode ?? codeNum);
    if (!Number.isInteger(codeNum) || codeNum < 1 || !Number.isInteger(minNum) || minNum < 1) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_VERSION_CODE', message: 'versionCode and minSupportedVersionCode must be positive integers.' },
      });
      return;
    }

    const nextVersionName = String(versionName ?? existing?.versionName ?? '1.0.4').trim();
    const nextWebVersion = String(webVersion ?? existing?.webVersion ?? '').trim();
    const nextWebBuild = Number.isInteger(webBuildNum) && webBuildNum >= 0 ? webBuildNum : 0;
    const nextMinNative = Number.isInteger(minNativeNum) && minNativeNum >= 1 ? minNativeNum : codeNum;
    const nextNotes = String(releaseNotes ?? existing?.releaseNotes ?? '').trim();
    const nextForce = forceUpdate !== undefined ? Boolean(forceUpdate) : Boolean(existing?.forceUpdate);

    const historyReleaseKey =
      cleanWebBundleUrl && nextWebBuild > 0
        ? `ota-admin:${nextMinNative}-b${nextWebBuild}`
        : `apk-admin:${codeNum}`;

    await AppRelease.findOneAndUpdate(
      { key: 'delivery_android' },
      {
        $set: {
          key: 'delivery_android',
          versionName: nextVersionName,
          versionCode: codeNum,
          minSupportedVersionCode: minNum,
          apkUrl: cleanApkUrl,
          playStoreUrl: cleanPlayStoreUrl,
          releaseNotes: nextNotes,
          forceUpdate: nextForce,
          webVersion: nextWebVersion,
          webBuild: nextWebBuild,
          webBundleUrl: cleanWebBundleUrl,
          minNativeVersionCode: nextMinNative,
          highestSyncedApkCode: Math.max(Number(existing?.highestSyncedApkCode ?? 0), codeNum),
          highestSyncedOtaBuild: Math.max(Number(existing?.highestSyncedOtaBuild ?? 0), nextWebBuild),
          activeReleaseKey: historyReleaseKey,
          updatedBy: req.user?.email || 'Admin',
        },
      },
      { upsert: true, new: true },
    );

    await AppReleaseHistory.findOneAndUpdate(
      { releaseKey: historyReleaseKey },
      {
        $set: {
          releaseKey: historyReleaseKey,
          kind: cleanWebBundleUrl && nextWebBuild > 0 ? 'ota' : 'apk',
          versionName: nextVersionName,
          versionCode: codeNum,
          minSupportedVersionCode: minNum,
          apkUrl: cleanApkUrl,
          playStoreUrl: cleanPlayStoreUrl,
          webVersion: nextWebVersion,
          webBuild: nextWebBuild,
          webBundleUrl: cleanWebBundleUrl,
          minNativeVersionCode: nextMinNative,
          releaseNotes: nextNotes,
          forceUpdate: nextForce,
          publishedBy: req.user?.email || 'Admin',
          publishedAt: new Date(),
        },
      },
      { upsert: true },
    ).catch(() => undefined);

    const updatedInfo = await getDeliveryAppReleaseInfo();
    res.json({ success: true, data: updatedInfo, message: 'Delivery APK release settings saved.' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to save release settings.';
    res.status(500).json({ success: false, error: { code: 'UPDATE_FAILED', message } });
  }
}

/**
 * GET /api/v1/admin/delivery-app-release/history
 */
export async function adminGetDeliveryAppReleaseHistory(req: Request, res: Response): Promise<void> {
  try {
    const forceSync = req.query.sync === 'true';
    const result = await getDeliveryAppReleaseHistory(forceSync);
    res.json({ success: true, data: result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load release history.';
    res.status(500).json({ success: false, error: { code: 'HISTORY_FAILED', message } });
  }
}

/**
 * POST /api/v1/admin/delivery-app-release/rollback
 */
export async function adminRollbackDeliveryAppRelease(req: Request, res: Response): Promise<void> {
  try {
    const { historyId, releaseKey } = req.body || {};
    if (!historyId && !releaseKey) {
      res.status(422).json({
        success: false,
        error: { code: 'MISSING_TARGET', message: 'Provide historyId or releaseKey to roll back.' },
      });
      return;
    }

    const result = await rollbackDeliveryAppRelease({
      historyId: historyId ? String(historyId) : undefined,
      releaseKey: releaseKey ? String(releaseKey) : undefined,
      actorEmail: req.user?.email || 'Admin',
    });

    res.json({
      success: true,
      data: { current: result.current, history: result.history },
      message: result.summary,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to roll back release.';
    res.status(400).json({ success: false, error: { code: 'ROLLBACK_FAILED', message } });
  }
}
