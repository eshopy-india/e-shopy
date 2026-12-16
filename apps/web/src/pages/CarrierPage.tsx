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
  FormControlLabel,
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

interface RazorpayGatewayConfig {
  activeGateway?: string;
  razorpay?: { keyId?: string };
}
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

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as unknown as { Razorpay?: unknown }).Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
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
  const [isSubmitting, setIsSubmitting] = useState(false);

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

  const { data: myShipments = [], isLoading: isLoadingShipments, refetch: refetchShipments } = useQuery<CarrierOrder[]>({
    queryKey: ['my-carrier-orders'],
    queryFn: async () => {
      const { data } = await api.get('/carrier/orders');
      return data.data?.items || [];
    },
    enabled: isAuthenticated,
  });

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
    if (target === 'pickup') setPickup(next);
    else setDrop(next);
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

    if (!pickup.name.trim() || !pickup.phone.trim() || !pickup.line1.trim() || !pickup.city.trim() || !pickup.pincode.trim()) {
      setFormError('Fill in complete pickup address, sender name, and phone number.');
      return;
    }
    const cleanDropPhone = drop.phone.replace(/\D/g, '');
    if (!drop.name.trim() || cleanDropPhone.length < 10 || !drop.line1.trim() || !drop.city.trim() || !drop.pincode.trim()) {
      setFormError('Fill in receiver name, valid 10-digit phone number (for Firebase OTP), and delivery address.');
      return;
    }
    if (!description.trim()) {
      setFormError('Describe the parcel, gift, or product you want transported.');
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
      const bookingId = booking.id || (booking as unknown as { _id?: string })._id || booking.bookingCode;

      queryClient.invalidateQueries({ queryKey: ['my-wallet-balance'] });
      queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] });

      // Paid in full via wallet
      if (booking.paymentStatus === 'paid' || booking.pricing.gatewayAmountPaise <= 0) {
        navigate(`/carrier/${booking.bookingCode}`);
        return;
      }

      // Open Razorpay for remaining amount
      const paymentRes = await api.post('/payments/create-order', {
        orderId: bookingId,
        orderNumber: booking.bookingCode,
        amount: booking.pricing.gatewayAmountPaise,
        customerName: pickup.name,
        customerEmail: user?.email || `${pickup.phone}@customer.eshopy.biz`,
        customerPhone: pickup.phone,
        gateway: 'razorpay',
      });

      const paymentData = paymentRes.data?.data;
      if (!paymentData) {
        throw new Error('Could not initialize Razorpay checkout.');
      }

      const loaded = await loadRazorpayScript();
      if (!loaded) {
        throw new Error('Unable to load Razorpay script. Check your internet connection.');
      }

      const razorpayKeyId =
        paymentData.keyId ||
        gatewayConfig?.razorpay?.keyId ||
        import.meta.env.VITE_RAZORPAY_KEY_ID ||
        'rzp_live_U20h2abCkEGZBi';

      const rzp = new (window as any).Razorpay({
        key: razorpayKeyId,
        amount: paymentData.amount,
        currency: paymentData.currency || 'INR',
        name: 'E-Shopy Carrier',
        description: `Carrier #${booking.bookingCode} (${booking.vehicleLabel})`,
        order_id: paymentData.orderId || paymentData.razorpayOrderId,
        prefill: {
          name: pickup.name,
          email: user?.email || `${pickup.phone}@customer.eshopy.biz`,
          contact: pickup.phone,
        },
        theme: { color: '#FF7900' },
        handler: async (response: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => {
          try {
            await api.post('/payments/verify', {
              gateway: 'razorpay',
              orderId: bookingId,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });
            queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] });
            navigate(`/carrier/${booking.bookingCode}`);
          } catch (err: any) {
            setFormError(
              err.response?.data?.error?.message ||
                'Payment verification failed. Check My Shipments to retry.',
            );
            setIsSubmitting(false);
          }
        },
        modal: {
          ondismiss: () => {
            setIsSubmitting(false);
            setFormError('Razorpay checkout closed before payment completed.');
          },
        },
      });

      rzp.open();
    } catch (err: any) {
      setFormError(
        err.response?.data?.error?.message ||
          err.message ||
          'Could not create Carrier booking.',
      );
      setIsSubmitting(false);
    }
  };

  const goToMobileStep = (step: 1 | 2 | 3 | 4) => {
    setFormError(null);
    setMobileStep(step);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleMobileNextFromPickup = () => {
    const cleanPhone = pickup.phone.replace(/\D/g, '');
    if (
      !pickup.name.trim() ||
      cleanPhone.length < 10 ||
      !pickup.line1.trim() ||
      !pickup.city.trim() ||
      pickup.pincode.trim().length < 6
    ) {
      setFormError('Fill sender name, 10-digit phone, pickup street, city, and 6-digit pincode.');
      return;
    }
    goToMobileStep(2);
  };

  const handleMobileNextFromDrop = () => {
    const cleanPhone = drop.phone.replace(/\D/g, '');
    if (
      !drop.name.trim() ||
      cleanPhone.length < 10 ||
      !drop.line1.trim() ||
      !drop.city.trim() ||
      drop.pincode.trim().length < 6
    ) {
      setFormError('Fill receiver name, 10-digit phone (for Firebase OTP), delivery street, city, and 6-digit pincode.');
      return;
    }
    goToMobileStep(3);
  };

  const handleMobileNextFromPackage = () => {
    if (!description.trim()) {
      setFormError('Describe the parcel, gift, or product before viewing vehicles & fares.');
      return;
    }
    goToMobileStep(4);
  };

  const borderHairline = isLight ? '#E5E7EB' : '#1E293B';
  const surfaceBg = isLight ? '#FFFFFF' : '#111827';
  const subtleBg = isLight ? '#F5F6F7' : '#0B0F19';
  const selectedVehicleLabel = VEHICLE_META.find((v) => v.key === selectedVehicle)?.label || 'Carrier';

  const renderPickupFields = () => (
    <Box
      sx={{
        pl: 2,
        borderLeft: '2.5px solid #FF7900',
        pb: isMobile ? 0.5 : 2.5,
        position: 'relative',
      }}
    >
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        flexWrap="wrap"
        gap={1}
        sx={{ mb: 1.25 }}
      >
        <Typography variant="caption" sx={{ fontWeight: 800, color: '#FF7900', letterSpacing: '0.05em' }}>
          PICKUP FROM (SENDER)
        </Typography>
        <Stack direction="row" spacing={0.75}>
          <Button
            size="small"
            variant="outlined"
            onClick={handleUseCurrentGpsForPickup}
            disabled={locatingPickup}
            startIcon={locatingPickup ? <CircularProgress size={12} /> : <GpsIcon sx={{ fontSize: 15 }} />}
            sx={{ py: 0.35, px: 1.1, fontSize: '0.73rem' }}
          >
            Use GPS
          </Button>
          <Button
            size="small"
            variant="outlined"
            onClick={() => setMapDialogTarget('pickup')}
            startIcon={<MapPinIcon sx={{ fontSize: 15 }} />}
            sx={{ py: 0.35, px: 1.1, fontSize: '0.73rem' }}
          >
            Pin on Map
          </Button>
        </Stack>
      </Stack>

      {savedAddresses.length > 0 && (
        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mb: 1.25 }}>
          {savedAddresses.slice(0, 3).map((addr) => (
            <Chip
              key={addr.id}
              size="small"
              label={`${addr.label || 'Saved'}: ${addr.city} ${addr.pincode}`}
              onClick={() => applySavedAddress(addr, 'pickup')}
              sx={{
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: 'pointer',
                bgcolor: isLight ? '#F5F6F7' : '#1E293B',
              }}
            />
          ))}
        </Stack>
      )}

      <Grid container spacing={1.25}>
        <Grid item xs={12} sm={6}>
          <TextField
            fullWidth
            size="small"
            label="Sender Name"
            value={pickup.name}
            onChange={(e) => setPickup((p) => ({ ...p, name: e.target.value }))}
          />
        </Grid>
        <Grid item xs={12} sm={6}>
          <TextField
            fullWidth
            size="small"
            label="Sender Phone"
            value={pickup.phone}
            onChange={(e) =>
              setPickup((p) => ({ ...p, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))
            }
            InputProps={{
              startAdornment: <InputAdornment position="start">+91</InputAdornment>,
            }}
          />
        </Grid>
        <Grid item xs={12}>
          <TextField
            fullWidth
            size="small"
            label="Pickup Street / Flat / Building"
            value={pickup.line1}
            onChange={(e) => setPickup((p) => ({ ...p, line1: e.target.value }))}
          />
        </Grid>
        <Grid item xs={12} sm={4}>
          <TextField
            fullWidth
            size="small"
            label="Landmark (Optional)"
            value={pickup.line2 || ''}
            onChange={(e) => setPickup((p) => ({ ...p, line2: e.target.value }))}
          />
        </Grid>
        <Grid item xs={6} sm={4}>
          <TextField
            fullWidth
            size="small"
            label="City"
            value={pickup.city}
            onChange={(e) => setPickup((p) => ({ ...p, city: e.target.value }))}
          />
        </Grid>
        <Grid item xs={6} sm={4}>
          <TextField
            fullWidth
            size="small"
            label="Pincode"
            value={pickup.pincode}
            onChange={(e) =>
              setPickup((p) => ({ ...p, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))
            }
          />
        </Grid>
      </Grid>
    </Box>
  );

  const renderDropFields = () => (
    <Box
      sx={{
        pl: 2,
        borderLeft: `2.5px solid ${isLight ? '#172B30' : '#10B981'}`,
        pt: 0.5,
      }}
    >
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        flexWrap="wrap"
        gap={1}
        sx={{ mb: 1.25 }}
      >
        <Typography
          variant="caption"
          sx={{
            fontWeight: 800,
            color: isLight ? '#172B30' : '#10B981',
            letterSpacing: '0.05em',
          }}
        >
          DELIVER TO (RECEIVER · FIREBASE OTP VERIFIED)
        </Typography>
        <Button
          size="small"
          variant="outlined"
          onClick={() => setMapDialogTarget('drop')}
          startIcon={<MapPinIcon sx={{ fontSize: 15 }} />}
          sx={{ py: 0.35, px: 1.1, fontSize: '0.73rem' }}
        >
          Pin Drop on Map
        </Button>
      </Stack>

      {savedAddresses.length > 0 && (
        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mb: 1.25 }}>
          {savedAddresses.slice(0, 3).map((addr) => (
            <Chip
              key={`drop-${addr.id}`}
              size="small"
              label={`${addr.label || 'Saved'}: ${addr.city} ${addr.pincode}`}
              onClick={() => applySavedAddress(addr, 'drop')}
              sx={{
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: 'pointer',
                bgcolor: isLight ? '#F5F6F7' : '#1E293B',
              }}
            />
          ))}
        </Stack>
      )}

      <Grid container spacing={1.25}>
        <Grid item xs={12} sm={6}>
          <TextField
            fullWidth
            size="small"
            label="Receiver Name"
            value={drop.name}
            onChange={(e) => setDrop((d) => ({ ...d, name: e.target.value }))}
          />
        </Grid>
        <Grid item xs={12} sm={6}>
          <TextField
            fullWidth
            size="small"
            label="Receiver Phone (OTP sent here)"
            value={drop.phone}
            onChange={(e) =>
              setDrop((d) => ({ ...d, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))
            }
            InputProps={{
              startAdornment: <InputAdornment position="start">+91</InputAdornment>,
            }}
          />
        </Grid>
        <Grid item xs={12}>
          <TextField
            fullWidth
            size="small"
            label="Delivery Address (House / Shop / Street)"
            value={drop.line1}
            onChange={(e) => setDrop((d) => ({ ...d, line1: e.target.value }))}
          />
        </Grid>
        <Grid item xs={12} sm={4}>
          <TextField
            fullWidth
            size="small"
            label="Landmark (Optional)"
            value={drop.line2 || ''}
            onChange={(e) => setDrop((d) => ({ ...d, line2: e.target.value }))}
          />
        </Grid>
        <Grid item xs={6} sm={4}>
          <TextField
            fullWidth
            size="small"
            label="City"
            value={drop.city}
            onChange={(e) => setDrop((d) => ({ ...d, city: e.target.value }))}
          />
        </Grid>
        <Grid item xs={6} sm={4}>
          <TextField
            fullWidth
            size="small"
            label="Pincode"
            value={drop.pincode}
            onChange={(e) =>
              setDrop((d) => ({ ...d, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))
            }
          />
        </Grid>
      </Grid>
    </Box>
  );

  const renderPackageFields = () => (
    <>
      <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mb: 1.75 }}>
        {PACKAGE_CATEGORIES.map((c) => {
          const active = category === c.value;
          return (
            <Chip
              key={c.value}
              label={c.label}
              onClick={() => setCategory(c.value)}
              sx={{
                fontWeight: 700,
                fontSize: '0.78rem',
                bgcolor: active ? '#FF7900' : isLight ? '#F5F6F7' : '#1E293B',
                color: active ? '#FFFFFF' : 'text.primary',
                cursor: 'pointer',
                '&:hover': {
                  bgcolor: active ? '#E85D04' : undefined,
                },
              }}
            />
          );
        })}
      </Stack>

      <Grid container spacing={1.5}>
        <Grid item xs={12} sm={7}>
          <TextField
            fullWidth
            size="small"
            label="What are you sending?"
            placeholder="e.g. Birthday gift box, sealed laptop, cake carton..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Grid>
        <Grid item xs={12} sm={5}>
          <TextField
            select
            fullWidth
            size="small"
            label="Approx. Weight"
            value={weightLabel}
            onChange={(e) => setWeightLabel(e.target.value)}
          >
            {WEIGHT_OPTIONS.map((w) => (
              <MenuItem key={w} value={w}>
                {w}
              </MenuItem>
            ))}
          </TextField>
        </Grid>
        <Grid item xs={12}>
          <TextField
            fullWidth
            size="small"
            multiline
            rows={2}
            label="Delivery Instructions for Rider (Optional)"
            placeholder="e.g. Call receiver at main gate, keep upright, fragile gift..."
            value={deliveryInstructions}
            onChange={(e) => setDeliveryInstructions(e.target.value)}
          />
        </Grid>
        <Grid item xs={12}>
          <FormControlLabel
            control={
              <Switch
                checked={isFragile}
                onChange={(e) => setIsFragile(e.target.checked)}
                color="warning"
              />
            }
            label={
              <Stack direction="row" spacing={0.75} alignItems="center">
                <FragileIcon sx={{ fontSize: 18, color: '#F59E0B' }} />
                <Typography variant="body2" fontWeight={700}>
                  Fragile parcel — handle with extra care
                </Typography>
              </Stack>
            }
          />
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
    <Box sx={{ bgcolor: subtleBg, minHeight: '85vh', pb: { xs: 10, md: 8 }, pt: { xs: 1.5, md: 3 } }}>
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
                  myShipments.length > 0
                    ? `My Shipments (${myShipments.length})`
                    : 'My Shipments'
                }
              />
            </Tabs>
          </Paper>
        </Stack>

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
                  borderRadius: '8px',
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
                      p: 1.25,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '8px',
                    }}
                  >
                    <CarrierRouteMap pickup={pickup} drop={EMPTY_STOP} height={175} />
                  </Paper>
                  <Paper
                    elevation={0}
                    sx={{
                      p: 1.75,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '8px',
                    }}
                  >
                    <Typography variant="subtitle1" fontWeight={800} sx={{ mb: 1.25 }}>
                      Where should we pick up?
                    </Typography>
                    {renderPickupFields()}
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
                      py: 1.1,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '8px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 1,
                      cursor: 'pointer',
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                      <DotIcon sx={{ fontSize: 12, color: '#FF7900', flexShrink: 0 }} />
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="caption" color="text.secondary" fontWeight={700} display="block">
                          PICKUP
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
                      sx={{ fontWeight: 700, fontSize: '0.72rem', flexShrink: 0 }}
                    />
                  </Paper>

                  <Paper
                    elevation={0}
                    sx={{
                      p: 1.25,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '8px',
                    }}
                  >
                    <CarrierRouteMap pickup={pickup} drop={drop} height={165} />
                  </Paper>

                  <Paper
                    elevation={0}
                    sx={{
                      p: 1.75,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '8px',
                    }}
                  >
                    <Typography variant="subtitle1" fontWeight={800} sx={{ mb: 1.25 }}>
                      Where is it going?
                    </Typography>
                    {renderDropFields()}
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
                      borderRadius: '8px',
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
                      p: 1.75,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '8px',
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
                      borderRadius: '8px',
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
                    <CarrierRouteMap pickup={pickup} drop={drop} height={210} />
                  </Paper>

                  <Paper
                    elevation={0}
                    sx={{
                      p: 1.35,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '8px',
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
                      p: 1.75,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '8px',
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
                      p: 1.75,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '8px',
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
                      borderRadius: '8px',
                    }}
                  >
                    <Typography variant="subtitle1" fontWeight={800} sx={{ mb: 2 }}>
                      1. Pickup &amp; Delivery Route
                    </Typography>
                    {renderPickupFields()}
                    {renderDropFields()}
                  </Paper>

                  {/* 2. VEHICLE SELECTOR */}
                  <Paper
                    elevation={0}
                    sx={{
                      p: { xs: 2, md: 2.5 },
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '8px',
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
                      borderRadius: '8px',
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
                      p: 1.5,
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '8px',
                    }}
                  >
                    <CarrierRouteMap pickup={pickup} drop={drop} height={300} />
                  </Paper>

                  <Paper
                    elevation={0}
                    sx={{
                      p: { xs: 2, md: 2.5 },
                      border: `1px solid ${borderHairline}`,
                      bgcolor: surfaceBg,
                      borderRadius: '8px',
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
            ) : myShipments.length === 0 ? (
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
                  No Carrier bookings yet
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
                {myShipments.map((item) => {
                  const chip = statusChipProps(item.status);
                  return (
                    <Paper
                      key={item.id}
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
                            {item.packageInfo.description} ({item.distanceKm} km)
                          </Typography>
                          <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.3 }}>
                            From: {item.pickupLocation.city} ({item.pickupLocation.pincode}) → To:{' '}
                            {item.dropLocation.name} ({item.dropLocation.city} {item.dropLocation.pincode})
                          </Typography>
                          {item.deliveryDetails?.partnerName && (
                            <Typography variant="caption" sx={{ color: '#10B981', fontWeight: 700, display: 'block', mt: 0.3 }}>
                              Rider: {item.deliveryDetails.partnerName} · {item.deliveryDetails.vehicleNumber || item.vehicleLabel}
                            </Typography>
                          )}
                        </Box>

                        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ flexShrink: 0 }}>
                          <Typography variant="subtitle1" fontWeight={900} sx={{ color: '#FF7900', fontVariantNumeric: 'tabular-nums' }}>
                            {formatRupees(item.pricing.grandTotalPaise)}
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

      {/* Mobile Sticky Step Action Bar (Step 1-3: No Prices, Step 4: Exact Fare & Book) */}
      {isMobile && tab === 0 && (
        <Paper
          elevation={8}
          sx={{
            position: 'fixed',
            bottom: 56,
            left: 0,
            right: 0,
            zIndex: 1100,
            px: 2,
            py: 1.15,
            borderTop: `1px solid ${borderHairline}`,
            bgcolor: surfaceBg,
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
              sx={{ px: 2.25, py: 1, fontWeight: 800, whiteSpace: 'nowrap' }}
            >
              Next: Drop
            </Button>
          )}
          {mobileStep === 2 && (
            <Button
              variant="contained"
              onClick={handleMobileNextFromDrop}
              endIcon={<ArrowIcon />}
              sx={{ px: 2.25, py: 1, fontWeight: 800, whiteSpace: 'nowrap' }}
            >
              Next: Parcel
            </Button>
          )}
          {mobileStep === 3 && (
            <Button
              variant="contained"
              onClick={handleMobileNextFromPackage}
              endIcon={<ArrowIcon />}
              sx={{ px: 2.25, py: 1, fontWeight: 800, whiteSpace: 'nowrap' }}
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
              sx={{ px: 2.25, py: 1, fontWeight: 800, whiteSpace: 'nowrap' }}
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
