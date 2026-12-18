import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Container,
  Divider,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import {
  AccountBalanceWalletOutlined as WalletIcon,
  AirportShuttle as VanIcon,
  ArrowBack as BackIcon,
  ArrowForward as ArrowIcon,
  BookmarkBorder as BookmarkIcon,
  CheckCircle as CheckIcon,
  DirectionsCar as CarIcon,
  EditOutlined as EditIcon,
  ElectricRickshaw as AutoIcon,
  FiberManualRecord as DotIcon,
  Inventory2Outlined as ParcelIcon,
  LocalShipping as MiniTruckIcon,
  MapOutlined as MapPinIcon,
  MyLocation as GpsIcon,
  NearMe as RouteIcon,
  Payment as RazorpayIcon,
  RadioButtonUnchecked as PendingDotIcon,
  Refresh as RefreshIcon,
  TwoWheeler as BikeIcon,
  VerifiedUserOutlined as OtpShieldIcon,
  WarningAmberRounded as FragileIcon,
} from '@mui/icons-material';
import type {
  Address,
  CarrierOrder,
  CarrierOrderStatus,
  CarrierPackageCategory,
  CarrierQuoteOption,
  CarrierQuoteResponse,
  CarrierVehicleOptionKey,
  DeliveryStopLocation,
} from '@ornate/types';

import api from '../api/client';
import { useAuthStore } from '../store/auth.store';
import PageBreadcrumbs from '../components/PageBreadcrumbs';
import CarrierRouteMap, {
  CarrierMapPinDialog,
  type PickedMapAddress,
} from '../components/CarrierRouteMap';
import {
  getCurrentCoords,
  openDeviceAppSettings,
  openDeviceLocationSettings,
  requestLocationPermissionForMap,
} from '../utils/permissions';
import {
  launchCarrierRazorpayCheckout,
  type CarrierGatewayConfig,
} from '../utils/carrierPayment';

type RazorpayGatewayConfig = CarrierGatewayConfig;

const VEHICLE_META: Array<{
  key: CarrierVehicleOptionKey;
  label: string;
  capacity: string;
  baseHint: string;
  Icon: React.ComponentType<{ sx?: any }>;
}> = [
  { key: 'two_wheeler', label: 'Two-Wheeler', capacity: 'Up to 20 kg', baseHint: 'Bike / Scooter', Icon: BikeIcon },
  { key: 'three_wheeler', label: 'Auto (3-Wheeler)', capacity: 'Up to 250 kg', baseHint: '3-Wheeler', Icon: AutoIcon },
  { key: 'car', label: 'Car', capacity: 'Up to 150 kg', baseHint: 'Sedan / Hatch', Icon: CarIcon },
  { key: 'van', label: 'Van', capacity: 'Up to 500 kg', baseHint: 'Delivery Van', Icon: VanIcon },
  { key: 'mini_truck', label: 'Mini Truck', capacity: 'Up to 1000 kg', baseHint: 'Cargo Truck', Icon: MiniTruckIcon },
];

const PACKAGE_CATEGORIES: Array<{ value: CarrierPackageCategory; label: string }> = [
  { value: 'gift', label: 'Gift' },
  { value: 'documents', label: 'Documents' },
  { value: 'electronics', label: 'Electronics' },
  { value: 'apparel', label: 'Apparel' },
  { value: 'groceries', label: 'Food / Groceries' },
  { value: 'household', label: 'Household' },
  { value: 'other', label: 'Other Parcel' },
];

const WEIGHT_OPTIONS = [
  'Up to 2 kg (Envelope / Small Box)',
  '2 – 10 kg (Medium Parcel)',
  '10 – 20 kg (Two-Wheeler Max)',
  '20 – 150 kg (Car / Auto Load)',
  '150 – 500 kg (Van Load)',
  '500 – 1000 kg (Mini Truck Load)',
];

const CARRIER_DRAFT_KEY = 'eshopy_carrier_draft_v1';

const EMPTY_STOP: DeliveryStopLocation = {
  name: '',
  phone: '',
  line1: '',
  line2: '',
  city: '',
  state: '',
  pincode: '',
};

function formatRupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function statusChipProps(status: CarrierOrderStatus): { label: string; color: 'default' | 'warning' | 'info' | 'success' | 'error' } {
  switch (status) {
    case 'payment_pending':
      return { label: 'Payment Pending', color: 'warning' };
    case 'searching_rider':
      return { label: 'Searching Rider', color: 'warning' };
    case 'rider_assigned':
      return { label: 'Rider Assigned', color: 'info' };
    case 'rider_accepted':
    case 'arrived_pickup':
      return { label: 'Rider En Route', color: 'info' };
    case 'picked_up':
    case 'in_transit':
    case 'arrived_drop':
      return { label: 'In Transit', color: 'info' };
    case 'delivered':
      return { label: 'Delivered', color: 'success' };
    case 'cancelled':
    case 'failed':
      return { label: status === 'failed' ? 'Failed' : 'Cancelled', color: 'error' };
    default:
      return { label: status, color: 'default' };
  }
}

