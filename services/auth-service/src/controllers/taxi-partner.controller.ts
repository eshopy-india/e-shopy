import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import {
  TaxiPartner,
  generateNextTaxiPartnerId,
  isTaxiPartnerKycComplete,
} from '../models/taxi-partner.model.js';
import { signAccessToken, signRefreshToken } from '../utils/jwt.js';
import { uploadImageWithFallback } from './delivery-partner.controller.js';
import { buildDateRangeCondition } from '../utils/date-filter.js';
import { createLogger } from '@ornate/logger';

const log = createLogger('taxi-partner-controller');
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS ?? 12);

const TAXI_VEHICLES = ['auto', 'bike_taxi', 'hatchback', 'sedan', 'suv', 'luxury'] as const;
const TAXI_KYC_FIELDS = [
  'drivingLicenseUrl',
  'vehicleRcUrl',
  'idProofUrl',
  'profilePhotoUrl',
  'permitUrl',
] as const;

const registerTaxiSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters.'),
  mobileNumber: z.string().trim().min(10, 'Valid 10-digit mobile number is required.'),
  email: z.string().trim().email('Invalid email address.').optional().or(z.literal('')),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
  vehicleType: z.enum(TAXI_VEHICLES).default('hatchback'),
  vehicleModel: z.string().trim().min(2, 'Vehicle model is required (e.g., Swift Dzire).').optional(),
  vehicleNumber: z.string().trim().min(2, 'Vehicle registration number is required.'),
  commercialPermitNumber: z.string().trim().optional(),
  drivingLicenseNumber: z.string().trim().min(4, 'Driving license number is required.'),
  city: z.string().trim().min(2, 'City is required.'),
  state: z.string().trim().min(2, 'State is required.'),
  pincode: z.string().trim().min(4, 'Pincode is required.'),
  serviceAreas: z.union([z.array(z.string()), z.string()]).optional(),
  lat: z.coerce.number().optional(),
  lng: z.coerce.number().optional(),
});

function normalizeMobile(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function parseServiceAreas(raw: string[] | string | undefined, fallbackPincode: string): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,\n]+/)
      : [];
  const cleaned = list.map((s) => String(s).trim()).filter(Boolean);
  if (fallbackPincode && !cleaned.includes(fallbackPincode)) {
    cleaned.unshift(fallbackPincode);
  }
  return Array.from(new Set(cleaned));
}

function buildTaxiTokens(partner: { _id: unknown; email: string; partnerId: string }) {
  const accessToken = signAccessToken({
    userId: String(partner._id),
    email: partner.email,
    role: 'taxi_partner',
    taxiPartnerId: partner.partnerId,
  });
  const refreshToken = signRefreshToken({
    userId: String(partner._id),
  });
  return { accessToken, refreshToken };
}

/**
 * POST /api/v1/taxi-partners/register
 */
