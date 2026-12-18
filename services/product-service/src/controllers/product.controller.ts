import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import crypto from 'node:crypto';
const uuidv4 = () => crypto.randomUUID();
import slugify from 'slugify';
import { Product } from '../models/product.model.js';
import { Category } from '../models/category.model.js';
import { serializePublicProduct, serializeAdminProduct } from '../utils/product.serializer.js';
import { validatePrices } from '@ornate/pricing-utils';
import { createLogger } from '@ornate/logger';
import { emitSearchEvent } from '../utils/search-event.js';
import { allocateStockForProduct, autoAssignUnassignedStockToSeller } from '../utils/stock-allocation.js';
import { syncProductToInventory } from '../utils/inventory-sync.js';
import { buildDateRangeCondition } from '../utils/date-filter.js';
import { getPublicProductVisibilityFilter } from '../utils/visibility.js';

const log = createLogger('product-controller');

function generateSlug(name: string, sku: string): string {
  return `${slugify(name, { lower: true, strict: true })}-${sku.toLowerCase()}`;
}

function normalizeVariants(rawVariants: unknown): Array<Record<string, any>> {
  if (!Array.isArray(rawVariants)) return [];
  return rawVariants.map((v: any) => ({
    id: typeof v?.id === 'string' && v.id.trim() ? v.id.trim() : uuidv4(),
    sku: String(v?.sku ?? '').trim().toUpperCase(),
    attributes: Array.isArray(v?.attributes)
      ? v.attributes
          .filter((a: any) => a && typeof a.key === 'string' && a.key.trim())
          .map((a: any) => ({ key: String(a.key).trim(), value: String(a.value ?? '').trim() }))
      : [],
    specifications: Array.isArray(v?.specifications)
      ? v.specifications
          .filter((s: any) => s && typeof s.key === 'string' && s.key.trim())
          .map((s: any) => ({ key: String(s.key).trim(), value: String(s.value ?? '').trim() }))
      : [],
    stock: Math.max(0, Number(v?.stock ?? 0) || 0),
    mrpOverride: v?.mrpOverride !== undefined && v?.mrpOverride !== null ? Number(v.mrpOverride) : null,
    sellingPriceOverride:
      v?.sellingPriceOverride !== undefined && v?.sellingPriceOverride !== null ? Number(v.sellingPriceOverride) : null,
    images: Array.isArray(v?.images) ? v.images.filter((u: unknown) => typeof u === 'string' && u.trim()) : [],
  }));
}

function resolveProductStock(fallbackStock: unknown, variants: Array<Record<string, any>>): number {
  if (variants.length > 0) {
    return variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
  }
  return Math.max(0, Number(fallbackStock ?? 0) || 0);
}

function generateAutoSku(brand?: string, name?: string, categoryHint?: string): string {
  const prefixSource = (brand || categoryHint || name || 'PRD').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const prefix = (prefixSource.slice(0, 3) || 'PRD').padEnd(3, 'X');
  const titleSource = (name || 'ITEM').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const mid = (titleSource.slice(0, 3) || 'ITM').padEnd(3, '0');
  const rand = crypto.randomInt(1000, 10000);
  return `${prefix}-${mid}-${rand}`;
}

async function findUniqueAvailableSku(params: {
  mode?: 'admin' | 'seller';
  brand?: string;
  name?: string;
  categoryHint?: string;
}): Promise<string> {
  const mode = params.mode || 'admin';
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate =
      mode === 'admin' && !params.brand?.trim() && !params.name?.trim()
        ? `PROD-${crypto.randomInt(1000, 10000)}`
        : generateAutoSku(params.brand, params.name, params.categoryHint);
    const exists = await Product.exists({ sku: candidate });
    if (!exists) return candidate;
  }

  for (let attempt = 0; attempt < 10; attempt++) {
    const hex = crypto.randomBytes(3).toString('hex').toUpperCase();
    const candidate = mode === 'admin' ? `PROD-${hex}` : `SLR-${hex}`;
    const exists = await Product.exists({ sku: candidate });
    if (!exists) return candidate;
  }

  return `PROD-${Date.now().toString(36).toUpperCase()}`;
}

/**
 * GET /api/v1/admin/products/generate-sku
 * GET /api/v1/seller/products/generate-sku
 * Generates a SKU verified not to exist in the products collection.
 */
export async function generateUniqueSku(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const mode = req.path.includes('/seller/') || req.user?.role === 'seller' ? 'seller' : 'admin';
    const brand = typeof req.query.brand === 'string' ? req.query.brand : undefined;
    const name = typeof req.query.name === 'string' ? req.query.name : undefined;
    const categoryHint = typeof req.query.category === 'string' ? req.query.category : undefined;

    const sku = await findUniqueAvailableSku({ mode, brand, name, categoryHint });
    res.json({ success: true, data: { sku } });
  } catch (err) {
    next(err);
  }
}

/**
 * Ensures `category` always points to a root category (parent === null).
 * If a subcategory ID was passed as `category`, promotes its parent to `category`
 * and assigns that category as the subcategory.
 */
async function resolveCategoryAssignment(params: {
  category?: unknown;
  subcategory?: unknown;
  subcategoryId?: unknown;
  subcategoryName?: unknown;
}): Promise<{
  categoryId: string | undefined;
  subcategory: mongoose.Types.ObjectId | null;
  subcategoryId: string | undefined;
  subcategoryName: string | undefined;
}> {
  let categoryId = params.category ? String(params.category).trim() : undefined;
  let rawSubcatId = params.subcategoryId
    ? String(params.subcategoryId).trim()
    : params.subcategory
      ? String(params.subcategory).trim()
      : undefined;
  let finalSubcatName = params.subcategoryName ? String(params.subcategoryName).trim() : undefined;

  const idsToFetch: string[] = [];
  if (categoryId && mongoose.Types.ObjectId.isValid(categoryId)) idsToFetch.push(categoryId);
  if (rawSubcatId && mongoose.Types.ObjectId.isValid(rawSubcatId) && rawSubcatId !== categoryId) {
    idsToFetch.push(rawSubcatId);
  }
  const catDocs = idsToFetch.length > 0
    ? await Category.find({ _id: { $in: idsToFetch } }).select('name parent').lean().catch(() => [])
    : [];
  const catMap = new Map(catDocs.map((d: any) => [String(d._id), d]));

  if (categoryId && mongoose.Types.ObjectId.isValid(categoryId)) {
    const catDoc = catMap.get(categoryId);
    if (catDoc && catDoc.parent) {
      if (!rawSubcatId) {
        rawSubcatId = catDoc._id.toString();
        finalSubcatName = catDoc.name;
      }
      categoryId = catDoc.parent.toString();
    }
  }

  let subcatDoc: any = null;
  if (rawSubcatId && mongoose.Types.ObjectId.isValid(rawSubcatId)) {
    subcatDoc = catMap.get(rawSubcatId) || null;
    if (subcatDoc) {
      finalSubcatName = subcatDoc.name;
      if (!categoryId && subcatDoc.parent) {
        categoryId = subcatDoc.parent.toString();
      }
    }
  }

  return {
    categoryId,
    subcategory: subcatDoc ? subcatDoc._id : null,
    subcategoryId: subcatDoc ? subcatDoc._id.toString() : rawSubcatId || undefined,
    subcategoryName: finalSubcatName,
  };
}

