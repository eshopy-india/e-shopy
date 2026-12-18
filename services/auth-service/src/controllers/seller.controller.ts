import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { mongoose } from '@ornate/db';
import { Seller, generateNextSellerId, getDefaultMaxStockLimit } from '../models/seller.model.js';
import { lookupSellerReferralCode } from '../utils/referral.js';
import { buildDateRangeCondition } from '../utils/date-filter.js';
import { syncAllSubcategorySellerAssignments } from '../utils/sync-subcategory-sellers.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
  extractRefreshToken,
} from '../utils/jwt.js';
import { createLogger } from '@ornate/logger';

const log = createLogger('seller-controller');
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS ?? 12);

function getCatalogDb() {
  const conn: any = mongoose.connection;
  const client = typeof conn.getClient === 'function' ? conn.getClient() : conn.client;
  const dbName = process.env.PRODUCT_DB_NAME ?? 'ornate_products';
  return client ? client.db(dbName) : mongoose.connection.useDb(dbName).db;
}

/**
 * GET /api/v1/seller/verify-referral?code=XYZ
 * Verifies a sponsor code (must be from a vendor or an existing seller).
 */
export async function verifySellerReferral(req: Request, res: Response): Promise<void> {
  const code = String(req.query.code || req.body?.code || '').trim();
  if (!code) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_INPUT', message: 'Referral code is required.' },
    });
    return;
  }

  const result = await lookupSellerReferralCode(code);
  if (!result.valid) {
    res.status(404).json({
      success: false,
      error: { code: 'INVALID_REFERRAL_CODE', message: result.message || 'Invalid sponsor code.' },
    });
    return;
  }

  res.json({
    success: true,
    data: {
      valid: true,
      referralCode: result.referralCode,
      referralName: result.referralName,
      referralType: result.referralType,
    },
  });
}

/**
 * GET /api/v1/seller/categories/available
 * Returns root categories and nested subcategories with seller assignment & capacity info.
 */
export async function getAvailableCategories(_req: Request, res: Response): Promise<void> {
  try {
    const catalogDb = getCatalogDb();
    const allCategories = await catalogDb
      .collection('categories')
      .find({ isActive: true })
      .sort({ order: 1, name: 1 })
      .toArray();

    // Find all active sellers and map by subcategoryId/subcategoryIds & categoryId/categoryIds
    const activeSellers = await Seller.find({ isActive: true, status: { $ne: 'suspended' } })
      .select(
        'categoryId categoryName categoryIds subcategoryId subcategoryName subcategoryIds assignAllSubcategories sellerId storeId name typeOfSeller typeOfStore maxStockLimit currentStockTotal',
      )
      .lean();

    const sellersBySubcat = new Map<string, any[]>();
    const allSubcatSellersByCat = new Map<string, any[]>();

    for (const s of activeSellers) {
      const id = s.sellerId || s.storeId || '';
      const remainingSpace = Math.max(0, (s.maxStockLimit ?? 2500) - (s.currentStockTotal ?? 0));
      const sInfo = {
        sellerId: id,
        storeId: id,
        name: s.name,
        typeOfSeller: s.typeOfSeller || s.typeOfStore,
        typeOfStore: s.typeOfStore || s.typeOfSeller,
        maxStockLimit: s.maxStockLimit ?? 2500,
        currentStockTotal: s.currentStockTotal ?? 0,
        hasSpace: remainingSpace > 0,
      };
      if (s.assignAllSubcategories) {
        const catIds = Array.isArray((s as any).categoryIds) && (s as any).categoryIds.length > 0
          ? (s as any).categoryIds.map((v: any) => String(v))
          : s.categoryId
            ? [String(s.categoryId)]
            : [];
        for (const cId of catIds) {
          const list = allSubcatSellersByCat.get(cId) || [];
          list.push(sInfo);
          allSubcatSellersByCat.set(cId, list);
        }
      }
      const subIds = Array.isArray((s as any).subcategoryIds) && (s as any).subcategoryIds.length > 0
        ? (s as any).subcategoryIds.map((v: any) => String(v))
        : s.subcategoryId
          ? [String(s.subcategoryId)]
          : [];
      for (const scId of subIds) {
        const list = sellersBySubcat.get(scId) || [];
        list.push(sInfo);
        sellersBySubcat.set(scId, list);
      }
    }

    const roots: any[] = [];
    const subcategoriesMap = new Map<string, any[]>();

    for (const cat of allCategories) {
      const catId = cat._id.toString();
      const parentId = cat.parent ? cat.parent.toString() : null;

      if (!parentId) {
        roots.push({
          id: catId,
          _id: catId,
          name: cat.name,
          slug: cat.slug,
          description: cat.description || '',
          image: cat.image || '',
          assignedSellers: allSubcatSellersByCat.get(catId) || [],
          subcategories: [],
        });
      } else {
        const directSellers = sellersBySubcat.get(catId) || [];
        const catWideSellers = allSubcatSellersByCat.get(parentId) || [];
        const seenIds = new Set(directSellers.map((s) => s.sellerId));
        const combinedSellers = [...directSellers];
        for (const cs of catWideSellers) {
          if (!seenIds.has(cs.sellerId)) {
            combinedSellers.push(cs);
            seenIds.add(cs.sellerId);
          }
        }
        const firstSeller = combinedSellers[0] || null;
        const subItem = {
          id: catId,
          _id: catId,
          parentId,
          name: cat.name,
          slug: cat.slug,
          description: cat.description || '',
          image: cat.image || '',
          // Multiple sellers can share the same category & subcategory
          isAvailable: true,
          sellerCount: combinedSellers.length,
          assignedSellers: combinedSellers,
          claimedBySeller: firstSeller,
          claimedByStore: firstSeller,
        };
        const list = subcategoriesMap.get(parentId) || [];
        list.push(subItem);
        subcategoriesMap.set(parentId, list);
      }
    }

    for (const root of roots) {
      root.subcategories = subcategoriesMap.get(root.id) || [];
    }

    res.json({
      success: true,
      data: roots,
      flat: allCategories.map((c: any) => {
        const cId = c._id.toString();
        const assigned = sellersBySubcat.get(cId) || allSubcatSellersByCat.get(cId) || [];
        return {
          id: cId,
          _id: cId,
          name: c.name,
          slug: c.slug,
          parent: c.parent ? c.parent.toString() : null,
          parentId: c.parent ? c.parent.toString() : null,
          isAvailable: true,
          sellerCount: assigned.length,
          assignedSellers: assigned,
          claimedBySeller: assigned[0] || null,
          claimedByStore: assigned[0] || null,
        };
      }),
    });
  } catch (err: any) {
    log.error({ err }, 'Failed to fetch available categories for seller');
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch categories.' },
    });
  }
}

