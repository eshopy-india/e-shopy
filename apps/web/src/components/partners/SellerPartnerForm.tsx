import { useEffect, useState, type FormEvent } from 'react';
import axios from 'axios';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
  useTheme,
} from '@mui/material';
import {
  CheckCircle as CheckCircleIcon,
  MyLocation as GpsIcon,
  OpenInNew as OpenIcon,
  Visibility,
  VisibilityOff,
} from '@mui/icons-material';

const API_BASE = import.meta.env.VITE_API_GATEWAY_URL
  ? `${import.meta.env.VITE_API_GATEWAY_URL.replace(/\/+$/, '')}/api/v1`
  : '/api/v1';

const SELLER_PORTAL_URL = (
  import.meta.env.VITE_SELLER_PORTAL_URL || 'https://seller.eshopy.biz'
).replace(/\/+$/, '');

const sellerApi = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
  timeout: 15000,
});

const SELLER_TYPES = [
  { value: 'Basic (Express Seller)', label: 'Basic — Neighborhood Express Seller (Max 500 units)', limit: 500 },
  { value: 'Standard (Fulfillment Hub)', label: 'Standard — Fulfillment & Dispatch Hub (Max 2,500 units)', limit: 2500 },
  { value: 'Advanced (Regional Hub)', label: 'Advanced — Regional Super Seller (Max 10,000 units)', limit: 10000 },
  { value: 'Flagship (Service Center)', label: 'Flagship — Experience & Service Center (Max 10,000 units)', limit: 10000 },
  { value: 'Wholesale (Mega Hub)', label: 'Wholesale — Mega Distribution Hub (Max 10,000 units)', limit: 10000 },
];

interface CategoryItem {
  id: string;
  _id?: string;
  name: string;
  slug: string;
  subcategories?: CategoryItem[];
}

