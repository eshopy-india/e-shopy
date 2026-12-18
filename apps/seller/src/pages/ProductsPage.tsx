import React, { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Paper,
  Button,
  Stack,
  TextField,
  Chip,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableContainer,
  CircularProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Grid,
  Alert,
  InputAdornment,
  Switch,
  FormControlLabel,
  Tooltip,
  IconButton,
  MenuItem,
  Snackbar,
  LinearProgress,
} from '@mui/material';
import {
  Add as AddIcon,
  Search as SearchIcon,
  Inventory2 as ProductsIcon,
  Edit as EditIcon,
  Autorenew as RefreshIcon,
  Visibility as VisibilityIcon,
} from '@mui/icons-material';
import api from '../api/client';
import { useSellerAuthStore } from '../store/auth.store';
import { ProductImageUploader, type ProductImageItem } from '../components/ProductImageUploader';
import ProductVariantsEditor, { type KeyValueItem, type VariantFormItem } from '../components/ProductVariantsEditor';
import ProductPreviewDialog, { type ProductPreviewData } from '../components/ProductPreviewDialog';

const NET_QUANTITY_UNITS = [
  'ml', 'L', 'g', 'kg', 'mg', 'pcs', 'pack', 'pair', 'set', 'box', 'bottle', 'jar', 'tab', 'cap', 'cm', 'm',
];

const GST_RATE_PERCENT = 18;

const formatInrValue = (paise: number) =>
  (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

function computeGstBreakdown(mrpStr: string, sellingStr: string, inwardStr: string, includeGstOnTop: boolean) {
  const mrpNum = Number(mrpStr) || 0;
  const sellingNum = Number(sellingStr) || 0;
  const inwardNum = Number(inwardStr) || 0;
  const mrpPaise = Math.round(mrpNum * 100);
  const enteredSellingPaise = Math.round(sellingNum * 100);
  const inwardPaise = Math.round(inwardNum * 100);

  const baseSellingPaise = includeGstOnTop
    ? enteredSellingPaise
    : enteredSellingPaise - Math.round((enteredSellingPaise * GST_RATE_PERCENT) / (100 + GST_RATE_PERCENT));
  const gstAmountPaise = includeGstOnTop
    ? Math.round((baseSellingPaise * GST_RATE_PERCENT) / 100)
    : enteredSellingPaise - baseSellingPaise;
  const finalSellingPaise = includeGstOnTop
    ? baseSellingPaise + gstAmountPaise
    : enteredSellingPaise;

  const baseRupees = baseSellingPaise / 100;
  const marginPct = baseRupees > 0 ? (((baseRupees - inwardNum) / baseRupees) * 100).toFixed(1) : '0';
  const marginProfit = Math.max(0, baseRupees - inwardNum);
  const exceedsMrp = mrpPaise > 0 && finalSellingPaise > mrpPaise;

  return {
    mrpNum,
    sellingNum,
    inwardNum,
    mrpPaise,
    baseSellingPaise,
    gstAmountPaise,
    finalSellingPaise,
    inwardPaise,
    marginPct,
    marginProfit,
    exceedsMrp,
  };
}

function SellerPricingSection(props: {
  mrp: string;
  sellingPrice: string;
  inwardPrice: string;
  includeGstOnTop: boolean;
  onMrpChange: (val: string) => void;
  onSellingPriceChange: (val: string) => void;
  onInwardPriceChange: (val: string) => void;
  onToggleGst: (checked: boolean) => void;
}) {
  const {
    mrp,
    sellingPrice,
    inwardPrice,
    includeGstOnTop,
    onMrpChange,
    onSellingPriceChange,
    onInwardPriceChange,
    onToggleGst,
  } = props;

  const calc = computeGstBreakdown(mrp, sellingPrice, inwardPrice, includeGstOnTop);

  return (
    <Paper elevation={0} sx={{ p: 2.25, bgcolor: '#F8FAFC', borderRadius: 2, border: '1px solid #E2E8F0' }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 2 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 900, color: '#0F172A', fontSize: '0.82rem', letterSpacing: '0.02em' }}>
          PRICING &amp; GST ANALYSIS
        </Typography>
        <Chip
          size="small"
          label={`Gross Margin: ₹${calc.marginProfit.toLocaleString('en-IN', { maximumFractionDigits: 2 })} (${Number(calc.marginPct) >= 0 ? '+' : ''}${calc.marginPct}%)`}
          color={Number(calc.marginPct) < 0 ? 'error' : Number(calc.marginPct) >= 20 ? 'success' : 'warning'}
          sx={{ fontWeight: 800, height: 24 }}
        />
      </Box>

      <Grid container spacing={2}>
        <Grid item xs={12} sm={4}>
          <TextField
            fullWidth
            size="small"
            label="MRP (₹) *"
            placeholder="e.g. 2999"
            type="text"
            value={mrp}
            onChange={(e) => onMrpChange(sanitizeDecimalInput(e.target.value))}
            inputProps={{ inputMode: 'decimal' }}
            helperText="Maximum Retail Price"
          />
        </Grid>
        <Grid item xs={12} sm={4}>
          <TextField
            fullWidth
            size="small"
            label="Selling Price (₹) *"
            placeholder="e.g. 2499"
            type="text"
            value={sellingPrice}
            onChange={(e) => onSellingPriceChange(sanitizeDecimalInput(e.target.value))}
            inputProps={{ inputMode: 'decimal' }}
            helperText={includeGstOnTop ? `Before ${GST_RATE_PERCENT}% GST` : `Incl. ${GST_RATE_PERCENT}% GST`}
            FormHelperTextProps={{ sx: { whiteSpace: 'nowrap' } }}
          />
        </Grid>
        <Grid item xs={12} sm={4}>
          <TextField
            fullWidth
            size="small"
            label="Inward Cost Price (₹)"
            placeholder="e.g. 1800"
            type="text"
            value={inwardPrice}
            onChange={(e) => onInwardPriceChange(sanitizeDecimalInput(e.target.value))}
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
              checked={includeGstOnTop}
              onChange={(e) => onToggleGst(e.target.checked)}
              color="warning"
            />
          }
          label={
            <Typography variant="caption" fontWeight={800} color={includeGstOnTop ? '#C2410C' : '#15803D'} sx={{ ml: 0.5 }}>
              {includeGstOnTop
                ? `Add ${GST_RATE_PERCENT}% GST on top`
                : 'GST Already Included in Selling Price'}
            </Typography>
          }
        />
      </Box>

      {calc.sellingNum > 0 && (
        <Box
          sx={{
            mt: 2,
            p: 1.5,
            borderRadius: 1.5,
            bgcolor: '#FFFFFF',
            border: '1px solid #CBD5E1',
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
              <Typography variant="body2" fontWeight={800} color="#0F172A">
                ₹{formatInrValue(calc.baseSellingPaise)}
              </Typography>
            </Box>
            <Typography variant="body2" fontWeight={900} color="#64748B">+</Typography>
            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 700 }}>
                GST ({GST_RATE_PERCENT}%)
              </Typography>
              <Typography variant="body2" fontWeight={800} color="#EA580C">
                + ₹{formatInrValue(calc.gstAmountPaise)}
              </Typography>
            </Box>
            <Typography variant="body2" fontWeight={900} color="#64748B">=</Typography>
            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 700 }}>
                Final Selling Price (Shown on Web)
              </Typography>
              <Stack direction="row" spacing={1} alignItems="center">
                <Typography variant="subtitle1" fontWeight={900} color="#15803D">
                  ₹{formatInrValue(calc.finalSellingPaise)}
                </Typography>
                <Chip
                  label="Incl. GST"
                  size="small"
                  sx={{ height: 20, fontSize: '0.68rem', fontWeight: 800, bgcolor: '#DCFCE7', color: '#15803D' }}
                />
              </Stack>
            </Box>
          </Stack>

          {calc.exceedsMrp && (
            <Typography variant="caption" color="error" fontWeight={700} sx={{ width: '100%' }}>
              Final Selling Price (₹{formatInrValue(calc.finalSellingPaise)}) exceeds MRP (₹{calc.mrpNum.toLocaleString('en-IN')}). Increase MRP or reduce Selling Price.
            </Typography>
          )}
        </Box>
      )}
    </Paper>
  );
}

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