async function resolveSellerCategoryAssignment(
  catalogDb: any,
  input: {
    categoryId?: unknown;
    categoryName?: unknown;
    categorySlug?: unknown;
    categoryIds?: unknown;
    subcategoryId?: unknown;
    subcategoryName?: unknown;
    subcategorySlug?: unknown;
    subcategoryIds?: unknown;
    assignAllSubcategories?: unknown;
  },
): Promise<{
  errorCode?: string;
  errorMessage?: string;
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  categoryIds: string[];
  categoryNames: string[];
  categorySlugs: string[];
  subcategoryId?: string;
  subcategoryName: string;
  subcategorySlug: string;
  subcategoryIds: string[];
  subcategoryNames: string[];
  subcategorySlugs: string[];
  assignAllSubcategories: boolean;
}> {
  const rawCatIdsInput: string[] = [];
  if (Array.isArray(input.categoryIds)) {
    for (const v of input.categoryIds) {
      const s = String(v || '').trim();
      if (s && !rawCatIdsInput.includes(s)) {
        rawCatIdsInput.push(s);
      }
    }
  }
  const singleCat = String(input.categoryId || '').trim();
  if (singleCat && !rawCatIdsInput.includes(singleCat)) {
    rawCatIdsInput.push(singleCat);
  }

  const rawAssignAll = Boolean(input.assignAllSubcategories) || String(input.subcategoryId || '').toUpperCase() === 'ALL';
  const rawSubIdsInput: string[] = [];
  if (Array.isArray(input.subcategoryIds)) {
    for (const v of input.subcategoryIds) {
      const s = String(v || '').trim();
      if (s && s.toUpperCase() !== 'ALL' && !rawSubIdsInput.includes(s)) {
        rawSubIdsInput.push(s);
      }
    }
  }
  const singleSub = String(input.subcategoryId || '').trim();
  if (singleSub && singleSub.toUpperCase() !== 'ALL' && !rawSubIdsInput.includes(singleSub)) {
    rawSubIdsInput.push(singleSub);
  }

  // Resolve all provided root categories
  const rootCatMap = new Map<string, any>();
  const addRootCat = (doc: any) => {
    if (!doc) return;
    const id = doc._id.toString();
    if (!rootCatMap.has(id)) {
      rootCatMap.set(id, doc);
    }
  };

  if (rawCatIdsInput.length > 0) {
    const catObjIds = rawCatIdsInput
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));
    const catDocs = await catalogDb
      .collection('categories')
      .find({
        $or: [
          ...(catObjIds.length > 0 ? [{ _id: { $in: catObjIds } }] : []),
          { id: { $in: rawCatIdsInput } },
          { slug: { $in: rawCatIdsInput } },
        ],
      })
      .toArray();

    const parentIdsToFetch: any[] = [];
    for (const doc of catDocs) {
      if (doc.parent) {
        parentIdsToFetch.push(doc.parent);
        if (!rawAssignAll && !rawSubIdsInput.includes(doc._id.toString())) {
          rawSubIdsInput.push(doc._id.toString());
        }
      } else {
        addRootCat(doc);
      }
    }

    if (parentIdsToFetch.length > 0) {
      const parentDocs = await catalogDb
        .collection('categories')
        .find({ _id: { $in: parentIdsToFetch } })
        .toArray();
      for (const p of parentDocs) addRootCat(p);
    }
  }

  // Resolve explicit selected subcategories (1 or more)
  const resolvedSubs: any[] = [];
  if (rawSubIdsInput.length > 0) {
    const objectIds = rawSubIdsInput
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));
    const docs = await catalogDb
      .collection('categories')
      .find({
        $or: [
          ...(objectIds.length > 0 ? [{ _id: { $in: objectIds } }] : []),
          { id: { $in: rawSubIdsInput } },
          { slug: { $in: rawSubIdsInput } },
        ],
      })
      .toArray();

    const missingParentIds: any[] = [];
    for (const d of docs) {
      if (d.parent) {
        resolvedSubs.push(d);
        if (!rootCatMap.has(d.parent.toString())) {
          missingParentIds.push(d.parent);
        }
      } else {
        addRootCat(d);
      }
    }

    if (missingParentIds.length > 0) {
      const parentDocs = await catalogDb
        .collection('categories')
        .find({ _id: { $in: missingParentIds } })
        .toArray();
      for (const p of parentDocs) addRootCat(p);
    }
  }

  const rootCatDocs = Array.from(rootCatMap.values());
  const catIds = rootCatDocs.map((c) => c._id.toString());
  const catNames = rootCatDocs.map((c) => String(c.name || '').trim()).filter(Boolean);
  const catSlugs = rootCatDocs.map((c) => String(c.slug || '').trim()).filter(Boolean);

  const finalCatId = catIds[0] || singleCat;
  const finalCatName = catNames.length > 0 ? catNames.join(', ') : String(input.categoryName || '').trim();
  const finalCatSlug = catSlugs.length > 0 ? catSlugs.join(',') : String(input.categorySlug || '').trim();
  const finalCatIds = catIds.length > 0 ? catIds : (finalCatId ? [finalCatId] : []);
  const finalCatNames = catNames.length > 0 ? catNames : (finalCatName ? [finalCatName] : []);
  const finalCatSlugs = catSlugs.length > 0 ? catSlugs : (finalCatSlug ? [finalCatSlug] : []);

  if (rawAssignAll) {
    if (rootCatDocs.length === 0 && !finalCatId) {
      return {
        errorCode: 'CATEGORY_REQUIRED',
        errorMessage: 'At least one main category is required when assigning all subcategories.',
        categoryId: '',
        categoryName: '',
        categorySlug: '',
        categoryIds: [],
        categoryNames: [],
        categorySlugs: [],
        subcategoryName: '',
        subcategorySlug: '',
        subcategoryIds: [],
        subcategoryNames: [],
        subcategorySlugs: [],
        assignAllSubcategories: true,
      };
    }

    const parentObjIds = rootCatDocs.length > 0
      ? rootCatDocs.map((c) => c._id)
      : (mongoose.Types.ObjectId.isValid(finalCatId) ? [new mongoose.Types.ObjectId(finalCatId)] : []);

    const childSubcats = parentObjIds.length > 0
      ? await catalogDb
          .collection('categories')
          .find({ parent: { $in: parentObjIds }, isActive: { $ne: false } })
          .sort({ order: 1, name: 1 })
          .toArray()
      : [];

    const subIds = childSubcats.map((sc: any) => sc._id.toString());
    const subNames = childSubcats.map((sc: any) => String(sc.name));
    const subSlugs = childSubcats.map((sc: any) => String(sc.slug));

    return {
      categoryId: finalCatId,
      categoryName: finalCatName || 'General',
      categorySlug: finalCatSlug || 'general',
      categoryIds: finalCatIds,
      categoryNames: finalCatNames.length > 0 ? finalCatNames : ['General'],
      categorySlugs: finalCatSlugs.length > 0 ? finalCatSlugs : ['general'],
      subcategoryId: undefined,
      subcategoryName: subNames.length > 0 ? `All Subcategories (${subNames.length})` : 'All Subcategories',
      subcategorySlug: 'all',
      subcategoryIds: subIds,
      subcategoryNames: subNames,
      subcategorySlugs: subSlugs,
      assignAllSubcategories: true,
    };
  }

  if (resolvedSubs.length === 0) {
    return {
      errorCode: 'SUBCATEGORY_REQUIRED',
      errorMessage: 'Please select at least one subcategory or choose "All Subcategories".',
      categoryId: finalCatId,
      categoryName: finalCatName,
      categorySlug: finalCatSlug,
      categoryIds: finalCatIds,
      categoryNames: finalCatNames,
      categorySlugs: finalCatSlugs,
      subcategoryName: '',
      subcategorySlug: '',
      subcategoryIds: [],
      subcategoryNames: [],
      subcategorySlugs: [],
      assignAllSubcategories: false,
    };
  }

  const subIds = resolvedSubs.map((s) => s._id.toString());
  const subNames = resolvedSubs.map((s) => String(s.name));
  const subSlugs = resolvedSubs.map((s) => String(s.slug));

  const rootObjIds = rootCatDocs.map((c) => c._id);
  const allChildrenCount = rootObjIds.length > 0
    ? await catalogDb.collection('categories').countDocuments({ parent: { $in: rootObjIds }, isActive: { $ne: false } })
    : 0;
  const selectedAllExplicitly = allChildrenCount > 0 && subIds.length >= allChildrenCount;

  return {
    categoryId: finalCatId,
    categoryName: finalCatName || 'General',
    categorySlug: finalCatSlug || 'general',
    categoryIds: finalCatIds,
    categoryNames: finalCatNames.length > 0 ? finalCatNames : ['General'],
    categorySlugs: finalCatSlugs.length > 0 ? finalCatSlugs : ['general'],
    subcategoryId: subIds.length === 1 ? subIds[0] : undefined,
    subcategoryName: selectedAllExplicitly
      ? `All Subcategories (${subNames.length})`
      : subNames.join(', '),
    subcategorySlug: selectedAllExplicitly ? 'all' : subSlugs.join(','),
    subcategoryIds: subIds,
    subcategoryNames: subNames,
    subcategorySlugs: subSlugs,
    assignAllSubcategories: selectedAllExplicitly,
  };
}

