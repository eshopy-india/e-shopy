import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Box, Typography, Paper, Table, TableBody, TableCell, TableHead,
  TableRow, TableContainer, Button, Chip, Dialog, DialogTitle, DialogContent,
  DialogActions, TextField, Grid, MenuItem, CircularProgress,
  IconButton, Stack, Tooltip, Alert, FormControlLabel, Switch, InputAdornment,
  Snackbar, Checkbox, Tabs, Tab,
} from '@mui/material';
import {
  Add as AddIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  TrendingUp as TrendingUpIcon,
  Star as StarIcon,
  CloudUpload as CloudUploadIcon,
  CheckCircle as CheckCircleIcon,
  Refresh as RefreshIcon,
  Archive as ArchiveIcon,
  Unarchive as UnarchiveIcon,
  PauseCircleOutline as PauseCircleIcon,
  Close as CloseIcon,
  Visibility as VisibilityIcon,
} from '@mui/icons-material';
import api from '../api/client';
import type { AdminProduct } from '@ornate/types';
import { ProductImageUploader, type ProductImageItem } from '../components/ProductImageUploader';
import ProductVariantsEditor, { type KeyValueItem, type VariantFormItem } from '../components/ProductVariantsEditor';
import ProductPreviewDialog, { type ProductPreviewData } from '../components/ProductPreviewDialog';
import FilterOptions from '../components/FilterOptions';
import { TablePaginationBar, usePagination } from '../components/PaginatedTable';
import {
  DEFAULT_DATE_FILTER,
  exportRowsToCsv,
  matchesDateFilter,
  matchesSearch,
  type DateFilterValue,
} from '../utils/tableFilters';

export const DEFAULT_CATEGORIES = [
  { id: '6ad1ef935be79206b89816e5', _id: '6ad1ef935be79206b89816e5', name: 'Electronics & Audio', slug: 'electronics', parent: null, parentId: null, children: [] as any[] },
  { id: '6ad1ef935be79206b89816e6', _id: '6ad1ef935be79206b89816e6', name: 'Fashion & Apparel', slug: 'clothing', parent: null, parentId: null, children: [] as any[] },
  { id: '6ad1ef935be79206b89816e7', _id: '6ad1ef935be79206b89816e7', name: 'Watches & Accessories', slug: 'accessories', parent: null, parentId: null, children: [] as any[] },
  { id: '6ad1ef935be79206b89816e8', _id: '6ad1ef935be79206b89816e8', name: 'Home, Living & Coffee', slug: 'home-kitchen', parent: null, parentId: null, children: [] as any[] },
  { id: '6ad1ef935be79206b89816e9', _id: '6ad1ef935be79206b89816e9', name: 'Fitness & Outdoors', slug: 'sports', parent: null, parentId: null, children: [] as any[] },
  { id: '6ad1ef935be79206b89816ea', _id: '6ad1ef935be79206b89816ea', name: 'Books & Stationery', slug: 'books', parent: null, parentId: null, children: [] as any[] },
];

const NET_QUANTITY_UNITS = [
  'ml', 'L', 'g', 'kg', 'mg', 'pcs', 'pack', 'pair', 'set', 'box', 'bottle', 'jar', 'tab', 'cap', 'cm', 'm',
];

const GST_RATE_PERCENT = 18;

const formatInrValue = (paise: number) =>
  (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

function sanitizeDecimalInput(value: string): string {
  const cleaned = value.replace(/[^\d.]/g, '');
  const parts = cleaned.split('.');
  return parts.length > 1 ? `${parts[0]}.${parts.slice(1).join('').slice(0, 2)}` : parts[0];
}

function sanitizeIntegerInput(value: string): string {
  return value.replace(/\D/g, '');
}

function parseNetQuantity(raw?: string | null): { value: string; unit: string } {
  if (!raw || !String(raw).trim()) return { value: '', unit: 'ml' };
  const trimmed = String(raw).trim();
  const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]+)$/);
  if (match) {
    return { value: match[1], unit: match[2] };
  }
  return { value: sanitizeDecimalInput(trimmed), unit: 'ml' };
}

function normalizeCategoryTree(rawList: any[]) {
  const mapItem = (cat: any) => ({
    id: String(cat.id || cat._id || ''),
    _id: String(cat._id || cat.id || ''),
    name: cat.name,
    slug: cat.slug,
    parent: cat.parent ? String(cat.parent) : null,
    parentId: cat.parentId ? String(cat.parentId) : null,
    children: Array.isArray(cat.children)
      ? cat.children.map((sc: any) => ({
          id: String(sc.id || sc._id || ''),
          _id: String(sc._id || sc.id || ''),
          name: sc.name,
          slug: sc.slug,
          parent: sc.parent ? String(sc.parent) : null,
          parentId: sc.parentId ? String(sc.parentId) : null,
        }))
      : [],
  });

  const normalized = rawList.map(mapItem);
  const rootMap = new Map<string, ReturnType<typeof mapItem>>();
  const childrenByParent = new Map<string, ReturnType<typeof mapItem>[]>();

  for (const item of normalized) {
    const pId = item.parent || item.parentId;
    if (!pId) {
      rootMap.set(item.id, item);
    } else {
      const list = childrenByParent.get(pId) || [];
      list.push(item);
      childrenByParent.set(pId, list);
    }
  }

  for (const [rootId, root] of rootMap.entries()) {
    const extraChildren = childrenByParent.get(rootId) || [];
    if (extraChildren.length > 0) {
      const seen = new Set(root.children.map((c: any) => c.id));
      for (const ch of extraChildren) {
        if (!seen.has(ch.id)) {
          root.children.push(ch);
          seen.add(ch.id);
        }
      }
    }
  }

  return Array.from(rootMap.values());
}

