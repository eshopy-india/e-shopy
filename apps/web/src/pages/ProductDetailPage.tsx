import { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate, Link as RouterLink } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Box, Container, Grid, Typography, Button, Chip,
  CircularProgress, Paper, Stack, IconButton,
  Table, TableBody, TableCell, TableRow, Alert, useMediaQuery, useTheme,
} from '@mui/material';
import {
  ShoppingCart as CartIcon,
  FlashOn as BuyNowIcon,
  FavoriteBorder as WishlistIcon,
  Favorite as WishlistFilledIcon,
  Add as AddIcon,
  Remove as RemoveIcon,
  LocalShipping as ShippingIcon,
  Shield as WarrantyIcon,
  Autorenew as ReturnIcon,
  CheckCircle as CheckCircleIcon,
} from '@mui/icons-material';
import api from '../api/client';
import { useCartStore } from '../store/cart.store';
import PageBreadcrumbs from '../components/PageBreadcrumbs';
import type { PublicProduct, ProductVariant } from '@ornate/types';


export default function ProductDetailPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const theme = useTheme();
  const isLight = theme.palette.mode === 'light';
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const addItem = useCartStore((s) => s.addItem);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const cartItems = useCartStore((s) => s.items);

  const [selectedVariant, setSelectedVariant] = useState<ProductVariant | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [isWishlisted, setIsWishlisted] = useState(false);
  const [addedNotice, setAddedNotice] = useState(false);

  const { data: apiProduct, isLoading } = useQuery<PublicProduct>({
    queryKey: ['product-detail', slug],
    queryFn: async () => {
      const { data } = await api.get(`/products/${slug}`);
      return data.data as PublicProduct;
    },
    enabled: Boolean(slug),
  });

  const product = apiProduct;

  useEffect(() => {
    if (product?.variants && product.variants.length > 0) {
      const firstInStock = product.variants.find((v) => (v.stock ?? 0) > 0) ?? product.variants[0];
      setSelectedVariant(firstInStock);
      setSelectedImageIndex(0);
    } else {
      setSelectedVariant(null);
    }
  }, [product?.id]);

  const mergedSpecifications = useMemo(() => {
    const base = product?.attributes ?? [];
    const variantSpecs = selectedVariant?.specifications ?? [];
    if (base.length === 0 && variantSpecs.length === 0) return [];
    const map = new Map<string, { key: string; value: string }>();
    for (const item of base) {
      if (item?.key) map.set(item.key.trim().toLowerCase(), { key: item.key, value: item.value });
    }
    for (const item of variantSpecs) {
      if (item?.key) map.set(item.key.trim().toLowerCase(), { key: item.key, value: item.value });
    }
    return Array.from(map.values());
  }, [product?.attributes, selectedVariant]);

  if (isLoading && !product) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 16 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (!product) {
    return (
      <Container maxWidth="md" sx={{ py: 12, textAlign: 'center' }}>
        <Typography variant="h5" fontWeight={800} sx={{ mb: 2 }}>Product Not Found</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 4 }}>
          The product you are looking for does not exist or may have been unlisted.
        </Typography>
        <Button variant="contained" component={RouterLink} to="/" sx={{ borderRadius: '6px', px: 4 }}>
          Back to Storefront
        </Button>
      </Container>
    );
  }

  const applicablePrice = selectedVariant?.sellingPriceOverride ?? product.pricing?.applicablePrice ?? product.pricing?.sellingPrice ?? 0;
  const mrp = selectedVariant?.mrpOverride ?? product.pricing?.mrp ?? applicablePrice;
  const hasDiscount = mrp > applicablePrice;
  const savingsPercent = hasDiscount ? Math.round(((mrp - applicablePrice) / mrp) * 100) : 0;
  const savingsAmount = mrp - applicablePrice;
  const isDeal = product.pricing?.dealActive;
  const activeStock = selectedVariant ? (selectedVariant.stock ?? 0) : (product.stock ?? 0);
  const isOutOfStock = activeStock <= 0;
  const activeCartQty =
    cartItems.find(
      (i) => i.productId === product.id && (i.variantId ?? null) === (selectedVariant?.id ?? null),
    )?.quantity ?? 0;

  const sortedProductImages = product.images?.length
    ? [...product.images].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    : [{ id: 'default', url: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&q=80', order: 0 }];

  const images =
    selectedVariant?.images && selectedVariant.images.length > 0
      ? [
          ...selectedVariant.images.map((url, idx) => ({ id: `var-${selectedVariant.id}-${idx}`, url, order: idx })),
          ...sortedProductImages.filter((img) => !selectedVariant.images!.includes(img.url)),
        ]
      : sortedProductImages;

  const handleAddToCart = () => {
    if (isOutOfStock) return;
    addItem({
      productId: product.id,
      variantId: selectedVariant?.id || null,
      productName: selectedVariant ? `${product.name} (${selectedVariant.sku})` : product.name,
      productSlug: product.slug,
      productImage: images[0]?.url,
      sku: selectedVariant ? selectedVariant.sku : product.sku,
      quantity,
      unitApplicablePrice: applicablePrice,
      unitMrp: mrp,
    });
    setAddedNotice(true);
    setTimeout(() => setAddedNotice(false), 2500);
  };

  const handleBuyNow = () => {
    if (isOutOfStock) return;
    handleAddToCart();
    navigate('/checkout');
  };

  return (
    <Box sx={{ pb: { xs: 12, md: 8 } }}>
      <Container maxWidth="lg" sx={{ py: { xs: 2.5, md: 4 } }}>
        {/* Breadcrumbs */}
        <PageBreadcrumbs
          items={[
            { label: 'Home', to: '/' },
            {
              label: product.categoryName || 'Products',
              to: (product as any).categorySlug
                ? `/categories/${(product as any).categorySlug}`
                : '/search',
            },
            { label: product.name },
          ]}
          sx={{ mb: 3 }}
        />

        {addedNotice && (
          <Alert
            icon={<CheckCircleIcon fontSize="inherit" />}
            severity="success"
            sx={{ mb: 3, borderRadius: '6px', fontWeight: 700 }}
          >
            Successfully added to your shopping bag!
          </Alert>
        )}

        <Grid container spacing={{ xs: 3, md: 6 }}>
          {/* ---- Left Column: Image Gallery ---- */}
          <Grid item xs={12} md={6}>
            <Box sx={{ position: 'sticky', top: 90 }}>
              {/* Main Image Stage */}
              <Box
                sx={{
                  position: 'relative',
                  width: '100%',
                  pt: '100%',
                  bgcolor: '#f1f5f9',
                  borderRadius: '8px',
                  overflow: 'hidden',
                  border: '1px solid #e2e8f0',
                  boxShadow: '0 8px 30px -10px rgba(0,0,0,0.06)',
                }}
              >
                <Box
                  component="img"
                  src={images[selectedImageIndex]?.url}
                  alt={product.name}
                  sx={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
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
                      backdropFilter: 'blur(2px)',
                      zIndex: 1,
                    }}
                  >
                    <Chip
                      label="OUT OF STOCK"
                      sx={{
                        bgcolor: 'rgba(15, 23, 42, 0.95)',
                        color: '#ffffff',
                        fontWeight: 900,
                        fontSize: '0.95rem',
                        letterSpacing: '0.08em',
                        py: 1,
                        px: 2,
                        borderRadius: '8px',
                        border: '1px solid rgba(255, 255, 255, 0.25)',
                        boxShadow: '0 6px 20px rgba(0, 0, 0, 0.4)',
                      }}
                    />
                  </Box>
                )}

                {/* Badges on Gallery */}
                <Stack direction="row" spacing={1} sx={{ position: 'absolute', top: 16, left: 16, zIndex: 2 }}>
                  {isOutOfStock ? (
                    <Chip
                      label="OUT OF STOCK"
                      sx={{ bgcolor: '#dc2626', color: 'white', fontWeight: 900, fontSize: '0.75rem', borderRadius: 1 }}
                    />
                  ) : (
                    <>
                      {hasDiscount && (
                        <Chip
                          label={`${savingsPercent}% OFF`}
                          sx={{ bgcolor: '#D92D20', color: 'white', fontWeight: 800, fontSize: '0.75rem' }}
                        />
                      )}
                      {isDeal && (
                        <Chip
                          label="SPECIAL DEAL"
                          sx={{ bgcolor: '#FF7900', color: 'white', fontWeight: 800, fontSize: '0.75rem', borderRadius: 1 }}
                        />
                      )}
                    </>
                  )}
                </Stack>

                <IconButton
                  onClick={() => setIsWishlisted(!isWishlisted)}
                  sx={{
                    position: 'absolute',
                    top: 16,
                    right: 16,
                    bgcolor: isLight ? 'rgba(255,255,255,0.9)' : 'rgba(15, 23, 42, 0.85)',
                    backdropFilter: 'blur(8px)',
                    color: isWishlisted ? '#D92D20' : (isLight ? '#64748B' : '#94A3B8'),
                    '&:hover': { bgcolor: isLight ? 'white' : '#1E293B' },
                  }}
                >
                  {isWishlisted ? <WishlistFilledIcon /> : <WishlistIcon />}
                </IconButton>
              </Box>

              {/* Thumbnails Row */}
              {images.length > 1 && (
                <Stack direction="row" spacing={1.5} sx={{ mt: 2, overflowX: 'auto', pb: 1 }}>
                  {images.map((img, idx) => (
                    <Box
                      key={img.id || idx}
                      onClick={() => setSelectedImageIndex(idx)}
                      sx={{
                        width: 72,
                        height: 72,
                        borderRadius: 2,
                        overflow: 'hidden',
                        cursor: 'pointer',
                        border: '2px solid',
                        borderColor: selectedImageIndex === idx ? '#FF7900' : 'transparent',
                        opacity: selectedImageIndex === idx ? 1 : 0.65,
                        transition: 'all 0.2s',
                        flexShrink: 0,
                        '&:hover': { opacity: 1 },
                      }}
                    >
                      <Box component="img" src={img.url} alt={`Thumb ${idx}`} sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </Box>
                  ))}
                </Stack>
              )}
            </Box>
          </Grid>

          {/* ---- Right Column: Product Info & Purchase ---- */}
          <Grid item xs={12} md={6}>
            <Box>
              {/* Brand & Stock Pill */}
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                <Typography variant="overline" sx={{ color: '#FF7900', fontWeight: 800, letterSpacing: '0.08em' }}>
                  {product.brand || 'PREMIUM COLLECTION'}
                </Typography>
                <Chip
                  label={product.stock > 0 ? `In Stock (${product.stock} units)` : 'Out of Stock'}
                  size="small"
                  sx={{
                    bgcolor: product.stock > 0 ? (isLight ? '#dcfce7' : 'rgba(21, 128, 61, 0.25)') : (isLight ? '#fee2e2' : 'rgba(185, 28, 28, 0.25)'),
                    color: product.stock > 0 ? (isLight ? '#15803d' : '#4ade80') : (isLight ? '#b91c1c' : '#f87171'),
                    fontWeight: 800,
                  }}
                />
              </Box>

              {/* Title */}
              <Typography
                variant="h4"
                component="h1"
                sx={{
                  fontWeight: 900,
                  letterSpacing: '-0.03em',
                  color: isLight ? '#172B30' : '#F8FAFC',
                  lineHeight: 1.25,
                  mb: 1.5,
                  fontSize: { xs: '1.5rem', sm: '2rem', md: '2.25rem' },
                }}
              >
                {product.name}
              </Typography>

              {/* SKU & Availability */}
              <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" sx={{ mb: 3 }}>
                <Typography variant="caption" color="text.secondary" fontWeight={600}>
                  SKU: {selectedVariant ? selectedVariant.sku : product.sku}
                </Typography>
                {product.netQuantity && (
                  <>
                    <Typography variant="caption" color="text.secondary">·</Typography>
                    <Chip
                      label={`Net Qty: ${product.netQuantity}`}
                      size="small"
                      sx={{
                        height: 22,
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        bgcolor: isLight ? '#FFF7ED' : 'rgba(255, 121, 0, 0.16)',
                        color: '#FF7900',
                        border: '1px solid rgba(255, 121, 0, 0.3)',
                      }}
                    />
                  </>
                )}
                <Typography variant="caption" color="text.secondary">·</Typography>
                <Typography variant="caption" color={activeStock > 0 ? '#16a34a' : '#dc2626'} fontWeight={700}>
                  {activeStock > 0 ? `Verified In-Stock (${activeStock})` : 'Out of Stock'}
                </Typography>
              </Stack>

              {/* 4-Tier Pricing Banner */}
              <Paper
                elevation={0}
                sx={{
                  p: 3,
                  mb: 3.5,
                  borderRadius: '8px',
                  bgcolor: isLight ? '#F5F6F7' : 'rgba(255, 255, 255, 0.04)',
                  border: `1px solid ${isLight ? '#E5E7EB' : 'rgba(255, 255, 255, 0.08)'}`,
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 2, flexWrap: 'wrap' }}>
                  <Typography variant="h3" fontWeight={900} sx={{ color: isDeal ? '#D92D20' : (isLight ? '#172B30' : '#F8FAFC'), letterSpacing: '-0.03em' }}>
                    ₹{(applicablePrice / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </Typography>

                  <Chip
                    label="Incl. GST"
                    size="small"
                    sx={{ bgcolor: 'rgba(22, 163, 74, 0.12)', color: '#16a34a', fontWeight: 800, fontSize: '0.72rem', height: 24 }}
                  />

                  {hasDiscount && (
                    <Typography
                      variant="h6"
                      sx={{ color: '#94a3b8', textDecoration: 'line-through', fontWeight: 500 }}
                    >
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
                <Typography variant="caption" sx={{ color: '#64748b', display: 'block', mt: 1 }}>
                  Inclusive of all taxes (Incl. GST) · Official GST invoice automatically provided with warranty
                </Typography>
              </Paper>

              {/* Short Description */}
              <Typography variant="body1" sx={{ color: isLight ? '#374151' : '#94A3B8', lineHeight: 1.7, mb: 3.5 }}>
                {product.shortDescription || product.longDescription}
              </Typography>

              {/* Variants Selector */}
              {product.variants && product.variants.length > 0 && (
                <Box sx={{ mb: 3.5 }}>
                  <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.5, color: isLight ? '#172B30' : '#F8FAFC' }}>
                    Select Option / Variant:
                  </Typography>
                  <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {product.variants.map((v) => {
                      const isSelected = selectedVariant?.id === v.id;
                      const attrStr = v.attributes.map((a) => a.value).join(' · ');
                      const vOutOfStock = (v.stock ?? 0) <= 0;
                      return (
                        <Chip
                          key={v.id}
                          label={`${attrStr || v.sku}${vOutOfStock ? ' (Out of stock)' : ''}`}
                          onClick={() => {
                            setSelectedVariant(v);
                            setSelectedImageIndex(0);
                          }}
                          variant={isSelected ? 'filled' : 'outlined'}
                          sx={{
                            fontWeight: 700,
                            borderRadius: '6px',
                            py: 2,
                            px: 1,
                            opacity: vOutOfStock && !isSelected ? 0.6 : 1,
                            bgcolor: isSelected ? '#FF7900 !important' : 'transparent',
                            color: isSelected ? 'white !important' : (isLight ? '#172B30' : '#F8FAFC'),
                            borderColor: isSelected ? '#FF7900' : (isLight ? '#E5E7EB' : 'rgba(255, 255, 255, 0.15)'),
                          }}
                        />
                      );
                    })}
                  </Stack>
                </Box>
              )}

              {/* Quantity Selector & Desktop Actions */}
              {!isMobile && (
                <Box sx={{ mb: 4 }}>
                  <Stack direction="row" spacing={3} alignItems="center" sx={{ mb: 3 }}>
                    <Typography variant="subtitle2" fontWeight={800} sx={{ color: isLight ? '#172B30' : '#F8FAFC' }}>Quantity:</Typography>
                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        border: `1px solid ${isLight ? '#E5E7EB' : 'rgba(255, 255, 255, 0.15)'}`,
                        borderRadius: '6px',
                        bgcolor: 'background.paper',
                      }}
                    >
                      <IconButton size="small" disabled={isOutOfStock || quantity <= 1} onClick={() => setQuantity(Math.max(1, quantity - 1))}>
                        <RemoveIcon fontSize="small" />
                      </IconButton>
                      <Typography sx={{ px: 2, fontWeight: 800 }}>{quantity}</Typography>
                      <IconButton size="small" disabled={isOutOfStock || quantity >= product.stock} onClick={() => setQuantity(quantity + 1)}>
                        <AddIcon fontSize="small" />
                      </IconButton>
                    </Box>
                  </Stack>

                  <Stack direction="row" spacing={2}>
                    {activeCartQty > 0 && !isOutOfStock ? (
                      <Box
                        sx={{
                          flex: 1,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          borderRadius: 1,
                          border: '1.5px solid #FF7900',
                          bgcolor: isLight ? 'rgba(255, 121, 0, 0.08)' : 'rgba(255, 121, 0, 0.16)',
                          px: 1,
                        }}
                      >
                        <IconButton
                          size="small"
                          aria-label="Decrease quantity"
                          onClick={() =>
                            updateQuantity(product.id, selectedVariant?.id || null, activeCartQty - 1)
                          }
                          sx={{ color: '#FF7900' }}
                        >
                          <RemoveIcon fontSize="small" />
                        </IconButton>
                        <Typography sx={{ fontWeight: 900, fontVariantNumeric: 'tabular-nums', color: '#FF7900' }}>
                          {activeCartQty} in Bag
                        </Typography>
                        <IconButton
                          size="small"
                          aria-label="Increase quantity"
                          disabled={activeCartQty >= product.stock}
                          onClick={() =>
                            updateQuantity(product.id, selectedVariant?.id || null, activeCartQty + 1)
                          }
                          sx={{ color: '#FF7900' }}
                        >
                          <AddIcon fontSize="small" />
                        </IconButton>
                      </Box>
                    ) : (
                      <Button
                        variant="outlined"
                        size="large"
                        fullWidth
                        disabled={isOutOfStock}
                        startIcon={isOutOfStock ? undefined : <CartIcon />}
                        onClick={handleAddToCart}
                        sx={{
                          borderColor: isOutOfStock ? '#cbd5e1 !important' : (isLight ? '#172B30' : 'rgba(255, 255, 255, 0.3)'),
                          color: isOutOfStock ? '#94a3b8 !important' : (isLight ? '#172B30' : '#FFFFFF'),
                          bgcolor: isOutOfStock ? '#f1f5f9 !important' : 'transparent',
                          cursor: isOutOfStock ? 'not-allowed' : 'pointer',
                          py: 1.5,
                          borderRadius: 1,
                          fontWeight: 700,
                          fontSize: '0.95rem',
                          '&:hover': {
                            borderColor: isOutOfStock ? '#cbd5e1 !important' : '#FF7900',
                            color: isOutOfStock ? '#94a3b8 !important' : '#FF7900',
                            bgcolor: isOutOfStock ? '#f1f5f9 !important' : (isLight ? 'rgba(255, 121, 0, 0.04)' : 'rgba(255, 121, 0, 0.1)'),
                          },
                        }}
                      >
                        {isOutOfStock ? 'Out of Stock' : 'Add to Shopping Bag'}
                      </Button>
                    )}
                    <Button
                      variant="contained"
                      size="large"
                      fullWidth
                      disabled={isOutOfStock}
                      startIcon={isOutOfStock ? undefined : <BuyNowIcon />}
                      onClick={handleBuyNow}
                      sx={{
                        bgcolor: isOutOfStock ? '#e2e8f0 !important' : '#FF7900',
                        color: isOutOfStock ? '#94a3b8 !important' : '#FFFFFF',
                        border: isOutOfStock ? '1px solid #cbd5e1' : 'none',
                        cursor: isOutOfStock ? 'not-allowed' : 'pointer',
                        py: 1.5,
                        borderRadius: 1,
                        fontWeight: 700,
                        fontSize: '0.95rem',
                        '&:hover': { bgcolor: isOutOfStock ? '#e2e8f0 !important' : '#E85D04' },
                      }}
                    >
                      {isOutOfStock ? 'Sold Out' : 'Buy Now'}
                    </Button>
                  </Stack>
                </Box>
              )}

              {/* Trust Value Cards */}
              <Paper elevation={0} sx={{ p: 2.5, borderRadius: '8px', bgcolor: isLight ? '#F5F6F7' : 'rgba(255, 255, 255, 0.04)', border: `1px solid ${isLight ? '#E5E7EB' : 'rgba(255, 255, 255, 0.08)'}`, mb: 4 }}>
                <Grid container spacing={2}>
                  <Grid item xs={4}>
                    <Stack spacing={0.5} alignItems="center" textAlign="center">
                      <ShippingIcon sx={{ color: '#FF7900', fontSize: 24 }} />
                      <Typography variant="caption" fontWeight={800} sx={{ color: isLight ? '#172B30' : '#F8FAFC' }}>Free Express Delivery</Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>Above ₹500</Typography>
                    </Stack>
                  </Grid>
                  <Grid item xs={4}>
                    <Stack spacing={0.5} alignItems="center" textAlign="center">
                      <WarrantyIcon sx={{ color: '#10B981', fontSize: 24 }} />
                      <Typography variant="caption" fontWeight={800} sx={{ color: isLight ? '#172B30' : '#F8FAFC' }}>Verified Warranty</Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>Official Guarantee</Typography>
                    </Stack>
                  </Grid>
                  <Grid item xs={4}>
                    <Stack spacing={0.5} alignItems="center" textAlign="center">
                      <ReturnIcon sx={{ color: '#F59E0B', fontSize: 24 }} />
                      <Typography variant="caption" fontWeight={800} sx={{ color: isLight ? '#172B30' : '#F8FAFC' }}>7-Day Returns</Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>Hassle-Free</Typography>
                    </Stack>
                  </Grid>
                </Grid>
              </Paper>

              {/* Specifications Table */}
              {mergedSpecifications.length > 0 && (
                <Box sx={{ mt: 4 }}>
                  <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: 2 }}>
                    <Typography variant="h6" fontWeight={800}>Specifications & Details</Typography>
                    {selectedVariant && (
                      <Chip
                        size="small"
                        label={selectedVariant.attributes.map((a) => a.value).join(' · ') || selectedVariant.sku}
                        sx={{ fontWeight: 700, bgcolor: isLight ? '#fff7ed' : 'rgba(255, 121, 0, 0.15)', color: '#FF7900' }}
                      />
                    )}
                  </Stack>
                  <Paper elevation={0} sx={{ borderRadius: '8px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                    <Table size="small">
                      <TableBody>
                        {mergedSpecifications.map((attr, idx) => (
                          <TableRow key={`${attr.key}-${idx}`} sx={{ '&:nth-of-type(odd)': { bgcolor: '#f8fafc' } }}>
                            <TableCell sx={{ fontWeight: 700, width: '40%', color: '#64748b' }}>{attr.key}</TableCell>
                            <TableCell sx={{ fontWeight: 600 }}>{attr.value}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Paper>
                </Box>
              )}
            </Box>
          </Grid>
        </Grid>
      </Container>

      {/* ---- Mobile Native Sticky Purchase Bar (Amazon / Nike / ASOS app style) ---- */}
      {isMobile && (
        <Paper
          elevation={12}
          sx={{
            position: 'fixed',
            bottom: 'calc(60px + env(safe-area-inset-bottom, 0px))', // Above bottom nav dock
            left: 0,
            right: 0,
            zIndex: 1050,
            p: 1.5,
            px: 2,
            bgcolor: isLight ? 'rgba(255, 255, 255, 0.98)' : 'rgba(15, 23, 42, 0.98)',
            backdropFilter: 'blur(16px)',
            borderTop: `1px solid ${isLight ? '#E5E7EB' : 'rgba(255, 255, 255, 0.08)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1.5,
          }}
        >
          <Box>
            <Typography variant="caption" color="text.secondary" fontWeight={700}>FINAL PRICE (INCL. GST)</Typography>
            <Typography variant="h6" fontWeight={900} sx={{ color: isDeal ? '#D92D20' : (isLight ? '#172B30' : '#F8FAFC'), lineHeight: 1.1 }}>
              ₹{(applicablePrice / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </Typography>
          </Box>

          <Stack direction="row" spacing={1} sx={{ flex: 1, justifyContent: 'flex-end' }}>
            {activeCartQty > 0 && !isOutOfStock ? (
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  borderRadius: 1,
                  border: '1.5px solid #FF7900',
                  bgcolor: isLight ? 'rgba(255, 121, 0, 0.08)' : 'rgba(255, 121, 0, 0.18)',
                  px: 0.25,
                }}
              >
                <IconButton
                  size="small"
                  aria-label="Decrease quantity"
                  onClick={() =>
                    updateQuantity(product.id, selectedVariant?.id || null, activeCartQty - 1)
                  }
                  sx={{ color: '#FF7900', p: 0.6 }}
                >
                  <RemoveIcon sx={{ fontSize: 17 }} />
                </IconButton>
                <Typography
                  sx={{
                    px: 1,
                    fontWeight: 900,
                    fontSize: '0.85rem',
                    fontVariantNumeric: 'tabular-nums',
                    color: '#FF7900',
                  }}
                >
                  {activeCartQty}
                </Typography>
                <IconButton
                  size="small"
                  aria-label="Increase quantity"
                  disabled={activeCartQty >= product.stock}
                  onClick={() =>
                    updateQuantity(product.id, selectedVariant?.id || null, activeCartQty + 1)
                  }
                  sx={{ color: '#FF7900', p: 0.6 }}
                >
                  <AddIcon sx={{ fontSize: 17 }} />
                </IconButton>
              </Box>
            ) : (
              <Button
                variant="outlined"
                size="small"
                disabled={isOutOfStock}
                onClick={handleAddToCart}
                sx={{
                  py: 0.75,
                  px: 2,
                  borderRadius: 1,
                  fontWeight: 700,
                  color: isOutOfStock ? '#94a3b8 !important' : (isLight ? '#172B30' : '#FFFFFF'),
                  borderColor: isOutOfStock ? '#cbd5e1 !important' : (isLight ? '#172B30' : 'rgba(255, 255, 255, 0.25)'),
                  bgcolor: isOutOfStock ? '#f1f5f9 !important' : 'transparent',
                  fontSize: '0.8rem',
                }}
              >
                {isOutOfStock ? 'Out of Stock' : 'Add to Bag'}
              </Button>
            )}
            <Button
              variant="contained"
              size="small"
              disabled={isOutOfStock}
              onClick={handleBuyNow}
              sx={{
                py: 0.75,
                px: 2.5,
                borderRadius: 1,
                fontWeight: 700,
                bgcolor: isOutOfStock ? '#e2e8f0 !important' : '#FF7900',
                color: isOutOfStock ? '#94a3b8 !important' : '#FFFFFF',
                fontSize: '0.8rem',
              }}
            >
              {isOutOfStock ? 'Sold Out' : 'Buy Now'}
            </Button>
          </Stack>
        </Paper>
      )}
    </Box>
  );
}