export async function registerTaxiPartner(req: Request, res: Response): Promise<void> {
  try {
    const parsed = registerTaxiSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message || 'Invalid ODOO Taxi registration data.',
          details: parsed.error.issues,
        },
      });
      return;
    }

    const data = parsed.data;
    const cleanMobile = normalizeMobile(data.mobileNumber);
    if (cleanMobile.length < 10) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_MOBILE', message: 'Please provide a valid 10-digit mobile number.' },
      });
      return;
    }

    const cleanEmail = (data.email || `${cleanMobile}@taxi.eshopy.biz`).toLowerCase().trim();

    const [existingMobile, existingEmail] = await Promise.all([
      TaxiPartner.findOne({ mobileNumber: cleanMobile }).select('_id').lean(),
      TaxiPartner.findOne({ email: cleanEmail }).select('_id').lean(),
    ]);

    if (existingMobile) {
      res.status(409).json({
        success: false,
        error: { code: 'MOBILE_EXISTS', message: 'An ODOO Taxi account with this mobile number already exists.' },
      });
      return;
    }

    if (existingEmail) {
      res.status(409).json({
        success: false,
        error: { code: 'EMAIL_EXISTS', message: 'An ODOO Taxi account with this email already exists.' },
      });
      return;
    }

    const isAdminActor = Boolean(
      req.user &&
        (req.user.role === 'admin' ||
          req.user.role === 'super_admin' ||
          req.user.role === 'order_manager'),
    );
    const isCreatedByAdmin = Boolean(isAdminActor && req.body?.createdByAdmin);
    const verifyKycOnCreate = Boolean(isCreatedByAdmin && req.body?.verifyKyc);

    const [partnerId, passwordHash] = await Promise.all([
      generateNextTaxiPartnerId(),
      bcrypt.hash(data.password, BCRYPT_ROUNDS),
    ]);

    const partner = new TaxiPartner({
      partnerId,
      name: data.name,
      email: cleanEmail,
      mobileNumber: cleanMobile,
      passwordHash,
      role: 'taxi_partner',
      vehicleType: data.vehicleType,
      vehicleModel: data.vehicleModel || undefined,
      vehicleNumber: data.vehicleNumber.toUpperCase(),
      commercialPermitNumber: data.commercialPermitNumber
        ? data.commercialPermitNumber.toUpperCase()
        : undefined,
      city: data.city,
      state: data.state,
      pincode: data.pincode,
      serviceAreas: parseServiceAreas(data.serviceAreas, data.pincode),
      status: isCreatedByAdmin ? 'active' : 'pending_approval',
      isActive: isCreatedByAdmin,
      kycStatus: verifyKycOnCreate ? 'verified' : 'unverified',
      kycVerifiedAt: verifyKycOnCreate ? new Date() : undefined,
      currentLocation:
        typeof data.lat === 'number' && typeof data.lng === 'number' && !Number.isNaN(data.lat) && !Number.isNaN(data.lng)
          ? { lat: data.lat, lng: data.lng, updatedAt: new Date().toISOString() }
          : undefined,
      kycDocuments: {
        drivingLicenseNumber: data.drivingLicenseNumber.toUpperCase(),
      },
    });

    await partner.save();
    const tokens = buildTaxiTokens(partner);
    log.info({ partnerId: partner.partnerId, status: partner.status }, 'ODOO Taxi partner registered');

    res.status(201).json({
      success: true,
      data: {
        ...tokens,
        partner: partner.toJSON(),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to register ODOO Taxi partner.';
    log.error({ err: message }, 'Taxi partner registration failed');
    res.status(500).json({
      success: false,
      error: { code: 'REGISTRATION_FAILED', message },
    });
  }
}

/**
 * POST /api/v1/taxi-partners/me/documents
 */
export async function uploadTaxiPartnerDocument(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.userId || req.user.role !== 'taxi_partner') {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'ODOO Taxi partner access required.' },
      });
      return;
    }

    const partner = await TaxiPartner.findById(req.user.userId);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'ODOO Taxi partner account not found.' },
      });
      return;
    }

    const docType = String(req.body?.docType || '').trim() as (typeof TAXI_KYC_FIELDS)[number];
    if (!TAXI_KYC_FIELDS.includes(docType)) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_DOC_TYPE', message: 'Unsupported KYC document type.' },
      });
      return;
    }

    const files = (req.files as Express.Multer.File[] | undefined) || [];
    const uploadedFile = files[0];
    if (!uploadedFile) {
      res.status(400).json({
        success: false,
        error: { code: 'FILE_REQUIRED', message: 'Select an image file to upload.' },
      });
      return;
    }

    const uploaded = await uploadImageWithFallback(uploadedFile, `taxi-partners/${partner.partnerId}`);
    const nextDocs = { ...(partner.kycDocuments || {}), [docType]: uploaded.url };
    partner.kycDocuments = nextDocs;

    if (isTaxiPartnerKycComplete({ kycDocuments: nextDocs }) && partner.kycStatus !== 'verified') {
      partner.kycStatus = 'submitted';
      partner.kycRejectionReason = undefined;
    }

    await partner.save();
    res.json({
      success: true,
      data: {
        docType,
        url: uploaded.url,
        partner: partner.toJSON(),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Document upload failed.';
    res.status(500).json({ success: false, error: { code: 'UPLOAD_FAILED', message } });
  }
}

/**
 * GET /api/v1/admin/taxi-partners
 */
export async function adminListTaxiPartners(req: Request, res: Response): Promise<void> {
  try {
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim();
    const kycStatus = String(req.query.kycStatus || '').trim();
    const vehicleType = String(req.query.vehicleType || '').trim();
    const dateRange = buildDateRangeCondition(req.query.dateFrom, req.query.dateTo);

    const filter: Record<string, unknown> = {};
    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { partnerId: regex },
        { name: regex },
        { mobileNumber: regex },
        { email: regex },
        { vehicleNumber: regex },
        { vehicleModel: regex },
        { city: regex },
        { pincode: regex },
      ];
    }
    if (status && status !== 'all') filter.status = status;
    if (kycStatus && kycStatus !== 'all') filter.kycStatus = kycStatus;
    if (vehicleType && vehicleType !== 'all') filter.vehicleType = vehicleType;
    if (dateRange) filter.createdAt = dateRange;

    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));

    const query = TaxiPartner.find(filter).select('-passwordHash -__v').sort({ createdAt: -1 });
    if (hasPagination) {
      query.skip((page - 1) * limit).limit(limit);
    }

    const [partners, total] = await Promise.all([
      query.lean(),
      hasPagination ? TaxiPartner.countDocuments(filter) : Promise.resolve(0),
    ]);

    res.json({
      success: true,
      data: partners.map((p) => ({
        ...p,
        id: String(p._id),
        isKycComplete: isTaxiPartnerKycComplete(p),
      })),
      total: hasPagination ? total : partners.length,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to list ODOO Taxi partners.';
    res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message } });
  }
}

/**
 * POST /api/v1/admin/taxi-partners
 */