/**
 * POST /api/v1/seller/register
 * Registers a new seller. Multiple sellers may share the same category & subcategory.
 */
export async function registerSeller(req: Request, res: Response): Promise<void> {
  try {
    const {
      name,
      ownerName,
      email,
      mobileNumber,
      password,
      categoryId,
      categoryName,
      categorySlug,
      categoryIds,
      subcategoryId,
      subcategoryName,
      subcategorySlug,
      subcategoryIds,
      assignAllSubcategories,
      typeOfSeller: rawTypeOfSeller,
      typeOfStore: rawTypeOfStore,
      maxStockLimit: rawLimit,
      referralCode,
      address,
      location,
    } = req.body;

    const cleanMobile = String(mobileNumber || '').replace(/\D/g, '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(name || '').trim();
    const cleanOwnerName = String(ownerName || '').trim();
    const cleanReferral = String(referralCode || '').trim();

    const hasSubcatSelection =
      Boolean(assignAllSubcategories) ||
      Boolean(subcategoryId) ||
      (Array.isArray(subcategoryIds) && subcategoryIds.length > 0);
    const hasCatSelection =
      Boolean(categoryId) ||
      (Array.isArray(categoryIds) && categoryIds.length > 0);

    if (!cleanName || !cleanOwnerName || !cleanMobile || !password || (!hasSubcatSelection && !hasCatSelection) || !cleanReferral) {
      res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Seller name, owner name, mobile, password, subcategory selection, and sponsor code are required.' },
      });
      return;
    }

    if (cleanMobile.length < 10) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_MOBILE', message: 'Please provide a valid 10-digit mobile number.' },
      });
      return;
    }

    if (String(password).length < 6) {
      res.status(422).json({
        success: false,
        error: { code: 'WEAK_PASSWORD', message: 'Password must be at least 6 characters.' },
      });
      return;
    }

    // 1. Verify referral code
    const refResult = await lookupSellerReferralCode(cleanReferral);
    if (!refResult.valid) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_REFERRAL_CODE', message: refResult.message || 'Invalid referral code.' },
      });
      return;
    }

    // 2. Resolve root category and selected subcategories (single, multi, or all)
    const catalogDb = getCatalogDb();
    const resolvedAssignment = await resolveSellerCategoryAssignment(catalogDb, {
      categoryId,
      categoryName,
      categorySlug,
      categoryIds,
      subcategoryId,
      subcategoryName,
      subcategorySlug,
      subcategoryIds,
      assignAllSubcategories,
    });

    if (resolvedAssignment.errorCode) {
      res.status(422).json({
        success: false,
        error: { code: resolvedAssignment.errorCode, message: resolvedAssignment.errorMessage },
      });
      return;
    }

    const finalCatId = resolvedAssignment.categoryId;
    const finalCatName = resolvedAssignment.categoryName;
    const finalCatSlug = resolvedAssignment.categorySlug;
    const finalCatIds = resolvedAssignment.categoryIds;
    const finalCatNames = resolvedAssignment.categoryNames;
    const finalCatSlugs = resolvedAssignment.categorySlugs;
    const finalSubcatId = resolvedAssignment.subcategoryId;
    const finalSubcatName = resolvedAssignment.subcategoryName;
    const finalSubcatSlug = resolvedAssignment.subcategorySlug;
    const finalSubcatIds = resolvedAssignment.subcategoryIds;
    const finalSubcatNames = resolvedAssignment.subcategoryNames;
    const finalSubcatSlugs = resolvedAssignment.subcategorySlugs;
    const finalAssignAll = resolvedAssignment.assignAllSubcategories;

    // 4. Verify unique mobile and email in parallel
    const [existingMobile, existingEmail] = await Promise.all([
      Seller.findOne({ mobileNumber: cleanMobile }).select('_id').lean(),
      cleanEmail ? Seller.findOne({ email: cleanEmail }).select('_id').lean() : Promise.resolve(null),
    ]);
    if (existingMobile) {
      res.status(409).json({
        success: false,
        error: { code: 'MOBILE_EXISTS', message: 'A seller with this mobile number already exists.' },
      });
      return;
    }

    if (existingEmail) {
      res.status(409).json({
        success: false,
        error: { code: 'EMAIL_EXISTS', message: 'A seller with this email already exists.' },
      });
      return;
    }

    // 5 & 6. Generate unique Seller ID and hash password in parallel
    const [sellerId, passwordHash] = await Promise.all([
      generateNextSellerId(),
      bcrypt.hash(password, BCRYPT_ROUNDS),
    ]);

    // 7. Validate location & tier limits
    const lat = Number(location?.lat ?? 12.9716);
    const lng = Number(location?.lng ?? 77.5946);

    const typeOfSeller = String(rawTypeOfSeller || rawTypeOfStore || 'Standard (Fulfillment Hub)').trim();
    const maxStockLimit = Number(rawLimit) > 0 ? Number(rawLimit) : getDefaultMaxStockLimit(typeOfSeller);

    const isCreatedByAdmin = Boolean(
      req.body.createdByAdmin ||
      (req as any).user?.role === 'admin' ||
      (req as any).user?.role === 'super_admin'
    );
    const initialStatus = isCreatedByAdmin ? 'active' : 'pending_approval';
    const initialIsActive = isCreatedByAdmin;

    const seller = new Seller({
      sellerId,
      storeId: sellerId,
      name: cleanName,
      typeOfSeller,
      typeOfStore: typeOfSeller,
      maxStockLimit,
      currentStockTotal: 0,
      ownerName: cleanOwnerName,
      email: cleanEmail || `${cleanMobile}@seller.eshopy.biz`,
      mobileNumber: cleanMobile,
      passwordHash,
      role: 'seller',
      categoryId: finalCatId,
      categoryName: finalCatName || 'General',
      categorySlug: finalCatSlug || 'general',
      categoryIds: finalCatIds,
      categoryNames: finalCatNames,
      categorySlugs: finalCatSlugs,
      subcategoryId: finalSubcatId,
      subcategoryName: finalSubcatName || finalCatName || 'General',
      subcategorySlug: finalSubcatSlug || finalCatSlug || 'general',
      subcategoryIds: finalSubcatIds,
      subcategoryNames: finalSubcatNames,
      subcategorySlugs: finalSubcatSlugs,
      assignAllSubcategories: finalAssignAll,
      referralCode: refResult.referralCode,
      referralName: refResult.referralName,
      referralType: refResult.referralType,
      address: {
        line1: address?.line1 || '',
        line2: address?.line2 || '',
        city: address?.city || '',
        state: address?.state || '',
        pincode: address?.pincode || '',
        country: address?.country || 'India',
      },
      location: {
        lat,
        lng,
        formattedAddress: location?.formattedAddress || `${address?.line1 || ''}, ${address?.city || ''}, ${address?.state || ''}`,
      },
      status: initialStatus,
      isActive: initialIsActive,
    });

    await seller.save();

    if (seller.isActive && seller.status === 'active') {
      await syncAllSubcategorySellerAssignments(getCatalogDb());
    }

    // 8. Auto-assign any pending unassigned stock in assigned subcategories to the new seller
    try {
      let remainingCap = seller.maxStockLimit;
      const targetSubcats = Array.isArray(seller.subcategoryIds) && seller.subcategoryIds.length > 0
        ? seller.subcategoryIds
        : seller.subcategoryId
          ? [seller.subcategoryId]
          : [];
      const pendingScopeOr: any[] = [];
      if (targetSubcats.length > 0) {
        pendingScopeOr.push(
          { subcategoryId: { $in: targetSubcats }, unassignedStock: { $gt: 0 } },
          { subcategoryId: { $in: targetSubcats }, assignmentStatus: { $in: ['unassigned', 'partially_assigned'] } },
          { subcategoryId: { $in: targetSubcats }, sellerId: null, storeId: null },
        );
      }
      if (seller.assignAllSubcategories) {
        const targetCats = Array.isArray((seller as any).categoryIds) && (seller as any).categoryIds.length > 0
          ? (seller as any).categoryIds
          : seller.categoryId
            ? [seller.categoryId]
            : [];
        const catObjIds = targetCats
          .filter((id: any) => mongoose.Types.ObjectId.isValid(String(id)))
          .map((id: any) => new mongoose.Types.ObjectId(String(id)));
        if (catObjIds.length > 0) {
          pendingScopeOr.push(
            { category: { $in: catObjIds }, unassignedStock: { $gt: 0 } },
            { category: { $in: catObjIds }, assignmentStatus: { $in: ['unassigned', 'partially_assigned'] } },
            { category: { $in: catObjIds }, sellerId: null, storeId: null },
          );
        }
      }
      if (remainingCap > 0 && pendingScopeOr.length > 0) {
        const pendingProducts = await catalogDb
          .collection('products')
          .find(
            { $or: pendingScopeOr },
            {
              projection: {
                _id: 1,
                unassignedStock: 1,
                assignedStock: 1,
                stock: 1,
                sellerId: 1,
                storeId: 1,
              },
            },
          )
          .sort({ createdAt: 1 })
          .toArray();

        let allocatedUnits = 0;
        const productBulkOps: any[] = [];
        for (const prod of pendingProducts) {
          if (remainingCap <= 0) break;
          const unassigned = Number(prod.unassignedStock ?? ((prod.sellerId || prod.storeId) ? 0 : prod.stock));
          if (unassigned <= 0) continue;

          const qtyToAllocate = Math.min(unassigned, remainingCap);
          const newAssigned = (Number(prod.assignedStock) || 0) + qtyToAllocate;
          const newUnassigned = unassigned - qtyToAllocate;
          const newStatus = newUnassigned === 0 ? 'assigned' : 'partially_assigned';

          productBulkOps.push({
            updateOne: {
              filter: { _id: prod._id },
              update: {
                $set: {
                  sellerId: seller.sellerId,
                  sellerName: seller.name,
                  storeId: seller.sellerId,
                  storeName: seller.name,
                  assignedStock: newAssigned,
                  unassignedStock: newUnassigned,
                  assignmentStatus: newStatus,
                },
              },
            },
          });

          remainingCap -= qtyToAllocate;
          allocatedUnits += qtyToAllocate;
        }

        if (productBulkOps.length > 0) {
          await catalogDb.collection('products').bulkWrite(productBulkOps, { ordered: false });
        }

        if (allocatedUnits > 0) {
          seller.currentStockTotal = allocatedUnits;
          await seller.save();
          log.info({ sellerId: seller.sellerId, allocatedUnits }, 'Auto-assigned pending products to new seller upon creation');
        }
      }
    } catch (autoErr) {
      log.warn({ autoErr, sellerId: seller.sellerId }, 'Error auto-assigning products on seller creation');
    }

    const accessToken = signAccessToken({
      userId: seller._id.toString(),
      email: seller.email,
      role: 'seller',
      sellerId: seller.sellerId,
      storeId: seller.sellerId,
      categoryId: seller.categoryId,
      categoryIds: seller.categoryIds,
      subcategoryId: seller.subcategoryId,
      subcategoryIds: seller.subcategoryIds,
      assignAllSubcategories: seller.assignAllSubcategories,
    });
    const refreshToken = signRefreshToken({ userId: seller._id.toString() });
    setRefreshCookie(res, refreshToken, 'sellerRefreshToken', req);

    log.info({ sellerId: seller.sellerId, name: seller.name, subcategoryId: seller.subcategoryId }, 'Seller registered successfully');

    const sellerJson = seller.toJSON();
    res.status(201).json({
      success: true,
      data: {
        accessToken,
        refreshToken,
        seller: sellerJson,
        store: sellerJson,
      },
    });
  } catch (err: any) {
    log.error({ err }, 'Error registering seller');
    res.status(500).json({
      success: false,
      error: { code: 'REGISTRATION_FAILED', message: err.message || 'Failed to register seller.' },
    });
  }
}

