import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableRow,
  Typography,
} from '@mui/material';
import {
  Close as CloseIcon,
  FlashOn as BuyNowIcon,
  ShoppingCart as CartIcon,
  Visibility as VisibilityIcon,
} from '@mui/icons-material';
import type { KeyValueItem } from './ProductVariantsEditor';

export interface PreviewVariantItem {
  id?: string;
  sku: string;
  attributes: KeyValueItem[];
  specifications: KeyValueItem[];
  stock: number;
  mrpOverridePaise?: number | null;
  sellingPriceOverridePaise?: number | null;
  images?: string[];
}

export interface ProductPreviewData {
  name: string;
  sku: string;
  brand?: string;
  categoryName?: string;
  subcategoryName?: string;
  netQuantity?: string | null;
  shortDescription?: string;
  longDescription?: string;
  mrpPaise: number;
  sellingPricePaise: number;
  dealPricePaise?: number | null;
  stock: number;
  images: Array<{ id?: string; url: string; alt?: string }>;
  attributes: KeyValueItem[];
  variants: PreviewVariantItem[];
  isPublished?: boolean;
}

interface ProductPreviewDialogProps {
  open: boolean;
  onClose: () => void;
  product: ProductPreviewData | null;
}

const FALLBACK_IMAGE = 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&q=80';

