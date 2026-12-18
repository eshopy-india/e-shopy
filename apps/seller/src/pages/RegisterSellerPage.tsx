import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link as RouterLink } from 'react-router';
import {
  Box,
  Container,
  Paper,
  Typography,
  TextField,
  Button,
  Stack,
  Alert,
  CircularProgress,
  Chip,
  Grid,
  InputAdornment,
  IconButton,
  Divider,
  MenuItem,
} from '@mui/material';
import {
  Storefront as StorefrontIcon,
  CheckCircle as CheckCircleIcon,
  Search as SearchIcon,
  Visibility,
  VisibilityOff,
  Verified as VerifiedIcon,
  Place as PlaceIcon,
  Category as CategoryIcon,
  Person as PersonIcon,
  Lock as LockIcon,
  Login as LoginIcon,
} from '@mui/icons-material';
import api from '../api/client';
import { useSellerAuthStore } from '../store/auth.store';
import MapLocationPicker, { type LocationData } from '../components/map/MapLocationPicker';
import RegisterSuccessDialog, { type SellerRegistrationDetails } from '../components/auth/RegisterSuccessDialog';

export const SELLER_TYPES = [
  { value: 'Basic', label: 'Basic — Neighborhood Express Seller (Max 500 units)', limit: 500 },
  { value: 'Standard', label: 'Standard — Fulfillment & Dispatch Hub (Max 2,500 units)', limit: 2500 },
  { value: 'Advanced', label: 'Advanced — Regional Super Seller (Max 10,000 units)', limit: 10000 },
  { value: 'Flagship', label: 'Flagship — Experience & Service Center (Max 10,000 units)', limit: 10000 },
  { value: 'Wholesale', label: 'Wholesale — Mega Distribution Hub (Max 10,000 units)', limit: 10000 },
];

export const STORE_TYPES = SELLER_TYPES;

interface CategoryItem {
  id: string;
  _id?: string;
  name: string;
  slug: string;
  description?: string;
  isAvailable?: boolean;
  claimedBySeller?: { sellerId: string; name: string } | null;
  claimedByStore?: { storeId: string; name: string } | null;
  subcategories?: Array<CategoryItem & { sellerCount?: number }>;
  sellerCount?: number;
}