export async function adminCreateTaxiPartner(req: Request, res: Response): Promise<void> {
  req.body = { ...(req.body || {}), createdByAdmin: true };
  return registerTaxiPartner(req, res);
}

/**
 * PATCH /api/v1/admin/taxi-partners/:id/status
 */
export async function adminUpdateTaxiPartnerStatus(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const { status, isActive } = req.body || {};
    const partner = await TaxiPartner.findById(id);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'ODOO Taxi partner not found.' },
      });
      return;
    }

    if (status && ['active', 'pending_approval', 'suspended'].includes(status)) {
      partner.status = status;
      partner.isActive = status === 'active';
    }
    if (typeof isActive === 'boolean') {
      partner.isActive = isActive;
      partner.status = isActive ? 'active' : 'pending_approval';
    }

    await partner.save();
    res.json({ success: true, data: partner.toJSON() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update ODOO Taxi partner status.';
    res.status(500).json({ success: false, error: { code: 'UPDATE_FAILED', message } });
  }
}

/**
 * PATCH /api/v1/admin/taxi-partners/:id/kyc
 */
export async function adminUpdateTaxiPartnerKyc(req: Request, res: Response): Promise<void> {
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

    const partner = await TaxiPartner.findById(id);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'ODOO Taxi partner not found.' },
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
 * PATCH /api/v1/admin/taxi-partners/:id
 */
export async function adminUpdateTaxiPartnerDetails(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const partner = await TaxiPartner.findById(id);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'ODOO Taxi partner not found.' },
      });
      return;
    }

    const {
      name,
      email,
      mobileNumber,
      vehicleType,
      vehicleModel,
      vehicleNumber,
      commercialPermitNumber,
      drivingLicenseNumber,
      city,
      state,
      pincode,
      serviceAreas,
    } = req.body || {};

    if (typeof name === 'string' && name.trim()) partner.name = name.trim();
    if (typeof email === 'string' && email.trim()) partner.email = email.trim().toLowerCase();
    if (typeof mobileNumber === 'string' && mobileNumber.trim()) {
      const normalized = normalizeMobile(mobileNumber);
      if (normalized.length < 10) {
        res.status(422).json({
          success: false,
          error: { code: 'INVALID_MOBILE', message: 'Valid 10-digit mobile number is required.' },
        });
        return;
      }
      partner.mobileNumber = normalized;
    }
    if (vehicleType && TAXI_VEHICLES.includes(vehicleType)) {
      partner.vehicleType = vehicleType;
    }
    if (typeof vehicleModel === 'string') partner.vehicleModel = vehicleModel.trim();
    if (typeof vehicleNumber === 'string' && vehicleNumber.trim()) {
      partner.vehicleNumber = vehicleNumber.trim().toUpperCase();
    }
    if (typeof commercialPermitNumber === 'string') {
      partner.commercialPermitNumber = commercialPermitNumber.trim().toUpperCase();
    }
    if (drivingLicenseNumber !== undefined) {
      partner.kycDocuments = {
        ...partner.kycDocuments,
        drivingLicenseNumber: String(drivingLicenseNumber || '').trim().toUpperCase(),
      };
    }
    if (typeof city === 'string' && city.trim()) partner.city = city.trim();
    if (typeof state === 'string' && state.trim()) partner.state = state.trim();
    if (typeof pincode === 'string' && pincode.trim()) partner.pincode = pincode.trim();
    if (serviceAreas !== undefined) {
      partner.serviceAreas = parseServiceAreas(serviceAreas, partner.pincode);
    }

    await partner.save();
    res.json({ success: true, data: partner.toJSON(), message: 'ODOO Taxi partner updated.' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update ODOO Taxi partner.';
    res.status(500).json({ success: false, error: { code: 'UPDATE_FAILED', message } });
  }
}

/**
 * PATCH /api/v1/admin/taxi-partners/:id/password
 */
export async function adminResetTaxiPartnerPassword(req: Request, res: Response): Promise<void> {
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

    const partner = await TaxiPartner.findById(id);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'ODOO Taxi partner not found.' },
      });
      return;
    }

    partner.passwordHash = await bcrypt.hash(String(password), BCRYPT_ROUNDS);
    await partner.save();
    res.json({ success: true, message: 'Password reset successfully.' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to reset password.';
    res.status(500).json({ success: false, error: { code: 'RESET_FAILED', message } });
  }
}

/**
 * DELETE /api/v1/admin/taxi-partners/:id
 */
export async function adminDeleteTaxiPartner(req: Request, res: Response): Promise<void> {
  try {
    const partner = await TaxiPartner.findByIdAndDelete(req.params.id);
    if (!partner) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'ODOO Taxi partner not found.' },
      });
      return;
    }
    res.json({ success: true, message: 'ODOO Taxi partner deleted successfully.' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to delete ODOO Taxi partner.';
    res.status(500).json({ success: false, error: { code: 'DELETE_FAILED', message } });
  }
}