/**
 * POST /api/v1/seller/login
 * Seller portal authentication via mobile / seller ID + password.
 */
export async function loginSeller(req: Request, res: Response): Promise<void> {
  try {
    const { identifier, username, mobileNumber, password } = req.body;
    const loginKey = String(identifier || username || mobileNumber || '').trim();

    if (!loginKey || !password) {
      res.status(400).json({
        success: false,
        error: { code: 'MISSING_CREDENTIALS', message: 'Seller ID / Mobile number and password are required.' },
      });
      return;
    }

    const cleanDigits = loginKey.replace(/\D/g, '');
    const queryConditions: any[] = [
      { sellerId: new RegExp(`^${loginKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      { storeId: new RegExp(`^${loginKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      { email: loginKey.toLowerCase() },
    ];
    if (cleanDigits.length >= 10) {
      const tenDigits = cleanDigits.slice(-10);
      queryConditions.push(
        { mobileNumber: tenDigits },
        { mobileNumber: `+91${tenDigits}` },
        { mobileNumber: `91${tenDigits}` },
        { mobileNumber: new RegExp(`${tenDigits}$`) },
      );
    }

    let seller = await Seller.findOne({ $or: queryConditions });
    if (!seller) {
      // Fallback check against 'sellers' collection in case document is in sellers
      try {
        const authDb = mongoose.connection.useDb(process.env.AUTH_DB_NAME || 'ornate_auth').db;
        if (authDb) {
          const rawSeller = await authDb.collection('sellers').findOne({ $or: queryConditions });
          if (rawSeller) {
            seller = new Seller(rawSeller);
          }
        }
      } catch (err) {
        log.warn({ err }, 'Fallback query to sellers collection failed');
      }
    }

    if (!seller) {
      log.warn({ loginKey, cleanDigits }, 'Seller not found during login attempt');
      res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid seller login credentials.' },
      });
      return;
    }

    if (seller.status === 'suspended') {
      res.status(403).json({
        success: false,
        error: { code: 'ACCOUNT_SUSPENDED', message: 'Your seller account has been suspended. Please contact administrator.' },
      });
      return;
    }

    const isMatch = await bcrypt.compare(password, seller.passwordHash);
    if (!isMatch) {
      log.warn({ loginKey, sellerId: seller.sellerId || seller.storeId }, 'Seller password mismatch');
      res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid seller login credentials.' },
      });
      return;
    }

    const effectiveId = seller.sellerId || seller.storeId || '';
    const accessToken = signAccessToken({
      userId: seller._id.toString(),
      email: seller.email,
      role: 'seller',
      sellerId: effectiveId,
      storeId: effectiveId,
      categoryId: seller.categoryId,
      categoryIds: seller.categoryIds,
      subcategoryId: seller.subcategoryId,
      subcategoryIds: seller.subcategoryIds,
      assignAllSubcategories: seller.assignAllSubcategories,
    });
    const refreshToken = signRefreshToken({ userId: seller._id.toString() });
    setRefreshCookie(res, refreshToken, 'sellerRefreshToken', req);

    log.info({ sellerId: effectiveId }, 'Seller logged in successfully');

    const sellerJson = seller.toJSON();
    res.json({
      success: true,
      data: {
        accessToken,
        refreshToken,
        seller: sellerJson,
        store: sellerJson,
      },
    });
  } catch (err: any) {
    log.error({ err }, 'Error logging in seller');
    res.status(500).json({
      success: false,
      error: { code: 'LOGIN_FAILED', message: 'Login failed. Please try again.' },
    });
  }
}

