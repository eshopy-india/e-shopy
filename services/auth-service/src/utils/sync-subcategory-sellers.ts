import { Seller } from '../models/seller.model.js';
import { createLogger } from '@ornate/logger';

const log = createLogger('sync-subcategory-sellers');

export interface AssignedSellerSummary {
  sellerId: string;
  storeId?: string;
  name: string;
}

/**
 * Recomputes `isSellerAssigned` and `assignedSellers` on all subcategories in `ornate_products.categories`
 * based on currently active sellers (`isActive: true, status: 'active'`) in `ornate_auth.stores`.
 */
export async function syncAllSubcategorySellerAssignments(catalogDb: any): Promise<void> {
  if (!catalogDb) return;

  try {
    const [activeSellers, subcategories] = await Promise.all([
      Seller.find({ isActive: true, status: 'active' })
        .select('sellerId storeId name categoryId categoryIds subcategoryId subcategoryIds assignAllSubcategories')
        .lean(),
      catalogDb
        .collection('categories')
        .find({ parent: { $ne: null } }, { projection: { _id: 1, parent: 1 } })
        .toArray(),
    ]);

    if (!Array.isArray(subcategories) || subcategories.length === 0) return;

    const bulkOps = subcategories.map((sub: any) => {
      const subId = String(sub._id);
      const parentId = sub.parent ? String(sub.parent) : null;

      const matched = activeSellers.filter((s: any) => {
        if (s.subcategoryId && String(s.subcategoryId) === subId) return true;
        if (Array.isArray(s.subcategoryIds) && s.subcategoryIds.map(String).includes(subId)) return true;
        if (
          Boolean(s.assignAllSubcategories) &&
          parentId &&
          (String(s.categoryId) === parentId ||
            (Array.isArray(s.categoryIds) && s.categoryIds.map(String).includes(parentId)))
        ) return true;
        return false;
      });

      const assignedSellers: AssignedSellerSummary[] = matched.map((s: any) => {
        const sid = String(s.sellerId || s.storeId || s._id);
        return {
          sellerId: sid,
          storeId: String(s.storeId || sid),
          name: String(s.name || ''),
        };
      });

      return {
        updateOne: {
          filter: { _id: sub._id },
          update: {
            $set: {
              isSellerAssigned: assignedSellers.length > 0,
              assignedSellers,
            },
          },
        },
      };
    });

    if (bulkOps.length > 0) {
      await catalogDb.collection('categories').bulkWrite(bulkOps, { ordered: false });
    }
  } catch (err) {
    log.warn({ err }, 'Non-fatal: failed to sync subcategory seller assignments');
  }
}
