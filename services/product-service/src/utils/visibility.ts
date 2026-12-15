import mongoose from 'mongoose';
import { Category } from '../models/category.model.js';

export interface AssignedSubcategoryIds {
  objectIds: mongoose.Types.ObjectId[];
  stringIds: string[];
}

/**
 * Fetches all active subcategories that currently have at least one active seller assigned.
 */
export async function getAssignedSubcategoryIds(): Promise<AssignedSubcategoryIds> {
  const assignedSubcats = await Category.find({
    parent: { $ne: null },
    isActive: true,
    isSellerAssigned: true,
  })
    .select('_id')
    .lean();

  const objectIds = assignedSubcats.map((c) => c._id as mongoose.Types.ObjectId);
  const stringIds = objectIds.map((id) => id.toString());
  return { objectIds, stringIds };
}

/**
 * Builds a MongoDB filter matching products belonging to seller-assigned subcategories.
 * Works with both Mongoose models and raw MongoDB collection queries.
 */
export function buildAssignedSubcategoryMatch(ids: AssignedSubcategoryIds): Record<string, unknown> {
  if (ids.objectIds.length === 0) {
    // Impossible match so no products are returned when zero subcategories have sellers assigned
    return { _id: null };
  }

  return {
    $or: [
      { subcategory: { $in: ids.objectIds } },
      { subcategoryId: { $in: ids.stringIds } },
    ],
  };
}

/**
 * Builds the base visibility filter for user-facing product queries:
 * product must be active & published AND its subcategory must have an assigned seller.
 */
export async function getPublicProductVisibilityFilter(): Promise<Record<string, unknown>> {
  const ids = await getAssignedSubcategoryIds();
  return {
    status: 'active',
    isPublished: true,
    ...buildAssignedSubcategoryMatch(ids),
  };
}