/**
 * POST /api/v1/seller/refresh
 * Refreshes an expired seller access token using the 30-day refresh token.
 */
export async function refreshSeller(req: Request, res: Response): Promise<void> {
  try {
    const token = extractRefreshToken(req, ['sellerRefreshToken', 'refreshToken']);
    if (!token) {
      res.status(401).json({
        success: false,
        error: { code: 'NO_REFRESH_TOKEN', message: 'Seller refresh token missing.' },
      });
      return;
    }

    let payload: { userId: string };
    try {
      payload = verifyRefreshToken(token);
    } catch {
      clearRefreshCookie(res, 'sellerRefreshToken', req);
      res.status(401).json({
        success: false,
        error: { code: 'INVALID_REFRESH_TOKEN', message: 'Invalid or expired seller refresh token.' },
      });
      return;
    }

    const seller = await Seller.findById(payload.userId);
    if (!seller || seller.status === 'suspended') {
      clearRefreshCookie(res, 'sellerRefreshToken', req);
      res.status(401).json({
        success: false,
        error: { code: 'SELLER_INACTIVE', message: 'Seller account not found or suspended.' },
      });
      return;
    }

    const effectiveId = seller.sellerId || seller.storeId || '';
    const accessToken = signAccessToken({
      userId: seller._id.toString(),
      email: seller.email,
      role: 'seller',
      sellerId: effectiveId,
      storeId: effectiveId,
      categoryId: seller.categoryId,
      categoryIds: seller.categoryIds,
      subcategoryId: seller.subcategoryId,
      subcategoryIds: seller.subcategoryIds,
      assignAllSubcategories: seller.assignAllSubcategories,
    });
    const newRefreshToken = signRefreshToken({ userId: seller._id.toString() });
    setRefreshCookie(res, newRefreshToken, 'sellerRefreshToken', req);

    res.json({
      success: true,
      data: {
        accessToken,
        refreshToken: newRefreshToken,
      },
    });
  } catch (err: any) {
    log.error({ err }, 'Error refreshing seller token');
    res.status(500).json({
      success: false,
      error: { code: 'REFRESH_FAILED', message: 'Failed to refresh seller session.' },
    });
  }
}

