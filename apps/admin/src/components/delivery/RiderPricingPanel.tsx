import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  FormControlLabel,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  Add as AddIcon,
  Celebration as FestivalIcon,
  DeleteOutline as DeleteIcon,
  DirectionsBike as BikeIcon,
  DirectionsCar as CarIcon,
  ElectricMoped as ScooterIcon,
  FlashOn as SurgeIcon,
  LocalShipping as VanIcon,
  PedalBike as BicycleIcon,
  RestartAlt as ResetIcon,
  Save as SaveIcon,
  Calculate as SimulatorIcon,
  AirportShuttle as ThreeWheelerIcon,
} from '@mui/icons-material';
import type {
  DeliveryDistanceBasis,
  DeliveryPayoutBreakdown,
  DeliveryPayoutRulesConfig,
  DeliverySettingsConfig,
  DeliverySurgeWindow,
  DeliveryVehicleRateCard,
  DeliveryVehicleType,
} from '@ornate/types';
import api from '../../api/client';

interface VehicleMeta {
  type: DeliveryVehicleType;
  label: string;
  shortLabel: string;
  category: string;
  icon: React.ReactNode;
}

export const VEHICLE_META_LIST: VehicleMeta[] = [
  { type: 'bike', label: 'Two-Wheeler (Motorbike)', shortLabel: 'Bike', category: 'Two-Wheeler', icon: <BikeIcon fontSize="small" /> },
  { type: 'scooter', label: 'Scooter / EV Two-Wheeler', shortLabel: 'Scooter / EV', category: 'Two-Wheeler', icon: <ScooterIcon fontSize="small" /> },
  { type: 'bicycle', label: 'Bicycle', shortLabel: 'Bicycle', category: 'Non-Motorized', icon: <BicycleIcon fontSize="small" /> },
  { type: 'three_wheeler', label: 'Three-Wheeler / Auto', shortLabel: '3-Wheeler', category: 'Commercial', icon: <ThreeWheelerIcon fontSize="small" /> },
  { type: 'car', label: 'Motor Vehicle (Car)', shortLabel: 'Motor Vehicle', category: 'Four-Wheeler', icon: <CarIcon fontSize="small" /> },
  { type: 'van', label: 'Delivery Van', shortLabel: 'Delivery Van', category: 'Commercial Van', icon: <VanIcon fontSize="small" /> },
  { type: 'mini_truck', label: 'Mini Truck / Tempo', shortLabel: 'Mini Truck', category: 'Heavy Fleet', icon: <VanIcon fontSize="small" /> },
];

const FALLBACK_RULES: DeliveryPayoutRulesConfig = {
  distanceBasis: 'drop_only',
  fallbackDistanceKm: 2,
  defaultBasePayPaise: 4000,
  defaultBaseDistanceKm: 2,
  defaultPerKmPaise: 800,
  highValueThresholdPaise: 200000,
  highValueBonusPaise: 1000,
  codHandlingBonusPaise: 0,
  minPayoutPaise: 2000,
  maxPayoutPaise: null,
  vehicleRates: {
    bicycle: { vehicleType: 'bicycle', label: 'Bicycle', enabled: true, basePayPaise: 3000, baseDistanceKm: 2, perKmPaise: 600 },
    scooter: { vehicleType: 'scooter', label: 'Scooter / EV Two-Wheeler', enabled: true, basePayPaise: 4000, baseDistanceKm: 2, perKmPaise: 800 },
    bike: { vehicleType: 'bike', label: 'Two-Wheeler (Motorbike)', enabled: true, basePayPaise: 4000, baseDistanceKm: 2, perKmPaise: 800 },
    three_wheeler: { vehicleType: 'three_wheeler', label: 'Three-Wheeler / Auto', enabled: true, basePayPaise: 6000, baseDistanceKm: 2, perKmPaise: 1200 },
    car: { vehicleType: 'car', label: 'Motor Vehicle (Car)', enabled: true, basePayPaise: 7500, baseDistanceKm: 2, perKmPaise: 1500 },
    van: { vehicleType: 'van', label: 'Delivery Van', enabled: true, basePayPaise: 10000, baseDistanceKm: 2, perKmPaise: 2000 },
    mini_truck: { vehicleType: 'mini_truck', label: 'Mini Truck / Tempo', enabled: true, basePayPaise: 14000, baseDistanceKm: 2, perKmPaise: 2500 },
  },
  surge: {
    manualActive: false,
    manualLabel: 'Peak / Rain Surge',
    manualBonusType: 'flat',
    manualFlatBonusPaise: 1500,
    manualMultiplier: 1.25,
    scheduledWindows: [],
  },
  festivalOffer: {
    enabled: false,
    title: 'Festival Special Bonus',
    bonusType: 'flat',
    flatBonusPaise: 2500,
    percentageBonus: 15,
    minOrderAmountPaise: 0,
  },
};

const paiseToRupees = (paise?: number | null) =>
  typeof paise === 'number' && Number.isFinite(paise) ? Number((paise / 100).toFixed(2)) : 0;

const rupeesToPaise = (rupees: string | number) => {
  const n = Number(rupees);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
};

const formatRupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

const toLocalDatetimeInput = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const offsetMs = d.getTimezoneOffset() * 60 * 1000;
  return new Date(d.getTime() - offsetMs).toISOString().slice(0, 16);
};