// GET /api/v1/products
export async function listProducts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 24)));
    const skip = (page - 1) * limit;
    const category = req.query.category as string | undefined;
    const subcategory = (req.query.subcategory || req.query.subcategoryId) as string | undefined;
    const brand = req.query.brand as string | undefined;
    const sort = (req.query.sort as string) ?? 'newest';

    const visibilityFilter = await getPublicProductVisibilityFilter();
    const andClauses: Record<string, unknown>[] = [visibilityFilter];
    if (category) {
      andClauses.push({
        $or: [
          { category },
          { subcategory: category },
          { subcategoryId: String(category) },
        ],
      });
    }
    if (subcategory) {
      andClauses.push({
        $or: [
          { subcategory },
          { subcategoryId: String(subcategory) },
        ],
      });
    }
    if (brand) andClauses.push({ brand });
    const filter: Record<string, unknown> = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };

    const sortMap: Record<string, Record<string, number>> = {
      newest: { createdAt: -1 },
      price_asc: { 'pricing.sellingPrice': 1 },
      price_desc: { 'pricing.sellingPrice': -1 },
    };

    const [products, total] = await Promise.all([
      Product.find(filter)
        .select('-priceHistory')
        .populate('category', 'name slug')
        .populate('subcategory', 'name slug')
        .sort((sortMap[sort] as any) ?? { createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Product.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: {
        items: products.map((p) => {
          const pub = serializePublicProduct(p);
          pub.categoryName = (p.category as { name?: string })?.name ?? '';
          return pub;
        }),
        pagination: {
          page, limit, total,
          totalPages: Math.ceil(total / limit),
          hasNextPage: page * limit < total,
          hasPrevPage: page > 1,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/v1/products/:slug
export async function getProductBySlug(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const visibilityFilter = await getPublicProductVisibilityFilter();
    const product = await Product.findOne({
      $and: [{ slug: req.params.slug }, visibilityFilter],
    })
      .select('-priceHistory')
      .populate('category', 'name slug')
      .lean();

    if (!product) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Product not found.' },
      });
      return;
    }

    const pub = serializePublicProduct(product);
    pub.categoryName = (product.category as { name?: string })?.name ?? '';
    res.json({ success: true, data: pub });
  } catch (err) {
    next(err);
  }
}

// GET /api/v1/products/featured
export async function getFeaturedProduct(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const visibilityFilter = await getPublicProductVisibilityFilter();

    // 1. Explicitly sponsor/featured product
    let product: any = await Product.findOne({ $and: [{ isFeatured: true }, visibilityFilter] })
      .select('-priceHistory')
      .populate('category', 'name slug')
      .lean();

    // 2. Fallback to active product with deal
    if (!product) {
      product = await Product.findOne({ $and: [{ 'pricing.deal.isActive': true }, visibilityFilter] })
        .select('-priceHistory')
        .populate('category', 'name slug')
        .lean();
    }

    // 3. Fallback to any active published product in a seller-assigned subcategory
    if (!product) {
      product = await Product.findOne(visibilityFilter)
        .select('-priceHistory')
        .populate('category', 'name slug')
        .lean();
    }

    if (!product) {
      res.json({ success: true, data: null });
      return;
    }

    const pub = serializePublicProduct(product);
    pub.categoryName = (product.category as { name?: string })?.name ?? '';
    res.json({ success: true, data: pub });
  } catch (err) {
    next(err);
  }
}

// GET /api/v1/admin/products
export async function adminListProducts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
    const skip = (page - 1) * limit;
    const search = req.query.search as string | undefined;
    const status = req.query.status as string | undefined;
    const includeArchived = req.query.includeArchived === 'true';
    const category = req.query.category as string | undefined;
    const dateRange = buildDateRangeCondition(req.query.dateFrom, req.query.dateTo);

    const filter: Record<string, unknown> = {};
    if (status && status !== 'all') {
      filter.status = status;
    } else if (!includeArchived) {
      filter.status = { $ne: 'archived' };
    }
    if (category && category !== 'all') filter.category = category;
    if (dateRange) filter.createdAt = dateRange;
    if (search) filter.$text = { $search: search };

    const [products, total] = await Promise.all([
      Product.find(filter)
        .select('-priceHistory')
        .populate('category', 'name slug')
        .populate('subcategory', 'name slug')
        .skip(skip)
        .limit(limit)
        .sort({ createdAt: -1 })
        .lean(),
      Product.countDocuments(filter),
    ]);

    const isFinance = ['finance_manager', 'admin', 'super_admin'].includes(req.user?.role ?? '');

    res.json({
      success: true,
      data: {
        items: products.map((p: any) => isFinance ? serializeAdminProduct(p) : serializePublicProduct(p)),
        pagination: {
          page, limit, total,
          totalPages: Math.ceil(total / limit),
          hasNextPage: page * limit < total,
          hasPrevPage: page > 1,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/v1/admin/products
export async function createProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const {
      name, sku, brand, shortDescription, longDescription,
      category, subcategory, pricing, stock, lowStockThreshold,
      status, isPublished, isFeatured, attributes, variants, seoTitle, seoDescription,
      taxClass, netQuantity, weight, dimensions, images,
    } = req.body;

    // Validate prices
    const priceErrors = validatePrices(pricing);
    if (priceErrors.length > 0) {
      res.status(422).json({
        success: false,
        error: { code: 'PRICE_VALIDATION_ERROR', message: 'Invalid pricing.', details: priceErrors },
      });
      return;
    }

    // Check SKU uniqueness
    const normalizedSku = String(sku || '').trim().toUpperCase();
    const finalSku = normalizedSku || (await findUniqueAvailableSku({ mode: 'admin', brand, name }));
    const skuExists = await Product.exists({ sku: finalSku });
    if (skuExists) {
      res.status(409).json({
        success: false,
        error: {
          code: 'SKU_IN_USE',
          field: 'sku',
          message: `SKU "${finalSku}" is already in use by another product. Please enter a different SKU or click Regenerate.`,
        },
      });
      return;
    }

    if (isFeatured) {
      await Product.updateMany({ isFeatured: true }, { $set: { isFeatured: false } });
    }

    const slug = generateSlug(name, finalSku);

    // Resolve category (must be root) and subcategory details
    const resolvedCat = await resolveCategoryAssignment({
      category,
      subcategory,
      subcategoryId: req.body.subcategoryId,
      subcategoryName: req.body.subcategoryName,
    });

    // Allocate stock to an active seller in this subcategory up to seller capacity limit
    const normalizedVariants = normalizeVariants(variants);
    const incomingStock = resolveProductStock(stock, normalizedVariants);
    const allocation = await allocateStockForProduct({
      subcategoryId: resolvedCat.subcategoryId ?? null,
      categoryId: resolvedCat.categoryId ?? null,
      stock: incomingStock,
    });

    const product = await Product.create({
      name, slug, sku: finalSku, brand, shortDescription, longDescription,
      category: resolvedCat.categoryId ?? category,
      subcategory: resolvedCat.subcategory,
      subcategoryId: resolvedCat.subcategoryId,
      subcategoryName: resolvedCat.subcategoryName,
      sellerId: allocation.sellerId,
      sellerName: allocation.sellerName,
      storeId: allocation.storeId,
      storeName: allocation.storeName,
      assignedStock: allocation.assignedStock,
      unassignedStock: allocation.unassignedStock,
      assignmentStatus: allocation.assignmentStatus,
      pricing: { ...pricing },
      stock: incomingStock,
      lowStockThreshold: lowStockThreshold ?? 5,
      status: status ?? 'active',
      isPublished: isPublished ?? true,
      isFeatured: Boolean(isFeatured),
      attributes: attributes ?? [],
      variants: normalizedVariants,
      seoTitle, seoDescription, taxClass,
      netQuantity: netQuantity ? String(netQuantity).trim() : undefined,
      weight, dimensions,
      images: (images ?? []).map((img: any, idx: number) => ({
        id: img.id || uuidv4(),
        url: img.url,
        alt: img.alt || img.name || name,
        order: img.order ?? idx,
      })),
      priceHistory: [{ changedBy: req.user!.userId, changedAt: new Date(), snapshot: pricing }],
    });

    await Promise.all([
      emitSearchEvent(product.id as string, 'upsert'),
      syncProductToInventory(product, {
        reason: 'Product created by admin',
        performedBy: req.user?.email || 'Admin',
        movementType: 'restock',
      }),
    ]);

    log.info({ productId: product.id, sku: product.sku }, 'Product created');
    res.status(201).json({ success: true, data: serializeAdminProduct(product) });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/v1/admin/products/:id
export async function updateProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const updates = req.body;

    const product = await Product.findById(id);
    if (!product) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Product not found.' } });
      return;
    }

    // If pricing is being updated, validate and record history
    if (updates.pricing) {
      const priceErrors = validatePrices(updates.pricing);
      if (priceErrors.length > 0) {
        res.status(422).json({
          success: false,
          error: { code: 'PRICE_VALIDATION_ERROR', message: 'Invalid pricing.', details: priceErrors },
        });
        return;
      }
      product.priceHistory.push({
        changedBy: req.user!.userId,
        changedAt: new Date(),
        snapshot: (product.pricing as any),
      });
      Object.assign(product.pricing, updates.pricing);
      delete updates.pricing;
    }

    if (updates.images) {
      product.images = (updates.images ?? []).map((img: any, idx: number) => ({
        id: img.id || uuidv4(),
        url: img.url,
        alt: img.alt || img.name || product.name,
        order: img.order ?? idx,
      }));
      delete updates.images;
    }

    if (typeof updates.sku === 'string' && updates.sku.trim()) {
      const nextSku = updates.sku.trim().toUpperCase();
      if (nextSku !== product.sku) {
        const skuConflict = await Product.exists({ sku: nextSku, _id: { $ne: id } });
        if (skuConflict) {
          res.status(409).json({
            success: false,
            error: {
              code: 'SKU_IN_USE',
              field: 'sku',
              message: `SKU "${nextSku}" is already in use by another product. Please enter a different SKU or click Regenerate.`,
            },
          });
          return;
        }
        product.sku = nextSku;
      }
      delete updates.sku;
    }

    if (Array.isArray(updates.variants)) {
      const normalizedVariants = normalizeVariants(updates.variants);
      product.variants = normalizedVariants as any;
      if (normalizedVariants.length > 0) {
        updates.stock = resolveProductStock(updates.stock ?? product.stock, normalizedVariants);
      }
      delete updates.variants;
    }

    // Update other fields
    const allowed = [
      'name', 'brand', 'shortDescription', 'longDescription', 'category',
      'subcategory', 'subcategoryId', 'subcategoryName',
      'stock', 'lowStockThreshold', 'status', 'isPublished', 'isFeatured',
      'attributes', 'seoTitle', 'seoDescription', 'taxClass', 'netQuantity', 'weight', 'dimensions',
    ];

    if ('netQuantity' in updates) {
      updates.netQuantity = updates.netQuantity ? String(updates.netQuantity).trim() : undefined;
    }

    if ('category' in updates || 'subcategoryId' in updates || 'subcategory' in updates) {
      const hasSubcatField = 'subcategoryId' in updates || 'subcategory' in updates;
      const subIdVal = updates.subcategoryId || updates.subcategory;
      const resolvedCat = await resolveCategoryAssignment({
        category: updates.category ?? product.category,
        subcategory: hasSubcatField ? subIdVal : undefined,
        subcategoryId: hasSubcatField ? subIdVal : undefined,
        subcategoryName: updates.subcategoryName,
      });
      if (resolvedCat.categoryId) {
        updates.category = resolvedCat.categoryId;
      }
      if (hasSubcatField || resolvedCat.subcategory) {
        updates.subcategory = resolvedCat.subcategory;
        updates.subcategoryId = resolvedCat.subcategoryId;
        updates.subcategoryName = resolvedCat.subcategoryName;
      }
    }

    if (updates.status === 'inactive' && updates.isPublished === undefined) {
      updates.isPublished = false;
    } else if (updates.status === 'active' && updates.isPublished === undefined) {
      updates.isPublished = true;
    }

    if (updates.status === 'inactive' || updates.isPublished === false) {
      updates.isFeatured = false;
    }

    if (updates.isFeatured === true) {
      await Product.updateMany({ _id: { $ne: product._id }, isFeatured: true }, { $set: { isFeatured: false } });
    }

    for (const key of allowed) {
      if (key in updates) (product as any)[key] = updates[key];
    }

    // Regenerate slug if name changed
    if (updates.name) {
      product.slug = generateSlug(updates.name, product.sku);
    }

    await product.save();
    await Promise.all([
      emitSearchEvent(product.id as string, 'upsert'),
      syncProductToInventory(product, {
        reason: 'Product updated by admin',
        performedBy: req.user?.email || 'Admin',
        movementType: 'adjustment',
      }),
    ]);

    log.info({ productId: id }, 'Product updated');
    res.json({ success: true, data: serializeAdminProduct(product) });
  } catch (err) {
    next(err);
  }
}

// POST /api/v1/admin/products/:id/sponsor
export async function setSponsorProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const isObjectId = Boolean(String(id).match(/^[0-9a-fA-F]{24}$/));
    const target = await Product.findOne(isObjectId ? { _id: id } : { sku: id })
      .select('_id name sku')
      .lean();

    if (!target) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Product not found.' } });
      return;
    }

    // Unset all other products
    await Product.updateMany({ _id: { $ne: target._id }, isFeatured: true }, { $set: { isFeatured: false } });

    // Set target product as isFeatured: true
    const updated = await Product.findByIdAndUpdate(
      target._id,
      { $set: { isFeatured: true, status: 'active', isPublished: true } },
      { new: true },
    )
      .select('-priceHistory')
      .lean();

    if (!updated) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Product not found.' } });
      return;
    }

    log.info({ productId: String(target._id), sku: target.sku }, 'Product designated as front sponsor');
    res.json({
      success: true,
      data: serializeAdminProduct(updated as any),
      message: `"${target.name}" is now set as the front page Sponsor / Featured product.`,
    });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/v1/admin/products/:id