function generateAutoSku(brand?: string, title?: string, categoryHint?: string, fixedSuffix?: string): string {
  const clean = (val?: string) => (val || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const part1 = (clean(brand).slice(0, 3) || clean(categoryHint).slice(0, 3) || 'SLR').padEnd(3, 'X');
  const part2 = (clean(title).slice(0, 3) || 'PRD').padEnd(3, '0');
  const suffix = fixedSuffix || String(Math.floor(1000 + Math.random() * 9000));
  return `${part1}-${part2}-${suffix}`;
}

export default function ProductsPage() {
  const { seller, updateSellerProfile } = useSellerAuthStore();
  const [products, setProducts] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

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

  // Add Product Dialog State
  const [openAddModal, setOpenAddModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Add Product Form Fields
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [skuSuffix, setSkuSuffix] = useState(() => String(Math.floor(1000 + Math.random() * 9000)));
  const [skuManuallyEdited, setSkuManuallyEdited] = useState(false);
  const [skuError, setSkuError] = useState<string | null>(null);
  const [isGeneratingSku, setIsGeneratingSku] = useState(false);
  const [brand, setBrand] = useState('');
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState('');
  const [categorySubcategories, setCategorySubcategories] = useState<Array<{ id: string; name: string }>>([]);
  const [mrp, setMrp] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [inwardPrice, setInwardPrice] = useState('');
  const [includeGstOnTop, setIncludeGstOnTop] = useState(true);
  const [stock, setStock] = useState('10');
  const [lowStockThreshold, setLowStockThreshold] = useState('3');
  const [netQtyValue, setNetQtyValue] = useState('');
  const [netQtyUnit, setNetQtyUnit] = useState('ml');
  const [images, setImages] = useState<ProductImageItem[]>([]);
  const [shortDescription, setShortDescription] = useState('');
  const [attributes, setAttributes] = useState<KeyValueItem[]>([]);
  const [variants, setVariants] = useState<VariantFormItem[]>([]);
  const [addStatus, setAddStatus] = useState<'active' | 'inactive'>('active');

  // Edit Product Dialog State
  const [openEditModal, setOpenEditModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Edit Form Fields
  const [editName, setEditName] = useState('');
  const [editBrand, setEditBrand] = useState('');
  const [editMrp, setEditMrp] = useState('');
  const [editSellingPrice, setEditSellingPrice] = useState('');
  const [editInwardPrice, setEditInwardPrice] = useState('');
  const [editIncludeGstOnTop, setEditIncludeGstOnTop] = useState(true);
  const [editStock, setEditStock] = useState('10');
  const [editLowStockThreshold, setEditLowStockThreshold] = useState('3');
  const [editNetQtyValue, setEditNetQtyValue] = useState('');
  const [editNetQtyUnit, setEditNetQtyUnit] = useState('ml');
  const [editImages, setEditImages] = useState<ProductImageItem[]>([]);
  const [editShortDescription, setEditShortDescription] = useState('');
  const [editAttributes, setEditAttributes] = useState<KeyValueItem[]>([]);
  const [editVariants, setEditVariants] = useState<VariantFormItem[]>([]);
  const [editStatus, setEditStatus] = useState<'active' | 'inactive'>('active');
  const [previewData, setPreviewData] = useState<ProductPreviewData | null>(null);

  const openSellerPreview = (mode: 'create' | 'edit') => {
    const isEdit = mode === 'edit';
    const rawName = isEdit ? editName : name;
    const rawSku = isEdit ? (editingProduct?.sku || 'PRD') : (sku.trim().toUpperCase() || generateAutoSku(brand, name, seller?.subcategoryName || seller?.categoryName, skuSuffix));
    const rawBrand = isEdit ? editBrand : brand;
    const rawMrp = isEdit ? editMrp : mrp;
    const rawSell = isEdit ? editSellingPrice : sellingPrice;
    const rawInward = isEdit ? (editInwardPrice || editSellingPrice) : (inwardPrice || sellingPrice);
    const rawInclGst = isEdit ? editIncludeGstOnTop : includeGstOnTop;
    const rawStock = isEdit ? editStock : stock;
    const rawNetVal = isEdit ? editNetQtyValue : netQtyValue;
    const rawNetUnit = isEdit ? editNetQtyUnit : netQtyUnit;
    const rawDesc = isEdit ? editShortDescription : shortDescription;
    const rawImages = isEdit ? editImages : images;
    const rawAttrs = isEdit ? editAttributes : attributes;
    const rawVars = isEdit ? editVariants : variants;
    const rawStatus = isEdit ? editStatus : addStatus;
    const calc = computeGstBreakdown(rawMrp, rawSell, rawInward, rawInclGst);
    const subcatName =
      categorySubcategories.find((sc) => sc.id === selectedSubcategoryId)?.name || seller?.subcategoryName;

    const previewVariants = rawVars.map((v, idx) => ({
      id: v.id || `preview-${idx}`,
      sku: v.sku.trim().toUpperCase() || `${rawSku}-V${idx + 1}`,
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
        : Math.max(0, parseInt(rawStock, 10) || 0);

    setPreviewData({
      name: rawName.trim() || 'Untitled Product',
      sku: rawSku,
      brand: rawBrand.trim() || undefined,
      categoryName: seller?.categoryName,
      subcategoryName: subcatName,
      netQuantity: rawNetVal.trim() ? `${rawNetVal.trim()} ${rawNetUnit}`.trim() : null,
      shortDescription: rawDesc.trim() || undefined,
      mrpPaise: calc.mrpPaise,
      sellingPricePaise: calc.finalSellingPaise,
      stock: effectiveStock,
      images: rawImages.map((img) => ({ id: img.id, url: img.url, alt: img.alt || rawName })),
      attributes: rawAttrs.filter((a) => a.key.trim() || a.value.trim()),
      variants: previewVariants,
      isPublished: rawStatus === 'active',
    });
  };

  const loadProducts = async () => {
    setIsLoading(true);
    try {
      const queryParams = new URLSearchParams();
      if (search.trim()) queryParams.set('search', search.trim());
      if (statusFilter !== 'all') queryParams.set('status', statusFilter);

      const resp = await api.get(`/seller/products?${queryParams.toString()}`);
      if (resp.data?.success) {
        setProducts(resp.data.data?.items || []);
      }

      // Refresh seller profile to get latest stock totals and capacity
      api.get('/seller/me').then((sResp) => {
        if (sResp.data?.success && sResp.data.data) {
          updateSellerProfile(sResp.data.data);
        }
      }).catch(() => {});
    } catch (err) {
      console.error('Failed to load products', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
  }, [search, statusFilter]);

  // Load subcategories under seller's categories for multi-subcategory / all-subcategory sellers
  useEffect(() => {
    const sellerCatIds = Array.isArray(seller?.categoryIds) && seller.categoryIds.length > 0
      ? seller.categoryIds.map(String)
      : seller?.categoryId
        ? [String(seller.categoryId)]
        : [];
    if (sellerCatIds.length === 0) return;
    api.get('/seller/categories/available').then((resp) => {
      if (resp.data?.success && Array.isArray(resp.data.data)) {
        const matchedCats = resp.data.data.filter((c: any) => sellerCatIds.includes(String(c.id || c._id)));
        const subs = matchedCats.flatMap((c: any) =>
          Array.isArray(c.subcategories)
            ? c.subcategories.map((sc: any) => ({
                id: String(sc.id || sc._id),
                name: String(sc.name),
              }))
            : [],
        );
        if (seller?.assignAllSubcategories) {
          setCategorySubcategories(subs);
        } else if (Array.isArray(seller?.subcategoryIds) && seller.subcategoryIds.length > 0) {
          setCategorySubcategories(subs.filter((s: { id: string }) => seller.subcategoryIds!.includes(s.id)));
        }
      }
    }).catch(() => {});
  }, [seller?.categoryId, seller?.categoryIds, seller?.assignAllSubcategories, seller?.subcategoryIds]);

  const regenerateUniqueSellerSku = async (brandHint = brand, nameHint = name) => {
    setIsGeneratingSku(true);
    setSkuError(null);
    const freshSuffix = String(Math.floor(1000 + Math.random() * 9000));
    setSkuSuffix(freshSuffix);
    setSkuManuallyEdited(false);
    setSku(generateAutoSku(brandHint, nameHint, seller?.subcategoryName || seller?.categoryName, freshSuffix));
    try {
      const params = new URLSearchParams();
      if (brandHint.trim()) params.set('brand', brandHint.trim());
      if (nameHint.trim()) params.set('name', nameHint.trim());
      const catHint = seller?.subcategoryName || seller?.categoryName;
      if (catHint) params.set('category', catHint);
      const resp = await api.get(`/seller/products/generate-sku?${params.toString()}`);
      const serverSku = resp.data?.data?.sku;
      if (typeof serverSku === 'string' && serverSku.trim()) {
        const clean = serverSku.trim().toUpperCase();
        setSku(clean);
        const parts = clean.split('-');
        if (parts.length >= 3) setSkuSuffix(parts[parts.length - 1]);
      }
      setModalError((prev) => (prev && prev.toLowerCase().includes('sku') ? null : prev));
    } catch {
      // Keep local generated SKU fallback
    } finally {
      setIsGeneratingSku(false);
    }
  };

  const handleOpenAddModal = () => {
    const freshSuffix = String(Math.floor(1000 + Math.random() * 9000));
    setSkuSuffix(freshSuffix);
    setSkuManuallyEdited(false);
    setSkuError(null);
    setName('');
    setBrand('');
    setSku(generateAutoSku('', '', seller?.subcategoryName || seller?.categoryName, freshSuffix));
    setSelectedSubcategoryId(
      seller?.subcategoryId ||
      (Array.isArray(seller?.subcategoryIds) && seller.subcategoryIds.length === 1 ? seller.subcategoryIds[0] : '') ||
      (categorySubcategories[0]?.id || ''),
    );
    setMrp('');
    setSellingPrice('');
    setInwardPrice('');
    setIncludeGstOnTop(true);
    setStock('10');
    setLowStockThreshold('3');
    setNetQtyValue('');
    setNetQtyUnit('ml');
    setImages([]);
    setShortDescription('');
    setAddStatus('active');
    setModalError(null);
    setOpenAddModal(true);
    void regenerateUniqueSellerSku('', '');
  };

  // One-click Toggle Active/Inactive Handler
  const handleToggleStatus = async (prod: any) => {
    const prodId = prod.id || prod._id;
    const isCurrentlyActive = prod.status === 'active' && prod.isPublished !== false;
    const newStatus = isCurrentlyActive ? 'inactive' : 'active';
    const newPublished = !isCurrentlyActive;

    setActionLoadingId(prodId);
    try {
      const resp = await api.patch(`/seller/products/${prodId}`, {
        status: newStatus,
        isPublished: newPublished,
      });

      if (resp.data?.success) {
        // Optimistic local state update
        setProducts((prev) =>
          prev.map((p) =>
            (p.id === prodId || p._id === prodId)
              ? { ...p, status: newStatus, isPublished: newPublished }
              : p
          )
        );
        showToast(
          newStatus === 'active'
            ? `"${prod.name}" activated and enabled in storefront!`
            : `"${prod.name}" disabled / marked as inactive.`,
          'success'
        );
      }
    } catch (err: any) {
      showToast(err.response?.data?.error?.message || 'Failed to update product status.', 'error');
    } finally {
      setActionLoadingId(null);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (prod: any) => {
    setEditingProduct(prod);
    setEditName(prod.name || '');
    setEditBrand(prod.brand || '');
    const mrpPaise = prod.pricing?.mrp || 0;
    const sellingPaise = prod.pricing?.sellingPrice || prod.pricing?.applicablePrice || 0;
    const wasGstIncluded = Boolean(prod.pricing?.gstIncludedInInput);
    const displaySellingPaise = wasGstIncluded
      ? sellingPaise
      : (prod.pricing?.baseSellingPrice ?? sellingPaise);
    const inwardPaise = prod.pricing?.inwardPrice || displaySellingPaise;
    setEditIncludeGstOnTop(!wasGstIncluded);
    setEditMrp(mrpPaise > 0 ? String(mrpPaise / 100) : '');
    setEditSellingPrice(displaySellingPaise > 0 ? String(displaySellingPaise / 100) : '');
    setEditInwardPrice(inwardPaise > 0 ? String(inwardPaise / 100) : '');
    setEditStock(String(prod.stock ?? 0));
    setEditLowStockThreshold(String(prod.lowStockThreshold ?? 3));
    const parsedEditQty = parseNetQuantity(prod.netQuantity);
    setEditNetQtyValue(parsedEditQty.value);
    setEditNetQtyUnit(parsedEditQty.unit);
    setEditShortDescription(prod.shortDescription || '');
    const isActive = prod.status === 'active' && prod.isPublished !== false;
    setEditStatus(isActive ? 'active' : 'inactive');

    const initialImages: ProductImageItem[] = (prod.images || []).map((img: any, idx: number) => ({
      id: img.id || `img_${idx}`,
      url: img.url,
      name: img.name || img.alt || prod.name,
      alt: img.alt || img.name || prod.name,
      order: img.order ?? idx,
    }));
    setEditImages(initialImages);
    setEditAttributes((prod.attributes || []).map((a: any) => ({ key: a.key || '', value: a.value || '' })));
    setEditVariants(
      (prod.variants || []).map((v: any) => ({
        id: v.id,
        sku: v.sku || '',
        attributes: (v.attributes || []).map((a: any) => ({ key: a.key || '', value: a.value || '' })),
        specifications: (v.specifications || []).map((s: any) => ({ key: s.key || '', value: s.value || '' })),
        stock: String(v.stock ?? 0),
        mrpOverride: v.mrpOverride != null ? String(v.mrpOverride / 100) : '',
        sellingPriceOverride: v.sellingPriceOverride != null ? String(v.sellingPriceOverride / 100) : '',
        images: Array.isArray(v.images) ? v.images : [],
      })),
    );
    setEditError(null);
    setOpenEditModal(true);
  };

  // Save Edit Handler
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setEditError(null);

    const calc = computeGstBreakdown(editMrp, editSellingPrice, editInwardPrice || editSellingPrice, editIncludeGstOnTop);

    if (!editName.trim()) {
      setEditError('Product name is required.');
      return;
    }

    if (calc.finalSellingPaise <= 0 || calc.mrpPaise <= 0) {
      setEditError('Please enter valid MRP and Selling Price.');
      return;
    }

    if (calc.finalSellingPaise > calc.mrpPaise) {
      setEditError(
        `Final Selling Price (₹${formatInrValue(calc.finalSellingPaise)} incl. 18% GST) cannot exceed MRP (₹${formatInrValue(calc.mrpPaise)}).`,
      );
      return;
    }

    const prepareVariants = (raw: VariantFormItem[]) =>
      raw.map((v, idx) => {
        const vSku = v.sku.trim().toUpperCase();
        if (!vSku) throw new Error(`Variant #${idx + 1} is missing a SKU.`);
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

    let cleanEditVariants: ReturnType<typeof prepareVariants> = [];
    try {
      cleanEditVariants = prepareVariants(editVariants);
    } catch (err: any) {
      setEditError(err?.message || 'Invalid variant details.');
      return;
    }
    const cleanEditAttributes = editAttributes
      .filter((a) => a.key.trim() && a.value.trim())
      .map((a) => ({ key: a.key.trim(), value: a.value.trim() }));
    const effectiveEditStock =
      cleanEditVariants.length > 0
        ? cleanEditVariants.reduce((sum, v) => sum + v.stock, 0)
        : (parseInt(editStock, 10) || 0);

    setIsUpdating(true);
    try {
      const prodId = editingProduct.id || editingProduct._id;
      const isAct = editStatus === 'active';
      const payload: Record<string, any> = {
        name: editName.trim(),
        brand: editBrand.trim() || undefined,
        netQuantity: editNetQtyValue.trim() ? `${editNetQtyValue.trim()} ${editNetQtyUnit}`.trim() : null,
        shortDescription: editShortDescription.trim() || undefined,
        stock: effectiveEditStock,
        lowStockThreshold: parseInt(editLowStockThreshold, 10) || 3,
        status: editStatus,
        isPublished: isAct,
        attributes: cleanEditAttributes,
        variants: cleanEditVariants,
        pricing: {
          mrp: calc.mrpPaise,
          baseSellingPrice: calc.baseSellingPaise,
          gstRate: GST_RATE_PERCENT,
          gstAmount: calc.gstAmountPaise,
          sellingPrice: calc.finalSellingPaise,
          inwardPrice: calc.inwardPaise,
          gstIncludedInInput: !editIncludeGstOnTop,
        },
        images: editImages.map((img, idx) => ({
          id: img.id || `img_${idx}`,
          url: img.url,
          name: img.name || editName.trim(),
          alt: img.alt || editName.trim(),
          order: idx,
        })),
      };

      const resp = await api.patch(`/seller/products/${prodId}`, payload);
      if (resp.data?.success) {
        setOpenEditModal(false);
        setEditingProduct(null);
        showToast('Product updated successfully!', 'success');
        loadProducts();
      }
    } catch (err: any) {
      setEditError(err.response?.data?.error?.message || 'Failed to update product.');
    } finally {
      setIsUpdating(false);
    }
  };

  // Create Product Handler
  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const calc = computeGstBreakdown(mrp, sellingPrice, inwardPrice || sellingPrice, includeGstOnTop);

    const resolvedSku = sku.trim().toUpperCase() || generateAutoSku(brand, name, seller?.subcategoryName || seller?.categoryName, skuSuffix);

    if (!name.trim()) {
      setModalError('Product title is required.');
      return;
    }

    if (categorySubcategories.length > 1 && !selectedSubcategoryId) {
      setModalError('Please select a subcategory for this product.');
      return;
    }

    if (calc.finalSellingPaise <= 0 || calc.mrpPaise <= 0) {
      setModalError('Please enter valid MRP and Selling Price.');
      return;
    }

    if (calc.finalSellingPaise > calc.mrpPaise) {
      setModalError(
        `Final Selling Price (₹${formatInrValue(calc.finalSellingPaise)} incl. 18% GST) cannot exceed MRP (₹${formatInrValue(calc.mrpPaise)}).`,
      );
      return;
    }

    let cleanVariants: Array<Record<string, any>> = [];
    try {
      cleanVariants = variants.map((v, idx) => {
        const vSku = v.sku.trim().toUpperCase();
        if (!vSku) throw new Error(`Variant #${idx + 1} is missing a SKU.`);
        const mrpOverrideNum = v.mrpOverride.trim() ? Math.round(parseFloat(v.mrpOverride) * 100) : null;
        const sellOverrideNum = v.sellingPriceOverride.trim() ? Math.round(parseFloat(v.sellingPriceOverride) * 100) : null;
        return {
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
    } catch (err: any) {
      setModalError(err?.message || 'Invalid variant details.');
      return;
    }

    const cleanAttributes = attributes
      .filter((a) => a.key.trim() && a.value.trim())
      .map((a) => ({ key: a.key.trim(), value: a.value.trim() }));
    const effectiveStock =
      cleanVariants.length > 0
        ? cleanVariants.reduce((sum, v) => sum + v.stock, 0)
        : (parseInt(stock, 10) || 0);

    setIsSubmitting(true);
    try {
      const isAct = addStatus === 'active';
      const payload = {
        name: name.trim(),
        sku: resolvedSku,
        brand: brand.trim() || undefined,
        subcategoryId: selectedSubcategoryId || seller?.subcategoryId || undefined,
        netQuantity: netQtyValue.trim() ? `${netQtyValue.trim()} ${netQtyUnit}`.trim() : null,
        shortDescription: shortDescription.trim() || undefined,
        stock: effectiveStock,
        lowStockThreshold: parseInt(lowStockThreshold, 10) || 3,
        status: addStatus,
        isPublished: isAct,
        attributes: cleanAttributes,
        variants: cleanVariants,
        pricing: {
          mrp: calc.mrpPaise,
          baseSellingPrice: calc.baseSellingPaise,
          gstRate: GST_RATE_PERCENT,
          gstAmount: calc.gstAmountPaise,
          sellingPrice: calc.finalSellingPaise,
          inwardPrice: calc.inwardPaise,
          gstIncludedInInput: !includeGstOnTop,
        },
        images: images.map((img, idx) => ({
          id: img.id || `img_${idx}`,
          url: img.url,
          name: img.name || name.trim(),
          alt: img.alt || name.trim(),
          order: idx,
        })),
      };

      const resp = await api.post('/seller/products', payload);
      if (resp.data?.success) {
        setOpenAddModal(false);
        // Reset form
        setName('');
        setSku('');
        setBrand('');
        setMrp('');
        setSellingPrice('');
        setInwardPrice('');
        setNetQtyValue('');
        setNetQtyUnit('ml');
        setImages([]);
        setShortDescription('');
        setAttributes([]);
        setVariants([]);
        setAddStatus('active');
        showToast('Product added successfully!', 'success');
        loadProducts();
      }
    } catch (err: any) {
      const apiErr = err?.response?.data?.error;
      const msg = apiErr?.message || err?.response?.data?.message || err?.message || 'Failed to create product.';
      if (apiErr?.code === 'SKU_IN_USE' || err?.response?.status === 409) {
        setSkuError(msg);
      }
      setModalError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Box>
      {/* Page Header */}
      <Box
        sx={{
          display: 'flex',
          flexDirection: { xs: 'column', sm: 'row' },
          justifyContent: 'space-between',
          alignItems: { xs: 'flex-start', sm: 'center' },
          gap: 2,
          mb: 3,
        }}
      >
        <Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
            <Typography variant="h5" sx={{ fontWeight: 800, color: '#172B30' }}>
              Subcategory Products & Inventory
            </Typography>
            <Chip
              label={seller?.subcategoryName ? `${seller.categoryName || 'Category'} > ${seller.subcategoryName}` : (seller?.categoryName || 'General')}
              size="small"
              sx={{ bgcolor: '#FF7900', color: '#FFFFFF', fontWeight: 700 }}
            />
            {(seller?.typeOfSeller || seller?.typeOfStore) && (
              <Chip
                label={`${seller?.typeOfSeller || seller?.typeOfStore} Tier`}
                size="small"
                variant="outlined"
                sx={{ borderColor: '#CBD5E1', color: '#475569', fontWeight: 600, fontSize: '0.75rem' }}
              />
            )}
          </Box>
          <Typography variant="body2" sx={{ color: '#64748B', mt: 0.5 }}>
            Manage product inventory, pricing, and live storefront status for your dedicated subcategory.
          </Typography>
        </Box>

        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={handleOpenAddModal}
          sx={{
            fontWeight: 700,
            bgcolor: '#FF7900',
            '&:hover': { bgcolor: '#E85D04' },
            width: { xs: '100%', sm: 'auto' },
            minHeight: 40,
          }}
        >
          Add Product
        </Button>
      </Box>

      {/* Stock Capacity Progress Meter */}
      {seller && (
        <Paper
          elevation={0}
          sx={{
            p: 2,
            mb: 3,
            borderRadius: 2.5,
            border: '1px solid #E2E8F0',
            bgcolor: '#FFFFFF',
          }}
        >
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1, flexWrap: 'wrap', gap: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <ProductsIcon sx={{ color: '#FF7900', fontSize: 20 }} />
              <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#172B30' }}>
                Seller Physical Stock Capacity ({seller.typeOfSeller || seller.typeOfStore || 'Standard'} Tier)
              </Typography>
            </Box>
            <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569' }}>
              Occupied: {seller.currentStockTotal ?? 0} / {seller.maxStockLimit ?? 2500} units ({Math.min(100, Math.round(((seller.currentStockTotal ?? 0) / (seller.maxStockLimit || 2500)) * 100))}%)
            </Typography>
          </Box>
          {(() => {
            const maxL = seller.maxStockLimit ?? 2500;
            const curL = seller.currentStockTotal ?? 0;
            const pct = Math.min(100, Math.round((curL / (maxL || 1)) * 100));
            const available = Math.max(0, maxL - curL);
            return (
              <>
                <LinearProgress
                  variant="determinate"
                  value={pct}
                  sx={{
                    height: 8,
                    borderRadius: 4,
                    bgcolor: '#E2E8F0',
                    '& .MuiLinearProgress-bar': {
                      borderRadius: 4,
                      bgcolor: pct >= 90 ? '#EF4444' : pct >= 75 ? '#F59E0B' : '#10B981',
                    },
                  }}
                />
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 1, flexWrap: 'wrap', gap: 1 }}>
                  <Typography variant="caption" sx={{ color: available > 0 ? '#047857' : '#B91C1C', fontWeight: 600 }}>
                    {available > 0
                      ? `${available.toLocaleString()} units remaining for new or restocked products`
                      : 'Seller capacity full: Any newly added units will overflow into the unassigned queue'}
                  </Typography>
                  <Typography variant="caption" sx={{ color: '#64748B' }}>
                    Dedicated Subcategory: <strong>{seller.subcategoryName || seller.categoryName || 'General'}</strong>
                  </Typography>
                </Box>
              </>
            );
          })()}
        </Paper>
      )}

      {/* Filter & Search Bar */}
      <Paper elevation={0} sx={{ p: 2, mb: 3, borderRadius: 2.5, border: '1px solid #E2E8F0', bgcolor: '#FFFFFF', display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <TextField
          placeholder="Search by product title or SKU..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          size="small"
          sx={{ maxWidth: 360, width: '100%' }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" sx={{ color: '#94A3B8' }} />
              </InputAdornment>
            ),
          }}
        />

        <TextField
          select
          size="small"
          label="Filter Status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as any)}
          sx={{ minWidth: 180 }}
        >
          <MenuItem value="all">All Statuses</MenuItem>
          <MenuItem value="active">Active Only</MenuItem>
          <MenuItem value="inactive">Inactive / Disabled</MenuItem>
        </TextField>

        <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 700, ml: 'auto' }}>
          Showing {products.length} product{products.length === 1 ? '' : 's'}
        </Typography>
      </Paper>

      {/* Products Table */}
      <Paper elevation={0} sx={{ borderRadius: 3, border: '1px solid #E2E8F0', bgcolor: '#FFFFFF', overflow: 'hidden' }}>
        {isLoading ? (
          <Box sx={{ py: 8, textAlign: 'center' }}>
            <CircularProgress size={32} sx={{ color: '#FF7900' }} />
          </Box>
        ) : products.length === 0 ? (
          <Box sx={{ py: 8, textAlign: 'center', color: '#94A3B8' }}>
            <ProductsIcon sx={{ fontSize: 48, mb: 1, opacity: 0.5 }} />
            <Typography variant="body1" sx={{ fontWeight: 600 }}>No products found.</Typography>
            <Typography variant="body2" sx={{ color: '#64748B', mt: 0.5 }}>
              Click "Add Product" to create your first item or clear filter criteria.
            </Typography>
          </Box>
        ) : (
          <TableContainer sx={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
            <Table sx={{ minWidth: 850 }}>
              <TableHead>
                <TableRow sx={{ bgcolor: '#F8FAFC' }}>
                  <TableCell sx={{ fontWeight: 700, color: '#475569' }}>Product</TableCell>
                  <TableCell sx={{ fontWeight: 700, color: '#475569' }}>SKU</TableCell>
                  <TableCell sx={{ fontWeight: 700, color: '#475569' }}>Category</TableCell>
                  <TableCell sx={{ fontWeight: 700, color: '#475569' }}>Selling Price</TableCell>
                  <TableCell sx={{ fontWeight: 700, color: '#475569' }}>Stock</TableCell>
                  <TableCell sx={{ fontWeight: 700, color: '#475569' }}>Source / Attribution</TableCell>
                  <TableCell sx={{ fontWeight: 700, color: '#475569', textAlign: 'center', minWidth: 170 }}>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {products.map((prod) => {
                  const prodId = prod.id || prod._id;
                  const selling = prod.pricing?.applicablePrice || prod.pricing?.sellingPrice || 0;
                  const mrpVal = prod.pricing?.mrp || selling;
                  const sellerDisplayId = seller?.sellerId || seller?.storeId;
                  const isSellerAdded = (prod.sellerId && prod.sellerId === sellerDisplayId) || (prod.storeId && prod.storeId === sellerDisplayId);
                  const isProdActive = prod.status === 'active' && prod.isPublished !== false;
                  const isPendingToggle = actionLoadingId === prodId;

                  return (
                    <TableRow key={prodId} hover>
                      <TableCell>
                        <Stack direction="row" spacing={1.5} alignItems="center">
                          <Box
                            component="img"
                            src={prod.images?.[0]?.url || 'https://placehold.co/48x48?text=Product'}
                            alt={prod.name}
                            sx={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 1.5, border: '1px solid #E2E8F0' }}
                          />
                          <Box>
                            <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#172B30' }}>
                              {prod.name}
                            </Typography>
                            {prod.brand && (
                              <Typography variant="caption" sx={{ color: '#64748B' }}>
                                {prod.brand}
                              </Typography>
                            )}
                          </Box>
                        </Stack>
                      </TableCell>
                      <TableCell sx={{ fontWeight: 600, color: '#475569' }}>
                        {prod.sku}
                      </TableCell>
                      <TableCell>
                        <Stack spacing={0.5}>
                          <Chip
                            label={prod.subcategoryName || prod.categoryName || seller?.subcategoryName || seller?.categoryName || 'General'}
                            size="small"
                            sx={{ bgcolor: '#FFF7ED', color: '#FF7900', fontWeight: 700, fontSize: '0.7rem' }}
                          />
                          {prod.subcategoryName && prod.categoryName && (
                            <Typography variant="caption" sx={{ color: '#94A3B8', fontSize: '0.65rem' }}>
                              under {prod.categoryName}
                            </Typography>
                          )}
                        </Stack>
                      </TableCell>
                      <TableCell>
                        <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#172B30' }}>
                          ₹{(selling / 100).toFixed(2)}
                        </Typography>
                        {mrpVal > selling && (
                          <Typography variant="caption" sx={{ color: '#94A3B8', textDecoration: 'line-through' }}>
                            ₹{(mrpVal / 100).toFixed(2)}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Stack spacing={0.5}>
                          <Chip
                            label={`${prod.stock ?? 0} in stock`}
                            size="small"
                            sx={{
                              bgcolor: (prod.stock ?? 0) <= 3 ? '#FEF2F2' : '#ECFDF5',
                              color: (prod.stock ?? 0) <= 3 ? '#B91C1C' : '#047857',
                              fontWeight: 700,
                            }}
                          />
                          {prod.assignmentStatus === 'partially_assigned' && (
                            <Chip
                              label={`${prod.assignedStock} seller / ${prod.unassignedStock} queue`}
                              size="small"
                              sx={{ bgcolor: '#FEF3C7', color: '#B45309', fontWeight: 600, fontSize: '0.65rem' }}
                            />
                          )}
                          {prod.assignmentStatus === 'unassigned' && (
                            <Chip
                              label="Unassigned Queue"
                              size="small"
                              sx={{ bgcolor: '#FEF2F2', color: '#B91C1C', fontWeight: 600, fontSize: '0.65rem' }}
                            />
                          )}
                        </Stack>
                      </TableCell>
                      <TableCell>
                        {isSellerAdded ? (
                          <Chip
                            label="Added by My Seller Account"
                            size="small"
                            sx={{ bgcolor: '#EFF6FF', color: '#2563EB', fontWeight: 700, fontSize: '0.7rem' }}
                          />
                        ) : (
                          <Chip
                            label="Central Admin Catalog"
                            size="small"
                            sx={{ bgcolor: '#F1F5F9', color: '#475569', fontWeight: 600, fontSize: '0.7rem' }}
                          />
                        )}
                      </TableCell>
                      <TableCell sx={{ textAlign: 'right' }}>
                        <Box sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: 1 }}>
                          <Tooltip title={isProdActive ? "Click to Disable / Deactivate product" : "Click to Enable / Activate product"}>
                            <span>
                              {isPendingToggle ? (
                                <CircularProgress size={18} sx={{ mx: 0.5 }} />
                              ) : (
                                <Switch
                                  size="small"
                                  checked={isProdActive}
                                  onChange={() => handleToggleStatus(prod)}
                                  color="success"
                                />
                              )}
                            </span>
                          </Tooltip>
                          <Chip
                            label={isProdActive ? 'Active' : 'Inactive'}
                            size="small"
                            sx={{
                              bgcolor: isProdActive ? '#ECFDF5' : '#FEF2F2',
                              color: isProdActive ? '#047857' : '#B91C1C',
                              fontWeight: 700,
                              fontSize: '0.75rem',
                              textTransform: 'capitalize',
                            }}
                          />
                          <Tooltip title="Edit Product">
                            <IconButton size="small" onClick={() => handleOpenEdit(prod)}>
                              <EditIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </Box>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>

      {/* Add Product Modal */}
      <Dialog open={openAddModal} onClose={() => setOpenAddModal(false)} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 2.5 } }}>
        <DialogTitle sx={{ fontWeight: 800, color: '#172B30', borderBottom: '1px solid #E2E8F0' }}>
          Add Product to {seller?.assignAllSubcategories ? `${seller?.categoryName || 'Category'} (All Subcategories)` : (seller?.subcategoryName || seller?.categoryName || 'Subcategory')}
        </DialogTitle>
        <DialogContent dividers sx={{ p: 3 }}>
          {modalError && (
            <Alert
              severity="error"
              sx={{ mb: 2.5, borderRadius: 2 }}
              action={
                skuError ? (
                  <Button
                    color="inherit"
                    size="small"
                    startIcon={<RefreshIcon fontSize="small" />}
                    disabled={isGeneratingSku}
                    onClick={() => void regenerateUniqueSellerSku(brand, name)}
                    sx={{ fontWeight: 800, whiteSpace: 'nowrap' }}
                  >
                    Regenerate
                  </Button>
                ) : undefined
              }
            >
              {modalError}
            </Alert>
          )}

          <Box component="form" onSubmit={handleCreateProduct}>
            <Grid container spacing={2}>
              <Grid item xs={12} sm={7}>
                <TextField
                  fullWidth
                  size="small"
                  label="Product Title *"
                  placeholder="e.g. Ergonomic Mesh Office Chair"
                  value={name}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setName(nextName);
                    if (!skuManuallyEdited) {
                      setSku(generateAutoSku(brand, nextName, seller?.subcategoryName || seller?.categoryName, skuSuffix));
                    }
                  }}
                />
              </Grid>
              <Grid item xs={12} sm={5}>
                <TextField
                  fullWidth
                  size="small"
                  label="SKU Code (Auto-Generated) *"
                  placeholder="e.g. SLR-ERG-4821"
                  value={sku}
                  error={Boolean(skuError)}
                  helperText={skuError || undefined}
                  onChange={(e) => {
                    setSkuError(null);
                    setSkuManuallyEdited(true);
                    setSku(e.target.value.toUpperCase());
                  }}
                  InputProps={{
                    endAdornment: (
                      <InputAdornment position="end">
                        <Tooltip title="Generate New Unique SKU Code">
                          <span>
                            <IconButton
                              size="small"
                              disabled={isGeneratingSku}
                              onClick={() => void regenerateUniqueSellerSku(brand, name)}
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
              <Grid item xs={12} sm={4}>
                <TextField
                  fullWidth
                  size="small"
                  label="Brand Name"
                  placeholder="e.g. Ornate"
                  value={brand}
                  onChange={(e) => {
                    const nextBrand = e.target.value;
                    setBrand(nextBrand);
                    if (!skuManuallyEdited) {
                      setSku(generateAutoSku(nextBrand, name, seller?.subcategoryName || seller?.categoryName, skuSuffix));
                    }
                  }}
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                {categorySubcategories.length > 1 ? (
                  <TextField
                    select
                    fullWidth
                    size="small"
                    label="Target Subcategory *"
                    value={selectedSubcategoryId}
                    onChange={(e) => setSelectedSubcategoryId(e.target.value)}
                    helperText={`In ${seller?.categoryName || 'Category'}`}
                  >
                    {categorySubcategories.map((sc) => (
                      <MenuItem key={sc.id} value={sc.id}>
                        {sc.name}
                      </MenuItem>
                    ))}
                  </TextField>
                ) : (
                  <TextField
                    fullWidth
                    size="small"
                    disabled
                    label="Subcategory & Category"
                    value={seller?.subcategoryName ? `${seller.subcategoryName} (${seller.categoryName || 'General'})` : (seller?.categoryName || 'General')}
                    helperText={`Capacity: ${seller?.currentStockTotal ?? 0} / ${seller?.maxStockLimit ?? 2500} units`}
                  />
                )}
              </Grid>
              <Grid item xs={12} sm={4}>
                <Box sx={{ display: 'flex', gap: 1 }}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Net Quantity"
                    type="text"
                    placeholder="e.g. 500, 1"
                    value={netQtyValue}
                    onChange={(e) => setNetQtyValue(sanitizeDecimalInput(e.target.value))}
                    inputProps={{ inputMode: 'decimal' }}
                  />
                  <TextField
                    select
                    size="small"
                    label="Unit"
                    value={netQtyUnit}
                    onChange={(e) => setNetQtyUnit(e.target.value)}
                    sx={{ minWidth: 86 }}
                  >
                    {NET_QUANTITY_UNITS.map((u) => (
                      <MenuItem key={u} value={u}>
                        {u}
                      </MenuItem>
                    ))}
                  </TextField>
                </Box>
              </Grid>

              <Grid item xs={12}>
                <SellerPricingSection
                  mrp={mrp}
                  sellingPrice={sellingPrice}
                  inwardPrice={inwardPrice}
                  includeGstOnTop={includeGstOnTop}
                  onMrpChange={setMrp}
                  onSellingPriceChange={setSellingPrice}
                  onInwardPriceChange={setInwardPrice}
                  onToggleGst={setIncludeGstOnTop}
                />
              </Grid>

              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Stock Inventory *"
                  type="text"
                  value={stock}
                  onChange={(e) => setStock(sanitizeIntegerInput(e.target.value))}
                  inputProps={{ inputMode: 'numeric' }}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Low Stock Alert Threshold"
                  type="text"
                  value={lowStockThreshold}
                  onChange={(e) => setLowStockThreshold(sanitizeIntegerInput(e.target.value))}
                  inputProps={{ inputMode: 'numeric' }}
                />
              </Grid>

              {(() => {
                const maxL = seller?.maxStockLimit ?? 2500;
                const curL = seller?.currentStockTotal ?? 0;
                const avail = Math.max(0, maxL - curL);
                const reqStock = parseInt(stock, 10) || 0;
                if (reqStock > avail) {
                  return (
                    <Grid item xs={12}>
                      <Alert severity="warning" sx={{ py: 0.5, px: 1.5, fontSize: '0.8rem' }}>
                        Notice: Requested stock ({reqStock} units) exceeds available capacity ({avail} units remaining). {avail} units will be allocated immediately, and the remaining {reqStock - avail} units will queue as unassigned overflow.
                      </Alert>
                    </Grid>
                  );
                }
                return null;
              })()}

              {/* Status / Active Selection */}
              <Grid item xs={12}>
                <Paper
                  elevation={0}
                  sx={{
                    p: 1.5,
                    bgcolor: addStatus === 'active' ? '#F0FDF4' : '#FEF2F2',
                    border: '1px solid',
                    borderColor: addStatus === 'active' ? '#BBF7D0' : '#FECACA',
                    borderRadius: 2,
                  }}
                >
                  <FormControlLabel
                    control={
                      <Switch
                        checked={addStatus === 'active'}
                        onChange={(e) => setAddStatus(e.target.checked ? 'active' : 'inactive')}
                        color="success"
                      />
                    }
                    label={
                      <Box>
                        <Typography variant="body2" fontWeight={800} color={addStatus === 'active' ? '#15803D' : '#B91C1C'}>
                          {addStatus === 'active' ? 'Active Product (Visible in Customer Storefront)' : 'Inactive / Disabled Product (Hidden)'}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {addStatus === 'active'
                            ? 'Customers will be able to see and buy this product immediately.'
                            : 'This product will be saved as disabled/inactive and will not appear on the storefront.'}
                        </Typography>
                      </Box>
                    }
                  />
                </Paper>
              </Grid>

              {/* Product Images (Multi-Image Gallery & Card Cover Selection) */}
              <Grid item xs={12}>
                <Box sx={{ mb: 1 }}>
                  <Typography variant="caption" fontWeight={800} color="#334155" sx={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Product Images (ImageKit CDN)
                  </Typography>
                </Box>
                <ProductImageUploader
                  images={images}
                  onChange={setImages}
                  uploadEndpoint="/seller/products/upload-images"
                  singleUploadEndpoint="/seller/products/upload-image"
                  onTitleSuggest={(suggestedTitle) => {
                    if (!name.trim()) setName(suggestedTitle);
                  }}
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  fullWidth
                  multiline
                  rows={3}
                  label="Short Description"
                  placeholder="Key features and specifications..."
                  value={shortDescription}
                  onChange={(e) => setShortDescription(e.target.value)}
                />
              </Grid>
              <Grid item xs={12}>
                <ProductVariantsEditor
                  baseSku={sku || generateAutoSku(brand, name, seller?.subcategoryName || seller?.categoryName, skuSuffix)}
                  attributes={attributes}
                  onAttributesChange={setAttributes}
                  variants={variants}
                  onVariantsChange={setVariants}
                  productImages={images}
                  uploadEndpoint="/seller/products/upload-images"
                />
              </Grid>
            </Grid>
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2.5, borderTop: '1px solid #E2E8F0', justifyContent: 'space-between' }}>
          <Button variant="outlined" startIcon={<VisibilityIcon />} onClick={() => openSellerPreview('create')} sx={{ fontWeight: 700 }}>
            Preview
          </Button>
          <Stack direction="row" spacing={1.5}>
            <Button onClick={() => setOpenAddModal(false)} color="inherit">
              Cancel
            </Button>
            <Button
              onClick={handleCreateProduct}
              variant="contained"
              disabled={isSubmitting}
              startIcon={isSubmitting ? <CircularProgress size={18} color="inherit" /> : <AddIcon />}
              sx={{ fontWeight: 700, bgcolor: '#FF7900', '&:hover': { bgcolor: '#E85D04' } }}
            >
              {isSubmitting ? 'Creating Product...' : addStatus === 'active' ? 'Publish to Catalog' : 'Save as Inactive'}
            </Button>
          </Stack>
        </DialogActions>
      </Dialog>

      {/* Edit Product Modal */}
      <Dialog open={openEditModal} onClose={() => setOpenEditModal(false)} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 2.5 } }}>
        <DialogTitle sx={{ fontWeight: 800, color: '#172B30', borderBottom: '1px solid #E2E8F0' }}>
          Edit Product: {editingProduct?.name}
        </DialogTitle>
        <DialogContent dividers sx={{ p: 3 }}>
          {editError && (
            <Alert severity="error" sx={{ mb: 2.5, borderRadius: 2 }}>
              {editError}
            </Alert>
          )}

          <Box component="form" onSubmit={handleSaveEdit}>
            <Grid container spacing={2}>
              <Grid item xs={12} sm={7}>
                <TextField
                  fullWidth
                  size="small"
                  label="Product Title *"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={5}>
                <TextField
                  fullWidth
                  size="small"
                  disabled
                  label="SKU Code"
                  value={editingProduct?.sku || ''}
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                <TextField
                  fullWidth
                  size="small"
                  label="Brand Name"
                  value={editBrand}
                  onChange={(e) => setEditBrand(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                <TextField
                  fullWidth
                  size="small"
                  disabled
                  label="Subcategory & Category"
                  value={editingProduct?.subcategoryName ? `${editingProduct.subcategoryName} (${editingProduct.categoryName || seller?.categoryName || 'General'})` : (editingProduct?.categoryName || seller?.categoryName || 'General')}
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                <Box sx={{ display: 'flex', gap: 1 }}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Net Quantity"
                    type="text"
                    placeholder="e.g. 500, 1"
                    value={editNetQtyValue}
                    onChange={(e) => setEditNetQtyValue(sanitizeDecimalInput(e.target.value))}
                    inputProps={{ inputMode: 'decimal' }}
                  />
                  <TextField
                    select
                    size="small"
                    label="Unit"
                    value={editNetQtyUnit}
                    onChange={(e) => setEditNetQtyUnit(e.target.value)}
                    sx={{ minWidth: 86 }}
                  >
                    {NET_QUANTITY_UNITS.map((u) => (
                      <MenuItem key={u} value={u}>
                        {u}
                      </MenuItem>
                    ))}
                  </TextField>
                </Box>
              </Grid>
              <Grid item xs={12}>
                <SellerPricingSection
                  mrp={editMrp}
                  sellingPrice={editSellingPrice}
                  inwardPrice={editInwardPrice}
                  includeGstOnTop={editIncludeGstOnTop}
                  onMrpChange={setEditMrp}
                  onSellingPriceChange={setEditSellingPrice}
                  onInwardPriceChange={setEditInwardPrice}
                  onToggleGst={setEditIncludeGstOnTop}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Stock Inventory *"
                  type="text"
                  value={editStock}
                  onChange={(e) => setEditStock(sanitizeIntegerInput(e.target.value))}
                  inputProps={{ inputMode: 'numeric' }}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Low Stock Alert Threshold"
                  type="text"
                  value={editLowStockThreshold}
                  onChange={(e) => setEditLowStockThreshold(sanitizeIntegerInput(e.target.value))}
                  inputProps={{ inputMode: 'numeric' }}
                />
              </Grid>

              {/* Single Active / Inactive Switch */}
              <Grid item xs={12}>
                <Paper
                  elevation={0}
                  sx={{
                    p: 1.5,
                    bgcolor: editStatus === 'active' ? '#F0FDF4' : '#FEF2F2',
                    border: '1px solid',
                    borderColor: editStatus === 'active' ? '#BBF7D0' : '#FECACA',
                    borderRadius: 2,
                  }}
                >
                  <FormControlLabel
                    control={
                      <Switch
                        checked={editStatus === 'active'}
                        onChange={(e) => setEditStatus(e.target.checked ? 'active' : 'inactive')}
                        color="success"
                      />
                    }
                    label={
                      <Box>
                        <Typography variant="body2" fontWeight={800} color={editStatus === 'active' ? '#15803D' : '#B91C1C'}>
                          {editStatus === 'active' ? 'Active Product (Visible in Storefront)' : 'Inactive / Disabled (Hidden from Storefront)'}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {editStatus === 'active' ? 'Visible to customers' : 'Hidden from customers'}
                        </Typography>
                      </Box>
                    }
                  />
                </Paper>
              </Grid>

              {/* Images */}
              <Grid item xs={12}>
                <Box sx={{ mb: 1 }}>
                  <Typography variant="caption" fontWeight={800} color="#334155" sx={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Product Images (ImageKit CDN)
                  </Typography>
                </Box>
                <ProductImageUploader
                  images={editImages}
                  onChange={setEditImages}
                  uploadEndpoint="/seller/products/upload-images"
                  singleUploadEndpoint="/seller/products/upload-image"
                  onTitleSuggest={(suggestedTitle) => {
                    if (!editName.trim()) setEditName(suggestedTitle);
                  }}
                />
              </Grid>

              <Grid item xs={12}>
                <TextField
                  fullWidth
                  multiline
                  rows={3}
                  label="Short Description"
                  value={editShortDescription}
                  onChange={(e) => setEditShortDescription(e.target.value)}
                />
              </Grid>
              <Grid item xs={12}>
                <ProductVariantsEditor
                  baseSku={editingProduct?.sku || 'PRD'}
                  attributes={editAttributes}
                  onAttributesChange={setEditAttributes}
                  variants={editVariants}
                  onVariantsChange={setEditVariants}
                  productImages={editImages}
                  uploadEndpoint="/seller/products/upload-images"
                />
              </Grid>
            </Grid>
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2.5, borderTop: '1px solid #E2E8F0', justifyContent: 'space-between' }}>
          <Button variant="outlined" startIcon={<VisibilityIcon />} onClick={() => openSellerPreview('edit')} sx={{ fontWeight: 700 }}>
            Preview
          </Button>
          <Stack direction="row" spacing={1.5}>
            <Button onClick={() => setOpenEditModal(false)} color="inherit">
              Cancel
            </Button>
            <Button
              onClick={handleSaveEdit}
              variant="contained"
              disabled={isUpdating}
              startIcon={isUpdating ? <CircularProgress size={18} color="inherit" /> : null}
              sx={{ fontWeight: 700, bgcolor: '#FF7900', '&:hover': { bgcolor: '#E85D04' } }}
            >
              {isUpdating ? 'Saving Changes...' : 'Save Product Changes'}
            </Button>
          </Stack>
        </DialogActions>
      </Dialog>

      <ProductPreviewDialog
        open={Boolean(previewData)}
        onClose={() => setPreviewData(null)}
        product={previewData}
      />

      {/* Snackbar notification */}
      <Snackbar
        open={toast.open}
        autoHideDuration={4000}
        onClose={() => setToast({ ...toast, open: false })}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert
          onClose={() => setToast({ ...toast, open: false })}
          severity={toast.severity}
          variant="filled"
          sx={{ width: '100%', fontWeight: 700, borderRadius: 2 }}
        >
          {toast.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