export default function ProductsPage() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<AdminProduct | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [skuError, setSkuError] = useState<string | null>(null);
  const [isGeneratingSku, setIsGeneratingSku] = useState(false);
  const dialogContentRef = React.useRef<HTMLDivElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState('all');
  const [assignmentFilter, setAssignmentFilter] = useState('all');
  const [sponsorOnly, setSponsorOnly] = useState(false);
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ ...DEFAULT_DATE_FILTER });
  const [sortBy, setSortBy] = useState('newest');
  const [viewTab, setViewTab] = useState<'catalog' | 'archived'>('catalog');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkArchiveConfirmOpen, setBulkArchiveConfirmOpen] = useState(false);
  const [previewData, setPreviewData] = useState<ProductPreviewData | null>(null);

  // Toast notification state
  const [toast, setToast] = useState<{
    open: boolean;
    message: string;
    severity: 'success' | 'error' | 'info' | 'warning';
  }>({
    open: false,
    message: '',
    severity: 'success',
  });

  const showToast = (message: string, severity: 'success' | 'error' | 'info' | 'warning' = 'success') => {
    setToast({ open: true, message, severity });
  };

  // Custom confirmation dialog for archiving/deleting products
  const [archiveDialog, setArchiveDialog] = useState<{
    open: boolean;
    productId: string | null;
    productName: string;
  }>({
    open: false,
    productId: null,
    productName: '',
  });

  // Form state
  const [form, setForm] = useState({
    name: '',
    sku: '',
    brand: '',
    category: '',
    subcategoryId: '',
    netQtyValue: '',
    netQtyUnit: 'ml',
    shortDescription: '',
    longDescription: '',
    mrp: '1000',
    sellingPrice: '800',
    dealPrice: '',
    inwardPrice: '400',
    includeGstOnTop: true,
    stock: '50',
    lowStockThreshold: '5',
    status: 'active' as 'active' | 'inactive',
    isPublished: true,
    isFeatured: false,
    images: [] as ProductImageItem[],
    attributes: [] as KeyValueItem[],
    variants: [] as VariantFormItem[],
  });

  const { data: productsData, isLoading, isFetching, refetch } = useQuery<{ items: AdminProduct[]; total?: number; pagination?: { total?: number } }>({
    queryKey: ['admin-products'],
    queryFn: async () => {
      const { data } = await api.get('/admin/products?limit=100');
      return data.data;
    },
  });

  const {
    data: archivedProductsData,
    isLoading: isArchivedLoading,
    isFetching: isArchivedFetching,
    refetch: refetchArchived,
  } = useQuery<{ items: AdminProduct[]; total?: number; pagination?: { total?: number } }>({
    queryKey: ['admin-products-archived'],
    queryFn: async () => {
      const { data } = await api.get('/admin/products?status=archived&limit=100');
      return data.data;
    },
  });

  const invalidateProductQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-products'] });
    queryClient.invalidateQueries({ queryKey: ['admin-products-archived'] });
  };

  const { data: rawCategories } = useQuery({
    queryKey: ['admin-categories-tree'],
    queryFn: async () => {
      try {
        const res = await api.get('/categories?tree=true');
        const raw = res.data?.data?.categories || res.data?.data || res.data || [];
        const rawList = Array.isArray(raw) ? raw : [];
        if (rawList.length > 0) {
          return normalizeCategoryTree(rawList);
        }
      } catch {
        // Fallback to /admin/categories
        try {
          const res2 = await api.get('/admin/categories?tree=true');
          const raw2 = res2.data?.data?.categories || res2.data?.data || res2.data || [];
          const rawList2 = Array.isArray(raw2) ? raw2 : [];
          if (rawList2.length > 0) {
            return normalizeCategoryTree(rawList2);
          }
        } catch {
          // Fall through to default categories
        }
      }
      return DEFAULT_CATEGORIES;
    },
    placeholderData: DEFAULT_CATEGORIES,
  });

  const categories = rawCategories && rawCategories.length > 0 ? rawCategories : DEFAULT_CATEGORIES;

  const existingSkuSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of productsData?.items || []) {
      if (item.sku) set.add(String(item.sku).toUpperCase());
    }
    return set;
  }, [productsData?.items]);

  const pickLocalUnusedSku = () => {
    for (let i = 0; i < 30; i++) {
      const candidate = `PROD-${Math.floor(1000 + Math.random() * 9000)}`;
      if (!existingSkuSet.has(candidate)) return candidate;
    }
    return `PROD-${Date.now().toString(36).slice(-5).toUpperCase()}`;
  };

  const regenerateUniqueAdminSku = async (brandHint?: string, nameHint?: string) => {
    setIsGeneratingSku(true);
    setSkuError(null);
    const localCandidate = pickLocalUnusedSku();
    setForm((prev) => ({ ...prev, sku: localCandidate }));
    try {
      const params = new URLSearchParams();
      if (brandHint?.trim()) params.set('brand', brandHint.trim());
      if (nameHint?.trim()) params.set('name', nameHint.trim());
      const query = params.toString();
      const resp = await api.get(`/admin/products/generate-sku${query ? `?${query}` : ''}`);
      const serverSku = resp.data?.data?.sku;
      if (typeof serverSku === 'string' && serverSku.trim()) {
        setForm((prev) => ({ ...prev, sku: serverSku.trim().toUpperCase() }));
      }
      setFormError((prev) => (prev && prev.toLowerCase().includes('sku') ? null : prev));
    } catch {
      // Keep non-colliding local candidate on fallback
    } finally {
      setIsGeneratingSku(false);
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!form.name.trim() || form.name.trim().length < 2) {
        throw new Error('Product Title must be at least 2 characters.');
      }
      const cleanSku = form.sku.trim().toUpperCase();
      if (!cleanSku) {
        setSkuError('SKU is required. Enter a SKU or click Regenerate.');
        throw new Error('SKU is required. Enter a SKU or click Regenerate.');
      }
      if (!/^[A-Za-z0-9_-]+$/.test(cleanSku)) {
        setSkuError('SKU may only contain letters, numbers, underscores (_), and hyphens (-).');
        throw new Error('SKU may only contain letters, numbers, underscores (_), and hyphens (-).');
      }

      const targetCategory = form.category || categories?.[0]?.id || (categories?.[0] as any)?._id;
      if (!targetCategory) {
        throw new Error('Please select a Category / Department.');
      }

      if (!form.mrp.trim() || !form.sellingPrice.trim() || !form.inwardPrice.trim()) {
        throw new Error('Please enter valid numeric values for MRP, Selling Price, and Inward Cost Price.');
      }

      const mrpNum = Number(form.mrp);
      const sellingNum = Number(form.sellingPrice);
      const inwardNum = Number(form.inwardPrice);
      const dealNum = form.dealPrice.trim() ? Number(form.dealPrice) : null;
      const stockNum = form.stock.trim() ? parseInt(form.stock, 10) : 0;
      const thresholdNum = form.lowStockThreshold.trim() ? parseInt(form.lowStockThreshold, 10) : 5;

      if ([mrpNum, sellingNum, inwardNum].some((n) => Number.isNaN(n) || n < 0)) {
        throw new Error('Prices must be valid non-negative numbers.');
      }

      const mrpPaise = Math.round(mrpNum * 100);
      const enteredSellingPaise = Math.round(sellingNum * 100);
      const enteredDealPaise = dealNum !== null && !Number.isNaN(dealNum) ? Math.round(dealNum * 100) : null;
      const inwardPaise = Math.round(inwardNum * 100);

      let baseSellingPaise: number;
      let gstAmountPaise: number;
      let finalSellingPaise: number;
      let baseDealPaise: number | null;
      let dealGstAmountPaise: number | null;
      let finalDealPaise: number | null;

      if (form.includeGstOnTop) {
        baseSellingPaise = enteredSellingPaise;
        gstAmountPaise = Math.round((baseSellingPaise * GST_RATE_PERCENT) / 100);
        finalSellingPaise = baseSellingPaise + gstAmountPaise;
        baseDealPaise = enteredDealPaise;
        dealGstAmountPaise = baseDealPaise !== null ? Math.round((baseDealPaise * GST_RATE_PERCENT) / 100) : null;
        finalDealPaise = baseDealPaise !== null && dealGstAmountPaise !== null ? baseDealPaise + dealGstAmountPaise : null;
      } else {
        finalSellingPaise = enteredSellingPaise;
        gstAmountPaise = Math.round((finalSellingPaise * GST_RATE_PERCENT) / (100 + GST_RATE_PERCENT));
        baseSellingPaise = finalSellingPaise - gstAmountPaise;
        finalDealPaise = enteredDealPaise;
        dealGstAmountPaise = finalDealPaise !== null ? Math.round((finalDealPaise * GST_RATE_PERCENT) / (100 + GST_RATE_PERCENT)) : null;
        baseDealPaise = finalDealPaise !== null && dealGstAmountPaise !== null ? finalDealPaise - dealGstAmountPaise : null;
      }

      if (inwardPaise > baseSellingPaise) {
        throw new Error('Inward Price cannot exceed Base Selling Price (negative margin).');
      }
      if (finalSellingPaise > mrpPaise) {
        throw new Error(
          `Final Selling Price (₹${formatInrValue(finalSellingPaise)} incl. 18% GST) cannot exceed Maximum Retail Price (₹${formatInrValue(mrpPaise)}).`,
        );
      }
      if (finalDealPaise !== null && finalDealPaise >= finalSellingPaise) {
        throw new Error('Dealer Price must be lower than Selling Price.');
      }

      const netQuantity = form.netQtyValue.trim()
        ? `${form.netQtyValue.trim()} ${form.netQtyUnit}`.trim()
        : null;

      const cleanAttributes = form.attributes
        .filter((a) => a.key.trim() && a.value.trim())
        .map((a) => ({ key: a.key.trim(), value: a.value.trim() }));

      const cleanVariants = form.variants.map((v, idx) => {
        const vSku = v.sku.trim().toUpperCase();
        if (!vSku) {
          throw new Error(`Variant #${idx + 1} is missing a SKU.`);
        }
        const mrpOverrideNum = v.mrpOverride.trim() ? Math.round(parseFloat(v.mrpOverride) * 100) : null;
        const sellOverrideNum = v.sellingPriceOverride.trim() ? Math.round(parseFloat(v.sellingPriceOverride) * 100) : null;
        return {
          ...(v.id ? { id: v.id } : {}),
          sku: vSku,
          attributes: v.attributes
            .filter((a) => a.key.trim() && a.value.trim())
            .map((a) => ({ key: a.key.trim(), value: a.value.trim() })),
          specifications: v.specifications
            .filter((s) => s.key.trim() && s.value.trim())
            .map((s) => ({ key: s.key.trim(), value: s.value.trim() })),
          stock: Math.max(0, parseInt(v.stock, 10) || 0),
          mrpOverride: mrpOverrideNum !== null && !Number.isNaN(mrpOverrideNum) ? mrpOverrideNum : null,
          sellingPriceOverride: sellOverrideNum !== null && !Number.isNaN(sellOverrideNum) ? sellOverrideNum : null,
          images: v.images,
        };
      });

      const effectiveStock =
        cleanVariants.length > 0
          ? cleanVariants.reduce((sum, v) => sum + v.stock, 0)
          : (Number.isNaN(stockNum) ? 0 : stockNum);

      const payload = {
        name: form.name.trim(),
        sku: form.sku.trim().toUpperCase(),
        brand: form.brand.trim(),
        category: targetCategory,
        subcategory: form.subcategoryId || null,
        subcategoryId: form.subcategoryId || null,
        netQuantity,
        shortDescription: form.shortDescription,
        longDescription: form.longDescription,
        pricing: {
          mrp: mrpPaise,
          baseSellingPrice: baseSellingPaise,
          gstRate: GST_RATE_PERCENT,
          gstAmount: gstAmountPaise,
          sellingPrice: finalSellingPaise,
          inwardPrice: inwardPaise,
          baseDealPrice: baseDealPaise,
          dealGstAmount: dealGstAmountPaise,
          dealPrice: finalDealPaise,
          gstIncludedInInput: !form.includeGstOnTop,
          deal: finalDealPaise
            ? {
              isActive: true,
              startDate: new Date(),
              endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
              maxQtyPerOrder: 5,
            }
            : null,
        },
        stock: effectiveStock,
        lowStockThreshold: Number.isNaN(thresholdNum) ? 5 : thresholdNum,
        status: form.status,
        isPublished: form.isPublished,
        isFeatured: form.isFeatured,
        attributes: cleanAttributes,
        variants: cleanVariants,
        images: form.images.map((img, idx) => ({
          id: img.id || `img_${idx}`,
          url: img.url,
          name: img.name || form.name,
          alt: img.alt || form.name,
          order: idx,
        })),
      };

      if (editingProduct) {
        await api.patch(`/admin/products/${editingProduct.id}`, payload);
      } else {
        await api.post('/admin/products', payload);
      }
    },
    onSuccess: () => {
      invalidateProductQueries();
      setDialogOpen(false);
      setEditingProduct(null);
      setFormError(null);
      setSkuError(null);
      showToast(editingProduct ? 'Product updated successfully!' : 'Product created and published successfully!', 'success');
    },
    onError: (err: any) => {
      const apiErr = err?.response?.data?.error;
      const detailsList = Array.isArray(apiErr?.details)
        ? apiErr.details
            .map((d: any) => (typeof d === 'string' ? d : d?.message))
            .filter(Boolean)
        : [];
      const backendMsg =
        (detailsList.length > 0 ? detailsList.join(' • ') : null) ||
        apiErr?.message ||
        err?.response?.data?.message;
      const msg = backendMsg || err?.message || 'Failed to save product.';

      if (apiErr?.code === 'SKU_IN_USE' || err?.response?.status === 409) {
        setSkuError(msg);
      }
      setFormError(msg);
      showToast(msg, 'error');
      dialogContentRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/admin/products/${id}`);
    },
    onSuccess: () => {
      invalidateProductQueries();
      setArchiveDialog({ open: false, productId: null, productName: '' });
      showToast('Product archived successfully', 'success');
    },
    onError: (err: any) => {
      showToast(err.response?.data?.error?.message || 'Failed to archive product', 'error');
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async ({ id, newStatus }: { id: string; newStatus: 'active' | 'inactive' }) => {
      const isActivating = newStatus === 'active';
      const { data } = await api.patch(`/admin/products/${id}`, {
        status: newStatus,
        isPublished: isActivating,
        ...(isActivating ? {} : { isFeatured: false }),
      });
      return data;
    },
    onSuccess: (_, variables) => {
      invalidateProductQueries();
      showToast(
        variables.newStatus === 'active'
          ? 'Product activated & published to storefront successfully!'
          : 'Product disabled & hidden from storefront.',
        'success'
      );
    },
    onError: (err: any) => {
      showToast(err.response?.data?.error?.message || 'Failed to update product status', 'error');
    },
  });

  const setSponsorMutation = useMutation({
    mutationFn: async (id: string) => {
      try {
        const { data } = await api.post(`/admin/products/${id}/sponsor`);
        return data;
      } catch (err: any) {
        // Resilient fallback: if the backend deployment hasn't registered /sponsor route yet (HTTP 404),
        // fallback to updating the product with isFeatured: true via PATCH /admin/products/:id
        if (err.response?.status === 404) {
          const { data } = await api.patch(`/admin/products/${id}`, { isFeatured: true });
          return data;
        }
        throw err;
      }
    },
    onSuccess: (res: any) => {
      invalidateProductQueries();
      showToast(res?.message || 'Product designated as Front Page Sponsor successfully!', 'success');
    },
    onError: (err: any) => {
      showToast(err.response?.data?.error?.message || err.message || 'Failed to set sponsor product', 'error');
    },
  });

  const restoreMutation = useMutation({
    mutationFn: async ({ id, activate }: { id: string; activate: boolean }) => {
      const { data } = await api.patch(`/admin/products/${id}`, {
        status: activate ? 'active' : 'inactive',
        isPublished: activate,
      });
      return data;
    },
    onSuccess: (_, variables) => {
      invalidateProductQueries();
      showToast(
        variables.activate
          ? 'Product restored & published to storefront!'
          : 'Product restored to catalog as Inactive.',
        'success',
      );
    },
    onError: (err: any) => {
      showToast(err.response?.data?.error?.message || 'Failed to restore product', 'error');
    },
  });

  type BulkActionType = 'activate' | 'deactivate' | 'archive' | 'restore_active' | 'restore_inactive';

  const bulkActionMutation = useMutation({
    mutationFn: async ({ ids, action }: { ids: string[]; action: BulkActionType }) => {
      try {
        const { data } = await api.post('/admin/products/bulk-action', { ids, action });
        return { total: ids.length, succeeded: data?.data?.matchedCount ?? ids.length, failed: 0 };
      } catch (err: any) {
        if (err?.response?.status !== 404) {
          throw err;
        }
        // Fallback when backend /bulk-action endpoint is not yet deployed
        const results = await Promise.allSettled(
          ids.map((id) => {
            if (action === 'archive') {
              return api.delete(`/admin/products/${id}`);
            }
            const isActivating = action === 'activate' || action === 'restore_active';
            return api.patch(`/admin/products/${id}`, {
              status: isActivating ? 'active' : 'inactive',
              isPublished: isActivating,
              ...(isActivating ? {} : { isFeatured: false }),
            });
          }),
        );
        const succeeded = results.filter((r) => r.status === 'fulfilled').length;
        const failed = results.length - succeeded;
        if (succeeded === 0 && failed > 0) {
          throw new Error('Bulk action failed for all selected products.');
        }
        return { total: ids.length, succeeded, failed };
      }
    },
    onSuccess: (res, variables) => {
      invalidateProductQueries();
      setSelectedIds([]);
      setBulkArchiveConfirmOpen(false);
      const labelMap: Record<BulkActionType, string> = {
        activate: 'activated',
        deactivate: 'deactivated',
        archive: 'archived',
        restore_active: 'restored & activated',
        restore_inactive: 'restored as inactive',
      };
      const actionLabel = labelMap[variables.action];
      if (res.failed > 0) {
        showToast(`${res.succeeded} product(s) ${actionLabel}, ${res.failed} failed.`, 'warning');
      } else {
        showToast(`${res.succeeded} product(s) ${actionLabel} successfully!`, 'success');
      }
    },
    onError: (err: any) => {
      setBulkArchiveConfirmOpen(false);
      showToast(err.response?.data?.error?.message || err.message || 'Bulk action failed', 'error');
    },
  });

  const openCreateDialog = () => {
    setEditingProduct(null);
    const firstCat = categories?.[0] || DEFAULT_CATEGORIES[0];
    const defaultCatId = firstCat ? (firstCat.id || (firstCat as any)._id) : '';
    setForm({
      name: '',
      sku: pickLocalUnusedSku(),
      brand: '',
      category: defaultCatId,
      subcategoryId: '',
      netQtyValue: '',
      netQtyUnit: 'ml',
      shortDescription: '',
      longDescription: '',
      mrp: '2999',
      sellingPrice: '2299',
      dealPrice: '',
      inwardPrice: '1400',
      includeGstOnTop: true,
      stock: '50',
      lowStockThreshold: '5',
      status: 'active',
      isPublished: true,
      isFeatured: false,
      images: [],
      attributes: [],
      variants: [],
    });
    setFormError(null);
    setSkuError(null);
    setDialogOpen(true);
    void regenerateUniqueAdminSku();
  };

  const openEditDialog = (p: AdminProduct) => {
    setEditingProduct(p);
    let resolvedCatId = String((p as any).category?._id || (p as any).category?.id || p.categoryId || (p as any).category || '');
    let resolvedSubcatId =
      p.subcategoryId ||
      (typeof (p as any).subcategory === 'object'
        ? (p as any).subcategory?._id || (p as any).subcategory?.id
        : (p as any).subcategory) ||
      '';

    // If an older record had a subcategory in `category`, resolve it to its parent root category
    const isRoot = categories.some((c: any) => (c.id || c._id) === resolvedCatId);
    if (!isRoot && resolvedCatId) {
      for (const rootCat of categories) {
        const matchSub = (rootCat.children || []).find((sc: any) => (sc.id || sc._id) === resolvedCatId);
        if (matchSub) {
          if (!resolvedSubcatId) {
            resolvedSubcatId = matchSub.id || matchSub._id;
          }
          resolvedCatId = rootCat.id || rootCat._id;
          break;
        }
      }
    }

    const parsedNetQty = parseNetQuantity(p.netQuantity);
    const initialImages: ProductImageItem[] = (p.images || []).map((img, idx) => ({
      id: img.id || `img_${idx}`,
      url: img.url,
      name: (img as any).name || (img as any).alt || '',
      alt: img.alt || (img as any).name || '',
      order: img.order ?? idx,
    })).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    const wasGstIncludedInInput = Boolean(p.pricing?.gstIncludedInInput);
    const displaySellingPaise = wasGstIncludedInInput
      ? (p.pricing?.sellingPrice ?? 0)
      : (p.pricing?.baseSellingPrice ?? p.pricing?.sellingPrice ?? 0);
    const displayDealPaise = wasGstIncludedInInput
      ? (p.pricing?.dealPrice ?? null)
      : (p.pricing?.baseDealPrice ?? p.pricing?.dealPrice ?? null);
    const isActiveStatus = p.status === 'active' && Boolean(p.isPublished);

    setForm({
      name: p.name,
      sku: p.sku,
      brand: p.brand || '',
      category: resolvedCatId,
      subcategoryId: String(resolvedSubcatId || ''),
      netQtyValue: parsedNetQty.value,
      netQtyUnit: parsedNetQty.unit,
      shortDescription: p.shortDescription || '',
      longDescription: p.longDescription || '',
      mrp: String((p.pricing?.mrp ?? 0) / 100),
      sellingPrice: String(displaySellingPaise / 100),
      dealPrice: displayDealPaise ? String(displayDealPaise / 100) : '',
      inwardPrice: String((p.pricing?.inwardPrice ?? 0) / 100),
      includeGstOnTop: !wasGstIncludedInInput,
      stock: String(p.stock ?? 0),
      lowStockThreshold: String(p.lowStockThreshold || 5),
      status: isActiveStatus ? 'active' : 'inactive',
      isPublished: isActiveStatus,
      isFeatured: Boolean(p.isFeatured),
      images: initialImages,
      attributes: (p.attributes || []).map((a) => ({ key: a.key, value: a.value })),
      variants: (p.variants || []).map((v) => ({
        id: v.id,
        sku: v.sku || '',
        attributes: (v.attributes || []).map((a) => ({ key: a.key, value: a.value })),
        specifications: (v.specifications || []).map((s) => ({ key: s.key, value: s.value })),
        stock: String(v.stock ?? 0),
        mrpOverride: v.mrpOverride != null ? String(v.mrpOverride / 100) : '',
        sellingPriceOverride: v.sellingPriceOverride != null ? String(v.sellingPriceOverride / 100) : '',
        images: Array.isArray(v.images) ? v.images : [],
      })),
    });
    setFormError(null);
    setSkuError(null);
    setDialogOpen(true);
  };

  const catalogItems = useMemo(
    () => (productsData?.items || []).filter((p) => p.status !== 'archived'),
    [productsData?.items],
  );

  const archivedItems = useMemo(() => {
    const fromArchivedQuery = (archivedProductsData?.items || []).filter((p) => p.status === 'archived');
    if (fromArchivedQuery.length > 0) return fromArchivedQuery;
    // Fallback if backend returned archived items inside /admin/products
    return (productsData?.items || []).filter((p) => p.status === 'archived');
  }, [archivedProductsData?.items, productsData?.items]);

  const activeSourceItems = viewTab === 'archived' ? archivedItems : catalogItems;

  const filteredProducts = useMemo(() => {
    const filtered = activeSourceItems.filter((p) => {
      if (viewTab === 'catalog') {
        if (statusFilter === 'active') {
          if (p.status !== 'active' || !p.isPublished) return false;
        } else if (statusFilter === 'inactive') {
          if (p.status === 'active' && p.isPublished) return false;
        }
        if (sponsorOnly && !p.isFeatured) return false;
      }

      if (categoryFilter !== 'all') {
        const prodCatId = String((p as any).category?._id || (p as any).category?.id || p.categoryId || (p as any).category || '');
        const prodCatName = p.categoryName || '';
        if (prodCatId !== categoryFilter && prodCatName !== categoryFilter) return false;
      }

      if (stockFilter !== 'all') {
        const stock = Number(p.stock ?? 0);
        const threshold = Number(p.lowStockThreshold ?? 5);
        if (stockFilter === 'out_of_stock' && stock > 0) return false;
        if (stockFilter === 'low_stock' && (stock <= 0 || stock > threshold)) return false;
        if (stockFilter === 'in_stock' && stock <= threshold) return false;
      }

      if (assignmentFilter !== 'all') {
        const effectiveSeller = p.sellerId || p.storeId;
        const assignStatus = p.assignmentStatus || (effectiveSeller ? 'assigned' : 'unassigned');
        if (assignStatus !== assignmentFilter) return false;
      }

      if (!matchesDateFilter(p.createdAt, dateFilter)) return false;

      return matchesSearch(searchQuery, [
        p.name,
        p.sku,
        p.brand,
        p.categoryName,
        p.subcategoryName,
        p.sellerName,
        p.storeName,
      ]);
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'oldest') {
        return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
      }
      if (sortBy === 'price_desc') {
        return Number(b.pricing?.sellingPrice ?? 0) - Number(a.pricing?.sellingPrice ?? 0);
      }
      if (sortBy === 'price_asc') {
        return Number(a.pricing?.sellingPrice ?? 0) - Number(b.pricing?.sellingPrice ?? 0);
      }
      if (sortBy === 'stock_asc') {
        return Number(a.stock ?? 0) - Number(b.stock ?? 0);
      }
      if (sortBy === 'name_asc') {
        return a.name.localeCompare(b.name);
      }
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
  }, [activeSourceItems, viewTab, statusFilter, categoryFilter, stockFilter, assignmentFilter, sponsorOnly, dateFilter, searchQuery, sortBy]);

  const mrpNum = Number(form.mrp) || 0;
  const sellingNum = Number(form.sellingPrice) || 0;
  const dealNum = form.dealPrice.trim() ? Number(form.dealPrice) || 0 : 0;
  const inwardNum = Number(form.inwardPrice) || 0;
  const gstRatePercent = GST_RATE_PERCENT;
  const enteredSellingPaisePreview = Math.round(sellingNum * 100);
  const enteredDealPaisePreview = dealNum > 0 ? Math.round(dealNum * 100) : 0;

  const baseSellingPaisePreview = form.includeGstOnTop
    ? enteredSellingPaisePreview
    : enteredSellingPaisePreview - Math.round((enteredSellingPaisePreview * gstRatePercent) / (100 + gstRatePercent));
  const gstAmountPaisePreview = form.includeGstOnTop
    ? Math.round((baseSellingPaisePreview * gstRatePercent) / 100)
    : enteredSellingPaisePreview - baseSellingPaisePreview;
  const finalSellingPaisePreview = form.includeGstOnTop
    ? baseSellingPaisePreview + gstAmountPaisePreview
    : enteredSellingPaisePreview;

  const baseDealPaisePreview = form.includeGstOnTop
    ? enteredDealPaisePreview
    : enteredDealPaisePreview - Math.round((enteredDealPaisePreview * gstRatePercent) / (100 + gstRatePercent));
  const dealGstAmountPaisePreview = form.includeGstOnTop
    ? (baseDealPaisePreview > 0 ? Math.round((baseDealPaisePreview * gstRatePercent) / 100) : 0)
    : enteredDealPaisePreview - baseDealPaisePreview;
  const finalDealPaisePreview = form.includeGstOnTop
    ? baseDealPaisePreview + dealGstAmountPaisePreview
    : enteredDealPaisePreview;

  const baseSellingRupeesPreview = baseSellingPaisePreview / 100;
  const exceedsMrpWarning = mrpNum > 0 && finalSellingPaisePreview > Math.round(mrpNum * 100);
  const computedMargin = baseSellingRupeesPreview > 0
    ? (((baseSellingRupeesPreview - inwardNum) / baseSellingRupeesPreview) * 100).toFixed(1)
    : '0';
  const computedProfit = Math.max(0, baseSellingRupeesPreview - inwardNum);
  const currentSponsor = catalogItems.find((p) => p.isFeatured);
  const productsPagination = usePagination(filteredProducts, 10);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const validSelectedIds = useMemo(() => {
    const validIds = new Set(activeSourceItems.map((p) => p.id));
    return selectedIds.filter((id) => validIds.has(id));
  }, [activeSourceItems, selectedIds]);

  const pageIds = productsPagination.paginatedRows.map((p) => p.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIdSet.has(id));
  const somePageSelected = pageIds.some((id) => selectedIdSet.has(id)) && !allPageSelected;

  const toggleSelectAllOnPage = () => {
    if (allPageSelected) {
      const pageIdSet = new Set(pageIds);
      setSelectedIds((prev) => prev.filter((id) => !pageIdSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const activeTotalCount = viewTab === 'archived'
    ? (archivedProductsData?.pagination?.total ?? archivedProductsData?.total ?? archivedItems.length)
    : (productsData?.pagination?.total ?? productsData?.total ?? catalogItems.length);
  const activeIsLoading = viewTab === 'archived' ? isArchivedLoading : isLoading;
  const activeIsFetching = viewTab === 'archived' ? isArchivedFetching : isFetching;

  return (
    <Box>
      {/* Header Bar */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' }, flexDirection: { xs: 'column', sm: 'row' }, gap: 2, mb: 4 }}>
        <Box>
          <Typography variant="h4" fontWeight={900} letterSpacing="-0.03em" sx={{ fontSize: { xs: '1.6rem', md: '2rem' } }}>
            Product Catalog & 4-Tier Pricing
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Manage listings, inward supplier costs, selling rates, flash deals, and gross margins.
          </Typography>
        </Box>

        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={openCreateDialog}
          sx={{ bgcolor: '#0f172a', borderRadius: 1, fontWeight: 700, px: 2.5, py: 1, '&:hover': { bgcolor: '#1e293b' } }}
        >
          Add Product
        </Button>
      </Box>

      {/* Front Page Sponsor Product Status Card */}
      <Paper
        elevation={0}
        sx={{
          p: 2.5,
          mb: 3,
          bgcolor: currentSponsor ? '#fff7ed' : '#f8fafc',
          border: '1px solid',
          borderColor: currentSponsor ? '#fed7aa' : '#e2e8f0',
          borderRadius: '8px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 2,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Box
            sx={{
              p: 1.25,
              borderRadius: '8px',
              bgcolor: currentSponsor ? '#ffedd5' : '#f1f5f9',
              color: currentSponsor ? '#ea580c' : '#94a3b8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <StarIcon sx={{ fontSize: 28 }} />
          </Box>
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="caption" sx={{ fontWeight: 800, color: currentSponsor ? '#c2410c' : '#64748b', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Storefront Hero Sponsor Product
              </Typography>
              {currentSponsor && (
                <Chip label="ACTIVE ON HOMEPAGE" size="small" sx={{ bgcolor: '#ea580c', color: '#fff', fontWeight: 900, fontSize: 10, height: 18 }} />
              )}
            </Box>
            <Typography variant="subtitle1" fontWeight={800} color={currentSponsor ? '#9a3412' : '#334155'}>
              {currentSponsor
                ? `${currentSponsor.name} (${currentSponsor.sku}) — ₹${((currentSponsor.pricing?.sellingPrice ?? 0) / 100).toLocaleString('en-IN')}`
                : 'No explicit sponsor product selected (first active deal product is shown automatically)'}
            </Typography>
            <Typography variant="caption" sx={{ color: currentSponsor ? '#b45309' : '#64748b' }}>
              Click the star icon next to any product in the table below or toggle it when creating/editing a product to feature it here.
            </Typography>
          </Box>
        </Box>
        {currentSponsor && (
          <Button
            size="small"
            variant="outlined"
            onClick={() => openEditDialog(currentSponsor)}
            sx={{ borderColor: '#fdba74', color: '#c2410c', fontWeight: 700, borderRadius: '6px', '&:hover': { borderColor: '#ea580c', bgcolor: '#ffedd5' } }}
          >
            Edit Sponsor Details
          </Button>
        )}
      </Paper>

      {/* Catalog vs Archived Products Tabs */}
      <Paper
        elevation={0}
        sx={{
          mb: 2.5,
          borderRadius: '8px',
          border: '1px solid #e2e8f0',
          bgcolor: '#fff',
          px: 1,
        }}
      >
        <Tabs
          value={viewTab}
          onChange={(_, nextTab: 'catalog' | 'archived') => {
            setViewTab(nextTab);
            setSelectedIds([]);
            productsPagination.setPage(0);
          }}
          sx={{
            minHeight: 46,
            '& .MuiTab-root': { fontWeight: 800, textTransform: 'none', minHeight: 46 },
            '& .Mui-selected': { color: '#ea580c' },
            '& .MuiTabs-indicator': { bgcolor: '#ea580c', height: 3 },
          }}
        >
          <Tab
            value="catalog"
            label={
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <span>Product Catalog</span>
                <Chip
                  label={catalogItems.length}
                  size="small"
                  sx={{
                    height: 20,
                    fontSize: 11,
                    fontWeight: 800,
                    bgcolor: viewTab === 'catalog' ? '#ffedd5' : '#f1f5f9',
                    color: viewTab === 'catalog' ? '#c2410c' : '#475569',
                  }}
                />
              </Box>
            }
          />
          <Tab
            value="archived"
            icon={<ArchiveIcon fontSize="small" />}
            iconPosition="start"
            label={
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <span>Archived Products</span>
                <Chip
                  label={archivedItems.length}
                  size="small"
                  sx={{
                    height: 20,
                    fontSize: 11,
                    fontWeight: 800,
                    bgcolor: viewTab === 'archived' ? '#fee2e2' : '#f1f5f9',
                    color: viewTab === 'archived' ? '#b91c1c' : '#475569',
                  }}
                />
              </Box>
            }
          />
        </Tabs>
      </Paper>

      {/* Filter / Search Bar */}
      <FilterOptions
        search={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search product name, brand, SKU, category, seller..."
        filters={[
          ...(viewTab === 'catalog'
            ? [
                {
                  key: 'status',
                  label: 'Status',
                  type: 'select' as const,
                  value: statusFilter,
                  onChange: (val: any) => setStatusFilter(val),
                  minWidth: 155,
                  options: [
                    { value: 'all', label: 'All Statuses' },
                    { value: 'active', label: 'Active Only' },
                    { value: 'inactive', label: 'Inactive Only' },
                  ],
                },
              ]
            : []),
          {
            key: 'category',
            label: 'Department',
            type: 'select',
            value: categoryFilter,
            onChange: setCategoryFilter,
            minWidth: 180,
            options: [
              { value: 'all', label: 'All Departments' },
              ...categories.map((c: any) => ({
                value: String(c.id || c._id),
                label: c.name,
              })),
            ],
          },
          {
            key: 'stock',
            label: 'Stock',
            type: 'select',
            value: stockFilter,
            onChange: setStockFilter,
            minWidth: 150,
            options: [
              { value: 'all', label: 'All Stock' },
              { value: 'in_stock', label: 'Healthy Stock' },
              { value: 'low_stock', label: 'Low Stock' },
              { value: 'out_of_stock', label: 'Out of Stock' },
            ],
          },
          {
            key: 'assignment',
            label: 'Seller Assignment',
            type: 'select',
            value: assignmentFilter,
            onChange: setAssignmentFilter,
            minWidth: 170,
            options: [
              { value: 'all', label: 'All Assignments' },
              { value: 'assigned', label: 'Assigned' },
              { value: 'partially_assigned', label: 'Partially Assigned' },
              { value: 'unassigned', label: 'Unassigned' },
            ],
          },
          ...(viewTab === 'catalog'
            ? [
                {
                  key: 'sponsor',
                  label: 'Sponsor Only',
                  type: 'toggle' as const,
                  value: sponsorOnly,
                  onChange: setSponsorOnly,
                  icon: <StarIcon fontSize="small" />,
                },
              ]
            : []),
        ]}
        dateFilter={{
          label: 'Added',
          value: dateFilter,
          onChange: setDateFilter,
        }}
        sort={{
          value: sortBy,
          onChange: setSortBy,
          options: [
            { value: 'newest', label: 'Newest Added' },
            { value: 'oldest', label: 'Oldest Added' },
            { value: 'price_desc', label: 'Price: High → Low' },
            { value: 'price_asc', label: 'Price: Low → High' },
            { value: 'stock_asc', label: 'Stock: Low → High' },
            { value: 'name_asc', label: 'Name: A → Z' },
          ],
        }}
        totalCount={activeTotalCount}
        filteredCount={filteredProducts.length}
        itemLabel={viewTab === 'archived' ? 'archived products' : 'products'}
        onRefresh={() => (viewTab === 'archived' ? refetchArchived() : refetch())}
        isRefreshing={activeIsFetching}
        onExportCsv={() =>
          exportRowsToCsv(
            viewTab === 'archived' ? 'archived-products' : 'products-catalog',
            [
              { header: 'Name', value: (p) => p.name },
              { header: 'SKU', value: (p) => p.sku },
              { header: 'Brand', value: (p) => p.brand || '' },
              { header: 'Department', value: (p) => p.categoryName || '' },
              { header: 'Subcategory', value: (p) => p.subcategoryName || '' },
              { header: 'MRP (INR)', value: (p) => ((p.pricing?.mrp ?? 0) / 100).toFixed(2) },
              { header: 'Selling Price (INR)', value: (p) => ((p.pricing?.sellingPrice ?? 0) / 100).toFixed(2) },
              { header: 'Inward Cost (INR)', value: (p) => ((p.pricing?.inwardPrice ?? 0) / 100).toFixed(2) },
              { header: 'Stock', value: (p) => p.stock },
              { header: 'Status', value: (p) => p.status },
            ],
            filteredProducts,
          )
        }
        exportDisabled={filteredProducts.length === 0}
      />

      {/* Bulk Selection Action Bar */}
      {validSelectedIds.length > 0 && (
        <Paper
          elevation={0}
          sx={{
            mb: 2,
            px: 2.5,
            py: 1.5,
            borderRadius: '8px',
            border: '1px solid #fed7aa',
            bgcolor: '#fff7ed',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 1.5,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
            <Chip
              label={`${validSelectedIds.length} selected`}
              size="small"
              sx={{ bgcolor: '#ea580c', color: '#fff', fontWeight: 800 }}
            />
            {filteredProducts.length > validSelectedIds.length && (
              <Button
                size="small"
                onClick={() => setSelectedIds(filteredProducts.map((p) => p.id))}
                sx={{ fontWeight: 700, color: '#c2410c', textTransform: 'none' }}
              >
                Select all {filteredProducts.length} matching
              </Button>
            )}
          </Box>

          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {viewTab === 'catalog' ? (
              <>
                <Button
                  size="small"
                  variant="outlined"
                  color="success"
                  startIcon={<CheckCircleIcon fontSize="small" />}
                  disabled={bulkActionMutation.isPending}
                  onClick={() => bulkActionMutation.mutate({ ids: validSelectedIds, action: 'activate' })}
                  sx={{ fontWeight: 700, bgcolor: '#fff' }}
                >
                  Activate
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  color="warning"
                  startIcon={<PauseCircleIcon fontSize="small" />}
                  disabled={bulkActionMutation.isPending}
                  onClick={() => bulkActionMutation.mutate({ ids: validSelectedIds, action: 'deactivate' })}
                  sx={{ fontWeight: 700, bgcolor: '#fff' }}
                >
                  Deactivate
                </Button>
                <Button
                  size="small"
                  variant="contained"
                  color="error"
                  startIcon={<ArchiveIcon fontSize="small" />}
                  disabled={bulkActionMutation.isPending}
                  onClick={() => setBulkArchiveConfirmOpen(true)}
                  sx={{ fontWeight: 700 }}
                >
                  Archive ({validSelectedIds.length})
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="small"
                  variant="contained"
                  color="success"
                  startIcon={<UnarchiveIcon fontSize="small" />}
                  disabled={bulkActionMutation.isPending}
                  onClick={() => bulkActionMutation.mutate({ ids: validSelectedIds, action: 'restore_active' })}
                  sx={{ fontWeight: 700 }}
                >
                  Restore &amp; Activate
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<UnarchiveIcon fontSize="small" />}
                  disabled={bulkActionMutation.isPending}
                  onClick={() => bulkActionMutation.mutate({ ids: validSelectedIds, action: 'restore_inactive' })}
                  sx={{ fontWeight: 700, bgcolor: '#fff', color: '#334155', borderColor: '#cbd5e1' }}
                >
                  Restore as Inactive
                </Button>
              </>
            )}
            <Button
              size="small"
              startIcon={<CloseIcon fontSize="small" />}
              disabled={bulkActionMutation.isPending}
              onClick={() => setSelectedIds([])}
              sx={{ fontWeight: 700, color: '#64748b' }}
            >
              Clear
            </Button>
          </Stack>
        </Paper>
      )}

      {/* Products Table with Responsive Container */}
      <Paper elevation={0} sx={{ borderRadius: '8px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
        {activeIsLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 12 }}>
            <CircularProgress />
          </Box>
        ) : filteredProducts.length === 0 ? (
          <Box sx={{ py: 8, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              {viewTab === 'archived'
                ? 'No archived products found.'
                : 'No products match the current search or filters.'}
            </Typography>
          </Box>
        ) : (
          <>
          <TableContainer sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead sx={{ bgcolor: '#f8fafc' }}>
                <TableRow>
                  <TableCell padding="checkbox">
                    <Checkbox
                      size="small"
                      checked={allPageSelected}
                      indeterminate={somePageSelected}
                      onChange={toggleSelectAllOnPage}
                      inputProps={{ 'aria-label': 'Select all products on page' }}
                    />
                  </TableCell>
                  <TableCell sx={{ fontWeight: 800, color: '#475569' }}>Product</TableCell>
                  <TableCell sx={{ fontWeight: 800, color: '#475569' }}>SKU</TableCell>
                  <TableCell sx={{ fontWeight: 800, color: '#475569' }}>Department</TableCell>
                  <TableCell sx={{ fontWeight: 800, color: '#475569' }}>MRP</TableCell>
                  <TableCell sx={{ fontWeight: 800, color: '#475569' }}>Selling Price</TableCell>
                  <TableCell sx={{ fontWeight: 800, color: '#475569' }}>Inward Cost</TableCell>
                  <TableCell sx={{ fontWeight: 800, color: '#475569' }}>Gross Margin</TableCell>
                  <TableCell sx={{ fontWeight: 800, color: '#475569' }}>Stock</TableCell>
                  <TableCell sx={{ fontWeight: 800, color: '#475569', textAlign: 'center', minWidth: 230 }}>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {productsPagination.paginatedRows.map((product) => {
                  const mrp = ((product.pricing?.mrp ?? 0) / 100);
                  const selling = ((product.pricing?.sellingPrice ?? 0) / 100);
                  const baseSelling = ((product.pricing?.baseSellingPrice ?? product.pricing?.sellingPrice ?? 0) / 100);
                  const gstAmt = ((product.pricing?.gstAmount ?? 0) / 100);
                  const inward = ((product.pricing?.inwardPrice ?? 0) / 100);
                  const margin = baseSelling > 0 ? (((baseSelling - inward) / baseSelling) * 100).toFixed(0) : '0';

                  return (
                    <TableRow
                      key={product.id}
                      hover
                      selected={selectedIdSet.has(product.id)}
                      sx={{
                        '&:last-child td': { border: 0 },
                        '&.Mui-selected': { bgcolor: '#fff7ed' },
                        '&.Mui-selected:hover': { bgcolor: '#ffedd5' },
                      }}
                    >
                      <TableCell padding="checkbox">
                        <Checkbox
                          size="small"
                          checked={selectedIdSet.has(product.id)}
                          onChange={() => toggleSelectRow(product.id)}
                          inputProps={{ 'aria-label': `Select ${product.name}` }}
                        />
                      </TableCell>
                      <TableCell sx={{ minWidth: 240 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                          <Box sx={{ width: 44, height: 44, borderRadius: '6px', overflow: 'hidden', bgcolor: '#f1f5f9', flexShrink: 0 }}>
                            <img
                              src={product.images?.[0]?.url || 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=100&q=80'}
                              alt=""
                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                          </Box>
                          <Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                              <Typography variant="body2" fontWeight={800} sx={{ color: '#0f172a' }}>
                                {product.name}
                              </Typography>
                              {product.isFeatured && (
                                <Chip
                                  icon={<StarIcon sx={{ fontSize: '13px !important', color: '#fff !important' }} />}
                                  label="SPONSOR"
                                  size="small"
                                  sx={{
                                    height: 20,
                                    fontSize: 10,
                                    fontWeight: 900,
                                    bgcolor: '#ea580c',
                                    color: '#fff',
                                  }}
                                />
                              )}
                            </Box>
                            {product.brand && (
                              <Typography variant="caption" sx={{ color: '#2563eb', fontWeight: 700, display: 'block' }}>
                                {product.brand}
                              </Typography>
                            )}
                            {product.netQuantity && (
                              <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 700, display: 'block', fontSize: '0.7rem' }}>
                                Net Qty: {product.netQuantity}
                              </Typography>
                            )}
                          </Box>
                        </Box>
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700, color: '#64748b', fontSize: '0.85rem' }}>
                        {product.sku}
                      </TableCell>
                      <TableCell sx={{ fontSize: '0.85rem' }}>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: '#0F172A', fontSize: '0.8rem' }}>
                          {product.subcategoryName || product.categoryName || 'General'}
                        </Typography>
                        {product.subcategoryName && product.categoryName && product.subcategoryName !== product.categoryName && (
                          <Typography variant="caption" sx={{ color: '#94A3B8', display: 'block', fontSize: '0.68rem' }}>
                            in {product.categoryName}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ color: '#94a3b8', textDecoration: mrp > selling ? 'line-through' : 'none' }}>
                        ₹{mrp.toLocaleString('en-IN')}
                      </TableCell>
                      <TableCell sx={{ fontWeight: 900, color: '#0f172a' }}>
                        <Typography variant="body2" fontWeight={900} color="#0f172a">
                          ₹{selling.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </Typography>
                        {gstAmt > 0 && (
                          <Typography variant="caption" sx={{ color: '#64748b', display: 'block', fontSize: '0.68rem', fontWeight: 600 }}>
                            Base ₹{baseSelling.toLocaleString('en-IN', { maximumFractionDigits: 2 })} + GST ₹{gstAmt.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ color: '#64748b', fontWeight: 600 }}>
                        ₹{inward.toLocaleString('en-IN')}
                      </TableCell>
                      <TableCell>
                        <Chip
                          icon={<TrendingUpIcon sx={{ fontSize: 13, color: '#15803d !important' }} />}
                          label={`+${margin}%`}
                          size="small"
                          sx={{
                            fontWeight: 800,
                            fontSize: 11,
                            bgcolor: '#dcfce7',
                            color: '#15803d',
                          }}
                        />
                      </TableCell>
                      <TableCell sx={{ minWidth: 160 }}>
                        <Chip
                          label={`${product.stock} total units`}
                          size="small"
                          sx={{
                            fontWeight: 800,
                            fontSize: 11,
                            bgcolor: product.stock <= 5 ? '#fee2e2' : '#f1f5f9',
                            color: product.stock <= 5 ? '#b91c1c' : '#334155',
                          }}
                        />
                        {(() => {
                          const effectiveSeller = product.sellerId || product.storeId;
                          const effectiveSellerName = product.sellerName || product.storeName || effectiveSeller;
                          const assignStatus = product.assignmentStatus || (effectiveSeller ? 'assigned' : 'unassigned');
                          if (assignStatus === 'assigned') {
                            return (
                              <Chip
                                label={`Seller: ${effectiveSellerName || 'Assigned'}`}
                                size="small"
                                sx={{ display: 'flex', mt: 0.5, height: 18, fontSize: '0.62rem', fontWeight: 800, bgcolor: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0' }}
                              />
                            );
                          }
                          if (assignStatus === 'partially_assigned') {
                            return (
                              <Chip
                                label={`Split: ${product.assignedStock || 0} in seller / ${product.unassignedStock || 0} unassigned`}
                                size="small"
                                sx={{ display: 'flex', mt: 0.5, height: 18, fontSize: '0.62rem', fontWeight: 800, bgcolor: '#FFFBEB', color: '#B45309', border: '1px solid #FDE68A' }}
                              />
                            );
                          }
                          return (
                            <Chip
                              label="Unassigned (Waiting for seller)"
                              size="small"
                              sx={{ display: 'flex', mt: 0.5, height: 18, fontSize: '0.62rem', fontWeight: 800, bgcolor: '#F1F5F9', color: '#475569', border: '1px solid #CBD5E1' }}
                            />
                          );
                        })()}
                      </TableCell>
                      <TableCell sx={{ textAlign: 'right', minWidth: 230 }}>
                        <Box sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: 1 }}>
                          {viewTab === 'archived' ? (
                            <>
                              <Chip
                                label="Archived"
                                size="small"
                                sx={{
                                  fontWeight: 800,
                                  fontSize: 11,
                                  bgcolor: '#f1f5f9',
                                  color: '#475569',
                                }}
                              />
                              <Tooltip title="Restore to Catalog as Inactive">
                                <Button
                                  size="small"
                                  variant="outlined"
                                  startIcon={<UnarchiveIcon fontSize="small" />}
                                  disabled={restoreMutation.isPending}
                                  onClick={() => restoreMutation.mutate({ id: product.id, activate: false })}
                                  sx={{ fontWeight: 700, fontSize: 11, py: 0.25, px: 1, borderColor: '#cbd5e1', color: '#334155' }}
                                >
                                  Restore
                                </Button>
                              </Tooltip>
                              <Tooltip title="Restore & Activate on Storefront">
                                <Button
                                  size="small"
                                  variant="contained"
                                  color="success"
                                  disabled={restoreMutation.isPending}
                                  onClick={() => restoreMutation.mutate({ id: product.id, activate: true })}
                                  sx={{ fontWeight: 700, fontSize: 11, py: 0.25, px: 1 }}
                                >
                                  Activate
                                </Button>
                              </Tooltip>
                              <IconButton size="small" onClick={() => openEditDialog(product)} title="Edit Product">
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </>
                          ) : (
                            <>
                              {(() => {
                                const isProductActive = product.status === 'active' && product.isPublished;

                                return (
                                  <>
                                    <Tooltip title={isProductActive ? "Click to Disable / Deactivate product" : "Click to Enable / Activate product"}>
                                      <span>
                                        <Switch
                                          size="small"
                                          checked={isProductActive}
                                          disabled={toggleStatusMutation.isPending}
                                          onChange={() =>
                                            toggleStatusMutation.mutate({
                                              id: product.id,
                                              newStatus: isProductActive ? 'inactive' : 'active',
                                            })
                                          }
                                          color="success"
                                        />
                                      </span>
                                    </Tooltip>
                                    <Chip
                                      label={isProductActive ? 'Active' : 'Inactive'}
                                      size="small"
                                      sx={{
                                        fontWeight: 800,
                                        fontSize: 11,
                                        bgcolor: isProductActive ? '#dcfce7' : '#fee2e2',
                                        color: isProductActive ? '#15803d' : '#b91c1c',
                                      }}
                                    />
                                  </>
                                );
                              })()}
                              <Tooltip title={product.isFeatured ? "Active Front Storefront Sponsor" : "Set as Front Page Sponsor Product"}>
                                <IconButton
                                  size="small"
                                  onClick={() => setSponsorMutation.mutate(product.id)}
                                  disabled={setSponsorMutation.isPending || product.status !== 'active' || !product.isPublished}
                                  sx={{ color: product.isFeatured ? '#ea580c' : '#cbd5e1', '&:hover': { color: '#ea580c' } }}
                                >
                                  <StarIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <IconButton size="small" onClick={() => openEditDialog(product)} title="Edit Product">
                                <EditIcon fontSize="small" />
                              </IconButton>
                              <IconButton
                                size="small"
                                color="error"
                                onClick={() => {
                                  setArchiveDialog({
                                    open: true,
                                    productId: product.id,
                                    productName: product.name,
                                  });
                                }}
                                title="Archive Product"
                              >
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </>
                          )}
                        </Box>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePaginationBar
            count={productsPagination.totalCount}
            page={productsPagination.page}
            rowsPerPage={productsPagination.rowsPerPage}
            onPageChange={productsPagination.setPage}
            onRowsPerPageChange={productsPagination.setRowsPerPage}
          />
          </>
        )}
      </Paper>

      {/* Create / Edit Dialog with Live Margin Calculator */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: '10px' } }}>
        <DialogTitle sx={{ fontWeight: 900, pb: 1 }}>
          {editingProduct ? 'Edit Product & Pricing' : 'Add New Flagship Product'}
        </DialogTitle>
        <DialogContent ref={dialogContentRef} dividers sx={{ p: 3 }}>
          {formError && (
            <Alert
              severity="error"
              sx={{ mb: 3, borderRadius: '6px' }}
              action={
                skuError ? (
                  <Button
                    color="inherit"
                    size="small"
                    startIcon={<RefreshIcon fontSize="small" />}
                    disabled={isGeneratingSku}
                    onClick={() => void regenerateUniqueAdminSku(form.brand, form.name)}
                    sx={{ fontWeight: 800, whiteSpace: 'nowrap' }}
                  >
                    Regenerate SKU
                  </Button>
                ) : undefined
              }
            >
              {formError}
            </Alert>
          )}

          <Grid container spacing={3}>
            <Grid item xs={12} sm={8}>
              <TextField
                label="Product Title"
                required
                fullWidth
                size="small"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField
                label="SKU (Auto-Generated)"
                required
                fullWidth
                size="small"
                value={form.sku}
                error={Boolean(skuError)}
                helperText={skuError || 'Unique SKU (click refresh to regenerate)'}
                onChange={(e) => {
                  setSkuError(null);
                  setForm({ ...form, sku: e.target.value.toUpperCase() });
                }}
                InputProps={{
                  endAdornment: (
                    <InputAdornment position="end">
                      <Tooltip title="Generate New Unique SKU">
                        <span>
                          <IconButton
                            size="small"
                            disabled={isGeneratingSku}
                            onClick={() => void regenerateUniqueAdminSku(form.brand, form.name)}
                            aria-label="Regenerate SKU"
                          >
                            {isGeneratingSku ? <CircularProgress size={16} /> : <RefreshIcon fontSize="small" />}
                          </IconButton>
                        </span>
                      </Tooltip>
                    </InputAdornment>
                  ),
                }}
              />
            </Grid>

            <Grid item xs={12} sm={6}>
              <TextField
                label="Brand"
                fullWidth
                size="small"
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                select
                label="Category / Department"
                required
                fullWidth
                size="small"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value, subcategoryId: '' })}
                InputLabelProps={{ shrink: true }}
                SelectProps={{
                  displayEmpty: true,
                  renderValue: (selected) => {
                    const selStr = String(selected || '');
                    if (!selStr) {
                      return (
                        <Typography component="span" sx={{ color: 'text.disabled', fontStyle: 'italic', fontSize: '0.875rem' }}>
                          Select a Category
                        </Typography>
                      );
                    }
                    const found = categories.find((c) => (c.id || c._id) === selStr || c.slug === selStr || c.name === selStr);
                    return found ? found.name : selStr;
                  },
                }}
                error={Boolean(formError && !form.category)}
                helperText={!form.category ? 'Please select a product category' : ''}
              >
                <MenuItem value="" disabled sx={{ color: 'text.disabled', fontStyle: 'italic' }}>
                  Select a Category
                </MenuItem>
                {categories.map((cat, idx) => {
                  const val = cat.id || cat._id || `cat-${idx}`;
                  return (
                    <MenuItem key={val} value={val}>
                      {cat.name}
                    </MenuItem>
                  );
                })}
              </TextField>
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                select
                label="Subcategory (Seller Assignment)"
                fullWidth
                size="small"
                value={form.subcategoryId}
                onChange={(e) => setForm({ ...form, subcategoryId: e.target.value })}
                InputLabelProps={{ shrink: true }}
                helperText="Stock will auto-route to active sellers assigned to this subcategory"
              >
                <MenuItem value="">
                  <em>None (Assign to Main Category)</em>
                </MenuItem>
                {(() => {
                  const selCat = categories.find((c: any) => (c.id || c._id) === form.category);
                  const subcats = (selCat as any)?.children || [];
                  return subcats.map((sc: any, idx: number) => {
                    const val = sc.id || sc._id || `subcat-${idx}`;
                    return (
                      <MenuItem key={val} value={val}>
                        {sc.name}
                      </MenuItem>
                    );
                  });
                })()}
              </TextField>
            </Grid>

            <Grid item xs={12} sm={6}>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <TextField
                  label="Net Quantity"
                  type="text"
                  fullWidth
                  size="small"
                  placeholder="e.g. 200, 500, 1.5"
                  value={form.netQtyValue}
                  onChange={(e) => setForm({ ...form, netQtyValue: sanitizeDecimalInput(e.target.value) })}
                  inputProps={{ inputMode: 'decimal' }}
                  helperText="Weight / volume / pack count (e.g. 200 ml, 1 kg, 500 g)"
                />
                <TextField
                  select
                  label="Unit"
                  size="small"
                  value={form.netQtyUnit}
                  onChange={(e) => setForm({ ...form, netQtyUnit: e.target.value })}
                  sx={{ minWidth: 105 }}
                >
                  {NET_QUANTITY_UNITS.map((u) => (
                    <MenuItem key={u} value={u}>
                      {u}
                    </MenuItem>
                  ))}
                </TextField>
              </Box>
            </Grid>

            {/* 4-Tier Pricing Configuration */}
            <Grid item xs={12}>
              <Paper elevation={0} sx={{ p: 2.5, bgcolor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 2 }}>
                  <Typography variant="subtitle2" fontWeight={900} color="#0f172a">
                    4-TIER PRICING & MARGIN ANALYSIS
                  </Typography>
                  <Chip
                    label={`Gross Margin: ₹${computedProfit.toLocaleString('en-IN', { maximumFractionDigits: 2 })} (${Number(computedMargin) >= 0 ? '+' : ''}${computedMargin}%)`}
                    size="small"
                    color={Number(computedMargin) < 0 ? 'error' : Number(computedMargin) >= 20 ? 'success' : 'warning'}
                    sx={{ fontWeight: 800 }}
                  />
                </Box>

                <Grid container spacing={2}>
                  <Grid item xs={6} sm={3}>
                    <TextField
                      label="MRP (₹)"
                      type="text"
                      required
                      fullWidth
                      size="small"
                      value={form.mrp}
                      onChange={(e) => setForm({ ...form, mrp: sanitizeDecimalInput(e.target.value) })}
                      inputProps={{ inputMode: 'decimal' }}
                      helperText="Maximum Retail Price"
                    />
                  </Grid>
                  <Grid item xs={6} sm={3}>
                    <TextField
                      label="Selling Price (₹)"
                      type="text"
                      required
                      fullWidth
                      size="small"
                      value={form.sellingPrice}
                      onChange={(e) => setForm({ ...form, sellingPrice: sanitizeDecimalInput(e.target.value) })}
                      inputProps={{ inputMode: 'decimal' }}
                      helperText={form.includeGstOnTop ? `Before ${gstRatePercent}% GST` : `Incl. ${gstRatePercent}% GST`}
                      FormHelperTextProps={{ sx: { whiteSpace: 'nowrap' } }}
                    />
                  </Grid>
                  <Grid item xs={6} sm={3}>
                    <TextField
                      label="Dealer Price (₹)"
                      placeholder="Optional"
                      type="text"
                      fullWidth
                      size="small"
                      value={form.dealPrice}
                      onChange={(e) => setForm({ ...form, dealPrice: sanitizeDecimalInput(e.target.value) })}
                      inputProps={{ inputMode: 'decimal' }}
                      helperText={form.includeGstOnTop ? `Dealer (before ${gstRatePercent}% GST)` : `Dealer (incl. ${gstRatePercent}% GST)`}
                      FormHelperTextProps={{ sx: { whiteSpace: 'nowrap' } }}
                    />
                  </Grid>
                  <Grid item xs={6} sm={3}>
                    <TextField
                      label="Inward Cost Price (₹)"
                      type="text"
                      required
                      fullWidth
                      size="small"
                      value={form.inwardPrice}
                      onChange={(e) => setForm({ ...form, inwardPrice: sanitizeDecimalInput(e.target.value) })}
                      inputProps={{ inputMode: 'decimal' }}
                      helperText="Seller Supplier Cost"
                    />
                  </Grid>
                </Grid>

                <Box sx={{ mt: 2 }}>
                  <FormControlLabel
                    sx={{ m: 0 }}
                    control={
                      <Switch
                        size="small"
                        checked={form.includeGstOnTop}
                        onChange={(e) => setForm({ ...form, includeGstOnTop: e.target.checked })}
                        color="warning"
                      />
                    }
                    label={
                      <Typography variant="caption" fontWeight={800} color={form.includeGstOnTop ? '#c2410c' : '#15803d'} sx={{ ml: 0.5 }}>
                        {form.includeGstOnTop
                          ? `Add ${gstRatePercent}% GST on top`
                          : `GST Already Included in Selling Price`}
                      </Typography>
                    }
                  />
                </Box>

                {sellingNum > 0 && (
                  <Box
                    sx={{
                      mt: 2,
                      p: 1.5,
                      borderRadius: '6px',
                      bgcolor: '#ffffff',
                      border: '1px solid #cbd5e1',
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 1.5,
                    }}
                  >
                    <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
                      <Box>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 700 }}>
                          Base Selling Price
                        </Typography>
                        <Typography variant="body2" fontWeight={800} color="#0f172a">
                          ₹{formatInrValue(baseSellingPaisePreview)}
                        </Typography>
                      </Box>
                      <Typography variant="body2" fontWeight={900} color="#64748b">+</Typography>
                      <Box>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 700 }}>
                          GST ({gstRatePercent}%) — Admin Only
                        </Typography>
                        <Typography variant="body2" fontWeight={800} color="#ea580c">
                          + ₹{formatInrValue(gstAmountPaisePreview)}
                        </Typography>
                      </Box>
                      <Typography variant="body2" fontWeight={900} color="#64748b">=</Typography>
                      <Box>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 700 }}>
                          Final Selling Price (Shown on Web)
                        </Typography>
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Typography variant="subtitle1" fontWeight={900} color="#15803d">
                            ₹{formatInrValue(finalSellingPaisePreview)}
                          </Typography>
                          <Chip
                            label="Incl. GST"
                            size="small"
                            sx={{ height: 20, fontSize: '0.68rem', fontWeight: 800, bgcolor: '#dcfce7', color: '#15803d' }}
                          />
                        </Stack>
                      </Box>
                    </Stack>

                    {baseDealPaisePreview > 0 && (
                      <Typography variant="caption" sx={{ color: '#475569', fontWeight: 700 }}>
                        Dealer Price: ₹{formatInrValue(baseDealPaisePreview)} + GST ₹{formatInrValue(dealGstAmountPaisePreview)} ={' '}
                        <Box component="span" sx={{ color: '#D92D20', fontWeight: 900 }}>
                          ₹{formatInrValue(finalDealPaisePreview)} (Final Dealer Price)
                        </Box>
                      </Typography>
                    )}

                    {exceedsMrpWarning && (
                      <Typography variant="caption" color="error" fontWeight={700} sx={{ width: '100%' }}>
                        Final Selling Price (₹{formatInrValue(finalSellingPaisePreview)}) exceeds MRP (₹{mrpNum.toLocaleString('en-IN')}). Increase MRP or reduce Selling Price.
                      </Typography>
                    )}
                  </Box>
                )}
              </Paper>
            </Grid>

            {/* Stock & Inventory */}
            <Grid item xs={12} sm={6}>
              <TextField
                label="Stock Quantity"
                type="text"
                fullWidth
                size="small"
                value={form.stock}
                onChange={(e) => setForm({ ...form, stock: sanitizeIntegerInput(e.target.value) })}
                inputProps={{ inputMode: 'numeric' }}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                label="Low Stock Threshold"
                type="text"
                fullWidth
                size="small"
                value={form.lowStockThreshold}
                onChange={(e) => setForm({ ...form, lowStockThreshold: sanitizeIntegerInput(e.target.value) })}
                inputProps={{ inputMode: 'numeric' }}
              />
            </Grid>

            {/* ImageKit Product Images Section (Multi-Image Gallery & Cover Selection) */}
            <Grid item xs={12}>
              <Box sx={{ mb: 1 }}>
                <Typography variant="caption" fontWeight={800} color="#334155" sx={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Product Images (ImageKit CDN)
                </Typography>
              </Box>

              <ProductImageUploader
                images={form.images}
                onChange={(newImages) => setForm((prev) => ({ ...prev, images: newImages }))}
                uploadEndpoint="/admin/products/upload-images"
                singleUploadEndpoint="/admin/products/upload-image"
                onTitleSuggest={(title) => {
                  setForm((prev) => (prev.name.trim() === '' ? { ...prev, name: title } : prev));
                }}
              />
            </Grid>

            <Grid item xs={12}>
              <TextField
                label="Short Description"
                fullWidth
                multiline
                rows={2}
                size="small"
                value={form.shortDescription}
                onChange={(e) => setForm({ ...form, shortDescription: e.target.value })}
                placeholder="Brief summary shown in product listings and cards..."
              />
            </Grid>

            <Grid item xs={12}>
              <TextField
                label="Long Description"
                fullWidth
                multiline
                rows={4}
                size="small"
                value={form.longDescription}
                onChange={(e) => setForm({ ...form, longDescription: e.target.value })}
                placeholder="Comprehensive description, specifications, features, materials, and warranty information..."
                helperText="Detailed overview displayed on the product details page"
              />
            </Grid>

            <Grid item xs={12}>
              <ProductVariantsEditor
                baseSku={form.sku}
                attributes={form.attributes}
                onAttributesChange={(attributes) => setForm((prev) => ({ ...prev, attributes }))}
                variants={form.variants}
                onVariantsChange={(variants) => setForm((prev) => ({ ...prev, variants }))}
                productImages={form.images}
              />
            </Grid>

            <Grid item xs={12}>
              <Paper
                elevation={0}
                sx={{
                  p: 1.5,
                  bgcolor: form.isFeatured ? '#fff7ed' : '#f8fafc',
                  border: '1px solid',
                  borderColor: form.isFeatured ? '#fed7aa' : '#e2e8f0',
                  borderRadius: '6px',
                }}
              >
                <FormControlLabel
                  control={
                    <Switch
                      checked={form.isFeatured}
                      onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })}
                      color="warning"
                    />
                  }
                  label={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <StarIcon sx={{ color: form.isFeatured ? '#ea580c' : '#94a3b8', fontSize: 18 }} />
                      <Typography variant="body2" fontWeight={800} color={form.isFeatured ? '#c2410c' : 'text.primary'}>
                        Set as Front Storefront Sponsor Product (Featured on Homepage Hero)
                      </Typography>
                    </Box>
                  }
                />
              </Paper>
            </Grid>

            <Grid item xs={12}>
              <Paper
                elevation={0}
                sx={{
                  p: 1.5,
                  bgcolor: form.status === 'active' && form.isPublished ? '#f0fdf4' : '#fef2f2',
                  border: '1px solid',
                  borderColor: form.status === 'active' && form.isPublished ? '#bbf7d0' : '#fecaca',
                  borderRadius: '6px',
                }}
              >
                <FormControlLabel
                  control={
                    <Switch
                      checked={form.status === 'active' && form.isPublished}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setForm({
                          ...form,
                          status: checked ? 'active' : 'inactive',
                          isPublished: checked,
                          ...(!checked ? { isFeatured: false } : {}),
                        });
                      }}
                      color="success"
                    />
                  }
                  label={
                    <Box>
                      <Typography variant="body2" fontWeight={800} color={form.status === 'active' && form.isPublished ? '#15803d' : '#b91c1c'}>
                        {form.status === 'active' && form.isPublished ? 'Active / Enabled' : 'Inactive / Disabled'}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: 11 }}>
                        {form.status === 'active' && form.isPublished
                          ? 'Visible and purchasable in customer storefront'
                          : 'Hidden from customer storefront and search'}
                      </Typography>
                    </Box>
                  }
                />
              </Paper>
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2, justifyContent: 'space-between' }}>
          <Button
            variant="outlined"
            startIcon={<VisibilityIcon />}
            onClick={() => {
              const catObj = categories.find((c: any) => (c.id || c._id) === form.category);
              const subcatObj = (catObj?.children || []).find((sc: any) => (sc.id || sc._id) === form.subcategoryId);
              const netQty = form.netQtyValue.trim() ? `${form.netQtyValue.trim()} ${form.netQtyUnit}`.trim() : null;
              const previewVariants = form.variants.map((v, idx) => ({
                id: v.id || `preview-${idx}`,
                sku: v.sku.trim().toUpperCase() || `${form.sku || 'PRD'}-V${idx + 1}`,
                attributes: v.attributes.filter((a) => a.key.trim() || a.value.trim()),
                specifications: v.specifications.filter((s) => s.key.trim() || s.value.trim()),
                stock: Math.max(0, parseInt(v.stock, 10) || 0),
                mrpOverridePaise: v.mrpOverride.trim() ? Math.round(parseFloat(v.mrpOverride) * 100) : null,
                sellingPriceOverridePaise: v.sellingPriceOverride.trim()
                  ? Math.round(parseFloat(v.sellingPriceOverride) * 100)
                  : null,
                images: v.images,
              }));
              const effectiveStock =
                previewVariants.length > 0
                  ? previewVariants.reduce((sum, v) => sum + v.stock, 0)
                  : Math.max(0, parseInt(form.stock, 10) || 0);
              setPreviewData({
                name: form.name.trim() || 'Untitled Product',
                sku: form.sku.trim().toUpperCase(),
                brand: form.brand.trim() || undefined,
                categoryName: catObj?.name,
                subcategoryName: subcatObj?.name,
                netQuantity: netQty,
                shortDescription: form.shortDescription,
                longDescription: form.longDescription,
                mrpPaise: Math.round((mrpNum || 0) * 100),
                sellingPricePaise: finalSellingPaisePreview,
                dealPricePaise: finalDealPaisePreview > 0 ? finalDealPaisePreview : null,
                stock: effectiveStock,
                images: form.images.map((img) => ({ id: img.id, url: img.url, alt: img.alt || form.name })),
                attributes: form.attributes.filter((a) => a.key.trim() || a.value.trim()),
                variants: previewVariants,
                isPublished: form.status === 'active' && form.isPublished,
              });
            }}
            sx={{ fontWeight: 700, borderRadius: '6px' }}
          >
            Preview
          </Button>
          <Stack direction="row" spacing={1.5}>
            <Button onClick={() => setDialogOpen(false)} sx={{ fontWeight: 700, color: '#64748b' }}>
              Cancel
            </Button>
            <Button
              variant="contained"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              sx={{ bgcolor: '#FF7900', fontWeight: 800, borderRadius: '6px', px: 3, '&:hover': { bgcolor: '#E85D04' } }}
            >
              {saveMutation.isPending ? 'Saving…' : 'Save & Publish Product'}
            </Button>
          </Stack>
        </DialogActions>
      </Dialog>

      <ProductPreviewDialog
        open={Boolean(previewData)}
        onClose={() => setPreviewData(null)}
        product={previewData}
      />

      {/* Archive / Delete Confirmation Dialog */}
      <Dialog
        open={archiveDialog.open}
        onClose={() => setArchiveDialog({ open: false, productId: null, productName: '' })}
        maxWidth="xs"
        fullWidth
        PaperProps={{ sx: { borderRadius: '12px', p: 1 } }}
      >
        <DialogTitle sx={{ fontWeight: 900, pb: 1, color: '#0f172a' }}>
          Archive Product
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Are you sure you want to archive <strong>{archiveDialog.productName}</strong>?
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            This product will be unpublished and hidden from customer storefront browsing.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, pt: 1, gap: 1 }}>
          <Button
            onClick={() => setArchiveDialog({ open: false, productId: null, productName: '' })}
            sx={{ fontWeight: 700, color: '#64748b' }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            disabled={deleteMutation.isPending}
            onClick={() => {
              if (archiveDialog.productId) {
                deleteMutation.mutate(archiveDialog.productId);
              }
            }}
            sx={{ fontWeight: 800, borderRadius: '8px', px: 2.5 }}
          >
            {deleteMutation.isPending ? 'Archiving…' : 'Archive Product'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Bulk Archive Confirmation Dialog */}
      <Dialog
        open={bulkArchiveConfirmOpen}
        onClose={() => !bulkActionMutation.isPending && setBulkArchiveConfirmOpen(false)}
        maxWidth="xs"
        fullWidth
        PaperProps={{ sx: { borderRadius: '12px', p: 1 } }}
      >
        <DialogTitle sx={{ fontWeight: 900, pb: 1, color: '#0f172a' }}>
          Archive {validSelectedIds.length} Product{validSelectedIds.length === 1 ? '' : 's'}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Are you sure you want to archive <strong>{validSelectedIds.length}</strong> selected product{validSelectedIds.length === 1 ? '' : 's'}?
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            Archived products will be moved to the Archived Products tab and hidden from the storefront.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, pt: 1, gap: 1 }}>
          <Button
            onClick={() => setBulkArchiveConfirmOpen(false)}
            disabled={bulkActionMutation.isPending}
            sx={{ fontWeight: 700, color: '#64748b' }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            disabled={bulkActionMutation.isPending || validSelectedIds.length === 0}
            onClick={() => bulkActionMutation.mutate({ ids: validSelectedIds, action: 'archive' })}
            sx={{ fontWeight: 800, borderRadius: '8px', px: 2.5 }}
          >
            {bulkActionMutation.isPending ? 'Archiving…' : `Archive ${validSelectedIds.length}`}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Global Toast Notification */}
      <Snackbar
        open={toast.open}
        autoHideDuration={4000}
        onClose={() => setToast((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert
          onClose={() => setToast((prev) => ({ ...prev, open: false }))}
          severity={toast.severity}
          variant="filled"
          sx={{
            fontWeight: 700,
            borderRadius: '8px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
            alignItems: 'center',
          }}
        >
          {toast.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}