/**
 * GET /api/v1/seller/me
 * Retrieves authenticated seller's profile.
 */
export async function getSellerMe(req: Request, res: Response): Promise<void> {
  try {
    const seller = await Seller.findById(req.user?.userId);
    if (!seller) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Seller not found.' },
      });
      return;
    }

    res.json({
      success: true,
      data: seller.toJSON(),
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message },
    });
  }
}

/**
 * PATCH /api/v1/seller/me
 * Updates seller profile / location.
 */
export async function updateSellerMe(req: Request, res: Response): Promise<void> {
  try {
    const { name, ownerName, email, address, location } = req.body;
    const seller = await Seller.findById(req.user?.userId);
    if (!seller) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Seller not found.' },
      });
      return;
    }

    if (name) seller.name = String(name).trim();
    if (ownerName) seller.ownerName = String(ownerName).trim();
    if (email) seller.email = String(email).trim().toLowerCase();
    if (address) {
      seller.address = {
        line1: address.line1 ?? seller.address.line1,
        line2: address.line2 ?? seller.address.line2,
        city: address.city ?? seller.address.city,
        state: address.state ?? seller.address.state,
        pincode: address.pincode ?? seller.address.pincode,
        country: address.country ?? seller.address.country,
      };
    }
    if (location) {
      seller.location = {
        lat: Number(location.lat ?? seller.location.lat),
        lng: Number(location.lng ?? seller.location.lng),
        formattedAddress: location.formattedAddress ?? seller.location.formattedAddress,
      };
    }

    await seller.save();

    res.json({
      success: true,
      data: seller.toJSON(),
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: { code: 'UPDATE_FAILED', message: err.message },
    });
  }
}