export async function deleteProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const product = await Product.findByIdAndUpdate(
      id,
      { status: 'archived', isPublished: false, isFeatured: false },
      { new: true },
    );

    if (!product) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Product not found.' } });
      return;
    }

    await emitSearchEvent(String(id), 'delete');
    log.info({ productId: id }, 'Product archived');
    res.json({ success: true, data: null, message: 'Product archived successfully.' });
  } catch (err) {
    next(err);
  }
}

type BulkProductActionType = 'activate' | 'deactivate' | 'archive' | 'restore_active' | 'restore_inactive';

// POST /api/v1/admin/products/bulk-action
export async function bulkProductAction(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { ids, action } = req.body as { ids?: unknown; action?: BulkProductActionType };

    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_IDS', message: 'Please select at least one product.' },
      });
      return;
    }

    const validActions: BulkProductActionType[] = [
      'activate',
      'deactivate',
      'archive',
      'restore_active',
      'restore_inactive',
    ];
    if (!action || !validActions.includes(action)) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_ACTION', message: 'Unsupported bulk action.' },
      });
      return;
    }

    if (action === 'archive' && !['admin', 'super_admin'].includes(req.user?.role ?? '')) {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Admin role required to archive products.' },
      });
      return;
    }

    const uniqueIds = Array.from(new Set(ids.map((id) => String(id).trim()).filter(Boolean)));
    const updateMap: Record<BulkProductActionType, Record<string, unknown>> = {
      activate: { status: 'active', isPublished: true },
      deactivate: { status: 'inactive', isPublished: false, isFeatured: false },
      archive: { status: 'archived', isPublished: false, isFeatured: false },
      restore_active: { status: 'active', isPublished: true },
      restore_inactive: { status: 'inactive', isPublished: false, isFeatured: false },
    };

    const result = await Product.updateMany(
      { _id: { $in: uniqueIds } },
      { $set: updateMap[action] },
    );

    const searchEventType = action === 'activate' || action === 'restore_active' ? 'upsert' : 'delete';
    await Promise.allSettled(uniqueIds.map((id) => emitSearchEvent(id, searchEventType)));

    log.info({ action, count: result.modifiedCount, requested: uniqueIds.length }, 'Bulk product action applied');
    res.json({
      success: true,
      data: { matchedCount: result.matchedCount, modifiedCount: result.modifiedCount },
      message: `Bulk action "${action}" applied to ${result.matchedCount} product(s).`,
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/v1/admin/products/:id
export async function getAdminProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const product = await Product.findById(req.params.id)
      .select('-priceHistory')
      .populate('category', 'name slug')
      .populate('subcategory', 'name slug')
      .lean();
    if (!product) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Product not found.' } });
      return;
    }
    const isFinance = ['finance_manager', 'admin', 'super_admin'].includes(req.user?.role ?? '');
    res.json({ success: true, data: isFinance ? serializeAdminProduct(product) : serializePublicProduct(product) });
  } catch (err) {
    next(err);
  }
}

