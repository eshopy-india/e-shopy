import { z } from 'zod';

const dealSchema = z
  .object({
    isActive: z.boolean(),
    startDate: z.string().datetime(),
    endDate: z.string().datetime(),
    maxQtyPerOrder: z.number().int().positive().nullable().optional(),
  })
  .optional()
  .nullable();

const pricingSchema = z.object({
  mrp: z.number().int().nonnegative('MRP must be a non-negative integer (paise).'),
  baseSellingPrice: z.number().int().nonnegative().nullable().optional(),
  gstRate: z.number().min(0).max(100).nullable().optional(),
  gstAmount: z.number().int().nonnegative().nullable().optional(),
  sellingPrice: z.number().int().nonnegative(),
  baseDealPrice: z.number().int().nonnegative().nullable().optional(),
  dealGstAmount: z.number().int().nonnegative().nullable().optional(),
  dealPrice: z.number().int().nonnegative().nullable().optional(),
  inwardPrice: z.number().int().nonnegative(),
  gstIncludedInInput: z.boolean().optional(),
  deal: dealSchema,
});

export const createProductSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(250),
    sku: z.string().min(1).max(50).regex(/^[A-Za-z0-9_-]+$/, 'SKU may only contain letters, numbers, underscores, and hyphens.'),
    brand: z.string().max(100).optional(),
    shortDescription: z.string().max(500).optional(),
    longDescription: z.string().max(10000).optional(),
    category: z.string().min(1, 'Category is required.'),
    subcategory: z.string().nullable().optional(),
    subcategoryId: z.string().nullable().optional(),
    subcategoryName: z.string().nullable().optional(),
    pricing: pricingSchema,
    stock: z.number().int().nonnegative().optional(),
    lowStockThreshold: z.number().int().nonnegative().optional(),
    status: z.enum(['draft', 'active', 'archived', 'inactive']).optional(),
    isPublished: z.boolean().optional(),
    isFeatured: z.boolean().optional(),
    images: z.array(z.object({ id: z.string().optional(), url: z.string(), alt: z.string().optional(), name: z.string().optional(), order: z.number().optional() })).optional(),
    attributes: z.array(z.object({ key: z.string(), value: z.string() })).optional(),
    variants: z
      .array(
        z.object({
          id: z.string().optional(),
          sku: z.string().min(1),
          attributes: z.array(z.object({ key: z.string(), value: z.string() })),
          specifications: z.array(z.object({ key: z.string(), value: z.string() })).optional(),
          stock: z.number().int().nonnegative(),
          mrpOverride: z.number().int().nonnegative().nullable().optional(),
          sellingPriceOverride: z.number().int().nonnegative().nullable().optional(),
          images: z.array(z.string()).optional(),
        }),
      )
      .optional(),
    seoTitle: z.string().max(70).optional(),
    seoDescription: z.string().max(160).optional(),
    taxClass: z.string().optional(),
    netQuantity: z.string().max(50).nullable().optional(),
    weight: z.number().nonnegative().optional(),
    dimensions: z
      .object({ l: z.number().nonnegative(), w: z.number().nonnegative(), h: z.number().nonnegative() })
      .optional(),
  }),
});

export const updateProductSchema = z.object({
  body: createProductSchema.shape.body.partial(),
});

export type CreateProductBody = z.infer<typeof createProductSchema>['body'];
export type UpdateProductBody = z.infer<typeof updateProductSchema>['body'];
