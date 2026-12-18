import mongoose, { Schema, Document } from 'mongoose';
import type {
  DeliveryGeoPoint,
  DeliveryKycStatus,
  DeliveryPartnerStatus,
  TaxiPartnerKycDocuments,
  TaxiVehicleType,
} from '@ornate/types';

export interface ITaxiPartner extends Document {
  partnerId: string;
  name: string;
  email: string;
  mobileNumber: string;
  passwordHash: string;
  role: 'taxi_partner';
  vehicleType: TaxiVehicleType;
  vehicleModel?: string;
  vehicleNumber: string;
  commercialPermitNumber?: string;
  city: string;
  state: string;
  pincode: string;
  serviceAreas: string[];
  status: DeliveryPartnerStatus;
  isActive: boolean;
  kycStatus: DeliveryKycStatus;
  kycRejectionReason?: string;
  kycVerifiedAt?: Date;
  currentLocation?: DeliveryGeoPoint;
  kycDocuments?: TaxiPartnerKycDocuments;
  rating: number;
  totalTrips: number;
  createdAt: Date;
  updatedAt: Date;
}

const geoPointSchema = new Schema<DeliveryGeoPoint>(
  {
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    formattedAddress: { type: String, trim: true },
    updatedAt: { type: String },
  },
  { _id: false },
);

const taxiKycSchema = new Schema<TaxiPartnerKycDocuments>(
  {
    drivingLicenseNumber: { type: String, trim: true },
    drivingLicenseUrl: { type: String, trim: true },
    vehicleRcUrl: { type: String, trim: true },
    idProofUrl: { type: String, trim: true },
    profilePhotoUrl: { type: String, trim: true },
    permitUrl: { type: String, trim: true },
  },
  { _id: false },
);

const taxiPartnerSchema = new Schema<ITaxiPartner>(
  {
    partnerId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    mobileNumber: { type: String, required: true, trim: true, unique: true, index: true },
    passwordHash: { type: String, required: true },
    role: { type: String, default: 'taxi_partner', index: true },
    vehicleType: {
      type: String,
      enum: ['auto', 'bike_taxi', 'hatchback', 'sedan', 'suv', 'luxury'],
      default: 'hatchback',
    },
    vehicleModel: { type: String, trim: true },
    vehicleNumber: { type: String, required: true, trim: true, uppercase: true },
    commercialPermitNumber: { type: String, trim: true, uppercase: true },
    city: { type: String, required: true, trim: true, index: true },
    state: { type: String, required: true, trim: true },
    pincode: { type: String, required: true, trim: true, index: true },
    serviceAreas: { type: [String], default: [], index: true },
    status: {
      type: String,
      enum: ['pending_approval', 'active', 'suspended'],
      default: 'pending_approval',
      index: true,
    },
    isActive: { type: Boolean, default: false, index: true },
    kycStatus: {
      type: String,
      enum: ['unverified', 'submitted', 'verified', 'rejected'],
      default: 'unverified',
      index: true,
    },
    kycRejectionReason: { type: String, trim: true },
    kycVerifiedAt: { type: Date },
    currentLocation: { type: geoPointSchema, default: undefined },
    kycDocuments: { type: taxiKycSchema, default: {} },
    rating: { type: Number, default: 5.0, min: 0, max: 5 },
    totalTrips: { type: Number, default: 0, min: 0 },
  },
  {
    timestamps: true,
    collection: 'taxi_partners',
    toJSON: {
      virtuals: true,
      transform: (doc, ret: Record<string, unknown>) => {
        ret.id = ret._id ? String(ret._id) : ret.id;
        ret.isKycComplete = isTaxiPartnerKycComplete(doc as unknown as ITaxiPartner);
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  },
);

taxiPartnerSchema.index({ status: 1, createdAt: -1 });
taxiPartnerSchema.index({ kycStatus: 1, createdAt: -1 });
taxiPartnerSchema.index({ vehicleType: 1, createdAt: -1 });

export function isTaxiPartnerKycComplete(partner: {
  kycDocuments?: TaxiPartnerKycDocuments;
}): boolean {
  const docs = partner.kycDocuments || {};
  return Boolean(
    docs.idProofUrl?.trim() &&
      docs.drivingLicenseNumber?.trim() &&
      docs.drivingLicenseUrl?.trim() &&
      docs.vehicleRcUrl?.trim(),
  );
}

export const TaxiPartner = mongoose.model<ITaxiPartner>(
  'TaxiPartner',
  taxiPartnerSchema,
  'taxi_partners',
);

export async function generateNextTaxiPartnerId(): Promise<string> {
  const lastPartner = await TaxiPartner.findOne({ partnerId: /^TXI\d+$/ })
    .sort({ createdAt: -1 })
    .select('partnerId');

  let maxNum = 0;
  if (lastPartner?.partnerId) {
    const match = lastPartner.partnerId.match(/^TXI(\d+)$/);
    if (match) {
      maxNum = Math.max(maxNum, parseInt(match[1], 10));
    }
  }

  return `TXI${String(maxNum + 1).padStart(5, '0')}`;
}