// ==========================================
// ADMIN SELLER ENDPOINTS
// ==========================================

/**
 * GET /api/v1/admin/sellers
 * Lists all registered sellers for admin with optional search and category filters.
 */
export async function adminListSellers(req: Request, res: Response): Promise<void> {
  try {
    const search = String(req.query.search || '').trim();
    const categoryId = String(req.query.categoryId || '').trim();
    const subcategoryId = String(req.query.subcategoryId || '').trim();
    const status = String(req.query.status || '').trim();
    const dateRange = buildDateRangeCondition(req.query.dateFrom, req.query.dateTo);

    const filter: any = {};
    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { sellerId: regex },
        { storeId: regex },
        { name: regex },
        { ownerName: regex },
        { mobileNumber: regex },
        { email: regex },
        { subcategoryName: regex },
        { subcategoryNames: regex },
        { 'address.city': regex },
      ];
    }
    if (categoryId && categoryId !== 'all') {
      filter.$and = [
        ...(filter.$and || []),
        { $or: [{ categoryId }, { categoryIds: categoryId }] },
      ];
    }
    if (subcategoryId && subcategoryId !== 'all') {
      filter.$or = [
        ...(filter.$or || []),
        { subcategoryId },
        { subcategoryIds: subcategoryId },
        { assignAllSubcategories: true },
      ];
    }
    if (status && status !== 'all') filter.status = status;
    if (dateRange) filter.createdAt = dateRange;

    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));

    const sellersQuery = Seller.find(filter)
      .select('-passwordHash -__v')
      .sort({ createdAt: -1 });
    if (hasPagination) {
      sellersQuery.skip((page - 1) * limit).limit(limit);
    }

    const [sellers, total] = await Promise.all([
      sellersQuery.lean(),
      hasPagination ? Seller.countDocuments(filter) : Promise.resolve(0),
    ]);

    const mapped = sellers.map((s: any) => {
      const resolvedSellerId = s.sellerId || s.storeId;
      const resolvedType = s.typeOfSeller || s.typeOfStore;
      return {
        ...s,
        id: s._id?.toString() || s.id,
        sellerId: resolvedSellerId,
        storeId: resolvedSellerId,
        typeOfSeller: resolvedType,
        typeOfStore: resolvedType,
        assignAllSubcategories: Boolean(s.assignAllSubcategories),
        categoryIds: Array.isArray(s.categoryIds) && s.categoryIds.length > 0
          ? s.categoryIds
          : (s.categoryId ? [String(s.categoryId)] : []),
        categoryNames: Array.isArray(s.categoryNames) && s.categoryNames.length > 0
          ? s.categoryNames
          : (s.categoryName ? [String(s.categoryName)] : []),
        subcategoryIds: Array.isArray(s.subcategoryIds) && s.subcategoryIds.length > 0
          ? s.subcategoryIds
          : (s.subcategoryId ? [String(s.subcategoryId)] : []),
        subcategoryNames: Array.isArray(s.subcategoryNames) && s.subcategoryNames.length > 0
          ? s.subcategoryNames
          : (s.subcategoryName ? [String(s.subcategoryName)] : []),
        availableCapacity: Math.max(0, (s.maxStockLimit ?? 2500) - (s.currentStockTotal ?? 0)),
      };
    });

    res.json({
      success: true,
      data: mapped,
      total: hasPagination ? total : mapped.length,
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message },
    });
  }
}

/**
 * POST /api/v1/admin/sellers
 * Admin adds a new seller directly.
 */
export async function adminCreateSeller(req: Request, res: Response): Promise<void> {
  req.body.createdByAdmin = true;
  return registerSeller(req, res);
}

/**
 * PATCH /api/v1/admin/sellers/:id
 * Admin updates seller category/subcategories, tier, stock limit, or contact details.
 */
