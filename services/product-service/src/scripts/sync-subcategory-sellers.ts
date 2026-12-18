import dotenv from 'dotenv';
import path from 'node:path';
dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import mongoose from 'mongoose';

interface AssignedSellerSummary {
  sellerId: string;
  storeId: string;
  name: string;
}

async function syncDatabase(label: string, uri: string): Promise<void> {
  const conn = await mongoose.createConnection(uri, {
    serverSelectionTimeoutMS: Number(process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS ?? 30000),
    connectTimeoutMS: Number(process.env.MONGODB_CONNECT_TIMEOUT_MS ?? 30000),
  }).asPromise();

  try {
    const productDbName = process.env.PRODUCT_DB_NAME ?? 'ornate_products';
    const authDbName = process.env.AUTH_DB_NAME ?? 'ornate_auth';

    const client = conn.getClient();
    const productDb = client.db(productDbName);
    const authDb = client.db(authDbName);

    const [activeSellers, subcategories] = await Promise.all([
      authDb
        .collection('stores')
        .find(
          { isActive: true, status: 'active' },
          {
            projection: {
              sellerId: 1,
              storeId: 1,
              name: 1,
              categoryId: 1,
              categoryIds: 1,
              subcategoryId: 1,
              subcategoryIds: 1,
              assignAllSubcategories: 1,
            },
          },
        )
        .toArray(),
      productDb
        .collection('categories')
        .find({ parent: { $ne: null } }, { projection: { _id: 1, name: 1, parent: 1 } })
        .toArray(),
    ]);

    let assignedCount = 0;
    let unassignedCount = 0;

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

      const isSellerAssigned = assignedSellers.length > 0;
      if (isSellerAssigned) assignedCount++;
      else unassignedCount++;

      return {
        updateOne: {
          filter: { _id: sub._id },
          update: {
            $set: {
              isSellerAssigned,
              assignedSellers,
            },
          },
        },
      };
    });

    if (bulkOps.length > 0) {
      await productDb.collection('categories').bulkWrite(bulkOps, { ordered: false });
    }

    console.log(
      `[${label}] Synced ${subcategories.length} subcategories against ${activeSellers.length} active sellers: isSellerAssigned=true (${assignedCount}), isSellerAssigned=false (${unassignedCount}).`,
    );
  } finally {
    await conn.close();
  }
}

async function main() {
  const devUri = process.env.MONGODB_URI;
  const prodUri = process.env.MONGODB_URI_PROD;

  if (!devUri && !prodUri) {
    console.error('Neither MONGODB_URI nor MONGODB_URI_PROD found in environment.');
    process.exit(1);
  }

  if (devUri) {
    await syncDatabase('DEV', devUri);
  } else {
    console.warn('[DEV] MONGODB_URI not set, skipping.');
  }

  if (prodUri) {
    if (prodUri === devUri) {
      console.log('[PROD] MONGODB_URI_PROD matches MONGODB_URI, skipping duplicate run.');
    } else {
      await syncDatabase('PROD', prodUri);
    }
  } else {
    console.warn('[PROD] MONGODB_URI_PROD not set, skipping.');
  }

  process.exit(0);
}

main().catch((err) => {
  console.error('Subcategory seller sync failed:', err);
  process.exit(1);
});
