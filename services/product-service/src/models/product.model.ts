import mongoose, { Schema, Document } from 'mongoose';

export interface IProductPricing {
  mrp: number;
  baseSellingPrice?: number | null;
  gstRate?: number | null;
  gstAmount?: number | null;
  sellingPrice: number;
  baseDealPrice?: number | null;
  dealGstAmount?: number | null;
  dealPrice?: number | null;
  inwardPrice: number;
  gstIncludedInInput?: boolean;
  deal?: {
    isActive: boolean;
    startDate: Date;
    endDate: Date;
    maxQtyPerOrder?: number | null;
  } | null;
}

export interface IProductImage {
  id: string;
  url: string;
  alt?: string;
  order: number;
}

export interface IProductAttribute {
  key: string;
  value: string;
}

export interface IProductVariant {
  id: string;
  sku: string;
  attributes: IProductAttribute[];
  specifications?: IProductAttribute[];
  stock: number;
  mrpOverride?: number | null;
  sellingPriceOverride?: number | null;
  images?: string[];
}

export interface IPriceHistoryEntry {
  changedBy: string;
  changedAt: Date;
  snapshot: IProductPricing;
}

export interface IProduct extends Document {
  name: string;
  slug: string;
  sku: string;
  brand?: string;
  shortDescription?: string;
  longDescription?: string;
  category: mongoose.Types.ObjectId;
  subcategory?: mongoose.Types.ObjectId | null;
  subcategoryId?: string;
  subcategoryName?: string;
  images: IProductImage[];
  pricing: IProductPricing;
  stock: number;
  assignedStock: number;
  unassignedStock: number;
  assignmentStatus: 'assigned' | 'partially_assigned' | 'unassigned';
  lowStockThreshold: number;
  status: 'draft' | 'active' | 'archived' | 'inactive';
  isPublished: boolean;
  isFeatured?: boolean;
  attributes: IProductAttribute[];
  variants: IProductVariant[];
  seoTitle?: string;
  seoDescription?: string;
  taxClass?: string;
  netQuantity?: string;
  weight?: number;
  dimensions?: { l: number; w: number; h: number };
  sellerId?: string;
  sellerName?: string;
  storeId?: string;
  storeName?: string;
  createdBy?: { type: 'admin' | 'seller' | 'store'; id?: string; name?: string };
  priceHistory: IPriceHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const dealSchema = new Schema(
  {
    isActive: { type: Boolean, default: false },
    startDate: { type: Date },
    endDate: { type: Date },
    maxQtyPerOrder: { type: Number, default: null },
  },
  { _id: false },
);

const productPricingSchema = new Schema<IProductPricing>(
  {
    mrp: { type: Number, required: true, min: 0, validate: Number.isInteger },
    baseSellingPrice: { type: Number, min: 0, default: null },
    gstRate: { type: Number, min: 0, max: 100, default: 18 },
    gstAmount: { type: Number, min: 0, default: null },
    sellingPrice: { type: Number, required: true, min: 0, validate: Number.isInteger },
    baseDealPrice: { type: Number, min: 0, default: null },
    dealGstAmount: { type: Number, min: 0, default: null },
    dealPrice: { type: Number, min: 0, default: null },
    inwardPrice: { type: Number, required: true, min: 0, validate: Number.isInteger },
    gstIncludedInInput: { type: Boolean, default: false },
    deal: { type: dealSchema, default: null },
  },
  { _id: false },
);

const productSchema = new Schema<IProduct>(
  {
    name: { type: String, required: true, trim: true, index: 'text' },
    slug: { type: String, required: true, unique: true, index: true },
    sku: { type: String, required: true, unique: true, index: true, uppercase: true, trim: true },
    brand: { type: String, trim: true, index: true },
    shortDescription: { type: String },
    longDescription: { type: String },
    category: { type: Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
    subcategory: { type: Schema.Types.ObjectId, ref: 'Category', default: null, index: true },
    subcategoryId: { type: String, trim: true, index: true },
    subcategoryName: { type: String, trim: true },
    images: [
      {
        id: { type: String, required: true },
        url: { type: String, required: true },
        alt: { type: String },
        order: { type: Number, default: 0 },
      },
    ],
    pricing: { type: productPricingSchema, required: true },
    stock: { type: Number, required: true, min: 0, default: 0 },
    assignedStock: { type: Number, required: true, min: 0, default: 0 },
    unassignedStock: { type: Number, required: true, min: 0, default: 0 },
    assignmentStatus: {
      type: String,
      enum: ['assigned', 'partially_assigned', 'unassigned'],
      default: 'unassigned',
      index: true,
    },
    lowStockThreshold: { type: Number, default: 5 },
    status: {
      type: String,
      enum: ['draft', 'active', 'archived', 'inactive'],
      default: 'draft',
      index: true,
    },
    isPublished: { type: Boolean, default: false, index: true },
    isFeatured: { type: Boolean, default: false, index: true },
    attributes: [
      {
        key: { type: String, required: true },
        value: { type: String, required: true },
      },
    ],
    variants: [
      {
        id: { type: String, required: true, default: () => new mongoose.Types.ObjectId().toString() },
        sku: { type: String, required: true },
        attributes: [{ key: String, value: String }],
        specifications: [{ key: String, value: String }],
        stock: { type: Number, default: 0 },
        mrpOverride: { type: Number, default: null },
        sellingPriceOverride: { type: Number, default: null },
        images: [{ type: String }],
      },
    ],
    seoTitle: { type: String },
    seoDescription: { type: String },
    taxClass: { type: String },
    netQuantity: { type: String, trim: true },
    weight: { type: Number },
    dimensions: {
      l: { type: Number },
      w: { type: Number },
      h: { type: Number },
    },
    sellerId: { type: String, index: true },
    sellerName: { type: String },
    storeId: { type: String, index: true },
    storeName: { type: String },
    createdBy: {
      type: { type: String, enum: ['admin', 'seller', 'store'], default: 'admin' },
      id: { type: String },
      name: { type: String },
    },
    priceHistory: [
      {
        changedBy: { type: String, required: true },
        changedAt: { type: Date, default: Date.now },
        snapshot: { type: Schema.Types.Mixed },
      },
    ],
  },
  { timestamps: true },
);

// Compound index for category + status + published
productSchema.index({ category: 1, status: 1, isPublished: 1 });
productSchema.index({ subcategory: 1, status: 1, isPublished: 1 });
productSchema.index({ subcategoryId: 1, status: 1, isPublished: 1 });
productSchema.index({ status: 1, isPublished: 1 });
productSchema.index({ status: 1, isPublished: 1, createdAt: -1 });
productSchema.index({ status: 1, isPublished: 1, isFeatured: -1, createdAt: -1 });
productSchema.index({ status: 1, isPublished: 1, 'pricing.sellingPrice': 1 });
productSchema.index({ status: 1, isPublished: 1, stock: 1, createdAt: -1 });
productSchema.index({ 'pricing.deal.isActive': 1, status: 1, isPublished: 1 });
productSchema.index({ category: 1, status: 1, isPublished: 1, createdAt: -1 });
productSchema.index({ category: 1, status: 1, isPublished: 1, 'pricing.sellingPrice': 1 });
productSchema.index({ subcategory: 1, status: 1, isPublished: 1, createdAt: -1 });
productSchema.index({ subcategoryId: 1, status: 1, isPublished: 1, createdAt: -1 });
productSchema.index({ brand: 1, status: 1, isPublished: 1, createdAt: -1 });
productSchema.index({ status: 1, createdAt: -1 });
productSchema.index({ category: 1, createdAt: -1 });
productSchema.index({ category: 1, status: 1, createdAt: -1 });
productSchema.index({ subcategory: 1, status: 1, createdAt: -1 });
productSchema.index({ subcategoryId: 1, status: 1, createdAt: -1 });
productSchema.index({ sellerId: 1, status: 1, createdAt: -1 });
productSchema.index({ sellerId: 1, status: 1, isPublished: 1, createdAt: -1 });
productSchema.index({ storeId: 1, status: 1, createdAt: -1 });
productSchema.index({ storeId: 1, status: 1, isPublished: 1, createdAt: -1 });
productSchema.index({ subcategoryId: 1, assignmentStatus: 1, createdAt: 1 });
productSchema.index({ subcategory: 1, assignmentStatus: 1, createdAt: 1 });
productSchema.index({ subcategoryId: 1, unassignedStock: 1, createdAt: 1 });
productSchema.index({ subcategory: 1, unassignedStock: 1, createdAt: 1 });
productSchema.index({ 'pricing.mrp': 1 });
productSchema.index({ 'pricing.sellingPrice': 1 });
productSchema.index({ stock: 1 });
productSchema.index({ createdAt: -1 });

export const Product = mongoose.model<IProduct>('Product', productSchema);