// ==========================================
// SELLER PORTAL PRODUCT CONTROLLERS
// ==========================================

function buildSellerProductScope(user?: {
  categoryId?: string;
  categoryIds?: string[];
  subcategoryId?: string;
  subcategoryIds?: string[];
  assignAllSubcategories?: boolean;
}): Record<string, unknown> {
  const categoryId = user?.categoryId;
  const categoryIds = Array.isArray(user?.categoryIds) && user!.categoryIds.length > 0
    ? user!.categoryIds.map((id) => String(id).trim()).filter(Boolean)
    : categoryId
      ? [String(categoryId).trim()]
      : [];
  const subcategoryId = user?.subcategoryId;
  const subcategoryIds = Array.isArray(user?.subcategoryIds)
    ? user!.subcategoryIds.map((id) => String(id).trim()).filter(Boolean)
    : [];
  const assignAll = Boolean(user?.assignAllSubcategories);

  if (assignAll && categoryIds.length > 0) {
    const catMatches = categoryIds.flatMap((id) =>
      mongoose.Types.ObjectId.isValid(id) ? [id, new mongoose.Types.ObjectId(id)] : [id],
    );
    const subcatObjIds = subcategoryIds
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));
    return {
      $or: [
        { category: { $in: catMatches } },
        ...(subcategoryIds.length > 0 ? [{ subcategoryId: { $in: subcategoryIds } }] : []),
        ...(subcatObjIds.length > 0 ? [{ subcategory: { $in: subcatObjIds } }] : []),
      ],
    };
  }

  if (subcategoryIds.length > 0) {
    const subcatObjIds = subcategoryIds
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));
    return {
      $or: [
        { subcategoryId: { $in: subcategoryIds } },
        ...(subcatObjIds.length > 0 ? [{ subcategory: { $in: subcatObjIds } }] : []),
      ],
    };
  }

  // Sellers operate at subcategory level whenever assigned a distinct subcategory
  if (subcategoryId && subcategoryId !== categoryId) {
    return {
      $or: [
        { subcategoryId: String(subcategoryId) },
        ...(mongoose.Types.ObjectId.isValid(subcategoryId)
          ? [{ subcategory: new mongoose.Types.ObjectId(subcategoryId) }]
          : []),
      ],
    };
  }

  // Fallback for direct-category assignments
  if (categoryIds.length > 0) {
    const catMatches = categoryIds.flatMap((id) =>
      mongoose.Types.ObjectId.isValid(id) ? [id, new mongoose.Types.ObjectId(id)] : [id],
    );
    return {
      $or: [
        { category: { $in: catMatches } },
        { subcategoryId: { $in: categoryIds } },
        { subcategory: { $in: catMatches } },
      ],
    };
  }

  return {};
}