export default function SellerPartnerForm({ embedded = false }: { embedded?: boolean }) {
  const theme = useTheme();
  const isLight = theme.palette.mode === 'light';

  const [referralCode, setReferralCode] = useState('');
  const [verifiedReferral, setVerifiedReferral] = useState<{
    code: string;
    name: string;
    type: 'vendor' | 'seller' | 'store';
  } | null>(null);
  const [isVerifyingRef, setIsVerifyingRef] = useState(false);

  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<CategoryItem[]>([]);
  const [selectedSubcategories, setSelectedSubcategories] = useState<CategoryItem[]>([]);
  const [assignAllSubcategories, setAssignAllSubcategories] = useState(false);
  const [isLoadingCats, setIsLoadingCats] = useState(false);

  const [sellerName, setSellerName] = useState('');
  const [typeOfSeller, setTypeOfSeller] = useState('Standard (Fulfillment Hub)');
  const [maxStockLimit, setMaxStockLimit] = useState<number>(2500);
  const [ownerName, setOwnerName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({ lat: 12.9716, lng: 77.5946 });
  const [gpsCaptured, setGpsCaptured] = useState(false);
  const [isLocating, setIsLocating] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [registeredSeller, setRegisteredSeller] = useState<{
    sellerId: string;
    name: string;
    ownerName: string;
    mobileNumber: string;
    categoryName: string;
    subcategoryName: string;
  } | null>(null);

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  useEffect(() => {
    let active = true;
    setIsLoadingCats(true);
    sellerApi
      .get('/seller/categories/available')
      .then((resp) => {
        if (active && resp.data?.success && Array.isArray(resp.data.data)) {
          setCategories(resp.data.data);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setIsLoadingCats(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleVerifyReferral = async () => {
    const code = referralCode.trim();
    if (!code) {
      setFieldErrors((p) => ({ ...p, referralCode: 'Enter a valid Vendor or Seller sponsor code.' }));
      setVerifiedReferral(null);
      return;
    }
    setIsVerifyingRef(true);
    clearFieldError('referralCode');
    try {
      const resp = await sellerApi.get(`/seller/verify-referral?code=${encodeURIComponent(code)}`);
      if (resp.data?.success && resp.data.data?.valid) {
        setVerifiedReferral({
          code: resp.data.data.referralCode,
          name: resp.data.data.referralName,
          type: resp.data.data.referralType,
        });
      } else {
        setFieldErrors((p) => ({ ...p, referralCode: resp.data?.error?.message || 'Invalid sponsor code.' }));
        setVerifiedReferral(null);
      }
    } catch (err: any) {
      setFieldErrors((p) => ({
        ...p,
        referralCode: err?.response?.data?.error?.message || 'Could not verify sponsor code.',
      }));
      setVerifiedReferral(null);
    } finally {
      setIsVerifyingRef(false);
    }
  };

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      setFormError('Geolocation is not supported on this device.');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setGpsCaptured(true);
        setIsLocating(false);
      },
      () => {
        setFormError('Could not retrieve GPS coordinates.');
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const errors: Record<string, string> = {};
    const digits = mobileNumber.replace(/\D/g, '').slice(-10);

    if (!verifiedReferral) errors.referralCode = 'Verify a Vendor or existing Seller sponsor code first.';
    if (selectedCategories.length === 0 || (!assignAllSubcategories && selectedSubcategories.length === 0)) {
      errors.category = 'Select at least one main category and at least one subcategory.';
    }
    if (sellerName.trim().length < 2) errors.sellerName = 'Store / business name is required.';
    if (ownerName.trim().length < 2) errors.ownerName = 'Owner full name is required.';
    if (digits.length !== 10) errors.mobileNumber = 'Enter a valid 10-digit mobile number.';
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = 'Enter a valid email address.';
    }
    if (password.length < 6) errors.password = 'Password must be at least 6 characters.';
    if (!line1.trim()) errors.line1 = 'Street / building address is required.';
    if (!city.trim()) errors.city = 'City is required.';
    if (!stateName.trim()) errors.state = 'State is required.';
    if (pincode.trim().length !== 6) errors.pincode = 'Enter a valid 6-digit pincode.';

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsSubmitting(true);
    try {
      const allSubsAcrossSelected = selectedCategories.flatMap((c) => c.subcategories || []);
      const activeSubs = assignAllSubcategories
        ? allSubsAcrossSelected
        : selectedSubcategories;
      const catIds = selectedCategories.map((c) => String(c.id || c._id));
      const catNames = selectedCategories.map((c) => c.name);
      const catSlugs = selectedCategories.map((c) => c.slug);
      const subIds = activeSubs.map((s) => String(s.id || s._id));
      const subNames = activeSubs.map((s) => s.name);
      const subSlugs = activeSubs.map((s) => s.slug);

      const resp = await sellerApi.post('/seller/register', {
        name: sellerName.trim(),
        typeOfSeller,
        maxStockLimit,
        ownerName: ownerName.trim(),
        email: email.trim() || `${digits}@seller.eshopy.biz`,
        mobileNumber: digits,
        password,
        categoryIds: catIds,
        categoryId: catIds[0],
        categoryName: catNames.join(', '),
        categorySlug: catSlugs.join(','),
        assignAllSubcategories,
        subcategoryIds: subIds,
        subcategoryId: !assignAllSubcategories && subIds.length === 1 ? subIds[0] : undefined,
        subcategoryName: assignAllSubcategories
          ? `All Subcategories (${subNames.length})`
          : subNames.join(', '),
        subcategorySlug: assignAllSubcategories ? 'all' : subSlugs.join(','),
        referralCode: verifiedReferral!.code,
        address: {
          line1: line1.trim(),
          line2: line2.trim(),
          city: city.trim(),
          state: stateName.trim(),
          pincode: pincode.trim(),
          country: 'India',
        },
        location: {
          lat: coords.lat,
          lng: coords.lng,
          formattedAddress: `${line1.trim()}, ${city.trim()}, ${stateName.trim()}`,
        },
      });

      if (resp.data?.success && resp.data?.data?.seller) {
        const s = resp.data.data.seller;
        setRegisteredSeller({
          sellerId: s.sellerId || s.storeId,
          name: s.name,
          ownerName: s.ownerName,
          mobileNumber: s.mobileNumber,
          categoryName: s.categoryName,
          subcategoryName: s.subcategoryName || catNames.join(', '),
        });
      }
    } catch (err: any) {
      setFormError(err?.response?.data?.error?.message || 'Seller registration failed. Check all fields.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = () => {
    setRegisteredSeller(null);
    setFormError(null);
    setFieldErrors({});
    setReferralCode('');
    setVerifiedReferral(null);
    setSelectedCategories([]);
    setSelectedSubcategories([]);
    setAssignAllSubcategories(false);
    setSellerName('');
    setOwnerName('');
    setMobileNumber('');
    setEmail('');
    setPassword('');
    setLine1('');
    setLine2('');
    setCity('');
    setStateName('');
    setPincode('');
  };

  const surfaceBg = isLight ? '#FFFFFF' : '#111827';
  const hairline = isLight ? '#E2E8F0' : 'rgba(255,255,255,0.1)';

  if (registeredSeller) {
    return (
      <Paper
        elevation={0}
        sx={
          embedded
            ? { p: 0, bgcolor: 'transparent' }
            : { p: { xs: 2.25, sm: 3.5 }, borderRadius: '10px', border: `1px solid ${hairline}`, bgcolor: surfaceBg }
        }
      >
        <Stack spacing={2.5}>
          <Paper
            elevation={0}
            sx={{
              p: 2.25,
              borderRadius: '8px',
              border: '1.5px solid #10B981',
              bgcolor: isLight ? '#ECFDF5' : 'rgba(16, 185, 129, 0.1)',
            }}
          >
            <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1.5} alignItems={{ sm: 'center' }}>
              <Box>
                <Typography variant="overline" sx={{ color: '#047857', fontWeight: 800, display: 'block', lineHeight: 1.2 }}>
                  SELLER CREDENTIAL PASS
                </Typography>
                <Typography variant="h6" fontWeight={900} sx={{ mt: 0.25 }}>
                  E-Shopy Seller Account Registered
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.4 }}>
                  Seller ID:{' '}
                  <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 800, color: 'text.primary' }}>
                    {registeredSeller.sellerId}
                  </Box>{' '}
                  · {registeredSeller.name} ({registeredSeller.categoryName})
                </Typography>
              </Box>
              <Chip size="small" color="warning" label="PENDING ADMIN ACTIVATION" sx={{ fontWeight: 800 }} />
            </Stack>
          </Paper>

          <Typography variant="body2" color="text.secondary">
            Your seller profile is waiting for Admin activation under <strong>Partner Accounts → E-Shopy Seller</strong>. Once activated, sign in on the Seller Portal to manage inventory and dispatch orders.
          </Typography>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} justifyContent="space-between">
            <Button
              variant="contained"
              component="a"
              href={SELLER_PORTAL_URL}
              target="_blank"
              rel="noopener noreferrer"
              endIcon={<OpenIcon fontSize="small" />}
              sx={{ bgcolor: '#172B30', fontWeight: 700, textTransform: 'none', '&:hover': { bgcolor: '#0E1C20' } }}
            >
              Open Seller Portal (seller.eshopy.biz)
            </Button>
            <Button variant="text" onClick={handleReset} sx={{ fontWeight: 700, textTransform: 'none' }}>
              Register Another Seller
            </Button>
          </Stack>
        </Stack>
      </Paper>
    );
  }

  return (
    <Paper
      elevation={0}
      sx={
        embedded
          ? { p: 0, bgcolor: 'transparent' }
          : { p: { xs: 2.25, sm: 3.5 }, borderRadius: '10px', border: `1px solid ${hairline}`, bgcolor: surfaceBg }
      }
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        {!embedded && (
        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 1.5,
            pb: 2,
            mb: 2.5,
            borderBottom: `1px solid ${hairline}`,
          }}
        >
          <Box>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
              <Chip
                size="small"
                label="MERCHANT STOREFRONT"
                sx={{
                  height: 22,
                  fontSize: '0.66rem',
                  fontWeight: 800,
                  bgcolor: 'rgba(29, 78, 216, 0.1)',
                  color: '#1D4ED8',
                  border: '1px solid rgba(29, 78, 216, 0.35)',
                }}
              />
              <Typography variant="h6" fontWeight={900} sx={{ fontSize: { xs: '1.05rem', sm: '1.2rem' } }}>
                E-Shopy Seller Registration
              </Typography>
            </Stack>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.4 }}>
              Launch your verified storefront hub with assigned product categories and local order fulfillment.
            </Typography>
          </Box>
          <Typography variant="caption" color="text.secondary">
            Already registered?{' '}
            <Box
              component="a"
              href={SELLER_PORTAL_URL}
              target="_blank"
              rel="noopener noreferrer"
              sx={{ color: '#FF7900', fontWeight: 700, textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
            >
              Sign in at seller.eshopy.biz
            </Box>
          </Typography>
        </Box>
        )}

        {formError && (
          <Alert severity="error" sx={{ mb: 2.5, borderRadius: '8px' }}>
            {formError}
          </Alert>
        )}

        {/* 1. Referral Verification */}
        <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1 }}>
          1. Referring Sponsor / Vendor Code
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} alignItems="flex-start" sx={{ mb: verifiedReferral ? 1.5 : 3 }}>
          <TextField
            fullWidth
            size="small"
            label="Vendor or Seller Sponsor Code"
            placeholder="e.g., VND00001 or SLR00001"
            value={referralCode}
            error={Boolean(fieldErrors.referralCode)}
            helperText={fieldErrors.referralCode}
            onChange={(e) => {
              clearFieldError('referralCode');
              setReferralCode(e.target.value.toUpperCase());
              setVerifiedReferral(null);
            }}
          />
          <Button
            type="button"
            variant="contained"
            onClick={() => void handleVerifyReferral()}
            disabled={isVerifyingRef || !referralCode.trim()}
            sx={{
              minWidth: 132,
              height: 40,
              bgcolor: '#172B30',
              fontWeight: 700,
              textTransform: 'none',
              flexShrink: 0,
              '&:hover': { bgcolor: '#0E1C20' },
            }}
          >
            {isVerifyingRef ? <CircularProgress size={18} color="inherit" /> : 'Verify Sponsor'}
          </Button>
        </Stack>

        {verifiedReferral && (
          <Paper
            elevation={0}
            sx={{
              mb: 3,
              p: 1.5,
              borderRadius: '8px',
              bgcolor: isLight ? '#F0FDF4' : 'rgba(16, 185, 129, 0.1)',
              border: '1px solid #86EFAC',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Stack direction="row" spacing={1.25} alignItems="center">
              <CheckCircleIcon color="success" fontSize="small" />
              <Box>
                <Typography variant="subtitle2" fontWeight={800}>
                  {verifiedReferral.name}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Sponsor Code: {verifiedReferral.code}
                </Typography>
              </Box>
            </Stack>
            <Chip size="small" color="success" label={verifiedReferral.type.toUpperCase()} sx={{ fontWeight: 700 }} />
          </Paper>
        )}

        <Divider sx={{ my: 2.5 }} />

        {/* 2. Category & Subcategory Selection */}
        <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.5 }}>
          2. Storefront Departments &amp; Subcategories (Multi-Select)
        </Typography>
        {isLoadingCats ? (
          <Box sx={{ py: 3, textAlign: 'center' }}>
            <CircularProgress size={24} />
          </Box>
        ) : (
          <Box sx={{ mb: 3 }}>
            <Grid container spacing={1.25} sx={{ mb: 1.5 }}>
              {categories.map((cat) => {
                const catId = String(cat.id || cat._id);
                const isSelected = selectedCategories.some((c) => String(c.id || c._id) === catId);
                return (
                  <Grid item xs={6} sm={4} key={catId}>
                    <Paper
                      elevation={0}
                      onClick={() => {
                        clearFieldError('category');
                        let nextCats: CategoryItem[];
                        let nextSubs: CategoryItem[];
                        if (isSelected) {
                          nextCats = selectedCategories.filter((c) => String(c.id || c._id) !== catId);
                          const removedSubIds = new Set((cat.subcategories || []).map((s) => String(s.id || s._id)));
                          nextSubs = selectedSubcategories.filter((s) => !removedSubIds.has(String(s.id || s._id)));
                        } else {
                          nextCats = [...selectedCategories, cat];
                          nextSubs = assignAllSubcategories
                            ? [...selectedSubcategories, ...(cat.subcategories || [])]
                            : selectedSubcategories;
                        }
                        const allSubsOfNext = nextCats.flatMap((c) => c.subcategories || []);
                        setSelectedCategories(nextCats);
                        setSelectedSubcategories(nextSubs);
                        setAssignAllSubcategories(allSubsOfNext.length > 0 && nextSubs.length === allSubsOfNext.length);
                      }}
                      sx={{
                        p: 1.25,
                        borderRadius: '8px',
                        cursor: 'pointer',
                        border: isSelected ? '1.5px solid #FF7900' : `1px solid ${hairline}`,
                        bgcolor: isSelected ? (isLight ? '#FFF7ED' : 'rgba(255,121,0,0.14)') : surfaceBg,
                      }}
                    >
                      <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={0.5}>
                        <Typography variant="subtitle2" fontWeight={800} noWrap>
                          {cat.name}
                        </Typography>
                        {isSelected && <CheckCircleIcon sx={{ fontSize: 16, color: '#FF7900', flexShrink: 0 }} />}
                      </Stack>
                      <Typography variant="caption" color="text.secondary">
                        {cat.subcategories?.length || 0} subcategories
                      </Typography>
                    </Paper>
                  </Grid>
                );
              })}
            </Grid>

            {selectedCategories.length > 0 && (() => {
              const allSubsAcrossSelected = selectedCategories.flatMap((c) => c.subcategories || []);
              return (
                <Paper elevation={0} sx={{ p: 1.75, borderRadius: '8px', border: `1px solid ${hairline}`, bgcolor: isLight ? '#F8FAFC' : 'rgba(255,255,255,0.03)' }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} sx={{ mb: 1.25 }}>
                    <Typography variant="caption" fontWeight={800} color="text.secondary">
                      SUBCATEGORIES IN SELECTED CATEGORIES ({selectedCategories.map((c) => c.name).join(', ').toUpperCase()})
                    </Typography>
                    {allSubsAcrossSelected.length > 0 && (
                      <Button
                        type="button"
                        size="small"
                        variant={assignAllSubcategories ? 'contained' : 'outlined'}
                        onClick={() => {
                          clearFieldError('category');
                          if (assignAllSubcategories) {
                            setAssignAllSubcategories(false);
                            setSelectedSubcategories([]);
                          } else {
                            setAssignAllSubcategories(true);
                            setSelectedSubcategories(allSubsAcrossSelected);
                          }
                        }}
                        sx={{
                          fontWeight: 700,
                          fontSize: '0.72rem',
                          textTransform: 'none',
                          bgcolor: assignAllSubcategories ? '#FF7900' : undefined,
                        }}
                      >
                        {assignAllSubcategories ? 'All Subcategories Selected' : 'Select All Subcategories'}
                      </Button>
                    )}
                  </Stack>
                  <Stack spacing={1.5}>
                    {selectedCategories.map((cat) => {
                      const catId = String(cat.id || cat._id);
                      const catSubs = cat.subcategories || [];
                      return (
                        <Box key={catId}>
                          <Typography variant="caption" fontWeight={700} color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
                            {cat.name}
                          </Typography>
                          <Stack direction="row" flexWrap="wrap" gap={1}>
                            {catSubs.map((sub) => {
                              const subId = String(sub.id || sub._id);
                              const selected =
                                assignAllSubcategories ||
                                selectedSubcategories.some((s) => String(s.id || s._id) === subId);
                              return (
                                <Chip
                                  key={subId}
                                  label={sub.name}
                                  clickable
                                  onClick={() => {
                                    clearFieldError('category');
                                    const next = selected
                                      ? selectedSubcategories.filter((s) => String(s.id || s._id) !== subId)
                                      : [...selectedSubcategories, sub];
                                    setSelectedSubcategories(next);
                                    setAssignAllSubcategories(allSubsAcrossSelected.length > 0 && next.length === allSubsAcrossSelected.length);
                                  }}
                                  color={selected ? 'primary' : 'default'}
                                  variant={selected ? 'filled' : 'outlined'}
                                  sx={{ fontWeight: 700 }}
                                />
                              );
                            })}
                          </Stack>
                        </Box>
                      );
                    })}
                  </Stack>
                </Paper>
              );
            })()}
            {fieldErrors.category && (
              <Typography variant="caption" color="error" sx={{ display: 'block', mt: 0.75, ml: 1.5 }}>
                {fieldErrors.category}
              </Typography>
            )}
          </Box>
        )}

        <Divider sx={{ my: 2.5 }} />

        {/* 3. Seller Business Details */}
        <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.5 }}>
          3. Business &amp; Owner Credentials
        </Typography>
        <Grid container spacing={2} sx={{ mb: 3 }}>
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              required
              size="small"
              label="Seller / Business Name"
              value={sellerName}
              error={Boolean(fieldErrors.sellerName)}
              helperText={fieldErrors.sellerName}
              onChange={(e) => {
                clearFieldError('sellerName');
                setSellerName(e.target.value);
              }}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              select
              fullWidth
              size="small"
              label="Seller Tier"
              value={typeOfSeller}
              onChange={(e) => {
                const chosen = SELLER_TYPES.find((t) => t.value === e.target.value);
                setTypeOfSeller(e.target.value);
                if (chosen) setMaxStockLimit(chosen.limit);
              }}
            >
              {SELLER_TYPES.map((t) => (
                <MenuItem key={t.value} value={t.value}>
                  {t.label}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              required
              size="small"
              label="Owner Full Name"
              value={ownerName}
              error={Boolean(fieldErrors.ownerName)}
              helperText={fieldErrors.ownerName}
              onChange={(e) => {
                clearFieldError('ownerName');
                setOwnerName(e.target.value);
              }}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              required
              size="small"
              label="Mobile Number"
              placeholder="10-digit mobile"
              value={mobileNumber}
              error={Boolean(fieldErrors.mobileNumber)}
              helperText={fieldErrors.mobileNumber}
              onChange={(e) => {
                clearFieldError('mobileNumber');
                setMobileNumber(e.target.value.replace(/\D/g, '').slice(0, 10));
              }}
              inputProps={{ maxLength: 10, inputMode: 'numeric' }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Typography variant="body2" fontWeight={700} color="text.secondary">
                      +91
                    </Typography>
                  </InputAdornment>
                ),
              }}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              size="small"
              type="email"
              label="Business Email (Optional)"
              value={email}
              error={Boolean(fieldErrors.email)}
              helperText={fieldErrors.email}
              onChange={(e) => {
                clearFieldError('email');
                setEmail(e.target.value);
              }}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              required
              size="small"
              type={showPassword ? 'text' : 'password'}
              label="Password (min 6 chars)"
              value={password}
              error={Boolean(fieldErrors.password)}
              helperText={fieldErrors.password}
              onChange={(e) => {
                clearFieldError('password');
                setPassword(e.target.value);
              }}
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton size="small" onClick={() => setShowPassword((p) => !p)}>
                      {showPassword ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />
          </Grid>
        </Grid>

        <Divider sx={{ my: 2.5 }} />

        {/* 4. Business Address */}
        <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.5 }}>
          4. Pickup Warehouse / Store Address
        </Typography>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              required
              size="small"
              label="Street / Building Address"
              value={line1}
              error={Boolean(fieldErrors.line1)}
              helperText={fieldErrors.line1}
              onChange={(e) => {
                clearFieldError('line1');
                setLine1(e.target.value);
              }}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              size="small"
              label="Landmark / Area (Optional)"
              value={line2}
              onChange={(e) => setLine2(e.target.value)}
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              fullWidth
              required
              size="small"
              label="City"
              value={city}
              error={Boolean(fieldErrors.city)}
              helperText={fieldErrors.city}
              onChange={(e) => {
                clearFieldError('city');
                setCity(e.target.value);
              }}
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              fullWidth
              required
              size="small"
              label="State"
              value={stateName}
              error={Boolean(fieldErrors.state)}
              helperText={fieldErrors.state}
              onChange={(e) => {
                clearFieldError('state');
                setStateName(e.target.value);
              }}
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              fullWidth
              required
              size="small"
              label="Pincode"
              value={pincode}
              error={Boolean(fieldErrors.pincode)}
              helperText={fieldErrors.pincode}
              onChange={(e) => {
                clearFieldError('pincode');
                setPincode(e.target.value.replace(/\D/g, '').slice(0, 6));
              }}
              inputProps={{ maxLength: 6, inputMode: 'numeric' }}
            />
          </Grid>
          <Grid item xs={12}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} justifyContent="space-between">
              <Button
                type="button"
                variant="outlined"
                size="small"
                startIcon={isLocating ? <CircularProgress size={14} /> : <GpsIcon />}
                disabled={isLocating}
                onClick={handleCaptureGps}
                sx={{ textTransform: 'none', fontWeight: 700, alignSelf: 'flex-start' }}
              >
                {gpsCaptured ? `Store GPS Captured (${coords.lat}, ${coords.lng})` : 'Capture Store GPS Coordinates'}
              </Button>
              <Button
                type="submit"
                variant="contained"
                size="large"
                disabled={isSubmitting}
                sx={{
                  bgcolor: '#FF7900',
                  color: '#FFFFFF',
                  fontWeight: 800,
                  px: 3.5,
                  py: 1.2,
                  borderRadius: '8px',
                  textTransform: 'none',
                  '&:hover': { bgcolor: '#E85D04' },
                }}
              >
                {isSubmitting ? 'Registering Seller...' : 'Submit Seller Application'}
              </Button>
            </Stack>
          </Grid>
        </Grid>
      </Box>
    </Paper>
  );
}