export async function adminUpdateSeller(req: Request, res: Response): Promise<void> {
  try {
    const id = String(req.params.id || '');
    const seller = (mongoose.Types.ObjectId.isValid(id) ? await Seller.findById(id) : null)
      || (await Seller.findOne({ $or: [{ sellerId: id }, { storeId: id }] }));

    if (!seller) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Seller not found.' },
      });
      return;
    }

    const {
      name,
      ownerName,
      email,
      typeOfSeller,
      typeOfStore,
      maxStockLimit,
      categoryId,
      categoryName,
      categorySlug,
      categoryIds,
      subcategoryId,
      subcategoryName,
      subcategorySlug,
      subcategoryIds,
      assignAllSubcategories,
      address,
      location,
    } = req.body;

    if (name !== undefined) seller.name = String(name).trim();
    if (ownerName !== undefined) seller.ownerName = String(ownerName).trim();
    if (email !== undefined) seller.email = String(email).trim().toLowerCase();
    if (typeOfSeller !== undefined || typeOfStore !== undefined) {
      const nextType = String(typeOfSeller || typeOfStore).trim();
      seller.typeOfSeller = nextType;
      seller.typeOfStore = nextType;
    }
    if (maxStockLimit !== undefined && Number(maxStockLimit) >= 0) {
      seller.maxStockLimit = Number(maxStockLimit);
    }
    if (address) {
      seller.address = {
        line1: address.line1 ?? seller.address.line1,
        line2: address.line2 ?? seller.address.line2,
        city: address.city ?? seller.address.city,
        state: address.state ?? seller.address.state,
        pincode: address.pincode ?? seller.address.pincode,
        country: address.country ?? seller.address.country,
      };
    }
    if (location) {
      seller.location = {
        lat: Number(location.lat ?? seller.location.lat),
        lng: Number(location.lng ?? seller.location.lng),
        formattedAddress: location.formattedAddress ?? seller.location.formattedAddress,
      };
    }

    if (
      categoryId !== undefined ||
      categoryIds !== undefined ||
      subcategoryId !== undefined ||
      subcategoryIds !== undefined ||
      assignAllSubcategories !== undefined
    ) {
      const catalogDb = getCatalogDb();
      const resolved = await resolveSellerCategoryAssignment(catalogDb, {
        categoryId: categoryId ?? seller.categoryId,
        categoryName: categoryName ?? seller.categoryName,
        categorySlug: categorySlug ?? seller.categorySlug,
        categoryIds: categoryIds ?? seller.categoryIds,
        subcategoryId,
        subcategoryName,
        subcategorySlug,
        subcategoryIds,
        assignAllSubcategories,
      });

      if (resolved.errorCode) {
        res.status(422).json({
          success: false,
          error: { code: resolved.errorCode, message: resolved.errorMessage },
        });
        return;
      }

      seller.categoryId = resolved.categoryId;
      seller.categoryName = resolved.categoryName;
      seller.categorySlug = resolved.categorySlug;
      seller.categoryIds = resolved.categoryIds;
      seller.categoryNames = resolved.categoryNames;
      seller.categorySlugs = resolved.categorySlugs;
      seller.subcategoryId = resolved.subcategoryId;
      seller.subcategoryName = resolved.subcategoryName;
      seller.subcategorySlug = resolved.subcategorySlug;
      seller.subcategoryIds = resolved.subcategoryIds;
      seller.subcategoryNames = resolved.subcategoryNames;
      seller.subcategorySlugs = resolved.subcategorySlugs;
      seller.assignAllSubcategories = resolved.assignAllSubcategories;
    }

    await seller.save();
    await syncAllSubcategorySellerAssignments(getCatalogDb());
    res.json({
      success: true,
      data: seller.toJSON(),
      message: 'Seller updated successfully.',
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: { code: 'UPDATE_FAILED', message: err.message },
    });
  }
}

/**
 * PATCH /api/v1/admin/sellers/:id/status
 * Updates status of a seller (active, pending_approval, suspended).
 */
export async function adminUpdateSellerStatus(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const { status, isActive } = req.body;

    const seller = await Seller.findById(id);
    if (!seller) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Seller not found.' },
      });
      return;
    }

    if (status) {
      seller.status = status;
      seller.isActive = status === 'active';
    }
    if (typeof isActive === 'boolean') {
      seller.isActive = isActive;
      if (!isActive && seller.status === 'active') {
        seller.status = 'pending_approval';
      } else if (isActive && seller.status !== 'active') {
        seller.status = 'active';
      }
    }

    await seller.save();
    await syncAllSubcategorySellerAssignments(getCatalogDb());

    res.json({
      success: true,
      data: seller.toJSON(),
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: { code: 'UPDATE_FAILED', message: err.message },
    });
  }
}

/**
 * DELETE /api/v1/admin/sellers/:id
 */
export async function adminDeleteSeller(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const seller = await Seller.findByIdAndDelete(id);
    if (!seller) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Seller not found.' },
      });
      return;
    }

    await syncAllSubcategorySellerAssignments(getCatalogDb());

    res.json({
      success: true,
      message: 'Seller deleted successfully.',
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: { code: 'DELETE_FAILED', message: err.message },
    });
  }
}

/**
 * PATCH /api/v1/admin/sellers/:id/password
 * Admin resets a seller's password.
 */
export async function adminResetSellerPassword(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const { password } = req.body;

    if (!password || String(password).length < 6) {
      res.status(422).json({
        success: false,
        error: { code: 'INVALID_PASSWORD', message: 'Password must be at least 6 characters.' },
      });
      return;
    }

    const seller = (await Seller.findById(id)) || (await Seller.findOne({ $or: [{ sellerId: id }, { storeId: id }, { mobileNumber: id }] }));
    if (!seller) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Seller not found.' },
      });
      return;
    }

    const newHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    seller.passwordHash = newHash;
    await seller.save();

    res.json({
      success: true,
      message: 'Seller password reset successfully.',
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: { code: 'RESET_FAILED', message: err.message },
    });
  }
}

// Backward compatibility aliases
export const verifyStoreReferral = verifySellerReferral;
export const registerStore = registerSeller;
export const loginStore = loginSeller;
export const getStoreMe = getSellerMe;
export const updateStoreMe = updateSellerMe;
export const adminListStores = adminListSellers;
export const adminCreateStore = adminCreateSeller;
export const adminUpdateStore = adminUpdateSeller;
export const adminUpdateStoreStatus = adminUpdateSellerStatus;
export const adminDeleteStore = adminDeleteSeller;
export const adminResetStorePassword = adminResetSellerPassword;

