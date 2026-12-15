import mongoose, { Schema, Document } from 'mongoose';
import type {
  CarrierAssignedRiderSnapshot,
  CarrierOrderStatus,
  CarrierPackageInfo,
  CarrierPricingSummary,
  CarrierStatusHistoryEntry,
  CarrierVehicleOptionKey,
  DeliveryStopLocation,
  DeliveryTrackingEvent,
  DeliveryVehicleType,
  PaymentStatus,
} from '@ornate/types';
import {
  CARRIER_ORDER_STATUSES,
  CARRIER_PACKAGE_CATEGORIES,
  CARRIER_VEHICLE_KEYS,
} from '../domain/carrier-lifecycle.js';
import { PAYMENT_STATUSES } from '../domain/order-lifecycle.js';

export interface ICarrierOrder extends Document {
  bookingCode: string;
  userId: string;
  customerEmail: string;
  customerName: string;
  customerPhone: string;
  vehicleKey: CarrierVehicleOptionKey;
  vehicleLabel: string;
  matchedPartnerVehicles: DeliveryVehicleType[];
  pickupLocation: DeliveryStopLocation;
  dropLocation: DeliveryStopLocation;
  packageInfo: CarrierPackageInfo;
  distanceKm: number;
  estimatedDurationMin: number;
  pricing: CarrierPricingSummary;
  paymentStatus: PaymentStatus;
  paymentMethod: string;
  paymentReference?: string;
  gatewayOrderId?: string;
  status: CarrierOrderStatus;
  pickupOtp: string;
  pickupOtpVerified: boolean;
  pickupOtpVerifiedAt?: Date;
  deliveryOtpVerified: boolean;
  deliveryOtpVerifiedPhone?: string;
  deliveryDetails?: CarrierAssignedRiderSnapshot;
  trackingHistory: DeliveryTrackingEvent[];
  statusHistory: CarrierStatusHistoryEntry[];
  cancellationReason?: string;
  cancelledBy?: string;
  cancelledAt?: Date;
  deliveredAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const stopLocationSchema = new Schema<DeliveryStopLocation>(
  {
    name: { type: String, required: true },
    phone: { type: String, required: true },
    line1: { type: String, required: true },
    line2: { type: String },
    city: { type: String, required: true },
    state: { type: String },
    pincode: { type: String, required: true },
    lat: { type: Number },
    lng: { type: Number },
  },
  { _id: false },
);

const carrierOrderSchema = new Schema<ICarrierOrder>(
  {
    bookingCode: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    customerEmail: { type: String, required: true, index: true },
    customerName: { type: String, required: true },
    customerPhone: { type: String, required: true },
    vehicleKey: {
      type: String,
      enum: [...CARRIER_VEHICLE_KEYS],
      required: true,
      index: true,
    },
    vehicleLabel: { type: String, required: true },
    matchedPartnerVehicles: [{ type: String }],
    pickupLocation: { type: stopLocationSchema, required: true },
    dropLocation: { type: stopLocationSchema, required: true },
    packageInfo: {
      category: {
        type: String,
        enum: [...CARRIER_PACKAGE_CATEGORIES],
        default: 'other',
      },
      description: { type: String, required: true },
      weightLabel: { type: String, default: 'Up to 5 kg' },
      isFragile: { type: Boolean, default: false },
      deliveryInstructions: { type: String },
      declaredValuePaise: { type: Number },
    },
    distanceKm: { type: Number, required: true },
    estimatedDurationMin: { type: Number, required: true },
    pricing: {
      baseFarePaise: { type: Number, required: true },
      distanceFarePaise: { type: Number, required: true },
      gstPaise: { type: Number, default: 0 },
      grandTotalPaise: { type: Number, required: true },
      walletAmountPaidPaise: { type: Number, default: 0 },
      gatewayAmountPaise: { type: Number, default: 0 },
      riderPayoutPaise: { type: Number, required: true },
    },
    paymentStatus: {
      type: String,
      enum: [...PAYMENT_STATUSES],
      default: 'pending',
      index: true,
    },
    paymentMethod: { type: String, required: true },
    paymentReference: { type: String },
    gatewayOrderId: { type: String },
    status: {
      type: String,
      enum: [...CARRIER_ORDER_STATUSES],
      default: 'payment_pending',
      index: true,
    },
    pickupOtp: { type: String, required: true },
    pickupOtpVerified: { type: Boolean, default: false },
    pickupOtpVerifiedAt: { type: Date },
    deliveryOtpVerified: { type: Boolean, default: false },
    deliveryOtpVerifiedPhone: { type: String },
    deliveryDetails: { type: Schema.Types.Mixed, default: undefined },
    trackingHistory: [
      {
        status: { type: String, required: true },
        note: { type: String },
        lat: { type: Number },
        lng: { type: Number },
        changedBy: { type: String },
        timestamp: { type: String, required: true },
      },
    ],
    statusHistory: [
      {
        status: { type: String, required: true },
        changedBy: { type: String, required: true },
        changedAt: { type: String, required: true },
        note: { type: String },
      },
    ],
    cancellationReason: { type: String },
    cancelledBy: { type: String },
    cancelledAt: { type: Date },
    deliveredAt: { type: Date },
  },
  {
    timestamps: true,
    collection: 'carrier_orders',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.id = ret._id ? String(ret._id) : ret.id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

carrierOrderSchema.index({ userId: 1, createdAt: -1 });
carrierOrderSchema.index({ status: 1, createdAt: -1 });
carrierOrderSchema.index({ 'deliveryDetails.partnerId': 1, status: 1 });
carrierOrderSchema.index({ createdAt: -1 });

export const CarrierOrder = mongoose.model<ICarrierOrder>(
  'CarrierOrder',
  carrierOrderSchema,
  'carrier_orders',
);