export default function ProductPreviewDialog({ open, onClose, product }: ProductPreviewDialogProps) {
  const [selectedVariantIdx, setSelectedVariantIdx] = useState<number>(0);
  const [selectedImageIndex, setSelectedImageIndex] = useState<number>(0);

  useEffect(() => {
    if (!open || !product) return;
    if (product.variants.length > 0) {
      const firstInStockIdx = product.variants.findIndex((v) => v.stock > 0);
      setSelectedVariantIdx(firstInStockIdx >= 0 ? firstInStockIdx : 0);
    } else {
      setSelectedVariantIdx(0);
    }
    setSelectedImageIndex(0);
  }, [open, product]);

  const activeVariant =
    product && product.variants.length > 0
      ? product.variants[selectedVariantIdx] ?? product.variants[0]
      : null;

  const mergedSpecifications = useMemo(() => {
    if (!product) return [];
    const base = product.attributes ?? [];
    const variantSpecs = activeVariant?.specifications ?? [];
    const map = new Map<string, KeyValueItem>();
    for (const item of base) {
      if (item.key.trim()) map.set(item.key.trim().toLowerCase(), item);
    }
    for (const item of variantSpecs) {
      if (item.key.trim()) map.set(item.key.trim().toLowerCase(), item);
    }
    return Array.from(map.values());
  }, [product, activeVariant]);

  if (!product) return null;

  const baseImages = product.images.length > 0 ? product.images : [{ id: 'fallback', url: FALLBACK_IMAGE, alt: product.name }];
  const galleryImages =
    activeVariant?.images && activeVariant.images.length > 0
      ? [
          ...activeVariant.images.map((url, idx) => ({ id: `var-${idx}`, url, alt: product.name })),
          ...baseImages.filter((img) => !activeVariant.images!.includes(img.url)),
        ]
      : baseImages;

  const baseApplicable =
    product.dealPricePaise && product.dealPricePaise > 0 && product.dealPricePaise < product.sellingPricePaise
      ? product.dealPricePaise
      : product.sellingPricePaise;
  const applicablePrice = activeVariant?.sellingPriceOverridePaise ?? baseApplicable;
  const mrp = activeVariant?.mrpOverridePaise ?? product.mrpPaise;
  const hasDiscount = mrp > applicablePrice && applicablePrice > 0;
  const savingsAmount = hasDiscount ? mrp - applicablePrice : 0;
  const savingsPercent = hasDiscount ? Math.round((savingsAmount / mrp) * 100) : 0;
  const isDeal = Boolean(!activeVariant?.sellingPriceOverridePaise && product.dealPricePaise && product.dealPricePaise > 0);
  const activeStock = activeVariant ? activeVariant.stock : product.stock;
  const isOutOfStock = activeStock <= 0;
  const activeSku = activeVariant?.sku || product.sku || 'SKU-PREVIEW';

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth PaperProps={{ sx: { borderRadius: '10px' } }}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: 1.5, px: 3, borderBottom: '1px solid #e2e8f0' }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <VisibilityIcon sx={{ color: '#FF7900' }} />
          <Typography variant="h6" fontWeight={800}>
            Storefront Product Preview
          </Typography>
          <Chip
            size="small"
            label={product.isPublished === false ? 'Draft / Inactive' : 'Live View'}
            color={product.isPublished === false ? 'default' : 'success'}
            sx={{ fontWeight: 700, fontSize: 11 }}
          />
        </Stack>
        <IconButton size="small" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ p: 3, bgcolor: '#ffffff' }}>
        <Alert severity="info" sx={{ mb: 2.5, borderRadius: '6px' }}>
          Previewing how <strong>{product.name || 'this product'}</strong> will appear to customers on the storefront.
          {product.variants.length > 0 && ' Click any variant chip below to preview its price, stock, images, and specifications.'}
        </Alert>

        {/* Breadcrumbs */}
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2, fontWeight: 600 }}>
          Home {product.categoryName ? `› ${product.categoryName}` : ''}
          {product.subcategoryName ? ` › ${product.subcategoryName}` : ''}
          {` › ${product.name || 'Untitled Product'}`}
        </Typography>

        <Grid container spacing={4}>
          {/* Left: Gallery */}
          <Grid item xs={12} md={5}>
            <Box
              sx={{
                position: 'relative',
                width: '100%',
                pt: '100%',
                bgcolor: '#f1f5f9',
                borderRadius: '8px',
                overflow: 'hidden',
                border: '1px solid #e2e8f0',
              }}
            >
              <Box
                component="img"
                src={galleryImages[selectedImageIndex]?.url || galleryImages[0]?.url}
                alt={product.name || 'Product Preview'}
                sx={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  filter: isOutOfStock ? 'grayscale(70%) opacity(0.75)' : 'none',
                }}
              />
              {isOutOfStock && (
                <Box
                  sx={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bgcolor: 'rgba(15, 23, 42, 0.45)',
                  }}
                >
                  <Chip
                    label="OUT OF STOCK"
                    sx={{ bgcolor: 'rgba(15, 23, 42, 0.95)', color: '#fff', fontWeight: 900 }}
                  />
                </Box>
              )}
            </Box>

            {galleryImages.length > 1 && (
              <Stack direction="row" spacing={1} sx={{ mt: 1.5, overflowX: 'auto', pb: 0.5 }}>
                {galleryImages.map((img, idx) => (
                  <Box
                    key={img.id || idx}
                    onClick={() => setSelectedImageIndex(idx)}
                    sx={{
                      width: 60,
                      height: 60,
                      flexShrink: 0,
                      borderRadius: '6px',
                      overflow: 'hidden',
                      cursor: 'pointer',
                      border: selectedImageIndex === idx ? '2px solid #FF7900' : '1px solid #cbd5e1',
                    }}
                  >
                    <img src={img.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </Box>
                ))}
              </Stack>
            )}
          </Grid>

          {/* Right: Info */}
          <Grid item xs={12} md={7}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }} flexWrap="wrap">
              {product.brand && (
                <Chip size="small" label={product.brand} sx={{ fontWeight: 800, bgcolor: '#fff7ed', color: '#ea580c' }} />
              )}
              {product.categoryName && (
                <Chip size="small" variant="outlined" label={product.categoryName} sx={{ fontWeight: 700 }} />
              )}
            </Stack>

            <Typography variant="h5" fontWeight={900} sx={{ color: '#0f172a', mb: 1 }}>
              {product.name || 'Untitled Product'}
            </Typography>

            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: 2.5 }} flexWrap="wrap">
              <Typography variant="caption" color="text.secondary" fontWeight={700}>
                SKU: {activeSku}
              </Typography>
              {product.netQuantity && (
                <>
                  <Typography variant="caption" color="text.secondary">·</Typography>
                  <Typography variant="caption" color="text.secondary" fontWeight={700}>
                    Net Qty: {product.netQuantity}
                  </Typography>
                </>
              )}
              <Typography variant="caption" color="text.secondary">·</Typography>
              <Typography variant="caption" color={activeStock > 0 ? '#16a34a' : '#dc2626'} fontWeight={800}>
                {activeStock > 0 ? `Verified In-Stock (${activeStock})` : 'Out of Stock'}
              </Typography>
            </Stack>

            {/* Pricing Banner */}
            <Paper elevation={0} sx={{ p: 2.5, mb: 2.5, borderRadius: '8px', bgcolor: '#F5F6F7', border: '1px solid #E5E7EB' }}>
              <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.5, flexWrap: 'wrap' }}>
                <Typography variant="h4" fontWeight={900} sx={{ color: isDeal ? '#D92D20' : '#172B30' }}>
                  ₹{(applicablePrice / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </Typography>
                <Chip
                  label="Incl. GST"
                  size="small"
                  sx={{ bgcolor: 'rgba(22, 163, 74, 0.12)', color: '#16a34a', fontWeight: 800, fontSize: '0.72rem' }}
                />
                {hasDiscount && (
                  <Typography variant="body1" sx={{ color: '#94a3b8', textDecoration: 'line-through', fontWeight: 600 }}>
                    MRP ₹{(mrp / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </Typography>
                )}
                {hasDiscount && (
                  <Chip
                    label={`Save ₹${(savingsAmount / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })} (${savingsPercent}%)`}
                    size="small"
                    sx={{ bgcolor: '#FEE4E2', color: '#D92D20', fontWeight: 800 }}
                  />
                )}
              </Box>
              <Typography variant="caption" sx={{ color: '#64748b', display: 'block', mt: 0.75 }}>
                Inclusive of all taxes (Incl. GST) · Official GST invoice automatically provided
              </Typography>
            </Paper>

            {/* Description */}
            {(product.shortDescription || product.longDescription) && (
              <Typography variant="body2" sx={{ color: '#374151', lineHeight: 1.7, mb: 2.5, whiteSpace: 'pre-line' }}>
                {product.shortDescription || product.longDescription}
              </Typography>
            )}

            {/* Interactive Variants Selector */}
            {product.variants.length > 0 && (
              <Box sx={{ mb: 2.5 }}>
                <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1, color: '#172B30' }}>
                  Select Option / Variant:
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  {product.variants.map((v, idx) => {
                    const isSelected = selectedVariantIdx === idx;
                    const attrStr = v.attributes.map((a) => a.value.trim()).filter(Boolean).join(' · ');
                    const vOut = v.stock <= 0;
                    return (
                      <Chip
                        key={v.id || idx}
                        label={`${attrStr || v.sku}${vOut ? ' (Out of stock)' : ''}`}
                        onClick={() => {
                          setSelectedVariantIdx(idx);
                          setSelectedImageIndex(0);
                        }}
                        variant={isSelected ? 'filled' : 'outlined'}
                        sx={{
                          fontWeight: 700,
                          borderRadius: '6px',
                          py: 2,
                          px: 1,
                          opacity: vOut && !isSelected ? 0.6 : 1,
                          bgcolor: isSelected ? '#FF7900 !important' : 'transparent',
                          color: isSelected ? '#fff !important' : '#172B30',
                          borderColor: isSelected ? '#FF7900' : '#E5E7EB',
                        }}
                      />
                    );
                  })}
                </Stack>
              </Box>
            )}

            {/* Preview CTA Buttons */}
            <Stack direction="row" spacing={1.5} sx={{ mb: 3 }}>
              <Button
                variant="contained"
                startIcon={<CartIcon />}
                disabled={isOutOfStock}
                sx={{ flex: 1, bgcolor: '#FF7900', '&:hover': { bgcolor: '#e56d00' }, fontWeight: 800, py: 1.25 }}
              >
                {isOutOfStock ? 'Out of Stock' : 'Add to Bag'}
              </Button>
              <Button
                variant="outlined"
                startIcon={<BuyNowIcon />}
                disabled={isOutOfStock}
                sx={{ flex: 1, fontWeight: 800, py: 1.25, borderColor: '#172B30', color: '#172B30' }}
              >
                Buy Now
              </Button>
            </Stack>

            {/* Long Description if both short & long exist */}
            {product.shortDescription && product.longDescription && (
              <>
                <Divider sx={{ my: 2 }} />
                <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 0.75 }}>
                  Product Details
                </Typography>
                <Typography variant="body2" sx={{ color: '#475569', lineHeight: 1.7, mb: 2, whiteSpace: 'pre-line' }}>
                  {product.longDescription}
                </Typography>
              </>
            )}

            {/* Specifications Table */}
            {mergedSpecifications.length > 0 && (
              <Box sx={{ mt: 2 }}>
                <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: 1.25 }}>
                  <Typography variant="subtitle1" fontWeight={800}>
                    Specifications & Details
                  </Typography>
                  {activeVariant && (
                    <Chip
                      size="small"
                      label={activeVariant.attributes.map((a) => a.value.trim()).filter(Boolean).join(' · ') || activeVariant.sku}
                      sx={{ fontWeight: 700, bgcolor: '#fff7ed', color: '#FF7900' }}
                    />
                  )}
                </Stack>
                <Paper elevation={0} sx={{ borderRadius: '8px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                  <Table size="small">
                    <TableBody>
                      {mergedSpecifications.map((spec, idx) => (
                        <TableRow key={`${spec.key}-${idx}`} sx={{ '&:nth-of-type(odd)': { bgcolor: '#f8fafc' } }}>
                          <TableCell sx={{ fontWeight: 700, width: '40%', color: '#64748b' }}>{spec.key}</TableCell>
                          <TableCell sx={{ fontWeight: 600 }}>{spec.value}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Paper>
              </Box>
            )}
          </Grid>
        </Grid>
      </DialogContent>

      <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid #e2e8f0' }}>
        <Button onClick={onClose} variant="contained" sx={{ fontWeight: 700 }}>
          Close Preview
        </Button>
      </DialogActions>
    </Dialog>
  );
}
