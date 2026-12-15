import mongoose, { Schema, Document } from 'mongoose';
import type { DeliveryPayoutRulesConfig } from '@ornate/types';
import { mergeDeliveryPayoutRules } from '../domain/delivery-lifecycle.js';

export interface IDeliverySettings extends Document {
  key: string;
  autoAssignEnabled: boolean;
  maxAutoAssignRadiusKm: number;
  payoutRules?: DeliveryPayoutRulesConfig;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const deliverySettingsSchema = new Schema<IDeliverySettings>(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    autoAssignEnabled: { type: Boolean, default: false },
    maxAutoAssignRadiusKm: { type: Number, default: 25, min: 1, max: 500 },
    payoutRules: { type: Schema.Types.Mixed, default: undefined },
    updatedBy: { type: String },
  },
  {
    timestamps: true,
    collection: 'delivery_settings',
  },
);

export const DeliverySettings = mongoose.model<IDeliverySettings>(
  'DeliverySettings',
  deliverySettingsSchema,
  'delivery_settings',
);

export async function getDeliverySettings(): Promise<{
  autoAssignEnabled: boolean;
  maxAutoAssignRadiusKm: number;
  payoutRules: DeliveryPayoutRulesConfig;
  updatedBy?: string;
  updatedAt?: string;
}> {
  const doc = await DeliverySettings.findOne({ key: 'global' }).lean();
  if (!doc) {
    return {
      autoAssignEnabled: false,
      maxAutoAssignRadiusKm: 25,
      payoutRules: mergeDeliveryPayoutRules(null),
    };
  }
  return {
    autoAssignEnabled: Boolean(doc.autoAssignEnabled),
    maxAutoAssignRadiusKm: Number(doc.maxAutoAssignRadiusKm || 25),
    payoutRules: mergeDeliveryPayoutRules(doc.payoutRules),
    updatedBy: doc.updatedBy,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
  };
}

export async function updateDeliverySettings(updates: {
  autoAssignEnabled?: boolean;
  maxAutoAssignRadiusKm?: number;
  payoutRules?: Partial<DeliveryPayoutRulesConfig>;
  updatedBy?: string;
}) {
  const setFields: Record<string, unknown> = {};
  if (typeof updates.autoAssignEnabled === 'boolean') {
    setFields.autoAssignEnabled = updates.autoAssignEnabled;
  }
  if (
    typeof updates.maxAutoAssignRadiusKm === 'number' &&
    Number.isFinite(updates.maxAutoAssignRadiusKm) &&
    updates.maxAutoAssignRadiusKm >= 1
  ) {
    setFields.maxAutoAssignRadiusKm = Math.min(500, Math.round(updates.maxAutoAssignRadiusKm));
  }
  if (updates.payoutRules && typeof updates.payoutRules === 'object') {
    const existing = await DeliverySettings.findOne({ key: 'global' }).select('payoutRules').lean();
    const base = mergeDeliveryPayoutRules(existing?.payoutRules);
    setFields.payoutRules = mergeDeliveryPayoutRules({
      ...base,
      ...updates.payoutRules,
      vehicleRates: {
        ...base.vehicleRates,
        ...(updates.payoutRules.vehicleRates || {}),
      },
      surge: {
        ...base.surge,
        ...(updates.payoutRules.surge || {}),
      },
      festivalOffer: {
        ...base.festivalOffer,
        ...(updates.payoutRules.festivalOffer || {}),
      },
    });
  }
  if (updates.updatedBy) {
    setFields.updatedBy = updates.updatedBy;
  }

  const doc = await DeliverySettings.findOneAndUpdate(
    { key: 'global' },
    { $set: setFields, $setOnInsert: { key: 'global' } },
    { new: true, upsert: true },
  ).lean();

  return {
    autoAssignEnabled: Boolean(doc?.autoAssignEnabled),
    maxAutoAssignRadiusKm: Number(doc?.maxAutoAssignRadiusKm || 25),
    payoutRules: mergeDeliveryPayoutRules(doc?.payoutRules),
    updatedBy: doc?.updatedBy,
    updatedAt: doc?.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
  };
}