export default function RegisterSellerPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { setAuth, isAuthenticated } = useSellerAuthStore();

  // Dialog State
  const [successDetails, setSuccessDetails] = useState<SellerRegistrationDetails | null>(null);
  const [showSuccessDialog, setShowSuccessDialog] = useState(false);
  const [tempAuthData, setTempAuthData] = useState<{ token: string; refreshToken?: string; seller: any } | null>(null);

  useEffect(() => {
    if (isAuthenticated && !showSuccessDialog) {
      navigate('/', { replace: true });
    }
  }, [isAuthenticated, showSuccessDialog, navigate]);

  // Form State - Referral
  const [referralCode, setReferralCode] = useState('');
  const [verifiedReferral, setVerifiedReferral] = useState<{
    code: string;
    name: string;
    type: 'vendor' | 'seller' | 'store';
  } | null>(null);
  const [isVerifyingRef, setIsVerifyingRef] = useState(false);
  const [referralError, setReferralError] = useState<string | null>(null);

  // Form State - Category & Subcategory (supports multi-category, multi-subcategory & All Subcategories)
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<CategoryItem[]>([]);
  const [selectedSubcategories, setSelectedSubcategories] = useState<CategoryItem[]>([]);
  const [assignAllSubcategories, setAssignAllSubcategories] = useState(false);
  const [isLoadingCats, setIsLoadingCats] = useState(false);

  // Form State - Seller Details
  const [sellerName, setSellerName] = useState('');
  const [typeOfSeller, setTypeOfSeller] = useState('Standard (Fulfillment Hub)');
  const [maxStockLimit, setMaxStockLimit] = useState<number>(2500);
  const [ownerName, setOwnerName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Form State - Address
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');

  // Form State - Map Location
  const [location, setLocation] = useState<LocationData>({
    lat: 12.9716,
    lng: 77.5946,
  });

  const handleLocationChange = (newLoc: LocationData) => {
    setLocation(newLoc);
    if (newLoc.city) setCity(newLoc.city);
    if (newLoc.state) setStateName(newLoc.state);
    if (newLoc.pincode) setPincode(newLoc.pincode);
    if (newLoc.line1 && !line1) setLine1(newLoc.line1);
  };

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Fetch available categories on mount
  useEffect(() => {
    async function fetchCategories() {
      setIsLoadingCats(true);
      try {
        const resp = await api.get('/seller/categories/available');
        if (resp.data?.success) {
          setCategories(resp.data.data);
        }
      } catch (err: any) {
        console.error('Failed to load categories', err);
      } finally {
        setIsLoadingCats(false);
      }
    }
    fetchCategories();
  }, []);

  // Verify referral code
  const handleVerifyReferral = async (overrideCode?: string) => {
    const code = (overrideCode || referralCode).trim();
    if (!code) {
      setReferralError('Please enter a referral sponsor code.');
      setVerifiedReferral(null);
      return;
    }

    setIsVerifyingRef(true);
    setReferralError(null);
    try {
      const resp = await api.get(`/seller/verify-referral?code=${encodeURIComponent(code)}`);
      if (resp.data?.success && resp.data.data?.valid) {
        setVerifiedReferral({
          code: resp.data.data.referralCode,
          name: resp.data.data.referralName,
          type: resp.data.data.referralType,
        });
      } else {
        setReferralError(resp.data?.error?.message || 'Invalid referral code.');
        setVerifiedReferral(null);
      }
    } catch (err: any) {
      setReferralError(err.response?.data?.error?.message || 'Invalid referral code.');
      setVerifiedReferral(null);
    } finally {
      setIsVerifyingRef(false);
    }
  };

  // Pre-fill and verify referral from URL query string if present (?ref=SLR00001 or ?ref=STR00001)
  useEffect(() => {
    const refFromQuery = searchParams.get('ref') || searchParams.get('referral') || searchParams.get('sponsor');
    if (refFromQuery) {
      const cleanRef = refFromQuery.trim();
      setReferralCode(cleanRef);
      handleVerifyReferral(cleanRef);
    }
  }, [searchParams]);

  // Submit Registration
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!verifiedReferral) {
      setFormError('A verified sponsor code (Vendor or existing Seller) is required.');
      return;
    }

    if (selectedCategories.length === 0 || (!assignAllSubcategories && selectedSubcategories.length === 0)) {
      setFormError('Please select at least one main category and at least one subcategory (or choose "All Subcategories").');
      return;
    }

    if (!sellerName.trim() || !ownerName.trim()) {
      setFormError('Seller business name and owner name are required.');
      return;
    }

    const cleanMobile = mobileNumber.replace(/\D/g, '').trim();
    if (cleanMobile.length < 10) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }

    if (password.length < 6) {
      setFormError('Password must be at least 6 characters.');
      return;
    }

    if (!line1.trim() || !city.trim() || !stateName.trim() || !pincode.trim()) {
      setFormError('Please complete all required address fields (Street, City, State, PIN code).');
      return;
    }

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

      const payload = {
        name: sellerName.trim(),
        typeOfSeller,
        maxStockLimit,
        ownerName: ownerName.trim(),
        email: email.trim() || `${cleanMobile}@seller.eshopy.biz`,
        mobileNumber: cleanMobile,
        password,
        categoryIds: catIds,
        categoryId: catIds[0],
        categoryName: catNames.join(', '),
        categorySlug: catSlugs.join(','),
        assignAllSubcategories,
        subcategoryIds: subIds,
        subcategoryId: !assignAllSubcategories && subIds.length === 1 ? subIds[0] : undefined,
        subcategoryName: assignAllSubcategories ? `All Subcategories (${subNames.length})` : subNames.join(', '),
        subcategorySlug: assignAllSubcategories ? 'all' : subSlugs.join(','),
        referralCode: verifiedReferral.code,
        address: {
          line1: line1.trim(),
          line2: line2.trim(),
          city: city.trim(),
          state: stateName.trim(),
          pincode: pincode.trim(),
          country: 'India',
        },
        location: {
          lat: location.lat,
          lng: location.lng,
          formattedAddress: location.formattedAddress || `${line1}, ${city}, ${stateName}`,
        },
      };

      const resp = await api.post('/seller/register', payload);

      if (resp.data?.success) {
        const { accessToken, refreshToken, seller } = resp.data.data;
        const resolvedId = seller.sellerId || seller.storeId;
        setTempAuthData({ token: accessToken, refreshToken, seller });
        setSuccessDetails({
          sellerId: resolvedId,
          storeId: resolvedId,
          name: seller.name,
          typeOfSeller: seller.typeOfSeller || seller.typeOfStore || typeOfSeller,
          ownerName: seller.ownerName,
          email: seller.email,
          mobileNumber: seller.mobileNumber,
          password,
          categoryName: seller.categoryName,
          subcategoryName: seller.subcategoryName || (assignAllSubcategories ? 'All Subcategories' : selectedSubcategories.map((s) => s.name).join(', ')),
          referralCode: verifiedReferral.code,
          referralName: verifiedReferral.name,
          referralType: verifiedReferral.type,
          city: seller.address?.city,
          state: seller.address?.state,
        });
        setShowSuccessDialog(true);
      }
    } catch (err: any) {
      setFormError(err.response?.data?.error?.message || 'Registration failed. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleProceedToDashboard = () => {
    if (tempAuthData) {
      setAuth(tempAuthData.token, tempAuthData.seller, tempAuthData.refreshToken);
    }
    setShowSuccessDialog(false);
    navigate('/');
  };

  const handleGoToLogin = () => {
    setShowSuccessDialog(false);
    navigate('/login');
  };

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: '#F8FAFC', py: { xs: 4, sm: 6 } }}>
      <Container maxWidth="md">
        {/* Brand Header */}
        <Box sx={{ textAlign: 'center', mb: 4 }}>
          <Box
            component="img"
            src="/logo.svg"
            alt="E-Shopy"
            sx={{ height: 42, width: 'auto', maxWidth: 220, objectFit: 'contain', mx: 'auto', mb: 1.5 }}
          />
          <Typography variant="h4" sx={{ fontWeight: 800, color: '#172B30' }}>
            Register Your Partner Seller Account
          </Typography>
          <Typography variant="body2" sx={{ color: '#64748B', mt: 0.5 }}>
            Each category is exclusively managed by partner sellers. Set up your seller profile and start fulfilling local orders.
          </Typography>
        </Box>

        <Paper
          elevation={1}
          sx={{
            p: { xs: 2.5, sm: 4 },
            borderRadius: 3,
            bgcolor: '#FFFFFF',
          }}
        >
          {formError && (
            <Alert severity="error" sx={{ mb: 3, borderRadius: 2 }}>
              {formError}
            </Alert>
          )}

          <Box component="form" onSubmit={handleSubmit}>
            <Stack spacing={4}>
              {/* SECTION 1: REFERRAL VERIFICATION */}
              <Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
                  <VerifiedIcon sx={{ color: '#FF7900' }} />
                  <Typography variant="h6" sx={{ fontWeight: 700, color: '#172B30' }}>
                    1. Referring Sponsor / Vendor
                  </Typography>
                </Box>
                <Typography variant="body2" sx={{ color: '#64748B', mb: 2 }}>
                  Every seller must be referred by an authorized Vendor or an existing partner Seller.
                </Typography>

                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems="flex-start">
                  <TextField
                    placeholder="Enter Vendor ID or Seller ID"
                    value={referralCode}
                    onChange={(e) => {
                      setReferralCode(e.target.value);
                      setVerifiedReferral(null);
                      setReferralError(null);
                    }}
                    error={Boolean(referralError)}
                    helperText={referralError}
                    sx={{ flex: 1 }}
                  />
                  <Button
                    variant="contained"
                    onClick={() => handleVerifyReferral()}
                    disabled={isVerifyingRef || !referralCode.trim()}
                    sx={{ height: 40, minWidth: 120 }}
                  >
                    {isVerifyingRef ? <CircularProgress size={20} color="inherit" /> : 'Verify Sponsor'}
                  </Button>
                </Stack>

                {verifiedReferral && (
                  <Paper
                    elevation={0}
                    sx={{
                      mt: 2,
                      p: 2,
                      bgcolor: '#F0FDF4',
                      border: '1px solid #BBF7D0',
                      borderRadius: 2,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                      <CheckCircleIcon sx={{ color: '#10B981', fontSize: 24 }} />
                      <Box>
                        <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#166534' }}>
                          {verifiedReferral.name}
                        </Typography>
                        <Typography variant="caption" sx={{ color: '#15803D' }}>
                          Sponsor Code: {verifiedReferral.code}
                        </Typography>
                      </Box>
                    </Box>
                    <Chip
                      label={verifiedReferral.type === 'vendor' ? 'Vendor Sponsor' : 'Seller Referral'}
                      size="small"
                      sx={{ bgcolor: '#DCFCE7', color: '#15803D', fontWeight: 700 }}
                    />
                  </Paper>
                )}
              </Box>

              <Divider />

              {/* SECTION 2: CATEGORY & SUBCATEGORY SELECTION */}
              <Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
                  <CategoryIcon sx={{ color: '#FF7900' }} />
                  <Typography variant="h6" sx={{ fontWeight: 700, color: '#172B30' }}>
                    2. Select Seller Categories &amp; Subcategories
                  </Typography>
                </Box>
                <Typography variant="body2" sx={{ color: '#64748B', mb: 2 }}>
                  Choose one or more main departments, then select one, multiple, or All Subcategories from those categories. Multiple sellers can operate in the same category and subcategory.
                </Typography>

                {isLoadingCats ? (
                  <Box sx={{ py: 3, textAlign: 'center' }}>
                    <CircularProgress size={28} sx={{ color: '#FF7900' }} />
                  </Box>
                ) : (
                  <>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                      <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>
                        Step A: Choose Main Categories (Multi-Select)
                      </Typography>
                      {selectedCategories.length > 0 && (
                        <Chip
                          size="small"
                          label={`${selectedCategories.length} categor${selectedCategories.length === 1 ? 'y' : 'ies'} selected`}
                          sx={{ bgcolor: '#FFF7ED', color: '#C2410C', fontWeight: 700, fontSize: '0.7rem' }}
                        />
                      )}
                    </Box>
                    <Grid container spacing={1.5} sx={{ mb: 2 }}>
                      {categories.map((cat) => {
                        const catId = String(cat.id || cat._id);
                        const isSelected = selectedCategories.some((c) => String(c.id || c._id) === catId);

                        const toggleCategory = () => {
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
                        };

                        return (
                          <Grid item xs={12} sm={6} md={4} key={catId}>
                            <Paper
                              elevation={0}
                              onClick={toggleCategory}
                              sx={{
                                p: 1.75,
                                borderRadius: 2,
                                border: '1.5px solid',
                                borderColor: isSelected ? '#FF7900' : '#E2E8F0',
                                bgcolor: isSelected ? '#FFF7ED' : '#FFFFFF',
                                cursor: 'pointer',
                                transition: 'all 0.15s ease-in-out',
                                '&:hover': {
                                  borderColor: '#FF7900',
                                  transform: 'translateY(-2px)',
                                },
                              }}
                            >
                              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <Typography variant="subtitle2" sx={{ fontWeight: 800, color: '#172B30' }}>
                                  {cat.name}
                                </Typography>
                                {isSelected && <CheckCircleIcon sx={{ fontSize: 18, color: '#FF7900' }} />}
                              </Box>
                              <Typography variant="caption" sx={{ color: '#64748B', mt: 0.5, display: 'block' }}>
                                {cat.subcategories?.length ? `${cat.subcategories.length} subcategories` : 'No subcategories yet'}
                              </Typography>
                            </Paper>
                          </Grid>
                        );
                      })}
                    </Grid>

                    {selectedCategories.length > 0 && (() => {
                      const allSubsAcrossSelected = selectedCategories.flatMap((c) => c.subcategories || []);
                      return (
                        <Box sx={{ mt: 2, p: 2, bgcolor: '#F8FAFC', borderRadius: 2, border: '1px solid #E2E8F0' }}>
                          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 1.5 }}>
                            <Typography variant="caption" sx={{ fontWeight: 700, color: '#4F46E5', textTransform: 'uppercase', display: 'block' }}>
                              Step B: Choose Subcategories for Selected Categories (Multi-Select)
                            </Typography>
                            {allSubsAcrossSelected.length > 0 && (
                              <Button
                                type="button"
                                size="small"
                                variant={assignAllSubcategories ? 'contained' : 'outlined'}
                                onClick={() => {
                                  if (assignAllSubcategories) {
                                    setAssignAllSubcategories(false);
                                    setSelectedSubcategories([]);
                                  } else {
                                    setAssignAllSubcategories(true);
                                    setSelectedSubcategories(allSubsAcrossSelected);
                                  }
                                }}
                                sx={{
                                  fontWeight: 800,
                                  fontSize: '0.75rem',
                                  bgcolor: assignAllSubcategories ? '#FF7900' : '#FFFFFF',
                                  borderColor: '#FF7900',
                                  color: assignAllSubcategories ? '#FFFFFF' : '#FF7900',
                                  '&:hover': {
                                    bgcolor: assignAllSubcategories ? '#E85D04' : '#FFF7ED',
                                    borderColor: '#E85D04',
                                  },
                                }}
                              >
                                {assignAllSubcategories ? '✓ All Subcategories Selected' : 'Select All Subcategories'}
                              </Button>
                            )}
                          </Box>

                          <Stack spacing={2}>
                            {selectedCategories.map((cat) => {
                              const catId = String(cat.id || cat._id);
                              const catSubs = cat.subcategories || [];
                              const catSubIds = new Set(catSubs.map((s) => String(s.id || s._id)));
                              const selectedInCatCount = assignAllSubcategories
                                ? catSubs.length
                                : selectedSubcategories.filter((s) => catSubIds.has(String(s.id || s._id))).length;
                              const allCatSubsSelected = catSubs.length > 0 && selectedInCatCount === catSubs.length;

                              return (
                                <Box key={catId}>
                                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                                    <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#172B30' }}>
                                      {cat.name}{' '}
                                      <Typography component="span" variant="caption" sx={{ color: '#64748B', fontWeight: 600 }}>
                                        ({selectedInCatCount}/{catSubs.length} selected)
                                      </Typography>
                                    </Typography>
                                    {catSubs.length > 0 && (
                                      <Button
                                        type="button"
                                        size="small"
                                        variant="text"
                                        onClick={() => {
                                          let next: CategoryItem[];
                                          if (allCatSubsSelected) {
                                            next = selectedSubcategories.filter((s) => !catSubIds.has(String(s.id || s._id)));
                                          } else {
                                            const existingIds = new Set(selectedSubcategories.map((s) => String(s.id || s._id)));
                                            next = [
                                              ...selectedSubcategories,
                                              ...catSubs.filter((s) => !existingIds.has(String(s.id || s._id))),
                                            ];
                                          }
                                          setSelectedSubcategories(next);
                                          setAssignAllSubcategories(allSubsAcrossSelected.length > 0 && next.length === allSubsAcrossSelected.length);
                                        }}
                                        sx={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'none', color: '#4F46E5' }}
                                      >
                                        {allCatSubsSelected ? `Clear ${cat.name}` : `Select all in ${cat.name}`}
                                      </Button>
                                    )}
                                  </Box>

                                  {catSubs.length > 0 ? (
                                    <Grid container spacing={1.5}>
                                      {catSubs.map((sub: any) => {
                                        const subId = String(sub.id || sub._id);
                                        const isSubSelected = assignAllSubcategories || selectedSubcategories.some((s) => String(s.id || s._id) === subId);
                                        const sellerCount = Number(sub.sellerCount ?? sub.assignedSellers?.length ?? 0);

                                        const toggleSub = () => {
                                          let next: CategoryItem[];
                                          if (isSubSelected) {
                                            next = selectedSubcategories.filter((s) => String(s.id || s._id) !== subId);
                                          } else {
                                            next = [...selectedSubcategories, sub];
                                          }
                                          setSelectedSubcategories(next);
                                          setAssignAllSubcategories(allSubsAcrossSelected.length > 0 && next.length === allSubsAcrossSelected.length);
                                        };

                                        return (
                                          <Grid item xs={12} sm={6} md={4} key={subId}>
                                            <Paper
                                              elevation={0}
                                              onClick={toggleSub}
                                              sx={{
                                                p: 1.5,
                                                borderRadius: 2,
                                                border: '1.5px solid',
                                                borderColor: isSubSelected ? '#4F46E5' : '#CBD5E1',
                                                bgcolor: isSubSelected ? '#EEF2FF' : '#FFFFFF',
                                                cursor: 'pointer',
                                                transition: 'all 0.15s ease-in-out',
                                                '&:hover': {
                                                  borderColor: '#4F46E5',
                                                  transform: 'translateY(-2px)',
                                                },
                                              }}
                                            >
                                              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#172B30' }}>
                                                  {sub.name}
                                                </Typography>
                                                {isSubSelected && <CheckCircleIcon sx={{ fontSize: 18, color: '#4F46E5' }} />}
                                              </Box>
                                              <Box sx={{ mt: 1 }}>
                                                <Chip
                                                  label={sellerCount > 0 ? `${sellerCount} active seller${sellerCount === 1 ? '' : 's'}` : 'Available'}
                                                  size="small"
                                                  sx={{ fontSize: '0.65rem', height: 20, bgcolor: '#ECFDF5', color: '#047857', fontWeight: 700 }}
                                                />
                                              </Box>
                                            </Paper>
                                          </Grid>
                                        );
                                      })}
                                    </Grid>
                                  ) : (
                                    <Alert severity="warning" sx={{ borderRadius: 2 }}>
                                      {cat.name} does not have any subcategories configured yet.
                                    </Alert>
                                  )}
                                </Box>
                              );
                            })}
                          </Stack>
                        </Box>
                      );
                    })()}
                  </>
                )}

                {(assignAllSubcategories || selectedSubcategories.length > 0) && (
                  <Alert severity="success" sx={{ mt: 2, borderRadius: 2 }}>
                    Assigned Subcategories:{' '}
                    <strong>
                      {assignAllSubcategories
                        ? `All Subcategories (${selectedCategory?.subcategories?.length || selectedSubcategories.length})`
                        : selectedSubcategories.map((s) => s.name).join(', ')}
                    </strong>
                    {selectedCategory && ` (under ${selectedCategory.name})`}
                  </Alert>
                )}
              </Box>

              <Divider />

              {/* SECTION 3: SELLER DETAILS */}
              <Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
                  <StorefrontIcon sx={{ color: '#FF7900' }} />
                  <Typography variant="h6" sx={{ fontWeight: 700, color: '#172B30' }}>
                    3. Seller & Owner Details
                  </Typography>
                </Box>

                <Grid container spacing={2}>
                  <Grid item xs={12} sm={6}>
                    <TextField
                      fullWidth
                      label="Seller Business Name *"
                      placeholder="e.g. Apex Electronics"
                      value={sellerName}
                      onChange={(e) => setSellerName(e.target.value)}
                    />
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    <TextField
                      select
                      fullWidth
                      label="Type of Seller *"
                      value={typeOfSeller}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTypeOfSeller(val);
                        const found = SELLER_TYPES.find((t) => t.value === val);
                        if (found?.limit) setMaxStockLimit(found.limit);
                      }}
                      helperText={`Select seller tier (Capacity: ${maxStockLimit.toLocaleString()} units)`}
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
                      label="Owner / Manager Full Name *"
                      placeholder="e.g. Ramesh Kumar"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                    />
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    <TextField
                      fullWidth
                      label="Contact Mobile (Login Username) *"
                      placeholder="10-digit mobile number"
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      InputProps={{
                        startAdornment: <InputAdornment position="start">+91</InputAdornment>,
                      }}
                    />
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    <TextField
                      fullWidth
                      type="email"
                      label="Seller Email"
                      placeholder="seller@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    <TextField
                      fullWidth
                      type={showPassword ? 'text' : 'password'}
                      label="Password *"
                      placeholder="Minimum 6 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      InputProps={{
                        endAdornment: (
                          <InputAdornment position="end">
                            <IconButton onClick={() => setShowPassword(!showPassword)} edge="end">
                              {showPassword ? <VisibilityOff /> : <Visibility />}
                            </IconButton>
                          </InputAdornment>
                        ),
                      }}
                    />
                  </Grid>
                </Grid>
              </Box>

              <Divider />

              {/* SECTION 4: MAP LOCATION & ADDRESS */}
              <Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
                  <PlaceIcon sx={{ color: '#FF7900' }} />
                  <Typography variant="h6" sx={{ fontWeight: 700, color: '#172B30' }}>
                    4. Seller Location & Address
                  </Typography>
                </Box>
                <Typography variant="body2" sx={{ color: '#64748B', mb: 2 }}>
                  First select your seller location on the map. Your PIN code, City, and State will automatically auto-populate below.
                </Typography>

                {/* 1. Map First */}
                <Box sx={{ mb: 3 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#172B30', mb: 0.5 }}>
                    Select Seller Location on Map *
                  </Typography>
                  <Typography variant="caption" sx={{ color: '#64748B', display: 'block', mb: 1.5 }}>
                    Search an area or click directly on the map to drop the seller pin.
                  </Typography>

                  <MapLocationPicker
                    initialLat={location.lat}
                    initialLng={location.lng}
                    onChange={handleLocationChange}
                    height={340}
                  />
                </Box>

                {/* 2. Address Down */}
                <Box sx={{ mt: 2.5 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#172B30' }}>
                      Seller Address Details
                    </Typography>
                    {(pincode || city) && (
                      <Chip
                        icon={<CheckCircleIcon sx={{ fontSize: '14px !important' }} />}
                        label="Auto-populated from map"
                        size="small"
                        sx={{ bgcolor: '#ECFDF5', color: '#047857', fontWeight: 700, fontSize: '0.72rem' }}
                      />
                    )}
                  </Box>

                  <Grid container spacing={2}>
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        label="Address Line 1 (Building / Shop No. / Street) *"
                        placeholder="e.g. Shop #12, Ground Floor, MG Road"
                        value={line1}
                        onChange={(e) => setLine1(e.target.value)}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        fullWidth
                        label="Address Line 2 (Area / Landmark)"
                        placeholder="e.g. Near Metro Station"
                        value={line2}
                        onChange={(e) => setLine2(e.target.value)}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        fullWidth
                        label="PIN Code *"
                        placeholder="e.g. 560001"
                        value={pincode}
                        onChange={(e) => setPincode(e.target.value)}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        fullWidth
                        label="City *"
                        placeholder="e.g. Bengaluru"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        fullWidth
                        label="State *"
                        placeholder="e.g. Karnataka"
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                      />
                    </Grid>
                  </Grid>
                </Box>
              </Box>

              {/* SUBMIT BUTTON */}
              <Box sx={{ pt: 2 }}>
                <Button
                  fullWidth
                  type="submit"
                  variant="contained"
                  size="large"
                  disabled={isSubmitting}
                  sx={{
                    py: 1.5,
                    fontSize: '1rem',
                    fontWeight: 800,
                  }}
                >
                  {isSubmitting ? (
                    <CircularProgress size={24} color="inherit" />
                  ) : (
                    'Complete Seller Registration'
                  )}
                </Button>

                <Box sx={{ textAlign: 'center', mt: 2 }}>
                  <Typography variant="body2" sx={{ color: '#64748B' }}>
                    Already have a partner seller account?{' '}
                    <Button
                      component={RouterLink}
                      to="/login"
                      sx={{ textTransform: 'none', fontWeight: 700, color: '#FF7900' }}
                    >
                      Sign In
                    </Button>
                  </Typography>
                </Box>
              </Box>
            </Stack>
          </Box>
        </Paper>
      </Container>

      {/* Post Registration Credentials Summary Dialog */}
      <RegisterSuccessDialog
        open={showSuccessDialog}
        details={successDetails}
        onProceedToDashboard={handleProceedToDashboard}
        onGoToLogin={handleGoToLogin}
      />
    </Box>
  );
}