function computeLocalPreview(params: {
  rules: DeliveryPayoutRulesConfig;
  vehicleType: DeliveryVehicleType;
  distanceKm: number;
  orderAmountRupees: number;
  isCod: boolean;
}): DeliveryPayoutBreakdown {
  const { rules, vehicleType, distanceKm, orderAmountRupees, isCod } = params;
  const card = rules.vehicleRates?.[vehicleType];
  const useCard = card && card.enabled;
  const basePayPaise = useCard ? card.basePayPaise : rules.defaultBasePayPaise;
  const baseDistanceKm = useCard ? card.baseDistanceKm : rules.defaultBaseDistanceKm;
  const perKmPaise = useCard ? card.perKmPaise : rules.defaultPerKmPaise;
  const billableDistanceKm = Math.max(0, Number(distanceKm.toFixed(1)));

  let distancePayPaise = 0;
  if (billableDistanceKm > baseDistanceKm) {
    const slabs = useCard ? card.slabs : undefined;
    if (!slabs || slabs.length === 0) {
      distancePayPaise = Math.round((billableDistanceKm - baseDistanceKm) * perKmPaise);
    } else {
      let cursor = baseDistanceKm;
      let total = 0;
      const sorted = [...slabs].sort((a, b) => {
        if (a.upToKm === null && b.upToKm === null) return 0;
        if (a.upToKm === null) return 1;
        if (b.upToKm === null) return -1;
        return a.upToKm - b.upToKm;
      });
      for (const s of sorted) {
        if (billableDistanceKm <= cursor) break;
        const upper = s.upToKm === null ? Infinity : Math.max(cursor, s.upToKm);
        if (upper <= cursor) continue;
        const km = Math.min(billableDistanceKm, upper) - cursor;
        if (km > 0) {
          total += km * s.ratePerKmPaise;
          cursor += km;
        }
      }
      if (billableDistanceKm > cursor) {
        total += (billableDistanceKm - cursor) * perKmPaise;
      }
      distancePayPaise = Math.round(total);
    }
  }

  const coreTripPay = basePayPaise + distancePayPaise;

  let surgeBonusPaise = 0;
  let surgeLabel: string | undefined;
  const evalSurge = (type: 'flat' | 'multiplier', flatPaise: number, mult: number) =>
    type === 'multiplier' ? Math.max(0, Math.round(coreTripPay * (Math.max(1, mult) - 1))) : Math.max(0, flatPaise);

  if (rules.surge.manualActive) {
    const amt = evalSurge(rules.surge.manualBonusType, rules.surge.manualFlatBonusPaise, rules.surge.manualMultiplier);
    if (amt > surgeBonusPaise) {
      surgeBonusPaise = amt;
      surgeLabel = rules.surge.manualLabel || 'Peak Surge';
    }
  }
  const now = new Date();
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  const istMin = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const istDay = ist.getUTCDay();
  for (const w of rules.surge.scheduledWindows || []) {
    if (!w.enabled) continue;
    if (w.daysOfWeek.length > 0 && !w.daysOfWeek.includes(istDay)) continue;
    const [sh, sm] = w.startTime.split(':').map(Number);
    const [eh, em] = w.endTime.split(':').map(Number);
    const startM = sh * 60 + sm;
    const endM = eh * 60 + em;
    const active = startM <= endM ? istMin >= startM && istMin <= endM : istMin >= startM || istMin <= endM;
    if (active) {
      const amt = evalSurge(w.bonusType, w.flatBonusPaise, w.multiplier);
      if (amt > surgeBonusPaise) {
        surgeBonusPaise = amt;
        surgeLabel = w.label;
      }
    }
  }

  const orderPaise = rupeesToPaise(orderAmountRupees);
  let festivalBonusPaise = 0;
  let festivalLabel: string | undefined;
  if (rules.festivalOffer.enabled) {
    const startMs = rules.festivalOffer.startAt ? Date.parse(rules.festivalOffer.startAt) : NaN;
    const endMs = rules.festivalOffer.endAt ? Date.parse(rules.festivalOffer.endAt) : NaN;
    const okStart = Number.isNaN(startMs) || Date.now() >= startMs;
    const okEnd = Number.isNaN(endMs) || Date.now() <= endMs;
    if (okStart && okEnd && orderPaise >= (rules.festivalOffer.minOrderAmountPaise || 0)) {
      festivalBonusPaise =
        rules.festivalOffer.bonusType === 'percentage'
          ? Math.round((coreTripPay * rules.festivalOffer.percentageBonus) / 100)
          : rules.festivalOffer.flatBonusPaise;
      if (festivalBonusPaise > 0) {
        festivalLabel = rules.festivalOffer.title || 'Festival Offer';
      }
    }
  }

  const highValueBonusPaise =
    rules.highValueBonusPaise > 0 && orderPaise >= rules.highValueThresholdPaise ? rules.highValueBonusPaise : 0;
  const codBonusPaise = isCod && rules.codHandlingBonusPaise > 0 ? rules.codHandlingBonusPaise : 0;

  let total = coreTripPay + surgeBonusPaise + festivalBonusPaise + highValueBonusPaise + codBonusPaise;
  const floor = Math.max(rules.minPayoutPaise || 0, useCard && card.minPayoutPaise ? card.minPayoutPaise : 0);
  if (floor > 0) total = Math.max(floor, total);
  const cap =
    useCard && card.maxPayoutPaise && card.maxPayoutPaise > 0
      ? card.maxPayoutPaise
      : rules.maxPayoutPaise && rules.maxPayoutPaise > 0
        ? rules.maxPayoutPaise
        : null;
  if (cap !== null) total = Math.min(cap, total);

  return {
    vehicleType,
    distanceBasis: rules.distanceBasis,
    billableDistanceKm,
    basePayPaise,
    distancePayPaise,
    surgeBonusPaise,
    surgeLabel,
    festivalBonusPaise,
    festivalLabel,
    highValueBonusPaise,
    codBonusPaise,
    totalPayoutPaise: Math.round(total),
  };
}