/**
 * GET /api/v1/seller/products
 * Returns all products within the seller's assigned subcategories (or category).
 */
export async function sellerListProducts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const categoryId = req.user?.categoryId;
    const categoryIds = Array.isArray(req.user?.categoryIds) ? req.user!.categoryIds : [];
    const subcategoryId = req.user?.subcategoryId;
    const subcategoryIds = Array.isArray(req.user?.subcategoryIds) ? req.user!.subcategoryIds : [];
    const assignAll = Boolean(req.user?.assignAllSubcategories);
    if (!categoryId && categoryIds.length === 0 && !subcategoryId && subcategoryIds.length === 0 && !assignAll) {
      res.status(400).json({ success: false, error: { code: 'CATEGORY_REQUIRED', message: 'Seller has no subcategory or category assigned.' } });
      return;
    }

    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
    const skip = (page - 1) * limit;
    const search = req.query.search as string | undefined;
    const status = req.query.status as string | undefined;

    const scopeFilter = buildSellerProductScope(req.user);
    const andClauses: Record<string, unknown>[] = [scopeFilter];
    if (status && status !== 'all') andClauses.push({ status });
    if (search) {
      const reg = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      andClauses.push({ $or: [{ name: reg }, { sku: reg }] });
    }

    const filter: Record<string, unknown> = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };

    const [products, total] = await Promise.all([
      Product.find(filter)
        .select('-priceHistory')
        .populate('category', 'name slug')
        .populate('subcategory', 'name slug')
        .skip(skip)
        .limit(limit)
        .sort({ createdAt: -1 })
        .lean(),
      Product.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: {
        items: products.map((p) => serializeAdminProduct(p)),
        pagination: {
          page, limit, total,
          totalPages: Math.ceil(total / limit),
          hasNextPage: page * limit < total,
          hasPrevPage: page > 1,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/seller/products
 * Creates a product within the seller's assigned subcategory and allocates capacity.
 */
export async function sellerCreateProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const categoryId = req.user?.categoryId;
    const categoryIds = Array.isArray(req.user?.categoryIds) ? req.user!.categoryIds : [];
    const sellerId = req.user?.sellerId || req.user?.storeId;
    const userSubIds = Array.isArray(req.user?.subcategoryIds) ? req.user!.subcategoryIds : [];
    const assignAll = Boolean(req.user?.assignAllSubcategories);
    if (!categoryId && categoryIds.length === 0 && !req.user?.subcategoryId && userSubIds.length === 0 && !assignAll) {
      res.status(400).json({ success: false, error: { code: 'CATEGORY_REQUIRED', message: 'Seller has no subcategory or category assigned.' } });
      return;
    }

    const {
      name, sku, brand, shortDescription, longDescription,
      pricing, stock, lowStockThreshold,
      status, isPublished, attributes, variants,
      seoTitle, seoDescription, taxClass, netQuantity, weight, dimensions, images,
    } = req.body;

    const pricePayload = {
      mrp: Number(pricing?.mrp ?? 0),
      baseSellingPrice: pricing?.baseSellingPrice != null ? Number(pricing.baseSellingPrice) : null,
      gstRate: pricing?.gstRate != null ? Number(pricing.gstRate) : 18,
      gstAmount: pricing?.gstAmount != null ? Number(pricing.gstAmount) : null,
      sellingPrice: Number(pricing?.sellingPrice ?? 0),
      inwardPrice: Number(pricing?.inwardPrice ?? pricing?.sellingPrice ?? 0),
      baseDealPrice: pricing?.baseDealPrice != null ? Number(pricing.baseDealPrice) : null,
      dealGstAmount: pricing?.dealGstAmount != null ? Number(pricing.dealGstAmount) : null,
      dealPrice: pricing?.dealPrice ? Number(pricing.dealPrice) : null,
      gstIncludedInInput: Boolean(pricing?.gstIncludedInInput),
      deal: pricing?.deal ?? null,
    };

    const priceErrors = validatePrices(pricePayload);
    if (priceErrors.length > 0) {
      res.status(422).json({
        success: false,
        error: { code: 'PRICE_VALIDATION_ERROR', message: 'Invalid pricing.', details: priceErrors },
      });
      return;
    }

    let skuUpper = String(sku || '').toUpperCase().trim();
    if (!skuUpper) {
      skuUpper = await findUniqueAvailableSku({ mode: 'seller', brand, name });
    }
    const skuExists = await Product.exists({ sku: skuUpper });
    if (skuExists) {
      if (!String(sku || '').trim()) {
        skuUpper = await findUniqueAvailableSku({ mode: 'seller', brand, name });
      } else {
        res.status(409).json({
          success: false,
          error: {
            code: 'SKU_IN_USE',
            field: 'sku',
            message: `SKU "${skuUpper}" is already in use by another product. Please enter a different SKU or click Regenerate.`,
          },
        });
        return;
      }
    }

    const slug = generateSlug(name, skuUpper);

    const requestedSubcatId = req.body.subcategoryId ? String(req.body.subcategoryId).trim() : undefined;
    const targetSubcatId = (
      requestedSubcatId ||
      req.user?.subcategoryId ||
      (userSubIds.length === 1 ? userSubIds[0] : undefined) ||
      categoryId
    )?.toString();
    let resolvedRootCatId = categoryId;
    let subcatDoc: any = null;
    let subcatName: string | undefined = undefined;
    if (targetSubcatId && mongoose.Types.ObjectId.isValid(targetSubcatId)) {
      subcatDoc = await Category.findById(targetSubcatId).select('name parent');
      if (subcatDoc) {
        subcatName = subcatDoc.name;
        resolvedRootCatId = subcatDoc.parent ? subcatDoc.parent.toString() : subcatDoc._id.toString();
      }
    }

    const normalizedVariants = normalizeVariants(variants);
    const incomingStock = resolveProductStock(stock, normalizedVariants);
    const allocation = await allocateStockForProduct({
      requestedSellerId: sellerId,
      subcategoryId: targetSubcatId,
      categoryId: resolvedRootCatId,
      stock: incomingStock,
    });

    const product = await Product.create({
      name,
      slug,
      sku: skuUpper,
      brand,
      shortDescription,
      longDescription,
      category: resolvedRootCatId && mongoose.Types.ObjectId.isValid(resolvedRootCatId)
        ? new mongoose.Types.ObjectId(resolvedRootCatId)
        : resolvedRootCatId,
      subcategory: subcatDoc ? subcatDoc._id : (targetSubcatId && mongoose.Types.ObjectId.isValid(targetSubcatId) ? new mongoose.Types.ObjectId(targetSubcatId) : null),
      subcategoryId: targetSubcatId,
      subcategoryName: subcatName,
      pricing: pricePayload,
      stock: incomingStock,
      assignedStock: allocation.assignedStock,
      unassignedStock: allocation.unassignedStock,
      assignmentStatus: allocation.assignmentStatus,
      lowStockThreshold: lowStockThreshold ?? 5,
      status: status ?? 'active',
      isPublished: typeof isPublished === 'boolean' ? isPublished : true,
      attributes: attributes ?? [],
      variants: normalizedVariants,
      seoTitle,
      seoDescription,
      taxClass,
      netQuantity: netQuantity ? String(netQuantity).trim() : undefined,
      weight,
      dimensions,
      sellerId: allocation.sellerId || sellerId,
      sellerName: allocation.sellerName || sellerId,
      storeId: allocation.storeId || sellerId,
      storeName: allocation.storeName || sellerId,
      createdBy: { type: 'seller', id: req.user!.userId, name: sellerId },
      images: (images ?? []).map((img: any, idx: number) => ({
        id: img.id || uuidv4(),
        url: img.url,
        alt: img.alt || img.name || name,
        order: img.order ?? idx,
      })),
      priceHistory: [{ changedBy: req.user!.userId, changedAt: new Date(), snapshot: pricePayload }],
    });

    await Promise.all([
      emitSearchEvent(product.id as string, 'upsert'),
      syncProductToInventory(product, {
        reason: `Product created by seller (${sellerId || 'Seller'})`,
        performedBy: req.user?.email || sellerId || 'Seller',
        movementType: 'restock',
      }),
    ]);
    log.info({ productId: product.id, sku: product.sku, sellerId, subcategoryId: targetSubcatId }, 'Product created by seller');

    res.status(201).json({
      success: true,
      data: serializeAdminProduct(product),
      message: 'Product created successfully.',
    });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/v1/seller/products/:id
 */
export async function sellerUpdateProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const scopeFilter = buildSellerProductScope(req.user);

    const product = await Product.findOne({
      _id: id,
      ...scopeFilter,
    });
    if (!product) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Product not found in seller subcategory.' } });
      return;
    }

    const { name, brand, shortDescription, longDescription, pricing, stock, lowStockThreshold, status, isPublished, netQuantity, images, attributes, variants } = req.body;

    if (name) product.name = name;
    if (brand !== undefined) product.brand = brand;
    if (shortDescription !== undefined) product.shortDescription = shortDescription;
    if (longDescription !== undefined) product.longDescription = longDescription;
    if (netQuantity !== undefined) product.netQuantity = netQuantity ? String(netQuantity).trim() : undefined;
    if (Array.isArray(attributes)) product.attributes = attributes;
    if (Array.isArray(variants)) {
      const normalizedVariants = normalizeVariants(variants);
      product.variants = normalizedVariants as any;
      if (normalizedVariants.length > 0) {
        product.stock = resolveProductStock(stock ?? product.stock, normalizedVariants);
      } else if (stock !== undefined) {
        product.stock = Number(stock);
      }
    } else if (stock !== undefined) {
      product.stock = Number(stock);
    }
    if (lowStockThreshold !== undefined) product.lowStockThreshold = Number(lowStockThreshold);
    if (status) {
      product.status = status;
      if (status === 'inactive') {
        product.isPublished = false;
        product.isFeatured = false;
      } else if (status === 'active' && isPublished === undefined) {
        product.isPublished = true;
      }
    }
    if (typeof isPublished === 'boolean') {
      product.isPublished = isPublished;
      if (!isPublished) {
        product.isFeatured = false;
      }
    }

    if (pricing) {
      const pricePayload: Record<string, any> = {
        mrp: Number(pricing.mrp ?? product.pricing.mrp),
        baseSellingPrice: pricing.baseSellingPrice !== undefined ? pricing.baseSellingPrice : product.pricing.baseSellingPrice,
        gstRate: pricing.gstRate !== undefined ? Number(pricing.gstRate) : (product.pricing.gstRate ?? 18),
        gstAmount: pricing.gstAmount !== undefined ? pricing.gstAmount : product.pricing.gstAmount,
        sellingPrice: Number(pricing.sellingPrice ?? product.pricing.sellingPrice),
        inwardPrice: Number(pricing.inwardPrice ?? product.pricing.inwardPrice ?? product.pricing.sellingPrice),
        baseDealPrice: pricing.baseDealPrice !== undefined ? pricing.baseDealPrice : product.pricing.baseDealPrice,
        dealGstAmount: pricing.dealGstAmount !== undefined ? pricing.dealGstAmount : product.pricing.dealGstAmount,
        dealPrice: pricing.dealPrice !== undefined ? pricing.dealPrice : product.pricing.dealPrice,
        gstIncludedInInput: pricing.gstIncludedInInput !== undefined ? Boolean(pricing.gstIncludedInInput) : Boolean((product.pricing as any).gstIncludedInInput),
      };
      if (pricing.deal !== undefined) {
        pricePayload.deal = pricing.deal;
      }
      product.priceHistory.push({ changedBy: req.user!.userId, changedAt: new Date(), snapshot: (product.pricing as any) });
      Object.assign(product.pricing, pricePayload);
    }

    if (Array.isArray(images)) {
      product.images = images.map((img: any, idx: number) => ({
        id: img.id || uuidv4(),
        url: img.url,
        alt: img.alt || img.name || product.name,
        order: img.order ?? idx,
      }));
    }

    await product.save();
    await Promise.all([
      emitSearchEvent(product.id as string, 'upsert'),
      syncProductToInventory(product, {
        reason: 'Product updated by seller',
        performedBy: req.user?.email || req.user?.sellerId || 'Seller',
        movementType: 'adjustment',
      }),
    ]);

    res.json({
      success: true,
      data: serializeAdminProduct(product),
      message: 'Product updated successfully.',
    });
  } catch (err) {
    next(err);
  }
}

// Backward compatibility exports
export const storeListProducts = sellerListProducts;
export const storeCreateProduct = sellerCreateProduct;
export const storeUpdateProduct = sellerUpdateProduct;

function getAuthDatabase(): any {
  const conn: any = mongoose.connection;
  const client = typeof conn.getClient === 'function' ? conn.getClient() : conn.client;
  const dbName = process.env.AUTH_DB_NAME ?? 'ornate_auth';
  return client ? client.db(dbName) : mongoose.connection.useDb(dbName).db;
}

/**
 * GET /api/v1/seller/:storeId/products
 * Public storefront endpoint returning seller details (name, address, category, subcategory)
 * alongside active published products for that store/seller.
 */
export async function getPublicSellerProducts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const storeIdParam = String(req.params.storeId || req.params.sellerId || '').trim();
    if (!storeIdParam) {
      res.status(400).json({
        success: false,
        error: { code: 'STORE_ID_REQUIRED', message: 'Store or seller ID is required.' },
      });
      return;
    }

    const authDb = getAuthDatabase();
    const upperId = storeIdParam.toUpperCase();
    const storeOrClauses: Record<string, unknown>[] = [
      { storeId: storeIdParam },
      { sellerId: storeIdParam },
      { storeId: upperId },
      { sellerId: upperId },
    ];
    if (mongoose.Types.ObjectId.isValid(storeIdParam)) {
      storeOrClauses.push({ _id: new mongoose.Types.ObjectId(storeIdParam) });
    }

    const seller = await authDb.collection('stores').findOne({
      $or: storeOrClauses,
      isActive: true,
      status: { $ne: 'suspended' },
    });

    if (!seller) {
      res.status(404).json({
        success: false,
        error: { code: 'SELLER_NOT_FOUND', message: 'Seller/store not found.' },
      });
      return;
    }

    const effectiveStoreId = String(seller.storeId || seller.sellerId || seller._id);

    // Resolve fresh category & subcategory names from catalog DB when available
    const catLookupIds = [seller.categoryId, seller.subcategoryId]
      .filter((cid): cid is string => Boolean(cid && mongoose.Types.ObjectId.isValid(String(cid))))
      .map((cid) => new mongoose.Types.ObjectId(String(cid)));

    const categoryDocs = catLookupIds.length > 0
      ? await Category.find({ _id: { $in: catLookupIds } }).select('name slug').lean()
      : [];
    const categoryDocMap = new Map(categoryDocs.map((c: any) => [String(c._id), c]));

    const rootCatDoc = seller.categoryId ? categoryDocMap.get(String(seller.categoryId)) : undefined;
    const subCatDoc = seller.subcategoryId ? categoryDocMap.get(String(seller.subcategoryId)) : undefined;

    const resolvedCategoryName = String(rootCatDoc?.name || seller.categoryName || '');
    const resolvedCategorySlug = String(rootCatDoc?.slug || seller.categorySlug || '');
    const resolvedSubcategoryName = seller.subcategoryId
      ? String(subCatDoc?.name || seller.subcategoryName || '')
      : '';
    const resolvedSubcategorySlug = seller.subcategoryId
      ? String(subCatDoc?.slug || seller.subcategorySlug || '')
      : '';

    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 24)));
    const skip = (page - 1) * limit;
    const search = req.query.search as string | undefined;
    const sort = (req.query.sort as string) ?? 'newest';

    const sortMap: Record<string, Record<string, number>> = {
      newest: { createdAt: -1 },
      price_asc: { 'pricing.sellingPrice': 1 },
      price_desc: { 'pricing.sellingPrice': -1 },
    };

    const idVariants = Array.from(
      new Set(
        [seller.sellerId, seller.storeId, String(seller._id)]
          .filter(Boolean)
          .map((v) => String(v)),
      ),
    );
    const scopeFilter = buildSellerProductScope({
      categoryId: seller.categoryId ? String(seller.categoryId) : undefined,
      categoryIds: Array.isArray(seller.categoryIds) ? seller.categoryIds.map(String) : undefined,
      subcategoryId: seller.subcategoryId ? String(seller.subcategoryId) : undefined,
      subcategoryIds: Array.isArray(seller.subcategoryIds) ? seller.subcategoryIds.map(String) : undefined,
      assignAllSubcategories: Boolean(seller.assignAllSubcategories),
    });
    const scopeClauses = Array.isArray((scopeFilter as any).$or) ? (scopeFilter as any).$or : [];
    const matchClauses: Record<string, unknown>[] = [
      ...scopeClauses,
      ...(idVariants.length > 0
        ? [{ sellerId: { $in: idVariants } }, { storeId: { $in: idVariants } }]
        : []),
    ];

    const andClauses: Record<string, unknown>[] = [
      { status: 'active', isPublished: true },
    ];
    if (matchClauses.length > 0) {
      andClauses.push({ $or: matchClauses });
    }
    if (search && search.trim()) {
      const reg = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      andClauses.push({ $or: [{ name: reg }, { sku: reg }, { brand: reg }] });
    }

    const filter: Record<string, unknown> = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };

    const [products, total] = await Promise.all([
      Product.find(filter)
        .select('-priceHistory')
        .populate('category', 'name slug')
        .populate('subcategory', 'name slug')
        .sort((sortMap[sort] as any) ?? { createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Product.countDocuments(filter),
    ]);

    const rawAddr = seller.address || {};
    const fallbackFormatted = [
      rawAddr.line1,
      rawAddr.line2,
      rawAddr.city,
      rawAddr.state,
      rawAddr.pincode,
      rawAddr.country,
    ]
      .filter(Boolean)
      .join(', ');

    const sellerAddress = {
      line1: rawAddr.line1 || '',
      line2: rawAddr.line2 || '',
      city: rawAddr.city || '',
      state: rawAddr.state || '',
      pincode: rawAddr.pincode || '',
      country: rawAddr.country || 'India',
      formattedAddress: seller.location?.formattedAddress || fallbackFormatted,
    };

    const serializedProducts = products.map((p) => {
      const pub = serializePublicProduct(p);
      pub.categoryName = pub.categoryName || resolvedCategoryName;
      pub.subcategoryName = pub.subcategoryName || resolvedSubcategoryName || undefined;
      pub.sellerId = pub.sellerId || effectiveStoreId;
      pub.storeId = pub.storeId || effectiveStoreId;
      pub.sellerName = pub.sellerName || seller.name;
      pub.storeName = pub.storeName || seller.name;
      return pub;
    });

    res.json({
      success: true,
      data: {
        storeId: effectiveStoreId,
        sellerId: effectiveStoreId,
        sellerName: seller.name,
        storeName: seller.name,
        ownerName: seller.ownerName,
        categoryId: seller.categoryId ? String(seller.categoryId) : '',
        categoryName: resolvedCategoryName,
        categorySlug: resolvedCategorySlug,
        subcategoryId: seller.subcategoryId ? String(seller.subcategoryId) : null,
        subcategoryName: resolvedSubcategoryName || null,
        subcategorySlug: resolvedSubcategorySlug || null,
        sellerAddress,
        seller: {
          id: String(seller._id),
          sellerId: effectiveStoreId,
          storeId: effectiveStoreId,
          name: seller.name,
          sellerName: seller.name,
          ownerName: seller.ownerName,
          typeOfSeller: seller.typeOfSeller || seller.typeOfStore || 'Standard',
          categoryId: seller.categoryId ? String(seller.categoryId) : '',
          categoryName: resolvedCategoryName,
          categorySlug: resolvedCategorySlug,
          subcategoryId: seller.subcategoryId ? String(seller.subcategoryId) : null,
          subcategoryName: resolvedSubcategoryName || null,
          subcategorySlug: resolvedSubcategorySlug || null,
          address: sellerAddress,
          location: seller.location || null,
          status: seller.status,
          isActive: seller.isActive,
        },
        products: serializedProducts,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
          hasNextPage: page * limit < total,
          hasPrevPage: page > 1,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/admin/sellers/:sellerId/auto-assign-stock
 * Automatically allocates pending unassigned products to a seller up to its maximum capacity.
 */
export async function adminAutoAssignStock(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const targetId = String(req.params.sellerId || req.params.storeId || '').trim();
    const authDb = getAuthDatabase();

    const seller = await authDb.collection('stores').findOne({
      $or: [{ sellerId: targetId }, { storeId: targetId }],
    });
    if (!seller) {
      res.status(404).json({ success: false, error: { code: 'SELLER_NOT_FOUND', message: 'Seller not found.' } });
      return;
    }

    const effectiveId = seller.sellerId || seller.storeId;
    const result = await autoAssignUnassignedStockToSeller({
      sellerId: effectiveId,
      storeId: effectiveId,
      name: seller.name,
      subcategoryId: seller.subcategoryId || seller.categoryId,
      subcategoryIds: Array.isArray(seller.subcategoryIds) ? seller.subcategoryIds.map(String) : undefined,
      assignAllSubcategories: Boolean(seller.assignAllSubcategories),
      categoryId: seller.categoryId ? String(seller.categoryId) : null,
      categoryIds: Array.isArray(seller.categoryIds) ? seller.categoryIds.map(String) : undefined,
      maxStockLimit: seller.maxStockLimit,
      currentStockTotal: seller.currentStockTotal,
    });

    const updatedSeller = await authDb.collection('stores').findOne({ _id: seller._id });

    res.json({
      success: true,
      data: {
        allocatedProducts: result.allocatedProducts,
        allocatedUnits: result.allocatedUnits,
        currentStockTotal: updatedSeller?.currentStockTotal ?? 0,
        maxStockLimit: updatedSeller?.maxStockLimit ?? 2500,
        availableCapacity: Math.max(0, (updatedSeller?.maxStockLimit ?? 2500) - (updatedSeller?.currentStockTotal ?? 0)),
      },
      message: `Successfully allocated ${result.allocatedUnits} units across ${result.allocatedProducts} products to seller ${seller.name}.`,
    });
  } catch (err) {
    next(err);
  }
}
