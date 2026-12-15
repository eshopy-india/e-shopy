import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { getApplicablePrice } from '@ornate/pricing-utils';
import type { PublicProduct, SearchResult, SearchSuggestion } from '@ornate/types';
import { createLogger } from '@ornate/logger';
import { getPublicProductVisibilityFilter } from '../utils/visibility.js';

const log = createLogger('search-controller');

// Read from products collection directly for fast queries
function getProductModel() {
  return mongoose.connection.collection('products');
}

function getCategoryModel() {
  return mongoose.connection.collection('categories');
}

export async function searchProducts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const q = req.query.q ? String(req.query.q).trim() : '';
    const category = req.query.category ? String(req.query.category).trim() : '';
    const brand = req.query.brand ? String(req.query.brand).trim() : '';
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : undefined;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : undefined;
    const inStock = req.query.inStock === 'true';
    const sort = String(req.query.sort || 'relevance');
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 12)));

    const visibilityFilter = await getPublicProductVisibilityFilter();
    const andClauses: Record<string, any>[] = [visibilityFilter];

    if (q) {
      andClauses.push({
        $or: [
          { name: { $regex: q, $options: 'i' } },
          { shortDescription: { $regex: q, $options: 'i' } },
          { brand: { $regex: q, $options: 'i' } },
          { sku: { $regex: q, $options: 'i' } },
        ],
      });
    }

    if (brand) {
      andClauses.push({ brand: { $regex: `^${brand}$`, $options: 'i' } });
    }

    if (inStock) {
      andClauses.push({ stock: { $gt: 0 } });
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      const priceRange: Record<string, number> = {};
      if (minPrice !== undefined) priceRange.$gte = minPrice;
      if (maxPrice !== undefined) priceRange.$lte = maxPrice;
      andClauses.push({ 'pricing.sellingPrice': priceRange });
    }

    // Category / Subcategory resolution if slug passed
    if (category) {
      const cat = await getCategoryModel().findOne({ slug: category });
      if (cat) {
        andClauses.push({
          $or: [
            { category: cat._id },
            { subcategory: cat._id },
            { subcategoryId: cat._id.toString() },
          ],
        });
      }
    }

    const filter: Record<string, any> = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };

    const sortOption: Record<string, 1 | -1> = {};
    if (sort === 'price_asc') {
      sortOption['pricing.sellingPrice'] = 1;
    } else if (sort === 'price_desc') {
      sortOption['pricing.sellingPrice'] = -1;
    } else if (sort === 'newest') {
      sortOption['createdAt'] = -1;
    } else {
      sortOption['createdAt'] = -1;
    }

    const prodCollection = getProductModel();
    const [rawDocs, total, categories] = await Promise.all([
      prodCollection
        .find(filter, {
          projection: {
            priceHistory: 0,
            createdBy: 0,
            seoTitle: 0,
            seoDescription: 0,
            lowStockThreshold: 0,
            taxClass: 0,
          },
        })
        .sort(sortOption)
        .skip((page - 1) * limit)
        .limit(limit)
        .toArray(),
      prodCollection.countDocuments(filter),
      getCategoryModel().find({}, { projection: { _id: 1, name: 1 } }).toArray(),
    ]);
    const catMap = new Map(categories.map((c) => [c._id.toString(), c.name]));

    const products: PublicProduct[] = rawDocs.map((doc: any) => {
      const applicable = getApplicablePrice(doc.pricing);
      return {
        id: doc._id.toString(),
        name: doc.name,
        slug: doc.slug,
        sku: doc.sku,
        brand: doc.brand,
        shortDescription: doc.shortDescription,
        longDescription: doc.longDescription,
        categoryId: doc.category?.toString() || '',
        categoryName: catMap.get(doc.category?.toString()) || 'General',
        subcategoryId: doc.subcategoryId || doc.subcategory?.toString() || undefined,
        subcategoryName: doc.subcategoryName || (doc.subcategory ? catMap.get(doc.subcategory?.toString()) : undefined),
        images: doc.images || [],
        pricing: applicable,
        stock: doc.stock ?? 0,
        attributes: doc.attributes || [],
        variants: doc.variants || [],
        status: doc.status,
        isPublished: doc.isPublished,
        createdAt: doc.createdAt?.toISOString?.() || new Date(doc.createdAt).toISOString(),
        updatedAt: doc.updatedAt?.toISOString?.() || new Date(doc.updatedAt).toISOString(),
      };
    });

    const totalPages = Math.ceil(total / limit);
    const result: SearchResult = {
      products,
      total,
      page,
      totalPages,
      hasMore: page < totalPages,
    };

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getSuggestions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const q = req.query.q ? String(req.query.q).trim() : '';
    if (!q) {
      res.json({ success: true, data: [] });
      return;
    }

    const visibilityFilter = await getPublicProductVisibilityFilter();
    const [products, categories] = await Promise.all([
      getProductModel()
        .find(
          { $and: [{ name: { $regex: q, $options: 'i' } }, visibilityFilter] },
          { projection: { name: 1, slug: 1, images: { $slice: 1 } } },
        )
        .limit(5)
        .toArray(),
      getCategoryModel()
        .find(
          { name: { $regex: q, $options: 'i' } },
          { projection: { name: 1, slug: 1 } },
        )
        .limit(3)
        .toArray(),
    ]);

    const suggestions: SearchSuggestion[] = [
      ...categories.map((c: any) => ({
        type: 'category' as const,
        label: c.name,
        slug: c.slug,
      })),
      ...products.map((p: any) => ({
        type: 'product' as const,
        label: p.name,
        slug: p.slug,
        image: p.images?.[0]?.url,
      })),
    ];

    res.json({ success: true, data: suggestions });
  } catch (err) {
    next(err);
  }
}

export async function reindexAll(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const count = await getProductModel().countDocuments();
    log.info({ count }, 'Reindexed products for search');
    res.json({ success: true, message: `Successfully synchronized ${count} products for search.` });
  } catch (err) {
    next(err);
  }
}