export default function CarrierPage() {
  const theme = useTheme();
  const isLight = theme.palette.mode === 'light';
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, isAuthenticated } = useAuthStore();

  const [tab, setTab] = useState<0 | 1>(0);
  const [mobileStep, setMobileStep] = useState<1 | 2 | 3 | 4>(1);
  const [pickup, setPickup] = useState<DeliveryStopLocation>(() => ({
    ...EMPTY_STOP,
    name: user?.name || '',
    phone: (user as { mobileNumber?: string; phone?: string } | null)?.mobileNumber || '',
  }));
  const [drop, setDrop] = useState<DeliveryStopLocation>({ ...EMPTY_STOP });
  const [selectedVehicle, setSelectedVehicle] = useState<CarrierVehicleOptionKey>('two_wheeler');
  const [category, setCategory] = useState<CarrierPackageCategory>('gift');
  const [description, setDescription] = useState('');
  const [weightLabel, setWeightLabel] = useState(WEIGHT_OPTIONS[0]);
  const [isFragile, setIsFragile] = useState(false);
  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const [useWallet, setUseWallet] = useState(false);

  const [mapDialogTarget, setMapDialogTarget] = useState<'pickup' | 'drop' | null>(null);
  const [locatingPickup, setLocatingPickup] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resumingPaymentId, setResumingPaymentId] = useState<string | null>(null);
  const [cancellingDraftId, setCancellingDraftId] = useState<string | null>(null);

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  // Restore draft if user logged in mid-flow
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(CARRIER_DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, any>;
        if (parsed.pickup) setPickup(parsed.pickup);
        if (parsed.drop) setDrop(parsed.drop);
        if (parsed.selectedVehicle) setSelectedVehicle(parsed.selectedVehicle);
        if (parsed.category) setCategory(parsed.category);
        if (parsed.description) setDescription(parsed.description);
        if (parsed.weightLabel) setWeightLabel(parsed.weightLabel);
        if (typeof parsed.isFragile === 'boolean') setIsFragile(parsed.isFragile);
        if (parsed.deliveryInstructions) setDeliveryInstructions(parsed.deliveryInstructions);
        if (parsed.pickup?.line1 && parsed.drop?.line1 && parsed.description) {
          setMobileStep(4);
        }
        sessionStorage.removeItem(CARRIER_DRAFT_KEY);
      }
    } catch {
      // ignore
    }
  }, []);

  // Pre-fill pickup name/phone when user logs in
  useEffect(() => {
    if (!user) return;
    setPickup((prev) => ({
      ...prev,
      name: prev.name || user.name || '',
      phone: prev.phone || (user as { mobileNumber?: string; phone?: string }).mobileNumber || '',
    }));
  }, [user]);

  const { data: savedAddresses = [] } = useQuery<Address[]>({
    queryKey: ['my-addresses'],
    queryFn: async () => {
      const { data } = await api.get('/addresses');
      return data.data || [];
    },
    enabled: isAuthenticated,
  });

  const uniqueSavedAddresses = useMemo(() => {
    const seen = new Set<string>();
    const sorted = [...savedAddresses].sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
    return sorted.filter((addr) => {
      const norm = (val?: string) => (val || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const key = [
        norm(addr.label || 'saved'),
        norm(addr.line1),
        norm(addr.city),
        norm(addr.pincode),
      ].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [savedAddresses]);

  const { data: walletData } = useQuery<{ balance: number; balanceRupees: number } | null>({
    queryKey: ['my-wallet-balance'],
    queryFn: async () => {
      const { data } = await api.get('/wallet/balance');
      return data.data || null;
    },
    enabled: isAuthenticated,
  });

  const { data: gatewayConfig } = useQuery<RazorpayGatewayConfig>({
    queryKey: ['payment-gateway-config'],
    queryFn: async () => {
      try {
        const { data } = await api.get('/payments/config');
        return data.data;
      } catch {
        return {
          activeGateway: 'razorpay',
          razorpay: { keyId: import.meta.env.VITE_RAZORPAY_KEY_ID || '' },
        };
      }
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: rawShipments, isLoading: isLoadingShipments, refetch: refetchShipments } = useQuery<CarrierOrder[]>({
    queryKey: ['my-carrier-orders'],
    queryFn: async () => {
      const { data } = await api.get('/carrier/orders');
      return Array.isArray(data?.data?.items) ? (data.data.items as CarrierOrder[]) : [];
    },
    enabled: isAuthenticated,
  });
  const myShipments = Array.isArray(rawShipments) ? rawShipments : [];
  const pendingPaymentShipments = useMemo(
    () => myShipments.filter((s) => s.status === 'payment_pending'),
    [myShipments],
  );
  const confirmedShipments = useMemo(
    () => myShipments.filter((s) => s.status !== 'payment_pending'),
    [myShipments],
  );

  // Live quote query whenever stops have coords or pincodes
  const quoteKey = useMemo(
    () => [
      pickup.lat,
      pickup.lng,
      pickup.pincode,
      pickup.city,
      drop.lat,
      drop.lng,
      drop.pincode,
      drop.city,
    ],
    [pickup.lat, pickup.lng, pickup.pincode, pickup.city, drop.lat, drop.lng, drop.pincode, drop.city],
  );

  const hasPickupLocation = Boolean(
    (typeof pickup.lat === 'number' && typeof pickup.lng === 'number') ||
      (pickup.line1.trim().length > 0 && pickup.city.trim().length > 0 && pickup.pincode.trim().length >= 6),
  );
  const hasDropLocation = Boolean(
    (typeof drop.lat === 'number' && typeof drop.lng === 'number') ||
      (drop.line1.trim().length > 0 && drop.city.trim().length > 0 && drop.pincode.trim().length >= 6),
  );
  const canFetchQuote = hasPickupLocation && hasDropLocation;

  const {
    data: quoteData,
    isFetching: isFetchingQuote,
    isError: isQuoteError,
    refetch: refetchQuote,
  } = useQuery<CarrierQuoteResponse | null>({
    queryKey: ['carrier-quote', ...quoteKey],
    queryFn: async () => {
      const { data } = await api.post('/carrier/quote', {
        pickupLocation: pickup,
        dropLocation: drop,
      });
      return data.data as CarrierQuoteResponse;
    },
    enabled: canFetchQuote,
    staleTime: 30_000,
  });

  const selectedQuoteOption: CarrierQuoteOption | undefined = useMemo(() => {
    if (!canFetchQuote) return undefined;
    return quoteData?.vehicles?.find((v) => v.vehicleKey === selectedVehicle);
  }, [canFetchQuote, quoteData, selectedVehicle]);

  const hasLiveQuote = Boolean(canFetchQuote && quoteData && selectedQuoteOption);
  const estimatedTotalPaise = selectedQuoteOption?.totalFarePaise ?? 0;
  const availableWalletPaise = walletData?.balance ?? (user?.walletBalance ?? 0);
  const walletAppliedPaise =
    hasLiveQuote && useWallet ? Math.min(availableWalletPaise, estimatedTotalPaise) : 0;
  const razorpayPayablePaise = hasLiveQuote
    ? Math.max(0, estimatedTotalPaise - walletAppliedPaise)
    : 0;

  const applySavedAddress = (addr: Address, target: 'pickup' | 'drop') => {
    const next: DeliveryStopLocation = {
      name: addr.name || '',
      phone: addr.phone || '',
      line1: addr.line1 || '',
      line2: addr.line2 || '',
      city: addr.city || '',
      state: addr.state || '',
      pincode: addr.pincode || '',
    };
    if (target === 'pickup') {
      setPickup(next);
      setFieldErrors((prev) => {
        const copy = { ...prev };
        delete copy.pickupName;
        delete copy.pickupPhone;
        delete copy.pickupLine1;
        delete copy.pickupCity;
        delete copy.pickupPincode;
        return copy;
      });
    } else {
      setDrop(next);
      setFieldErrors((prev) => {
        const copy = { ...prev };
        delete copy.dropName;
        delete copy.dropPhone;
        delete copy.dropLine1;
        delete copy.dropCity;
        delete copy.dropPincode;
        return copy;
      });
    }
  };

  const handleUseCurrentGpsForPickup = async () => {
    setLocatingPickup(true);
    setFormError(null);
    try {
      const perm = await requestLocationPermissionForMap();
      if (!perm.granted) {
        if (perm.permanentlyDenied) {
          setFormError(
            'Location permission was denied. Tap "Pin on Map" or enable Location in App Settings.',
          );
          await openDeviceAppSettings();
        } else {
          setFormError(perm.message || 'Location permission denied. Tap "Pin on Map" instead.');
        }
        return;
      }
      if (perm.gpsHardwareOff) {
        setFormError('Device GPS is turned off. Please turn on Location Services.');
        await openDeviceLocationSettings();
        return;
      }

      const coords = await getCurrentCoords();
      if (!coords) {
        setFormError('Could not read GPS location. Tap "Pin on Map" to choose your pickup spot.');
        return;
      }

      const { lat, lng } = coords;
      try {
        const resp = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
        );
        if (resp.ok) {
          const json = (await resp.json()) as { address?: Record<string, string> };
          const a = json.address || {};
          setPickup((prev) => ({
            ...prev,
            lat,
            lng,
            line1:
              [a.house_number, a.road || a.suburb || a.neighbourhood].filter(Boolean).join(', ') ||
              prev.line1,
            city: a.city || a.town || a.village || a.suburb || prev.city,
            state: a.state || prev.state,
            pincode: a.postcode || prev.pincode,
          }));
        } else {
          setPickup((prev) => ({ ...prev, lat, lng }));
        }
      } catch {
        setPickup((prev) => ({ ...prev, lat, lng }));
      }
    } finally {
      setLocatingPickup(false);
    }
  };

  const handleMapConfirm = (picked: PickedMapAddress) => {
    if (mapDialogTarget === 'pickup') {
      setPickup((prev) => ({
        ...prev,
        lat: picked.lat,
        lng: picked.lng,
        line1: picked.line1 || prev.line1,
        city: picked.city || prev.city,
        state: picked.state || prev.state,
        pincode: picked.pincode || prev.pincode,
      }));
      setFieldErrors((prev) => {
        const copy = { ...prev };
        if (picked.line1) delete copy.pickupLine1;
        if (picked.city) delete copy.pickupCity;
        if (picked.pincode) delete copy.pickupPincode;
        return copy;
      });
    } else if (mapDialogTarget === 'drop') {
      setDrop((prev) => ({
        ...prev,
        lat: picked.lat,
        lng: picked.lng,
        line1: picked.line1 || prev.line1,
        city: picked.city || prev.city,
        state: picked.state || prev.state,
        pincode: picked.pincode || prev.pincode,
      }));
      setFieldErrors((prev) => {
        const copy = { ...prev };
        if (picked.line1) delete copy.dropLine1;
        if (picked.city) delete copy.dropCity;
        if (picked.pincode) delete copy.dropPincode;
        return copy;
      });
    }
  };

  const handleBookCarrier = async () => {
    setFormError(null);

    if (!isAuthenticated) {
      sessionStorage.setItem(
        CARRIER_DRAFT_KEY,
        JSON.stringify({
          pickup,
          drop,
          selectedVehicle,
          category,
          description,
          weightLabel,
          isFragile,
          deliveryInstructions,
        }),
      );
      navigate('/login?redirect=/carrier');
      return;
    }

    if (pendingPaymentShipments.length > 0) {
      const firstPending = pendingPaymentShipments[0];
      setFormError(
        `Complete payment for your pending Carrier booking (#${firstPending.bookingCode}) or cancel it below before creating a new order.`,
      );
      return;
    }

    const pickupValid = validatePickupFields();
    const dropValid = validateDropFields();
    const packageValid = validatePackageFields();
    const cleanDropPhone = drop.phone.replace(/\D/g, '');
    if (!pickupValid || !dropValid || !packageValid) {
      return;
    }

    setIsSubmitting(true);
    try {
      const createResp = await api.post('/carrier/orders', {
        vehicleKey: selectedVehicle,
        pickupLocation: pickup,
        dropLocation: { ...drop, phone: cleanDropPhone.slice(-10) },
        packageInfo: {
          category,
          description: description.trim(),
          weightLabel,
          isFragile,
          deliveryInstructions: deliveryInstructions.trim() || undefined,
        },
        walletAmountToUse: useWallet ? availableWalletPaise : 0,
        paymentMode: 'razorpay',
      });

      const booking = createResp.data?.data as CarrierOrder;

      queryClient.invalidateQueries({ queryKey: ['my-wallet-balance'] });
      queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] });

      // Paid in full via wallet
      if (booking.paymentStatus === 'paid' || booking.pricing.gatewayAmountPaise <= 0) {
        navigate(`/carrier/${booking.bookingCode}`);
        return;
      }

      await launchCarrierRazorpayCheckout({
        booking,
        gatewayConfig,
        userEmail: user?.email,
        onSuccess: async () => {
          await queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] });
          setIsSubmitting(false);
          navigate(`/carrier/${booking.bookingCode}`);
        },
        onError: (msg) => {
          queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] });
          setFormError(msg);
          setIsSubmitting(false);
        },
        onDismiss: () => {
          queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] });
          setIsSubmitting(false);
          setFormError('Payment was cancelled before completion. Complete payment below or cancel the draft.');
        },
      });
    } catch (err: any) {
      if (err?.response?.data?.error?.code === 'PENDING_PAYMENT_EXISTS') {
        queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] });
      }
      setFormError(
        err.response?.data?.error?.message ||
          err.message ||
          'Could not create Carrier booking.',
      );
      setIsSubmitting(false);
    }
  };

  const handleResumePendingPayment = async (booking: CarrierOrder) => {
    const targetId = booking.id || booking.bookingCode;
    setFormError(null);
    setResumingPaymentId(targetId);
    try {
      await launchCarrierRazorpayCheckout({
        booking,
        gatewayConfig,
        userEmail: user?.email,
        onSuccess: async () => {
          await queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] });
          setResumingPaymentId(null);
          navigate(`/carrier/${booking.bookingCode}`);
        },
        onError: (msg) => {
          queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] });
          setFormError(msg);
          setResumingPaymentId(null);
        },
        onDismiss: () => {
          queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] });
          setResumingPaymentId(null);
          setFormError('Razorpay checkout closed. Tap Pay Now whenever ready to dispatch.');
        },
      });
    } catch (err: any) {
      setFormError(err?.response?.data?.error?.message || err?.message || 'Could not reopen payment.');
      setResumingPaymentId(null);
    }
  };

  const handleCancelPendingDraft = async (booking: CarrierOrder) => {
    const targetId = booking.id || booking.bookingCode;
    setFormError(null);
    setCancellingDraftId(targetId);
    try {
      await api.post(`/carrier/orders/${booking.bookingCode}/cancel`, {
        reason: 'Payment abandoned / cancelled by sender',
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] }),
        queryClient.invalidateQueries({ queryKey: ['my-wallet-balance'] }),
      ]);
    } catch (err: any) {
      setFormError(err?.response?.data?.error?.message || 'Could not cancel pending booking.');
    } finally {
      setCancellingDraftId(null);
    }
  };

  const goToMobileStep = (step: 1 | 2 | 3 | 4) => {
    setFormError(null);
    setMobileStep(step);
    if (typeof document !== 'undefined') {
      document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const validatePickupFields = (): boolean => {
    const errors: Record<string, string> = {};
    const cleanPhone = pickup.phone.replace(/\D/g, '');
    if (!pickup.line1.trim()) errors.pickupLine1 = 'Enter pickup street, flat, or building.';
    if (!pickup.city.trim()) errors.pickupCity = 'Enter pickup city.';
    if (pickup.pincode.trim().length < 6) errors.pickupPincode = 'Enter 6-digit pincode.';
    if (!pickup.name.trim()) errors.pickupName = 'Enter sender full name.';
    if (cleanPhone.length < 10) errors.pickupPhone = 'Enter valid 10-digit mobile number.';
    setFieldErrors((prev) => ({ ...prev, ...errors }));
    return Object.keys(errors).length === 0;
  };

  const validateDropFields = (): boolean => {
    const errors: Record<string, string> = {};
    const cleanPhone = drop.phone.replace(/\D/g, '');
    if (!drop.name.trim()) errors.dropName = 'Enter receiver full name.';
    if (cleanPhone.length < 10) errors.dropPhone = 'Enter 10-digit mobile for Firebase OTP.';
    if (!drop.line1.trim()) errors.dropLine1 = 'Enter delivery street, house, or shop.';
    if (!drop.city.trim()) errors.dropCity = 'Enter delivery city.';
    if (drop.pincode.trim().length < 6) errors.dropPincode = 'Enter 6-digit pincode.';
    setFieldErrors((prev) => ({ ...prev, ...errors }));
    return Object.keys(errors).length === 0;
  };

  const validatePackageFields = (): boolean => {
    if (!description.trim()) {
      setFieldErrors((prev) => ({
        ...prev,
        description: 'Describe the parcel, gift, or product you are sending.',
      }));
      return false;
    }
    return true;
  };

  const handleMobileNextFromPickup = () => {
    setFormError(null);
    if (!validatePickupFields()) return;
    goToMobileStep(2);
  };

  const handleMobileNextFromDrop = () => {
    setFormError(null);
    if (!validateDropFields()) return;
    goToMobileStep(3);
  };

  const handleMobileNextFromPackage = () => {
    setFormError(null);
    if (!validatePackageFields()) return;
    goToMobileStep(4);
  };

  const borderHairline = isLight ? '#E5E7EB' : '#1E293B';
  const surfaceBg = isLight ? '#FFFFFF' : '#111827';
  const subtleBg = isLight ? '#F5F6F7' : '#0B0F19';
  const inputWellBg = isLight ? '#F8FAFC' : '#0F172A';
  const selectedVehicleLabel = VEHICLE_META.find((v) => v.key === selectedVehicle)?.label || 'Carrier';

  const wellFieldSx = {
    '& .MuiOutlinedInput-root': {
      borderRadius: '10px',
      bgcolor: inputWellBg,
      fontSize: '0.88rem',
      fontWeight: 600,
      transition: 'background-color 0.15s ease, box-shadow 0.15s ease',
      '& fieldset': {
        borderColor: borderHairline,
      },
      '&:hover fieldset': {
        borderColor: isLight ? '#CBD5E1' : '#334155',
      },
      '&.Mui-focused': {
        bgcolor: surfaceBg,
        boxShadow: '0 0 0 3px rgba(255, 121, 0, 0.12)',
      },
      '&.Mui-focused fieldset': {
        borderColor: '#FF7900',
        borderWidth: '1.5px',
      },
      '&.Mui-error fieldset': {
        borderColor: '#DC2626',
        borderWidth: '1.5px',
      },
      '&.Mui-error.Mui-focused': {
        boxShadow: '0 0 0 3px rgba(220, 38, 38, 0.12)',
      },
    },
    '& .MuiOutlinedInput-input': {
      py: 1.15,
      px: 1.5,
    },
    '& .MuiFormHelperText-root': {
      mx: 0.25,
      mt: 0.5,
      fontSize: '0.72rem',
      fontWeight: 600,
    },
  };

  const renderFieldLabel = (label: string, rightHint?: string) => (
    <Stack direction="row" justifyContent="space-between" alignItems="baseline" sx={{ mb: 0.55 }}>
      <Typography
        component="label"
        variant="caption"
        sx={{
          fontWeight: 700,
          fontSize: '0.73rem',
          color: isLight ? '#475569' : '#CBD5E1',
          letterSpacing: '0.01em',
        }}
      >
        {label}
      </Typography>
      {rightHint && (
        <Typography variant="caption" sx={{ fontSize: '0.67rem', color: 'text.secondary', fontWeight: 600 }}>
          {rightHint}
        </Typography>
      )}
    </Stack>
  );

  const renderSavedPills = (target: 'pickup' | 'drop') => {
    if (uniqueSavedAddresses.length === 0) return null;
    const activeStop = target === 'pickup' ? pickup : drop;
    return (
      <Box sx={{ mb: 1.75 }}>
        <Typography
          variant="caption"
          sx={{
            display: 'block',
            fontWeight: 700,
            fontSize: '0.69rem',
            color: 'text.secondary',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            mb: 0.75,
          }}
        >
          Saved Addresses
        </Typography>
        <Stack direction="row" spacing={0.85} sx={{ overflowX: 'auto', pb: 0.5, scrollbarWidth: 'none' }}>
          {uniqueSavedAddresses.slice(0, 4).map((addr) => {
            const isActive =
              activeStop.line1.trim().toLowerCase() === (addr.line1 || '').trim().toLowerCase() &&
              activeStop.pincode.trim() === (addr.pincode || '').trim();
            const shortStreet = (addr.line1 || '').split(',')[0]?.trim();
            return (
              <Box
                key={`${target}-${addr.id}`}
                onClick={() => applySavedAddress(addr, target)}
                role="button"
                tabIndex={0}
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 0.75,
                  px: 1.25,
                  py: 0.7,
                  borderRadius: '10px',
                  flexShrink: 0,
                  cursor: 'pointer',
                  border: isActive ? '1.5px solid #FF7900' : `1px solid ${borderHairline}`,
                  bgcolor: isActive ? 'rgba(255, 121, 0, 0.08)' : inputWellBg,
                  transition: 'border-color 0.15s ease, background-color 0.15s ease',
                }}
              >
                <BookmarkIcon sx={{ fontSize: 15, color: isActive ? '#FF7900' : 'text.secondary' }} />
                <Box>
                  <Typography
                    variant="caption"
                    sx={{
                      fontWeight: 800,
                      fontSize: '0.74rem',
                      display: 'block',
                      lineHeight: 1.15,
                      color: isActive ? '#FF7900' : 'text.primary',
                    }}
                  >
                    {addr.label || 'Saved'}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.67rem', display: 'block', lineHeight: 1.2 }}>
                    {shortStreet ? `${shortStreet.slice(0, 18)}, ` : ''}
                    {addr.pincode}
                  </Typography>
                </Box>
              </Box>
            );
          })}
        </Stack>
      </Box>
    );
  };

  const renderPickupFields = (showInlineMapButtons = true) => (
    <Box>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        flexWrap="wrap"
        gap={1}
        sx={{ mb: 1.5 }}
      >
        <Stack direction="row" spacing={1.25} alignItems="center">
          <Box
            sx={{
              width: 24,
              height: 24,
              borderRadius: '50%',
              bgcolor: 'rgba(255, 121, 0, 0.14)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: '#FF7900' }} />
          </Box>
          <Box>
            <Typography variant="subtitle2" fontWeight={800} sx={{ lineHeight: 1.2 }}>
              Pickup Stop
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Where the rider collects your parcel
            </Typography>
          </Box>
        </Stack>

        {showInlineMapButtons && (
          <Stack direction="row" spacing={0.75}>
            <Button
              size="small"
              variant="outlined"
              onClick={handleUseCurrentGpsForPickup}
              disabled={locatingPickup}
              startIcon={locatingPickup ? <CircularProgress size={12} /> : <GpsIcon sx={{ fontSize: 15 }} />}
              sx={{ borderRadius: '8px', py: 0.45, px: 1.2, fontSize: '0.74rem', fontWeight: 700 }}
            >
              Current Location
            </Button>
            <Button
              size="small"
              variant="outlined"
              onClick={() => setMapDialogTarget('pickup')}
              startIcon={<MapPinIcon sx={{ fontSize: 15 }} />}
              sx={{ borderRadius: '8px', py: 0.45, px: 1.2, fontSize: '0.74rem', fontWeight: 700 }}
            >
              Pin on Map
            </Button>
          </Stack>
        )}
      </Stack>

      {renderSavedPills('pickup')}

      <Grid container spacing={1.5}>
        <Grid item xs={12}>
          {renderFieldLabel('Pickup Street / Flat / Building')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="House no., building, street name"
            value={pickup.line1}
            error={Boolean(fieldErrors.pickupLine1)}
            helperText={fieldErrors.pickupLine1}
            onChange={(e) => {
              clearFieldError('pickupLine1');
              setPickup((p) => ({ ...p, line1: e.target.value }));
            }}
            sx={wellFieldSx}
          />
        </Grid>
        <Grid item xs={12} sm={4}>
          {renderFieldLabel('Landmark', 'Optional')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="Near gate, shop..."
            value={pickup.line2 || ''}
            onChange={(e) => setPickup((p) => ({ ...p, line2: e.target.value }))}
            sx={wellFieldSx}
          />
        </Grid>
        <Grid item xs={6} sm={4}>
          {renderFieldLabel('City')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="Bengaluru"
            value={pickup.city}
            error={Boolean(fieldErrors.pickupCity)}
            helperText={fieldErrors.pickupCity}
            onChange={(e) => {
              clearFieldError('pickupCity');
              setPickup((p) => ({ ...p, city: e.target.value }));
            }}
            sx={wellFieldSx}
          />
        </Grid>
        <Grid item xs={6} sm={4}>
          {renderFieldLabel('Pincode')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="560001"
            inputProps={{ inputMode: 'numeric' }}
            value={pickup.pincode}
            error={Boolean(fieldErrors.pickupPincode)}
            helperText={fieldErrors.pickupPincode}
            onChange={(e) => {
              clearFieldError('pickupPincode');
              setPickup((p) => ({ ...p, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }));
            }}
            sx={wellFieldSx}
          />
        </Grid>
        <Grid item xs={12} sm={6}>
          {renderFieldLabel('Sender Name')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="Full name"
            value={pickup.name}
            error={Boolean(fieldErrors.pickupName)}
            helperText={fieldErrors.pickupName}
            onChange={(e) => {
              clearFieldError('pickupName');
              setPickup((p) => ({ ...p, name: e.target.value }));
            }}
            sx={wellFieldSx}
          />
        </Grid>
        <Grid item xs={12} sm={6}>
          {renderFieldLabel('Sender Mobile')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="10-digit mobile"
            inputProps={{ inputMode: 'tel' }}
            value={pickup.phone}
            error={Boolean(fieldErrors.pickupPhone)}
            helperText={fieldErrors.pickupPhone}
            onChange={(e) => {
              clearFieldError('pickupPhone');
              setPickup((p) => ({ ...p, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }));
            }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start" sx={{ mr: 0.5, '& p': { fontWeight: 700, fontSize: '0.85rem' } }}>
                  +91
                </InputAdornment>
              ),
            }}
            sx={wellFieldSx}
          />
        </Grid>
      </Grid>
    </Box>
  );

  const renderDropFields = (showInlineMapButtons = true) => (
    <Box>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        flexWrap="wrap"
        gap={1}
        sx={{ mb: 1.5 }}
      >
        <Stack direction="row" spacing={1.25} alignItems="center">
          <Box
            sx={{
              width: 24,
              height: 24,
              borderRadius: '7px',
              bgcolor: isLight ? 'rgba(23, 43, 48, 0.1)' : 'rgba(16, 185, 129, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Box sx={{ width: 9, height: 9, borderRadius: '2px', bgcolor: isLight ? '#172B30' : '#10B981' }} />
          </Box>
          <Box>
            <Stack direction="row" spacing={0.75} alignItems="center">
              <Typography variant="subtitle2" fontWeight={800} sx={{ lineHeight: 1.2 }}>
                Drop Stop
              </Typography>
              <Chip
                size="small"
                icon={<OtpShieldIcon sx={{ fontSize: '13px !important', color: '#10B981 !important' }} />}
                label="OTP Delivery"
                sx={{
                  height: 20,
                  fontSize: '0.66rem',
                  fontWeight: 700,
                  bgcolor: 'rgba(16, 185, 129, 0.12)',
                  color: '#059669',
                }}
              />
            </Stack>
            <Typography variant="caption" color="text.secondary">
              Receiver verifies handover with a 6-digit Firebase OTP
            </Typography>
          </Box>
        </Stack>

        {showInlineMapButtons && (
          <Button
            size="small"
            variant="outlined"
            onClick={() => setMapDialogTarget('drop')}
            startIcon={<MapPinIcon sx={{ fontSize: 15 }} />}
            sx={{ borderRadius: '8px', py: 0.45, px: 1.2, fontSize: '0.74rem', fontWeight: 700 }}
          >
            Pin Drop on Map
          </Button>
        )}
      </Stack>

      {renderSavedPills('drop')}

      <Grid container spacing={1.5}>
        <Grid item xs={12} sm={6}>
          {renderFieldLabel('Receiver Name')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="Who will receive?"
            value={drop.name}
            error={Boolean(fieldErrors.dropName)}
            helperText={fieldErrors.dropName}
            onChange={(e) => {
              clearFieldError('dropName');
              setDrop((d) => ({ ...d, name: e.target.value }));
            }}
            sx={wellFieldSx}
          />
        </Grid>
        <Grid item xs={12} sm={6}>
          {renderFieldLabel('Receiver Mobile', 'OTP sent here')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="10-digit mobile"
            inputProps={{ inputMode: 'tel' }}
            value={drop.phone}
            error={Boolean(fieldErrors.dropPhone)}
            helperText={fieldErrors.dropPhone}
            onChange={(e) => {
              clearFieldError('dropPhone');
              setDrop((d) => ({ ...d, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }));
            }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start" sx={{ mr: 0.5, '& p': { fontWeight: 700, fontSize: '0.85rem' } }}>
                  +91
                </InputAdornment>
              ),
            }}
            sx={wellFieldSx}
          />
        </Grid>
        <Grid item xs={12}>
          {renderFieldLabel('Delivery Street / House / Shop')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="House no., floor, street name"
            value={drop.line1}
            error={Boolean(fieldErrors.dropLine1)}
            helperText={fieldErrors.dropLine1}
            onChange={(e) => {
              clearFieldError('dropLine1');
              setDrop((d) => ({ ...d, line1: e.target.value }));
            }}
            sx={wellFieldSx}
          />
        </Grid>
        <Grid item xs={12} sm={4}>
          {renderFieldLabel('Landmark', 'Optional')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="Opposite park..."
            value={drop.line2 || ''}
            onChange={(e) => setDrop((d) => ({ ...d, line2: e.target.value }))}
            sx={wellFieldSx}
          />
        </Grid>
        <Grid item xs={6} sm={4}>
          {renderFieldLabel('City')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="Bengaluru"
            value={drop.city}
            error={Boolean(fieldErrors.dropCity)}
            helperText={fieldErrors.dropCity}
            onChange={(e) => {
              clearFieldError('dropCity');
              setDrop((d) => ({ ...d, city: e.target.value }));
            }}
            sx={wellFieldSx}
          />
        </Grid>
        <Grid item xs={6} sm={4}>
          {renderFieldLabel('Pincode')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="560001"
            inputProps={{ inputMode: 'numeric' }}
            value={drop.pincode}
            error={Boolean(fieldErrors.dropPincode)}
            helperText={fieldErrors.dropPincode}
            onChange={(e) => {
              clearFieldError('dropPincode');
              setDrop((d) => ({ ...d, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }));
            }}
            sx={wellFieldSx}
          />
        </Grid>
      </Grid>
    </Box>
  );

  const renderPackageFields = () => (
    <>
      <Typography
        variant="caption"
        sx={{
          display: 'block',
          fontWeight: 700,
          fontSize: '0.73rem',
          color: isLight ? '#475569' : '#CBD5E1',
          mb: 0.85,
        }}
      >
        Parcel Category
      </Typography>
      <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
        {PACKAGE_CATEGORIES.map((c) => {
          const active = category === c.value;
          return (
            <Chip
              key={c.value}
              label={c.label}
              onClick={() => setCategory(c.value)}
              sx={{
                height: 32,
                borderRadius: '8px',
                fontWeight: 700,
                fontSize: '0.78rem',
                border: active ? '1.5px solid #FF7900' : `1px solid ${borderHairline}`,
                bgcolor: active ? '#FF7900' : inputWellBg,
                color: active ? '#FFFFFF' : 'text.primary',
                cursor: 'pointer',
                '&:hover': {
                  bgcolor: active ? '#E85D04' : isLight ? '#F1F5F9' : '#1E293B',
                },
              }}
            />
          );
        })}
      </Stack>

      <Grid container spacing={1.5}>
        <Grid item xs={12} sm={7}>
          {renderFieldLabel('What are you sending?')}
          <TextField
            fullWidth
            hiddenLabel
            placeholder="e.g. Birthday gift box, sealed laptop, cake carton..."
            value={description}
            error={Boolean(fieldErrors.description)}
            helperText={fieldErrors.description}
            onChange={(e) => {
              clearFieldError('description');
              setDescription(e.target.value);
            }}
            sx={wellFieldSx}
          />
        </Grid>
        <Grid item xs={12} sm={5}>
          {renderFieldLabel('Approximate Weight')}
          <TextField
            select
            fullWidth
            hiddenLabel
            value={weightLabel}
            onChange={(e) => setWeightLabel(e.target.value)}
            sx={wellFieldSx}
          >
            {WEIGHT_OPTIONS.map((w) => (
              <MenuItem key={w} value={w}>
                {w}
              </MenuItem>
            ))}
          </TextField>
        </Grid>
        <Grid item xs={12}>
          {renderFieldLabel('Instructions for Rider', 'Optional')}
          <TextField
            fullWidth
            hiddenLabel
            multiline
            rows={2}
            placeholder="Call receiver at main gate, keep upright, fragile gift..."
            value={deliveryInstructions}
            onChange={(e) => setDeliveryInstructions(e.target.value)}
            sx={wellFieldSx}
          />
        </Grid>
        <Grid item xs={12}>
          <Box
            onClick={() => setIsFragile((prev) => !prev)}
            role="button"
            tabIndex={0}
            sx={{
              p: 1.25,
              borderRadius: '10px',
              border: isFragile ? '1.5px solid #F59E0B' : `1px solid ${borderHairline}`,
              bgcolor: isFragile ? 'rgba(245, 158, 11, 0.08)' : inputWellBg,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              cursor: 'pointer',
            }}
          >
            <Stack direction="row" spacing={1} alignItems="center">
              <FragileIcon sx={{ fontSize: 20, color: '#F59E0B' }} />
              <Box>
                <Typography variant="body2" fontWeight={700} sx={{ lineHeight: 1.2 }}>
                  Fragile parcel
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Flag rider to handle upright with extra care
                </Typography>
              </Box>
            </Stack>
            <Switch
              checked={isFragile}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setIsFragile(e.target.checked)}
              color="warning"
            />
          </Box>
        </Grid>
      </Grid>
    </>
  );

  const renderVehicleList = () => {
    if (canFetchQuote && isFetchingQuote && !quoteData) {
      return (
        <Box sx={{ py: 4, textAlign: 'center' }}>
          <CircularProgress size={26} sx={{ color: '#FF7900', mb: 1.25 }} />
          <Typography variant="body2" fontWeight={700}>
            Calculating live fares for your route...
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Matching road distance and nearest vehicles
          </Typography>
        </Box>
      );
    }

    if (canFetchQuote && isQuoteError && !quoteData) {
      return (
        <Alert
          severity="warning"
          sx={{ borderRadius: '8px' }}
          action={
            <Button size="small" color="inherit" onClick={() => void refetchQuote()}>
              Retry
            </Button>
          }
        >
          Could not fetch route fare right now. Tap Retry to calculate exact fares.
        </Alert>
      );
    }

    return (
      <Stack spacing={1.1}>
        {VEHICLE_META.map((v) => {
          const liveQuote = canFetchQuote
            ? quoteData?.vehicles?.find((q) => q.vehicleKey === v.key)
            : undefined;
          const isSelected = selectedVehicle === v.key;
          const IconComp = v.Icon;
          const nearbyCount = liveQuote?.nearbyRidersCount;

          return (
            <Box
              key={v.key}
              onClick={() => setSelectedVehicle(v.key)}
              role="button"
              tabIndex={0}
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1.5,
                p: 1.5,
                borderRadius: '8px',
                cursor: 'pointer',
                border: isSelected ? '1.5px solid #FF7900' : `1px solid ${borderHairline}`,
                bgcolor: isSelected
                  ? isLight
                    ? 'rgba(255, 121, 0, 0.05)'
                    : 'rgba(255, 121, 0, 0.12)'
                  : 'transparent',
                transition: 'border-color 0.15s ease, background-color 0.15s ease',
                '&:hover': {
                  borderColor: isSelected ? '#FF7900' : '#94A3B8',
                },
              }}
            >
              <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
                <Box
                  sx={{
                    width: 44,
                    height: 44,
                    borderRadius: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bgcolor: isSelected ? '#FF7900' : isLight ? '#F5F6F7' : '#1E293B',
                    color: isSelected ? '#FFFFFF' : isLight ? '#172B30' : '#E2E8F0',
                    flexShrink: 0,
                  }}
                >
                  <IconComp sx={{ fontSize: 24 }} />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap">
                    <Typography variant="subtitle2" fontWeight={800}>
                      {v.label}
                    </Typography>
                    <Chip
                      size="small"
                      label={v.capacity}
                      sx={{
                        height: 20,
                        fontSize: '0.67rem',
                        fontWeight: 700,
                        bgcolor: isLight ? '#F1F5F9' : '#1E293B',
                      }}
                    />
                  </Stack>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.2 }}>
                    {liveQuote
                      ? `${liveQuote.dimensionsLabel} · ~${liveQuote.etaMinutes} min · ${
                          nearbyCount && nearbyCount > 0
                            ? `${nearbyCount} rider${nearbyCount > 1 ? 's' : ''} nearby`
                            : 'Dispatch queue'
                        }`
                      : `${v.baseHint} · ${v.capacity}`}
                  </Typography>
                </Box>
              </Stack>

              <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                {liveQuote ? (
                  <>
                    <Typography
                      variant="subtitle1"
                      sx={{
                        fontWeight: 900,
                        fontVariantNumeric: 'tabular-nums',
                        color: isSelected ? '#FF7900' : 'text.primary',
                      }}
                    >
                      {formatRupees(liveQuote.totalFarePaise)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.68rem' }}>
                      Exact fare
                    </Typography>
                  </>
                ) : (
                  <Chip
                    size="small"
                    label={isFetchingQuote ? 'Calculating...' : 'Select route'}
                    sx={{
                      height: 24,
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      bgcolor: isLight ? '#F5F6F7' : '#1E293B',
                      color: 'text.secondary',
                    }}
                  />
                )}
              </Box>
            </Box>
          );
        })}
      </Stack>
    );
  };

  const renderPaymentDetails = () => (
    <>
      <Box
        sx={{
          p: 1.5,
          mb: 1.75,
          borderRadius: '8px',
          border: `1px solid ${borderHairline}`,
          bgcolor: subtleBg,
        }}
      >
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
          <RazorpayIcon sx={{ fontSize: 18, color: '#FF7900' }} />
          <Typography variant="body2" fontWeight={800}>
            Online Payment (Razorpay) + Wallet
          </Typography>
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Pay securely via UPI, Cards, NetBanking (Razorpay) or E-Shopy Wallet. Cash on delivery is disabled for Carrier bookings.
        </Typography>

        {isAuthenticated && (
          <Box
            sx={{
              pt: 1,
              borderTop: `1px dashed ${borderHairline}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Stack direction="row" spacing={1} alignItems="center">
              <WalletIcon sx={{ fontSize: 18, color: '#10B981' }} />
              <Box>
                <Typography variant="caption" fontWeight={800} display="block">
                  Use E-Shopy Wallet
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Available: {formatRupees(availableWalletPaise)}
                </Typography>
              </Box>
            </Stack>
            <Switch
              size="small"
              checked={useWallet}
              disabled={availableWalletPaise <= 0 || !hasLiveQuote}
              onChange={(e) => setUseWallet(e.target.checked)}
            />
          </Box>
        )}
      </Box>

      {hasLiveQuote && selectedQuoteOption ? (
        <Stack spacing={0.85} sx={{ mb: 2 }}>
          <Stack direction="row" justifyContent="space-between">
            <Typography variant="body2" color="text.secondary">
              Base Fare ({selectedVehicleLabel})
            </Typography>
            <Typography variant="body2" fontWeight={700} sx={{ fontVariantNumeric: 'tabular-nums' }}>
              {formatRupees(selectedQuoteOption.baseFarePaise)}
            </Typography>
          </Stack>
          {selectedQuoteOption.distanceFarePaise > 0 && (
            <Stack direction="row" justifyContent="space-between">
              <Typography variant="body2" color="text.secondary">
                Distance Charge ({selectedQuoteOption.distanceKm} km)
              </Typography>
              <Typography variant="body2" fontWeight={700} sx={{ fontVariantNumeric: 'tabular-nums' }}>
                {formatRupees(selectedQuoteOption.distanceFarePaise)}
              </Typography>
            </Stack>
          )}
          <Stack direction="row" justifyContent="space-between">
            <Typography variant="body2" color="text.secondary">
              GST (5%)
            </Typography>
            <Typography variant="body2" fontWeight={700} sx={{ fontVariantNumeric: 'tabular-nums' }}>
              {formatRupees(selectedQuoteOption.gstPaise)}
            </Typography>
          </Stack>
          {walletAppliedPaise > 0 && (
            <Stack direction="row" justifyContent="space-between">
              <Typography variant="body2" sx={{ color: '#10B981', fontWeight: 700 }}>
                Wallet Applied
              </Typography>
              <Typography
                variant="body2"
                sx={{ color: '#10B981', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}
              >
                -{formatRupees(walletAppliedPaise)}
              </Typography>
            </Stack>
          )}
          <Divider sx={{ my: 0.5 }} />
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="subtitle1" fontWeight={800}>
              Total Payable
            </Typography>
            <Typography
              variant="h6"
              sx={{ fontWeight: 900, color: '#FF7900', fontVariantNumeric: 'tabular-nums' }}
            >
              {formatRupees(razorpayPayablePaise > 0 ? razorpayPayablePaise : estimatedTotalPaise)}
            </Typography>
          </Stack>
        </Stack>
      ) : (
        <Box
          sx={{
            p: 1.5,
            mb: 2,
            borderRadius: '8px',
            border: `1px dashed ${borderHairline}`,
            bgcolor: subtleBg,
          }}
        >
          <Typography variant="caption" fontWeight={800} display="block" sx={{ mb: 1 }}>
            {isFetchingQuote ? 'CALCULATING LIVE FARE...' : 'ROUTE REQUIRED FOR FARE'}
          </Typography>
          <Stack spacing={0.75}>
            <Stack direction="row" spacing={1} alignItems="center">
              {hasPickupLocation ? (
                <CheckIcon sx={{ fontSize: 16, color: '#10B981' }} />
              ) : (
                <PendingDotIcon sx={{ fontSize: 16, color: '#94A3B8' }} />
              )}
              <Typography variant="caption" color={hasPickupLocation ? 'text.primary' : 'text.secondary'}>
                {hasPickupLocation
                  ? `Pickup ready${pickup.city ? `: ${pickup.city}` : ''}`
                  : 'Select or enter pickup location'}
              </Typography>
            </Stack>
            <Stack direction="row" spacing={1} alignItems="center">
              {hasDropLocation ? (
                <CheckIcon sx={{ fontSize: 16, color: '#10B981' }} />
              ) : (
                <PendingDotIcon sx={{ fontSize: 16, color: '#94A3B8' }} />
              )}
              <Typography variant="caption" color={hasDropLocation ? 'text.primary' : 'text.secondary'}>
                {hasDropLocation
                  ? `Drop ready${drop.city ? `: ${drop.city}` : ''}`
                  : 'Select or enter delivery drop location'}
              </Typography>
            </Stack>
          </Stack>
        </Box>
      )}
    </>
  );

  return (
    <Box sx={{ bgcolor: subtleBg, minHeight: '85vh', pb: { xs: 16, md: 8 }, pt: { xs: 1.5, md: 3 } }}>
      <Container maxWidth="lg">
        <PageBreadcrumbs
          items={[
            { label: 'Home', to: '/' },
            { label: 'E-Shopy Carrier' },
          ]}
        />

        {/* Compact Operational Header + Mode Switcher */}
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          justifyContent="space-between"
          alignItems={{ xs: 'flex-start', sm: 'center' }}
          spacing={1.5}
          sx={{ mb: 2.5 }}
        >
          <Box>
            <Stack direction="row" spacing={1} alignItems="center">
              <Typography
                variant="h4"
                sx={{
                  fontWeight: 900,
                  fontSize: { xs: '1.35rem', md: '1.75rem' },
                  letterSpacing: '-0.025em',
                }}
              >
                E-Shopy Carrier
              </Typography>
              <Chip
                size="small"
                label="ON-DEMAND DISPATCH"
                sx={{
                  height: 22,
                  fontSize: '0.66rem',
                  fontWeight: 800,
                  bgcolor: 'rgba(255, 121, 0, 0.12)',
                  color: '#FF7900',
                  border: '1px solid rgba(255, 121, 0, 0.35)',
                }}
              />
            </Stack>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ mt: 0.3, display: { xs: tab === 0 ? 'none' : 'block', sm: 'block' } }}
            >
              Send parcels, gifts, or bulk loads across the city — auto-dispatched to the nearest rider in your chosen vehicle.
            </Typography>
          </Box>

          <Paper
            elevation={0}
            sx={{
              border: `1px solid ${borderHairline}`,
              bgcolor: surfaceBg,
              borderRadius: '8px',
              p: 0.35,
            }}
          >
            <Tabs
              value={tab}
              onChange={(_, v) => setTab(v)}
              sx={{
                minHeight: 36,
                '& .MuiTabs-indicator': { display: 'none' },
                '& .MuiTab-root': {
                  minHeight: 32,
                  py: 0.5,
                  px: 1.75,
                  borderRadius: '6px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  textTransform: 'none',
                },
                '& .Mui-selected': {
                  bgcolor: '#FF7900',
                  color: '#FFFFFF !important',
                },
              }}
            >
              <Tab label="Book Carrier" />
              <Tab
                label={
                  confirmedShipments.length > 0
                    ? `My Shipments (${confirmedShipments.length})`
                    : 'My Shipments'
                }
              />
            </Tabs>
          </Paper>
        </Stack>

        {pendingPaymentShipments.length > 0 && (
          <Stack spacing={1.25} sx={{ mb: 2 }}>
            {pendingPaymentShipments.map((pending) => {
              const targetId = pending.id || pending.bookingCode;
              const isPaying = resumingPaymentId === targetId;
              const isCancelling = cancellingDraftId === targetId;
              return (
                <Paper
                  key={targetId}
                  elevation={0}
                  sx={{
                    p: 2,
                    borderRadius: '10px',
                    border: '1.5px solid #F59E0B',
                    bgcolor: isLight ? '#FFFBEB' : 'rgba(245, 158, 11, 0.1)',
                  }}
                >
                  <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    justifyContent="space-between"
                    alignItems={{ xs: 'flex-start', sm: 'center' }}
                    spacing={1.5}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                        <Chip
                          size="small"
                          color="warning"
                          label="Payment Pending (Not Dispatched)"
                          sx={{ fontWeight: 800, height: 22 }}
                        />
                        <Typography variant="subtitle2" fontWeight={800}>
                          #{pending.bookingCode} · {pending.vehicleLabel}
                        </Typography>
                      </Stack>
                      <Typography variant="body2" sx={{ fontWeight: 600, mt: 0.5 }}>
                        {pending.packageInfo?.description || 'Carrier Parcel'} ·{' '}
                        {pending.pickupLocation?.city} → {pending.dropLocation?.city}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Complete payment to confirm this booking and assign the nearest rider.
                      </Typography>
                    </Box>

                    <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0, width: { xs: '100%', sm: 'auto' } }}>
                      <Button
                        variant="outlined"
                        color="error"
                        size="small"
                        disabled={isPaying || isCancelling}
                        onClick={() => void handleCancelPendingDraft(pending)}
                        sx={{ fontWeight: 700, textTransform: 'none' }}
                      >
                        {isCancelling ? 'Cancelling...' : 'Cancel Draft'}
                      </Button>
                      <Button
                        variant="contained"
                        size="small"
                        disabled={isPaying || isCancelling}
                        onClick={() => void handleResumePendingPayment(pending)}
                        sx={{
                          bgcolor: '#FF7900',
                          color: '#FFFFFF',
                          fontWeight: 800,
                          textTransform: 'none',
                          '&:hover': { bgcolor: '#E85D04' },
                        }}
                      >
                        {isPaying
                          ? 'Opening Razorpay...'
                          : `Pay ${formatRupees(pending.pricing?.gatewayAmountPaise ?? pending.pricing?.grandTotalPaise ?? 0)} Now`}
                      </Button>
                    </Stack>
                  </Stack>
                </Paper>
              );
            })}
          </Stack>
        )}

        {tab === 0 ? (
          isMobile ? (
            /* MOBILE: STEP-BY-STEP OLA / UBER / RAPIDO FLOW */
            <Stack spacing={1.75}>
              {/* 4-Step Progress Rail */}
              <Paper
                elevation={0}
                sx={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  border: `1px solid ${borderHairline}`,
                  bgcolor: surfaceBg,
                  borderRadius: '12px',
                  overflow: 'hidden',
                }}
              >
                {[
                  { num: 1 as const, label: 'Pickup' },
                  { num: 2 as const, label: 'Drop' },
                  { num: 3 as const, label: 'Parcel' },
                  { num: 4 as const, label: 'Vehicles' },
                ].map((s) => {
                  const isActive = mobileStep === s.num;
                  const isDone = mobileStep > s.num;
                  const canTap = isDone;
                  return (
                    <Box
                      key={s.num}
                      onClick={() => {
                        if (canTap) goToMobileStep(s.num);
                      }}
                      sx={{
                        py: 1,
                        px: 0.5,
                        textAlign: 'center',
                        cursor: canTap ? 'pointer' : 'default',
                        borderBottom: isActive
                          ? '2.5px solid #FF7900'
                          : isDone
                            ? '2.5px solid #10B981'
                            : '2.5px solid transparent',
                        bgcolor: isActive
                          ? isLight
                            ? 'rgba(255, 121, 0, 0.06)'
                            : 'rgba(255, 121, 0, 0.14)'
                          : 'transparent',
                      }}
                    >
                      <Stack direction="row" spacing={0.5} justifyContent="center" alignItems="center">
                        {isDone ? (
                          <CheckIcon sx={{ fontSize: 14, color: '#10B981' }} />
                        ) : (
                          <Box
                            sx={{
                              width: 16,
                              height: 16,
                              borderRadius: '50%',
                              fontSize: '0.65rem',
                              fontWeight: 800,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              bgcolor: isActive ? '#FF7900' : isLight ? '#E2E8F0' : '#334155',
                              color: isActive ? '#FFFFFF' : 'text.secondary',
                            }}
                          >
                            {s.num}
                          </Box>
                        )}
                        <Typography
                          variant="caption"
                          sx={{
                            fontWeight: isActive || isDone ? 800 : 600,
                            fontSize: '0.73rem',
                            color: isActive ? '#FF7900' : isDone ? 'text.primary' : 'text.secondary',
                          }}
                        >
                          {s.label}
                        </Typography>
                      </Stack>
                    </Box>
                  );
                })}
              </Paper>

              {formError && (
                <Alert severity="error" onClose={() => setFormError(null)} sx={{ borderRadius: '8px' }}>
                  {formError}
                </Alert>
              )}

              {/* STEP 1: PICKUP LOCATION */}
              {mobileStep === 1 && (
                <Stack spacing={1.5}>
                  <Paper
                    elevation={0}
                    sx={{
                      p: 1,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                      position: 'relative',
                      overflow: 'hidden',
                    }}
                  >
                    <CarrierRouteMap pickup={pickup} drop={EMPTY_STOP} height={265} />
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{
                        position: 'absolute',
                        bottom: 18,
                        left: 18,
                        zIndex: 5,
                      }}
                    >
                      <Button
                        size="small"
                        variant="contained"
                        onClick={handleUseCurrentGpsForPickup}
                        disabled={locatingPickup}
                        startIcon={locatingPickup ? <CircularProgress size={13} color="inherit" /> : <GpsIcon sx={{ fontSize: 15 }} />}
                        sx={{
                          bgcolor: isLight ? '#FFFFFF' : '#111827',
                          color: isLight ? '#172B30' : '#FFFFFF',
                          border: `1px solid ${borderHairline}`,
                          boxShadow: '0 4px 12px rgba(15, 23, 42, 0.14)',
                          borderRadius: '10px',
                          fontWeight: 800,
                          fontSize: '0.75rem',
                          px: 1.35,
                          py: 0.65,
                          '&:hover': { bgcolor: isLight ? '#F8FAFC' : '#1E293B' },
                        }}
                      >
                        Current Location
                      </Button>
                      <Button
                        size="small"
                        variant="contained"
                        onClick={() => setMapDialogTarget('pickup')}
                        startIcon={<MapPinIcon sx={{ fontSize: 15, color: '#FF7900' }} />}
                        sx={{
                          bgcolor: isLight ? '#FFFFFF' : '#111827',
                          color: '#FF7900',
                          border: '1px solid rgba(255, 121, 0, 0.35)',
                          boxShadow: '0 4px 12px rgba(15, 23, 42, 0.14)',
                          borderRadius: '10px',
                          fontWeight: 800,
                          fontSize: '0.75rem',
                          px: 1.35,
                          py: 0.65,
                          '&:hover': { bgcolor: isLight ? '#FFF7ED' : '#1E293B' },
                        }}
                      >
                        Pin on Map
                      </Button>
                    </Stack>
                  </Paper>
                  <Paper
                    elevation={0}
                    sx={{
                      p: 2,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    {renderPickupFields(false)}
                  </Paper>
                </Stack>
              )}

              {/* STEP 2: DROP LOCATION */}
              {mobileStep === 2 && (
                <Stack spacing={1.5}>
                  <Paper
                    elevation={0}
                    onClick={() => goToMobileStep(1)}
                    sx={{
                      px: 1.5,
                      py: 1.15,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 1,
                      cursor: 'pointer',
                    }}
                  >
                    <Stack direction="row" spacing={1.1} alignItems="center" sx={{ minWidth: 0 }}>
                      <DotIcon sx={{ fontSize: 11, color: '#FF7900', flexShrink: 0 }} />
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="caption" color="text.secondary" fontWeight={700} display="block" sx={{ fontSize: '0.67rem', textTransform: 'uppercase' }}>
                          Pickup From
                        </Typography>
                        <Typography variant="body2" fontWeight={700} noWrap>
                          {pickup.line1}, {pickup.city} {pickup.pincode}
                        </Typography>
                      </Box>
                    </Stack>
                    <Chip
                      size="small"
                      icon={<EditIcon sx={{ fontSize: 13 }} />}
                      label="Edit"
                      sx={{ fontWeight: 700, fontSize: '0.72rem', flexShrink: 0, borderRadius: '8px' }}
                    />
                  </Paper>

                  <Paper
                    elevation={0}
                    sx={{
                      p: 1,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                      position: 'relative',
                      overflow: 'hidden',
                    }}
                  >
                    <CarrierRouteMap pickup={pickup} drop={drop} height={265} />
                    <Box sx={{ position: 'absolute', bottom: 18, left: 18, zIndex: 5 }}>
                      <Button
                        size="small"
                        variant="contained"
                        onClick={() => setMapDialogTarget('drop')}
                        startIcon={<MapPinIcon sx={{ fontSize: 15, color: '#FF7900' }} />}
                        sx={{
                          bgcolor: isLight ? '#FFFFFF' : '#111827',
                          color: isLight ? '#172B30' : '#FFFFFF',
                          border: `1px solid ${borderHairline}`,
                          boxShadow: '0 4px 12px rgba(15, 23, 42, 0.14)',
                          borderRadius: '10px',
                          fontWeight: 800,
                          fontSize: '0.75rem',
                          px: 1.5,
                          py: 0.65,
                          '&:hover': { bgcolor: isLight ? '#F8FAFC' : '#1E293B' },
                        }}
                      >
                        Pin Drop on Map
                      </Button>
                    </Box>
                  </Paper>

                  <Paper
                    elevation={0}
                    sx={{
                      p: 2,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    {renderDropFields(false)}
                  </Paper>
                </Stack>
              )}

              {/* STEP 3: PARCEL DETAILS */}
              {mobileStep === 3 && (
                <Stack spacing={1.5}>
                  <Paper
                    elevation={0}
                    sx={{
                      p: 1.5,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                      <Typography variant="caption" fontWeight={800} color="text.secondary">
                        SELECTED ROUTE
                      </Typography>
                      <Button size="small" onClick={() => goToMobileStep(2)} sx={{ py: 0, fontSize: '0.74rem' }}>
                        Change Stops
                      </Button>
                    </Stack>
                    <Stack spacing={0.75}>
                      <Stack direction="row" spacing={1} alignItems="center">
                        <DotIcon sx={{ fontSize: 11, color: '#FF7900', flexShrink: 0 }} />
                        <Typography variant="body2" fontWeight={700} noWrap>
                          {pickup.line1}, {pickup.city}
                        </Typography>
                      </Stack>
                      <Stack direction="row" spacing={1} alignItems="center">
                        <DotIcon sx={{ fontSize: 11, color: isLight ? '#172B30' : '#10B981', flexShrink: 0 }} />
                        <Typography variant="body2" fontWeight={700} noWrap>
                          {drop.name} · {drop.line1}, {drop.city}
                        </Typography>
                      </Stack>
                    </Stack>
                  </Paper>

                  <Paper
                    elevation={0}
                    sx={{
                      p: 2,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    <Typography variant="subtitle1" fontWeight={800} sx={{ mb: 1.5 }}>
                      Tell us about your parcel
                    </Typography>
                    {renderPackageFields()}
                  </Paper>
                </Stack>
              )}

              {/* STEP 4: ROUTE MAP + VEHICLE OPTIONS + EXACT FARES + PAY */}
              {mobileStep === 4 && (
                <Stack spacing={1.5}>
                  <Paper
                    elevation={0}
                    sx={{
                      p: 1.25,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                      <Stack direction="row" spacing={0.75} alignItems="center">
                        <RouteIcon sx={{ fontSize: 18, color: '#FF7900' }} />
                        <Typography variant="subtitle2" fontWeight={800}>
                          Route Map
                          {quoteData ? ` · ${quoteData.distanceKm} km` : ''}
                        </Typography>
                      </Stack>
                      {selectedQuoteOption && (
                        <Chip
                          size="small"
                          label={`~${selectedQuoteOption.etaMinutes} min`}
                          sx={{
                            height: 22,
                            fontSize: '0.7rem',
                            fontWeight: 800,
                            bgcolor: 'rgba(16, 185, 129, 0.12)',
                            color: '#10B981',
                          }}
                        />
                      )}
                    </Stack>
                    <CarrierRouteMap pickup={pickup} drop={drop} height={290} />
                  </Paper>

                  <Paper
                    elevation={0}
                    sx={{
                      p: 1.5,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                      <Typography variant="caption" fontWeight={800} color="text.secondary">
                        TRIP SUMMARY
                      </Typography>
                      <Stack direction="row" spacing={0.75}>
                        <Button size="small" onClick={() => goToMobileStep(1)} sx={{ py: 0, minWidth: 0, fontSize: '0.72rem' }}>
                          Edit Route
                        </Button>
                        <Button size="small" onClick={() => goToMobileStep(3)} sx={{ py: 0, minWidth: 0, fontSize: '0.72rem' }}>
                          Edit Parcel
                        </Button>
                      </Stack>
                    </Stack>
                    <Typography variant="caption" display="block" fontWeight={700} noWrap>
                      {pickup.city || pickup.line1} → {drop.city || drop.line1}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block" noWrap>
                      {description} · {weightLabel}
                      {isFragile ? ' · Fragile' : ''}
                    </Typography>
                  </Paper>

                  <Paper
                    elevation={0}
                    sx={{
                      p: 2,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                      <Typography variant="subtitle1" fontWeight={800}>
                        Choose Vehicle &amp; Fare
                      </Typography>
                      {isFetchingQuote && <CircularProgress size={16} />}
                    </Stack>
                    {renderVehicleList()}
                  </Paper>

                  <Paper
                    elevation={0}
                    sx={{
                      p: 2,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    <Typography variant="subtitle1" fontWeight={800} sx={{ mb: 1.5 }}>
                      Payment &amp; Dispatch Summary
                    </Typography>
                    {renderPaymentDetails()}
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center' }}>
                      Closest verified {selectedVehicleLabel} rider is auto-assigned immediately after payment.
                    </Typography>
                  </Paper>
                </Stack>
              )}
            </Stack>
          ) : (
            /* DESKTOP WORKBENCH */
            <Grid container spacing={2.5} alignItems="flex-start">
              {/* LEFT WORKBENCH: Route Stops + Vehicle Selection + Parcel Manifest */}
              <Grid item xs={12} md={7}>
                <Stack spacing={2.25}>
                  {formError && (
                    <Alert severity="error" onClose={() => setFormError(null)} sx={{ borderRadius: '8px' }}>
                      {formError}
                    </Alert>
                  )}

                  {/* 1. PICKUP & DROP STOPS */}
                  <Paper
                    elevation={0}
                    sx={{
                      p: { xs: 2, md: 2.5 },
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    <Typography variant="subtitle1" fontWeight={800} sx={{ mb: 2 }}>
                      1. Pickup &amp; Delivery Route
                    </Typography>
                    {renderPickupFields(true)}
                    <Divider sx={{ my: 2.5, borderStyle: 'dashed' }} />
                    {renderDropFields(true)}
                  </Paper>

                  {/* 2. VEHICLE SELECTOR */}
                  <Paper
                    elevation={0}
                    sx={{
                      p: { xs: 2, md: 2.5 },
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                      <Box>
                        <Typography variant="subtitle1" fontWeight={800}>
                          2. Choose Carrier Vehicle
                        </Typography>
                        {!hasLiveQuote && (
                          <Typography variant="caption" color="text.secondary">
                            Select both pickup &amp; drop locations above to reveal exact vehicle fares.
                          </Typography>
                        )}
                      </Box>
                      {isFetchingQuote && <CircularProgress size={16} />}
                    </Stack>
                    {renderVehicleList()}
                  </Paper>

                  {/* 3. PARCEL & DELIVERY INSTRUCTIONS */}
                  <Paper
                    elevation={0}
                    sx={{
                      p: { xs: 2, md: 2.5 },
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    <Typography variant="subtitle1" fontWeight={800} sx={{ mb: 1.5 }}>
                      3. Package &amp; Delivery Instructions
                    </Typography>
                    {renderPackageFields()}
                  </Paper>
                </Stack>
              </Grid>

              {/* RIGHT STICKY DISPATCH DOCK (Desktop Map + Payment + Summary) */}
              <Grid item xs={12} md={5}>
                <Stack spacing={2} sx={{ position: { md: 'sticky' }, top: { md: 88 } }}>
                  <Paper
                    elevation={0}
                    sx={{
                      p: 1.25,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    <CarrierRouteMap pickup={pickup} drop={drop} height={390} />
                  </Paper>

                  <Paper
                    elevation={0}
                    sx={{
                      p: { xs: 2, md: 2.5 },
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '12px',
                    }}
                  >
                    <Typography variant="subtitle1" fontWeight={800} sx={{ mb: 1.5 }}>
                      Payment &amp; Dispatch Summary
                    </Typography>

                    {renderPaymentDetails()}

                    <Button
                      fullWidth
                      variant="contained"
                      size="large"
                      disabled={isSubmitting || !hasLiveQuote}
                      onClick={() => void handleBookCarrier()}
                      endIcon={isSubmitting ? <CircularProgress size={18} color="inherit" /> : <ArrowIcon />}
                      sx={{ py: 1.4, fontWeight: 800, fontSize: '0.95rem' }}
                    >
                      {isSubmitting
                        ? 'Creating Dispatch...'
                        : !hasLiveQuote
                          ? isFetchingQuote
                            ? 'Calculating Fare...'
                            : 'Select Pickup & Drop to View Fare'
                          : razorpayPayablePaise === 0
                            ? 'Pay via Wallet & Dispatch Rider'
                            : `Pay ${formatRupees(razorpayPayablePaise)} & Dispatch Rider`}
                    </Button>

                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.25, textAlign: 'center' }}>
                      Closest verified {selectedVehicleLabel} rider is auto-assigned immediately after payment.
                    </Typography>
                  </Paper>
                </Stack>
              </Grid>
            </Grid>
          )
        ) : (
          /* TAB 1: MY CARRIER SHIPMENTS */
          <Box>
            {!isAuthenticated ? (
              <Paper
                elevation={0}
                sx={{
                  p: 4,
                  textAlign: 'center',
                  border: `1px solid ${borderHairline}`,
                  bgcolor: surfaceBg,
                  borderRadius: '8px',
                }}
              >
                <Typography variant="h6" fontWeight={800} sx={{ mb: 1 }}>
                  Sign in to view your Carrier shipments
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
                  Track live rider location, confirm pickup OTPs, and inspect delivery proof.
                </Typography>
                <Button variant="contained" onClick={() => navigate('/login?redirect=/carrier')}>
                  Sign In
                </Button>
              </Paper>
            ) : isLoadingShipments ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
                <CircularProgress />
              </Box>
            ) : confirmedShipments.length === 0 ? (
              <Paper
                elevation={0}
                sx={{
                  p: 4,
                  textAlign: 'center',
                  border: `1px solid ${borderHairline}`,
                  bgcolor: surfaceBg,
                  borderRadius: '8px',
                }}
              >
                <ParcelIcon sx={{ fontSize: 42, color: '#94A3B8', mb: 1 }} />
                <Typography variant="h6" fontWeight={800} sx={{ mb: 0.75 }}>
                  No confirmed Carrier bookings yet
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Send a gift, parcel, or bulk box using Two-Wheeler, Auto, Car, Van, or Mini Truck.
                </Typography>
                <Button variant="contained" onClick={() => setTab(0)}>
                  Book First Carrier
                </Button>
              </Paper>
            ) : (
              <Stack spacing={1.5}>
                <Stack direction="row" justifyContent="flex-end">
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<RefreshIcon />}
                    onClick={() => void refetchShipments()}
                  >
                    Refresh
                  </Button>
                </Stack>
                {confirmedShipments.map((item) => {
                  const chip = statusChipProps(item.status);
                  return (
                    <Paper
                      key={item.id || item.bookingCode}
                      elevation={0}
                      sx={{
                        p: 2,
                        border: `1px solid ${borderHairline}`,
                        bgcolor: surfaceBg,
                        borderRadius: '8px',
                      }}
                    >
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        justifyContent="space-between"
                        alignItems={{ xs: 'flex-start', sm: 'center' }}
                        spacing={1.5}
                      >
                        <Box sx={{ minWidth: 0 }}>
                          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                            <Typography variant="subtitle1" fontWeight={800} sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              #{item.bookingCode}
                            </Typography>
                            <Chip size="small" label={chip.label} color={chip.color} sx={{ fontWeight: 700 }} />
                            <Chip size="small" variant="outlined" label={item.vehicleLabel} sx={{ fontWeight: 700 }} />
                          </Stack>
                          <Typography variant="body2" sx={{ fontWeight: 700, mt: 0.75 }}>
                            {item.packageInfo?.description || 'Carrier Parcel'} ({item.distanceKm} km)
                          </Typography>
                          <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.3 }}>
                            From: {item.pickupLocation?.city} ({item.pickupLocation?.pincode}) → To:{' '}
                            {item.dropLocation?.name} ({item.dropLocation?.city} {item.dropLocation?.pincode})
                          </Typography>
                          {item.deliveryDetails?.partnerName && (
                            <Typography variant="caption" sx={{ color: '#10B981', fontWeight: 700, display: 'block', mt: 0.3 }}>
                              Rider: {item.deliveryDetails.partnerName} · {item.deliveryDetails.vehicleNumber || item.vehicleLabel}
                            </Typography>
                          )}
                        </Box>

                        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ flexShrink: 0 }}>
                          <Typography variant="subtitle1" fontWeight={900} sx={{ color: '#FF7900', fontVariantNumeric: 'tabular-nums' }}>
                            {formatRupees(item.pricing?.grandTotalPaise ?? 0)}
                          </Typography>
                          <Button
                            variant="contained"
                            size="small"
                            onClick={() => navigate(`/carrier/${item.bookingCode}`)}
                            endIcon={<ArrowIcon />}
                          >
                            Track
                          </Button>
                        </Stack>
                      </Stack>
                    </Paper>
                  );
                })}
              </Stack>
            )}
          </Box>
        )}
      </Container>

      {/* Mobile Floating Step Action Card (lifted cleanly ~6px above BottomNavigation) */}
      {isMobile && tab === 0 && (
        <Paper
          elevation={8}
          sx={{
            position: 'fixed',
            bottom: 'calc(70px + env(safe-area-inset-bottom, 0px))',
            left: 10,
            right: 10,
            zIndex: 1150,
            px: 1.75,
            py: 1.1,
            borderRadius: '14px',
            border: `1px solid ${borderHairline}`,
            bgcolor: surfaceBg,
            boxShadow: isLight
              ? '0 10px 28px rgba(15, 23, 42, 0.14)'
              : '0 10px 28px rgba(0, 0, 0, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1.25,
          }}
        >
          {mobileStep > 1 && (
            <IconButton
              size="small"
              aria-label="Previous step"
              onClick={() => goToMobileStep((mobileStep - 1) as 1 | 2 | 3 | 4)}
              sx={{
                border: `1px solid ${borderHairline}`,
                borderRadius: '8px',
                width: 40,
                height: 40,
                flexShrink: 0,
              }}
            >
              <BackIcon fontSize="small" />
            </IconButton>
          )}

          <Box sx={{ minWidth: 0, flex: 1 }}>
            {mobileStep < 4 ? (
              <>
                <Typography variant="caption" color="text.secondary" fontWeight={700} noWrap display="block">
                  Step {mobileStep} of 4
                </Typography>
                <Typography variant="body2" fontWeight={700} noWrap>
                  {mobileStep === 1
                    ? pickup.line1
                      ? `${pickup.line1}${pickup.city ? `, ${pickup.city}` : ''}`
                      : 'Enter or pin pickup stop'
                    : mobileStep === 2
                      ? drop.line1
                        ? `${drop.line1}${drop.city ? `, ${drop.city}` : ''}`
                        : 'Enter or pin drop stop'
                      : description.trim() || 'Describe parcel to view fares'}
                </Typography>
              </>
            ) : hasLiveQuote ? (
              <>
                <Typography variant="caption" color="text.secondary" noWrap display="block">
                  {selectedVehicleLabel}
                  {selectedQuoteOption ? ` · ${selectedQuoteOption.distanceKm} km` : ''}
                </Typography>
                <Typography
                  variant="subtitle1"
                  sx={{ fontWeight: 900, color: '#FF7900', lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatRupees(razorpayPayablePaise > 0 ? razorpayPayablePaise : estimatedTotalPaise)}
                </Typography>
              </>
            ) : (
              <>
                <Typography variant="caption" color="text.secondary" fontWeight={700} noWrap display="block">
                  {selectedVehicleLabel}
                </Typography>
                <Typography variant="body2" fontWeight={700} noWrap>
                  {isFetchingQuote ? 'Calculating route fare...' : 'Quote unavailable'}
                </Typography>
              </>
            )}
          </Box>

          {mobileStep === 1 && (
            <Button
              variant="contained"
              onClick={handleMobileNextFromPickup}
              endIcon={<ArrowIcon />}
              sx={{ px: 2.25, py: 1, borderRadius: '10px', fontWeight: 800, whiteSpace: 'nowrap' }}
            >
              Next: Drop
            </Button>
          )}
          {mobileStep === 2 && (
            <Button
              variant="contained"
              onClick={handleMobileNextFromDrop}
              endIcon={<ArrowIcon />}
              sx={{ px: 2.25, py: 1, borderRadius: '10px', fontWeight: 800, whiteSpace: 'nowrap' }}
            >
              Next: Parcel
            </Button>
          )}
          {mobileStep === 3 && (
            <Button
              variant="contained"
              onClick={handleMobileNextFromPackage}
              endIcon={<ArrowIcon />}
              sx={{ px: 2.25, py: 1, borderRadius: '10px', fontWeight: 800, whiteSpace: 'nowrap' }}
            >
              See Fares
            </Button>
          )}
          {mobileStep === 4 && (
            <Button
              variant="contained"
              disabled={isSubmitting || !hasLiveQuote}
              onClick={() => void handleBookCarrier()}
              endIcon={isSubmitting ? <CircularProgress size={16} color="inherit" /> : <ArrowIcon />}
              sx={{ px: 2.25, py: 1, borderRadius: '10px', fontWeight: 800, whiteSpace: 'nowrap' }}
            >
              {isSubmitting
                ? 'Dispatching...'
                : !hasLiveQuote
                  ? 'Fetching...'
                  : razorpayPayablePaise === 0
                    ? 'Pay Wallet & Book'
                    : `Pay ${formatRupees(razorpayPayablePaise)} & Book`}
            </Button>
          )}
        </Paper>
      )}

      <CarrierMapPinDialog
        open={Boolean(mapDialogTarget)}
        title={mapDialogTarget === 'pickup' ? 'Pin Pickup Location' : 'Pin Delivery Drop Location'}
        initialLat={
          mapDialogTarget === 'pickup'
            ? pickup.lat || 12.9716
            : drop.lat || pickup.lat || 12.9716
        }
        initialLng={
          mapDialogTarget === 'pickup'
            ? pickup.lng || 77.5946
            : drop.lng || pickup.lng || 77.5946
        }
        onClose={() => setMapDialogTarget(null)}
        onConfirm={handleMapConfirm}
      />
    </Box>
  );
}