export default function RiderPricingPanel() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<DeliveryPayoutRulesConfig>(FALLBACK_RULES);
  const [selectedVehicle, setSelectedVehicle] = useState<DeliveryVehicleType>('bike');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Simulator state
  const [simVehicle, setSimVehicle] = useState<DeliveryVehicleType>('bike');
  const [simDistanceKm, setSimDistanceKm] = useState<number>(4.5);
  const [simOrderRupees, setSimOrderRupees] = useState<number>(1200);
  const [simIsCod, setSimIsCod] = useState<boolean>(false);

  const { data: settings, isLoading } = useQuery<DeliverySettingsConfig>({
    queryKey: ['admin-delivery-settings'],
    queryFn: async () => {
      const resp = await api.get('/admin/delivery/settings');
      return resp.data?.data;
    },
  });

  useEffect(() => {
    if (settings?.payoutRules) {
      setDraft({
        ...FALLBACK_RULES,
        ...settings.payoutRules,
        vehicleRates: {
          ...FALLBACK_RULES.vehicleRates,
          ...(settings.payoutRules.vehicleRates || {}),
        },
        surge: {
          ...FALLBACK_RULES.surge,
          ...(settings.payoutRules.surge || {}),
        },
        festivalOffer: {
          ...FALLBACK_RULES.festivalOffer,
          ...(settings.payoutRules.festivalOffer || {}),
        },
      });
    }
  }, [settings]);

  const saveMutation = useMutation({
    mutationFn: async (rulesToSave: DeliveryPayoutRulesConfig) => {
      const resp = await api.patch('/admin/delivery/settings', { payoutRules: rulesToSave });
      return resp.data as { success: boolean; data: DeliverySettingsConfig; message?: string };
    },
    onSuccess: (payload) => {
      queryClient.setQueryData(['admin-delivery-settings'], payload.data);
      setFeedback({
        type: 'success',
        text: payload.message || 'Rider payout rates, vehicle cards, and festival/surge bonuses saved.',
      });
    },
    onError: (err: unknown) => {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } }; message?: string };
      setFeedback({
        type: 'error',
        text: axiosErr.response?.data?.error?.message || axiosErr.message || 'Failed to save rate configuration.',
      });
    },
  });

  const activeCard: DeliveryVehicleRateCard = useMemo(() => {
    return (
      draft.vehicleRates?.[selectedVehicle] ||
      FALLBACK_RULES.vehicleRates[selectedVehicle]!
    );
  }, [draft.vehicleRates, selectedVehicle]);

  const updateVehicleCard = (vt: DeliveryVehicleType, patch: Partial<DeliveryVehicleRateCard>) => {
    setDraft((prev) => ({
      ...prev,
      vehicleRates: {
        ...prev.vehicleRates,
        [vt]: {
          ...(prev.vehicleRates?.[vt] || FALLBACK_RULES.vehicleRates[vt]!),
          ...patch,
          vehicleType: vt,
        },
      },
    }));
  };

  const addSlabToSelectedVehicle = () => {
    const existing = activeCard.slabs || [];
    const lastUpper = existing.length > 0 ? existing[existing.length - 1].upToKm : activeCard.baseDistanceKm;
    const nextUpper = lastUpper === null ? null : Number((lastUpper + 5).toFixed(1));
    updateVehicleCard(selectedVehicle, {
      slabs: [
        ...existing,
        { upToKm: nextUpper, ratePerKmPaise: activeCard.perKmPaise },
      ],
    });
  };

  const addSurgeWindow = () => {
    const next: DeliverySurgeWindow = {
      id: `surge-${Date.now()}`,
      label: 'Evening Peak Surge',
      startTime: '18:00',
      endTime: '22:00',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      bonusType: 'flat',
      flatBonusPaise: 1500,
      multiplier: 1.25,
      enabled: true,
    };
    setDraft((prev) => ({
      ...prev,
      surge: {
        ...prev.surge,
        scheduledWindows: [...(prev.surge.scheduledWindows || []), next],
      },
    }));
  };

  const simResult = useMemo(
    () =>
      computeLocalPreview({
        rules: draft,
        vehicleType: simVehicle,
        distanceKm: simDistanceKm,
        orderAmountRupees: simOrderRupees,
        isCod: simIsCod,
      }),
    [draft, simVehicle, simDistanceKm, simOrderRupees, simIsCod],
  );

  if (isLoading) {
    return (
      <Box sx={{ py: 8, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box>
      {feedback && (
        <Alert severity={feedback.type} onClose={() => setFeedback(null)} sx={{ mb: 2.5, borderRadius: 2 }}>
          {feedback.text}
        </Alert>
      )}

      <Grid container spacing={2.5} alignItems="flex-start">
        {/* Left Column: Rules Configuration */}
        <Grid item xs={12} lg={8}>
          <Stack spacing={2.5}>
            {/* 1. Distance & Global Order Parameters */}
            <Paper elevation={0} sx={{ p: 2.5, border: '1px solid #e2e8f0', borderRadius: 2.5 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} sx={{ mb: 2 }}>
                <Box>
                  <Typography variant="subtitle1" fontWeight={800} color="#0f172a">
                    Distance Calculation &amp; Order Bonus Parameters
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Define how trip kilometres are measured and configure global floors, caps, and order-value incentives.
                  </Typography>
                </Box>
                {settings?.updatedAt && (
                  <Chip
                    size="small"
                    variant="outlined"
                    label={`Last saved by ${settings.updatedBy || 'Admin'}`}
                    sx={{ fontWeight: 700, fontSize: '0.7rem' }}
                  />
                )}
              </Stack>

              <Grid container spacing={2}>
                <Grid item xs={12} sm={6}>
                  <TextField
                    select
                    fullWidth
                    size="small"
                    label="Distance Basis for Per-KM Pay"
                    value={draft.distanceBasis}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, distanceBasis: e.target.value as DeliveryDistanceBasis }))
                    }
                    helperText="Which leg(s) count toward the rider's billable distance"
                  >
                    <MenuItem value="drop_only">Store → Customer (Drop Distance)</MenuItem>
                    <MenuItem value="total_route">Total Route (Rider → Store + Store → Customer)</MenuItem>
                    <MenuItem value="pickup_only">Rider → Store (Pickup Distance Only)</MenuItem>
                  </TextField>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    size="small"
                    type="number"
                    label="Fallback Distance (when GPS missing)"
                    value={draft.fallbackDistanceKm}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        fallbackDistanceKm: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    inputProps={{ min: 0, step: 0.5 }}
                    InputProps={{ endAdornment: <InputAdornment position="end">km</InputAdornment> }}
                    helperText="Used if store or customer address coordinates are unavailable"
                  />
                </Grid>

                <Grid item xs={12} sm={6} md={3}>
                  <TextField
                    fullWidth
                    size="small"
                    type="number"
                    label="Min Guaranteed Payout"
                    value={paiseToRupees(draft.minPayoutPaise)}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, minPayoutPaise: rupeesToPaise(e.target.value) }))
                    }
                    inputProps={{ min: 0, step: 5 }}
                    InputProps={{ startAdornment: <InputAdornment position="start">₹</InputAdornment> }}
                  />
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <TextField
                    fullWidth
                    size="small"
                    type="number"
                    label="Max Payout Cap (Optional)"
                    placeholder="No cap"
                    value={draft.maxPayoutPaise ? paiseToRupees(draft.maxPayoutPaise) : ''}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        maxPayoutPaise: e.target.value.trim() ? rupeesToPaise(e.target.value) : null,
                      }))
                    }
                    inputProps={{ min: 0, step: 10 }}
                    InputProps={{ startAdornment: <InputAdornment position="start">₹</InputAdornment> }}
                  />
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <TextField
                    fullWidth
                    size="small"
                    type="number"
                    label="High-Value Order Threshold"
                    value={paiseToRupees(draft.highValueThresholdPaise)}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, highValueThresholdPaise: rupeesToPaise(e.target.value) }))
                    }
                    inputProps={{ min: 0, step: 100 }}
                    InputProps={{ startAdornment: <InputAdornment position="start">₹</InputAdornment> }}
                  />
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <TextField
                    fullWidth
                    size="small"
                    type="number"
                    label="High-Value Bonus (+Extra)"
                    value={paiseToRupees(draft.highValueBonusPaise)}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, highValueBonusPaise: rupeesToPaise(e.target.value) }))
                    }
                    inputProps={{ min: 0, step: 5 }}
                    InputProps={{ startAdornment: <InputAdornment position="start">₹</InputAdornment> }}
                  />
                </Grid>

                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    size="small"
                    type="number"
                    label="COD Handling Bonus (Per COD Order)"
                    value={paiseToRupees(draft.codHandlingBonusPaise)}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, codHandlingBonusPaise: rupeesToPaise(e.target.value) }))
                    }
                    inputProps={{ min: 0, step: 5 }}
                    InputProps={{ startAdornment: <InputAdornment position="start">₹</InputAdornment> }}
                    helperText="Extra ₹ paid when rider collects Cash on Delivery"
                  />
                </Grid>
              </Grid>
            </Paper>

            {/* 2. Vehicle-Wise Rate Cards */}
            <Paper elevation={0} sx={{ p: 2.5, border: '1px solid #e2e8f0', borderRadius: 2.5 }}>
              <Typography variant="subtitle1" fontWeight={800} color="#0f172a">
                Vehicle-Wise Per-KM &amp; Distance Slab Rates
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
                Select a vehicle category (Two-Wheeler, Motor Vehicle, Van, etc.) to set its base fare, included km, per-km rate, and optional tiered slabs.
              </Typography>

              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: 'repeat(3, 1fr)', md: 'repeat(4, 1fr)' },
                  gap: 1,
                  mb: 2.5,
                }}
              >
                {VEHICLE_META_LIST.map((vm) => {
                  const card = draft.vehicleRates?.[vm.type] || FALLBACK_RULES.vehicleRates[vm.type]!;
                  const isSelected = selectedVehicle === vm.type;
                  return (
                    <Paper
                      key={vm.type}
                      elevation={0}
                      onClick={() => {
                        setSelectedVehicle(vm.type);
                        setSimVehicle(vm.type);
                      }}
                      sx={{
                        p: 1.25,
                        cursor: 'pointer',
                        borderRadius: 2,
                        border: isSelected ? '2px solid #FF7900' : '1px solid #e2e8f0',
                        bgcolor: isSelected ? '#FFF7ED' : card.enabled ? '#fff' : '#f8fafc',
                        opacity: card.enabled ? 1 : 0.65,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 0.4 }}>
                        <Box sx={{ color: isSelected ? '#EA580C' : '#475569', display: 'flex' }}>{vm.icon}</Box>
                        <Typography variant="caption" fontWeight={800} noWrap sx={{ color: '#0f172a' }}>
                          {vm.shortLabel}
                        </Typography>
                      </Stack>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: '0.7rem' }}>
                        {formatRupees(card.basePayPaise)} ({card.baseDistanceKm}km) + {formatRupees(card.perKmPaise)}/km
                      </Typography>
                    </Paper>
                  );
                })}
              </Box>

              <Paper elevation={0} sx={{ p: 2, bgcolor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 2 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} sx={{ mb: 2 }}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    {VEHICLE_META_LIST.find((v) => v.type === selectedVehicle)?.icon}
                    <Box>
                      <Typography variant="subtitle2" fontWeight={800}>
                        {VEHICLE_META_LIST.find((v) => v.type === selectedVehicle)?.label}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Rate card applied when an order is dispatched to a {selectedVehicle.replace('_', ' ')} rider
                      </Typography>
                    </Box>
                  </Stack>
                  <FormControlLabel
                    control={
                      <Switch
                        checked={activeCard.enabled}
                        onChange={(e) => updateVehicleCard(selectedVehicle, { enabled: e.target.checked })}
                      />
                    }
                    label={<Typography variant="caption" fontWeight={700}>{activeCard.enabled ? 'Active Rate Card' : 'Use Global Default'}</Typography>}
                  />
                </Stack>

                <Grid container spacing={2}>
                  <Grid item xs={12} sm={4}>
                    <TextField
                      fullWidth
                      size="small"
                      type="number"
                      label="Base Pay"
                      value={paiseToRupees(activeCard.basePayPaise)}
                      onChange={(e) => updateVehicleCard(selectedVehicle, { basePayPaise: rupeesToPaise(e.target.value) })}
                      inputProps={{ min: 0, step: 5 }}
                      InputProps={{ startAdornment: <InputAdornment position="start">₹</InputAdornment> }}
                    />
                  </Grid>
                  <Grid item xs={12} sm={4}>
                    <TextField
                      fullWidth
                      size="small"
                      type="number"
                      label="Base Distance Included"
                      value={activeCard.baseDistanceKm}
                      onChange={(e) =>
                        updateVehicleCard(selectedVehicle, { baseDistanceKm: Math.max(0, Number(e.target.value) || 0) })
                      }
                      inputProps={{ min: 0, step: 0.5 }}
                      InputProps={{ endAdornment: <InputAdornment position="end">km</InputAdornment> }}
                    />
                  </Grid>
                  <Grid item xs={12} sm={4}>
                    <TextField
                      fullWidth
                      size="small"
                      type="number"
                      label="Default Per-KM Rate (Beyond Base)"
                      value={paiseToRupees(activeCard.perKmPaise)}
                      onChange={(e) => updateVehicleCard(selectedVehicle, { perKmPaise: rupeesToPaise(e.target.value) })}
                      inputProps={{ min: 0, step: 1 }}
                      InputProps={{
                        startAdornment: <InputAdornment position="start">₹</InputAdornment>,
                        endAdornment: <InputAdornment position="end">/km</InputAdornment>,
                      }}
                    />
                  </Grid>
                </Grid>

                <Divider sx={{ my: 2 }} />
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                  <Box>
                    <Typography variant="caption" fontWeight={800} color="#334155">
                      TIERED DISTANCE SLABS (OPTIONAL)
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: '0.7rem' }}>
                      Override flat per-km pay with progressive distance slabs (e.g., up to 5 km @ ₹8/km, above 5 km @ ₹12/km).
                    </Typography>
                  </Box>
                  <Button size="small" variant="outlined" startIcon={<AddIcon />} onClick={addSlabToSelectedVehicle}>
                    Add Slab
                  </Button>
                </Stack>

                {(activeCard.slabs || []).length > 0 && (
                  <Stack spacing={1} sx={{ mt: 1.5 }}>
                    {(activeCard.slabs || []).map((slab, idx) => (
                      <Stack key={idx} direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
                        <TextField
                          size="small"
                          type="number"
                          label="Up to KM (blank = ∞)"
                          placeholder="∞"
                          value={slab.upToKm === null ? '' : slab.upToKm}
                          onChange={(e) => {
                            const next = [...(activeCard.slabs || [])];
                            next[idx] = {
                              ...next[idx],
                              upToKm: e.target.value.trim() ? Math.max(0, Number(e.target.value) || 0) : null,
                            };
                            updateVehicleCard(selectedVehicle, { slabs: next });
                          }}
                          sx={{ width: { xs: '100%', sm: 180 }, bgcolor: '#fff' }}
                          InputProps={{ endAdornment: <InputAdornment position="end">km</InputAdornment> }}
                        />
                        <TextField
                          size="small"
                          type="number"
                          label="Rate per KM"
                          value={paiseToRupees(slab.ratePerKmPaise)}
                          onChange={(e) => {
                            const next = [...(activeCard.slabs || [])];
                            next[idx] = { ...next[idx], ratePerKmPaise: rupeesToPaise(e.target.value) };
                            updateVehicleCard(selectedVehicle, { slabs: next });
                          }}
                          sx={{ width: { xs: '100%', sm: 180 }, bgcolor: '#fff' }}
                          InputProps={{
                            startAdornment: <InputAdornment position="start">₹</InputAdornment>,
                            endAdornment: <InputAdornment position="end">/km</InputAdornment>,
                          }}
                        />
                        <IconButton
                          size="small"
                          color="error"
                          onClick={() => {
                            const next = (activeCard.slabs || []).filter((_, i) => i !== idx);
                            updateVehicleCard(selectedVehicle, { slabs: next.length ? next : undefined });
                          }}
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </Stack>
                    ))}
                  </Stack>
                )}
              </Paper>
            </Paper>

            {/* 3. Festival Offer & Special Bonus */}
            <Paper elevation={0} sx={{ p: 2.5, border: '1px solid #e2e8f0', borderRadius: 2.5 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} sx={{ mb: 2 }}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <FestivalIcon sx={{ color: '#DB2777' }} />
                  <Box>
                    <Typography variant="subtitle1" fontWeight={800} color="#0f172a">
                      Festival Offer &amp; Per-Order Campaign Bonus
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Give riders +₹XX extra per order (or +% boost) during Diwali, Holi, Monsoon, or special events.
                    </Typography>
                  </Box>
                </Stack>
                <FormControlLabel
                  control={
                    <Switch
                      color="secondary"
                      checked={draft.festivalOffer.enabled}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          festivalOffer: { ...prev.festivalOffer, enabled: e.target.checked },
                        }))
                      }
                    />
                  }
                  label={<Chip size="small" label={draft.festivalOffer.enabled ? 'ACTIVE' : 'OFF'} color={draft.festivalOffer.enabled ? 'secondary' : 'default'} sx={{ fontWeight: 800 }} />}
                />
              </Stack>

              <Grid container spacing={2}>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Offer / Festival Title"
                    placeholder="e.g. Diwali Dhamaka Rider Bonus"
                    value={draft.festivalOffer.title}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        festivalOffer: { ...prev.festivalOffer, title: e.target.value },
                      }))
                    }
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    select
                    fullWidth
                    size="small"
                    label="Bonus Type"
                    value={draft.festivalOffer.bonusType}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        festivalOffer: {
                          ...prev.festivalOffer,
                          bonusType: e.target.value as 'flat' | 'percentage',
                        },
                      }))
                    }
                  >
                    <MenuItem value="flat">Order Payout + ₹XX Extra (Flat Bonus)</MenuItem>
                    <MenuItem value="percentage">+XX% Extra on Base + Distance Pay</MenuItem>
                  </TextField>
                </Grid>

                <Grid item xs={12} sm={4}>
                  {draft.festivalOffer.bonusType === 'flat' ? (
                    <TextField
                      fullWidth
                      size="small"
                      type="number"
                      label="Extra Amount per Order"
                      value={paiseToRupees(draft.festivalOffer.flatBonusPaise)}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          festivalOffer: {
                            ...prev.festivalOffer,
                            flatBonusPaise: rupeesToPaise(e.target.value),
                          },
                        }))
                      }
                      InputProps={{ startAdornment: <InputAdornment position="start">+₹</InputAdornment> }}
                    />
                  ) : (
                    <TextField
                      fullWidth
                      size="small"
                      type="number"
                      label="Percentage Boost"
                      value={draft.festivalOffer.percentageBonus}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          festivalOffer: {
                            ...prev.festivalOffer,
                            percentageBonus: Math.max(0, Number(e.target.value) || 0),
                          },
                        }))
                      }
                      InputProps={{ endAdornment: <InputAdornment position="end">%</InputAdornment> }}
                    />
                  )}
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    size="small"
                    type="number"
                    label="Min Order Amount (0 = All Orders)"
                    value={paiseToRupees(draft.festivalOffer.minOrderAmountPaise)}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        festivalOffer: {
                          ...prev.festivalOffer,
                          minOrderAmountPaise: rupeesToPaise(e.target.value),
                        },
                      }))
                    }
                    InputProps={{ startAdornment: <InputAdornment position="start">₹</InputAdornment> }}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    size="small"
                    type="datetime-local"
                    label="Valid From (Optional)"
                    InputLabelProps={{ shrink: true }}
                    value={toLocalDatetimeInput(draft.festivalOffer.startAt)}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        festivalOffer: {
                          ...prev.festivalOffer,
                          startAt: e.target.value ? new Date(e.target.value).toISOString() : undefined,
                        },
                      }))
                    }
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    size="small"
                    type="datetime-local"
                    label="Valid Until (Optional)"
                    InputLabelProps={{ shrink: true }}
                    value={toLocalDatetimeInput(draft.festivalOffer.endAt)}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        festivalOffer: {
                          ...prev.festivalOffer,
                          endAt: e.target.value ? new Date(e.target.value).toISOString() : undefined,
                        },
                      }))
                    }
                  />
                </Grid>
              </Grid>
            </Paper>

            {/* 4. Surge & Peak-Hour Incentives */}
            <Paper elevation={0} sx={{ p: 2.5, border: '1px solid #e2e8f0', borderRadius: 2.5 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} sx={{ mb: 2 }}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <SurgeIcon sx={{ color: '#D97706' }} />
                  <Box>
                    <Typography variant="subtitle1" fontWeight={800} color="#0f172a">
                      Surge &amp; Peak-Hour Bonuses
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Activate instant rain/high-demand surge or schedule daily peak-hour windows (IST).
                    </Typography>
                  </Box>
                </Stack>
                <FormControlLabel
                  control={
                    <Switch
                      color="warning"
                      checked={draft.surge.manualActive}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          surge: { ...prev.surge, manualActive: e.target.checked },
                        }))
                      }
                    />
                  }
                  label={
                    <Chip
                      size="small"
                      label={draft.surge.manualActive ? 'MANUAL SURGE ON' : 'MANUAL SURGE OFF'}
                      color={draft.surge.manualActive ? 'warning' : 'default'}
                      sx={{ fontWeight: 800 }}
                    />
                  }
                />
              </Stack>

              <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={12} sm={5}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Instant Surge Label"
                    value={draft.surge.manualLabel || ''}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        surge: { ...prev.surge, manualLabel: e.target.value },
                      }))
                    }
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    select
                    fullWidth
                    size="small"
                    label="Surge Mode"
                    value={draft.surge.manualBonusType}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        surge: { ...prev.surge, manualBonusType: e.target.value as 'flat' | 'multiplier' },
                      }))
                    }
                  >
                    <MenuItem value="flat">Flat Extra (+₹XX/order)</MenuItem>
                    <MenuItem value="multiplier">Multiplier (e.g. 1.25x)</MenuItem>
                  </TextField>
                </Grid>
                <Grid item xs={12} sm={3}>
                  {draft.surge.manualBonusType === 'flat' ? (
                    <TextField
                      fullWidth
                      size="small"
                      type="number"
                      label="Surge Extra"
                      value={paiseToRupees(draft.surge.manualFlatBonusPaise)}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          surge: { ...prev.surge, manualFlatBonusPaise: rupeesToPaise(e.target.value) },
                        }))
                      }
                      InputProps={{ startAdornment: <InputAdornment position="start">+₹</InputAdornment> }}
                    />
                  ) : (
                    <TextField
                      fullWidth
                      size="small"
                      type="number"
                      label="Multiplier"
                      value={draft.surge.manualMultiplier}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          surge: { ...prev.surge, manualMultiplier: Math.max(1, Number(e.target.value) || 1) },
                        }))
                      }
                      inputProps={{ min: 1, max: 5, step: 0.05 }}
                      InputProps={{ endAdornment: <InputAdornment position="end">x</InputAdornment> }}
                    />
                  )}
                </Grid>
              </Grid>

              <Divider sx={{ my: 2 }} />
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                <Typography variant="caption" fontWeight={800} color="#334155">
                  SCHEDULED PEAK WINDOWS (IST)
                </Typography>
                <Button size="small" variant="outlined" startIcon={<AddIcon />} onClick={addSurgeWindow}>
                  Add Peak Window
                </Button>
              </Stack>

              {(draft.surge.scheduledWindows || []).length === 0 ? (
                <Typography variant="caption" color="text.secondary">
                  No scheduled peak windows added yet (e.g. Lunch 12:00–15:00 or Dinner 18:00–22:00).
                </Typography>
              ) : (
                <Stack spacing={1.25}>
                  {draft.surge.scheduledWindows.map((win, idx) => (
                    <Paper key={win.id} elevation={0} sx={{ p: 1.5, bgcolor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 2 }}>
                      <Grid container spacing={1.25} alignItems="center">
                        <Grid item xs={12} sm={3}>
                          <TextField
                            fullWidth
                            size="small"
                            label="Window Name"
                            value={win.label}
                            onChange={(e) => {
                              const next = [...draft.surge.scheduledWindows];
                              next[idx] = { ...next[idx], label: e.target.value };
                              setDraft((p) => ({ ...p, surge: { ...p.surge, scheduledWindows: next } }));
                            }}
                            sx={{ bgcolor: '#fff' }}
                          />
                        </Grid>
                        <Grid item xs={6} sm={2}>
                          <TextField
                            fullWidth
                            size="small"
                            type="time"
                            label="Start"
                            InputLabelProps={{ shrink: true }}
                            value={win.startTime}
                            onChange={(e) => {
                              const next = [...draft.surge.scheduledWindows];
                              next[idx] = { ...next[idx], startTime: e.target.value };
                              setDraft((p) => ({ ...p, surge: { ...p.surge, scheduledWindows: next } }));
                            }}
                            sx={{ bgcolor: '#fff' }}
                          />
                        </Grid>
                        <Grid item xs={6} sm={2}>
                          <TextField
                            fullWidth
                            size="small"
                            type="time"
                            label="End"
                            InputLabelProps={{ shrink: true }}
                            value={win.endTime}
                            onChange={(e) => {
                              const next = [...draft.surge.scheduledWindows];
                              next[idx] = { ...next[idx], endTime: e.target.value };
                              setDraft((p) => ({ ...p, surge: { ...p.surge, scheduledWindows: next } }));
                            }}
                            sx={{ bgcolor: '#fff' }}
                          />
                        </Grid>
                        <Grid item xs={6} sm={2}>
                          <TextField
                            select
                            fullWidth
                            size="small"
                            label="Type"
                            value={win.bonusType}
                            onChange={(e) => {
                              const next = [...draft.surge.scheduledWindows];
                              next[idx] = { ...next[idx], bonusType: e.target.value as 'flat' | 'multiplier' };
                              setDraft((p) => ({ ...p, surge: { ...p.surge, scheduledWindows: next } }));
                            }}
                            sx={{ bgcolor: '#fff' }}
                          >
                            <MenuItem value="flat">+₹ Flat</MenuItem>
                            <MenuItem value="multiplier">Multiplier</MenuItem>
                          </TextField>
                        </Grid>
                        <Grid item xs={6} sm={2}>
                          {win.bonusType === 'flat' ? (
                            <TextField
                              fullWidth
                              size="small"
                              type="number"
                              label="Bonus ₹"
                              value={paiseToRupees(win.flatBonusPaise)}
                              onChange={(e) => {
                                const next = [...draft.surge.scheduledWindows];
                                next[idx] = { ...next[idx], flatBonusPaise: rupeesToPaise(e.target.value) };
                                setDraft((p) => ({ ...p, surge: { ...p.surge, scheduledWindows: next } }));
                              }}
                              sx={{ bgcolor: '#fff' }}
                            />
                          ) : (
                            <TextField
                              fullWidth
                              size="small"
                              type="number"
                              label="Mult (x)"
                              value={win.multiplier}
                              inputProps={{ min: 1, max: 5, step: 0.05 }}
                              onChange={(e) => {
                                const next = [...draft.surge.scheduledWindows];
                                next[idx] = { ...next[idx], multiplier: Math.max(1, Number(e.target.value) || 1) };
                                setDraft((p) => ({ ...p, surge: { ...p.surge, scheduledWindows: next } }));
                              }}
                              sx={{ bgcolor: '#fff' }}
                            />
                          )}
                        </Grid>
                        <Grid item xs={12} sm={1}>
                          <Stack direction="row" justifyContent="flex-end" alignItems="center">
                            <Switch
                              size="small"
                              checked={win.enabled}
                              onChange={(e) => {
                                const next = [...draft.surge.scheduledWindows];
                                next[idx] = { ...next[idx], enabled: e.target.checked };
                                setDraft((p) => ({ ...p, surge: { ...p.surge, scheduledWindows: next } }));
                              }}
                            />
                            <IconButton
                              size="small"
                              color="error"
                              onClick={() => {
                                const next = draft.surge.scheduledWindows.filter((_, i) => i !== idx);
                                setDraft((p) => ({ ...p, surge: { ...p.surge, scheduledWindows: next } }));
                              }}
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </Stack>
                        </Grid>
                      </Grid>
                    </Paper>
                  ))}
                </Stack>
              )}
            </Paper>
          </Stack>
        </Grid>

        {/* Right Column: Live Payout Simulator & Save Bar */}
        <Grid item xs={12} lg={4}>
          <Paper
            elevation={0}
            sx={{
              p: 2.5,
              border: '1px solid #e2e8f0',
              borderRadius: 2.5,
              position: { lg: 'sticky' },
              top: { lg: 84 },
            }}
          >
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
              <SimulatorIcon sx={{ color: '#FF7900' }} />
              <Box>
                <Typography variant="subtitle1" fontWeight={800}>
                  Live Payout Simulator
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Test how much a rider earns before saving
                </Typography>
              </Box>
            </Stack>

            <Stack spacing={1.75} sx={{ mt: 1.5 }}>
              <TextField
                select
                fullWidth
                size="small"
                label="Rider Vehicle"
                value={simVehicle}
                onChange={(e) => setSimVehicle(e.target.value as DeliveryVehicleType)}
              >
                {VEHICLE_META_LIST.map((vm) => (
                  <MenuItem key={vm.type} value={vm.type}>
                    {vm.label}
                  </MenuItem>
                ))}
              </TextField>

              <Box>
                <TextField
                  fullWidth
                  size="small"
                  type="number"
                  label="Trip Distance"
                  value={simDistanceKm}
                  onChange={(e) => setSimDistanceKm(Math.max(0, Number(e.target.value) || 0))}
                  inputProps={{ min: 0, step: 0.5 }}
                  InputProps={{ endAdornment: <InputAdornment position="end">km</InputAdornment> }}
                />
                <Stack direction="row" spacing={0.75} sx={{ mt: 0.75 }} flexWrap="wrap" useFlexGap>
                  {[1.5, 3, 5, 8, 12].map((km) => (
                    <Chip
                      key={km}
                      size="small"
                      label={`${km} km`}
                      onClick={() => setSimDistanceKm(km)}
                      color={simDistanceKm === km ? 'primary' : 'default'}
                      variant={simDistanceKm === km ? 'filled' : 'outlined'}
                      sx={{ fontWeight: 700, fontSize: '0.7rem' }}
                    />
                  ))}
                </Stack>
              </Box>

              <Box>
                <TextField
                  fullWidth
                  size="small"
                  type="number"
                  label="Order Amount"
                  value={simOrderRupees}
                  onChange={(e) => setSimOrderRupees(Math.max(0, Number(e.target.value) || 0))}
                  InputProps={{ startAdornment: <InputAdornment position="start">₹</InputAdornment> }}
                />
                <Stack direction="row" spacing={0.75} sx={{ mt: 0.75 }} flexWrap="wrap" useFlexGap>
                  {[350, 999, 2500].map((amt) => (
                    <Chip
                      key={amt}
                      size="small"
                      label={`₹${amt}`}
                      onClick={() => setSimOrderRupees(amt)}
                      color={simOrderRupees === amt ? 'primary' : 'default'}
                      variant={simOrderRupees === amt ? 'filled' : 'outlined'}
                      sx={{ fontWeight: 700, fontSize: '0.7rem' }}
                    />
                  ))}
                </Stack>
              </Box>

              <FormControlLabel
                control={<Switch size="small" checked={simIsCod} onChange={(e) => setSimIsCod(e.target.checked)} />}
                label={<Typography variant="caption" fontWeight={700}>Cash on Delivery (COD) order</Typography>}
              />

              <Paper elevation={0} sx={{ p: 2, bgcolor: '#0F172A', color: '#F8FAFC', borderRadius: 2 }}>
                <Typography variant="caption" sx={{ color: '#94A3B8', fontWeight: 700, letterSpacing: '0.04em' }}>
                  ESTIMATED RIDER EARNING
                </Typography>
                <Typography variant="h4" sx={{ fontWeight: 900, color: '#34D399', my: 0.5 }}>
                  {formatRupees(simResult.totalPayoutPaise)}
                </Typography>

                <Divider sx={{ borderColor: 'rgba(255,255,255,0.12)', my: 1.25 }} />

                <Stack spacing={0.65}>
                  <Stack direction="row" justifyContent="space-between">
                    <Typography variant="caption" color="#CBD5E1">Base Fare</Typography>
                    <Typography variant="caption" fontWeight={700}>{formatRupees(simResult.basePayPaise)}</Typography>
                  </Stack>
                  <Stack direction="row" justifyContent="space-between">
                    <Typography variant="caption" color="#CBD5E1">
                      Distance Pay ({simResult.billableDistanceKm} km)
                    </Typography>
                    <Typography variant="caption" fontWeight={700}>{formatRupees(simResult.distancePayPaise)}</Typography>
                  </Stack>
                  {simResult.surgeBonusPaise > 0 && (
                    <Stack direction="row" justifyContent="space-between">
                      <Typography variant="caption" color="#FBBF24">
                        {simResult.surgeLabel || 'Surge Bonus'}
                      </Typography>
                      <Typography variant="caption" fontWeight={800} color="#FBBF24">
                        +{formatRupees(simResult.surgeBonusPaise)}
                      </Typography>
                    </Stack>
                  )}
                  {simResult.festivalBonusPaise > 0 && (
                    <Stack direction="row" justifyContent="space-between">
                      <Typography variant="caption" color="#F472B6">
                        {simResult.festivalLabel || 'Festival Bonus'}
                      </Typography>
                      <Typography variant="caption" fontWeight={800} color="#F472B6">
                        +{formatRupees(simResult.festivalBonusPaise)}
                      </Typography>
                    </Stack>
                  )}
                  {simResult.highValueBonusPaise > 0 && (
                    <Stack direction="row" justifyContent="space-between">
                      <Typography variant="caption" color="#93C5FD">High-Value Order Bonus</Typography>
                      <Typography variant="caption" fontWeight={800} color="#93C5FD">
                        +{formatRupees(simResult.highValueBonusPaise)}
                      </Typography>
                    </Stack>
                  )}
                  {simResult.codBonusPaise > 0 && (
                    <Stack direction="row" justifyContent="space-between">
                      <Typography variant="caption" color="#FDE68A">COD Handling Bonus</Typography>
                      <Typography variant="caption" fontWeight={800} color="#FDE68A">
                        +{formatRupees(simResult.codBonusPaise)}
                      </Typography>
                    </Stack>
                  )}
                </Stack>
              </Paper>

              <Stack spacing={1}>
                <Button
                  fullWidth
                  variant="contained"
                  size="large"
                  startIcon={saveMutation.isPending ? <CircularProgress size={18} color="inherit" /> : <SaveIcon />}
                  disabled={saveMutation.isPending}
                  onClick={() => saveMutation.mutate(draft)}
                  sx={{ bgcolor: '#FF7900', '&:hover': { bgcolor: '#E85D04' }, fontWeight: 800 }}
                >
                  {saveMutation.isPending ? 'Saving Rules...' : 'Save Rate & Offer Rules'}
                </Button>
                <Tooltip title="Restore default rate cards (does not save until you click Save)">
                  <Button
                    fullWidth
                    size="small"
                    variant="outlined"
                    startIcon={<ResetIcon />}
                    onClick={() => setDraft(FALLBACK_RULES)}
                  >
                    Reset Draft to Defaults
                  </Button>
                </Tooltip>
              </Stack>
            </Stack>
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
}
