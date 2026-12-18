import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Divider,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  ArrowBack as BackIcon,
  Call as CallIcon,
  Check as CheckSimpleIcon,
  CheckBoxOutlineBlank as UncheckedBoxIcon,
  CheckCircle as CheckIcon,
  Close as RejectIcon,
  ContentCopy as CopyIcon,
  DirectionsBike as BikeIcon,
  GpsFixed as GpsIcon,
  Lock as LockIcon,
  MyLocation as LocateIcon,
  Place as DropIcon,
  Schedule as TimerIcon,
  Storefront as PickupIcon,
  SupportAgent as SupportIcon,
  WarningAmberRounded as IssueIcon,
} from '@mui/icons-material';
import type { DeliveryAssignment, DeliveryAssignmentStatus } from '@ornate/types';
import api from '../api/client';
import React, { Suspense } from 'react';
import { useDeliveryAuthStore } from '../store/auth.store';
import { DELIVERY_FEATURE_FLAGS } from '../config/featureFlags';
import type { GeolocationSyncState } from '../hooks/useGeolocationSync';
import { lazyWithRetry } from '../utils/lazyWithRetry';
const DeliveryRouteMap = lazyWithRetry(() => import('../components/map/DeliveryRouteMap'));
import ProofOfDeliveryDialog from '../components/delivery/ProofOfDeliveryDialog';
import DeliveryFailureDialog from '../components/delivery/DeliveryFailureDialog';
import SwipeToConfirmButton from '../components/delivery/SwipeToConfirmButton';
import {
  areAllItemsChecked,
  calculateStopDistanceKm,
  evaluateStopGeofence,
  formatDestinationZone,
  formatRupeesFromPaise,
  formatStopAddress,
  isAssignmentDropUnlocked,
  isBroadCountryCentroid,
} from '../utils/navigation';
import {
  markNativeAssignmentHandled,
  markSelfRejectedAssignment,
  playConfirmationChime,
  stopOrderBellAlert,
} from '../utils/orderAlertAudio';

const COMPACT_MILESTONES_ECOMMERCE: Array<{ key: DeliveryAssignmentStatus; label: string }> = [
  { key: 'accepted', label: 'Accepted' },
  { key: 'arrived_pickup', label: 'At Store' },
  { key: 'picked_up', label: 'Picked Up' },
  { key: 'in_transit', label: 'On Way' },
  { key: 'delivered', label: 'Delivered' },
];

const COMPACT_MILESTONES_CARRIER: Array<{ key: DeliveryAssignmentStatus; label: string }> = [
  { key: 'accepted', label: 'Accepted' },
  { key: 'arrived_pickup', label: 'At Pickup' },
  { key: 'picked_up', label: 'Picked Up' },
  { key: 'in_transit', label: 'On Way' },
  { key: 'delivered', label: 'Delivered' },
];

function resolveMilestoneIndex(
  status: DeliveryAssignmentStatus,
  milestones: Array<{ key: DeliveryAssignmentStatus; label: string }>,
): number {
  if (status === 'arrived_customer') return 3;
  const idx = milestones.findIndex((s) => s.key === status);
  return idx >= 0 ? idx : 0;
}

function formatElapsedSince(isoDate?: string | null, nowMs = Date.now()): string | null {
  if (!isoDate) return null;
  const startedMs = new Date(isoDate).getTime();
  if (Number.isNaN(startedMs)) return null;
  const totalSec = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (days > 0) {
    const hh = String(hours).padStart(2, '0');
    return `${days}d ${hh}:${mm}:${ss}`;
  }
  if (hours > 0) {
    const hh = String(hours).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export default function ActiveDeliveryPage() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { partner, updatePartnerProfile } = useDeliveryAuthStore();
  const outletCtx = useOutletContext<{
    geo?: GeolocationSyncState;
    primaryActiveAssignment?: DeliveryAssignment;
  } | null>();

  const [podOpen, setPodOpen] = useState(false);
  const [failOpen, setFailOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});
  const [nudgeVerify, setNudgeVerify] = useState(false);
  const confirmSectionRef = useRef<HTMLDivElement | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<'pickup' | 'drop' | null>(null);
  const [resolvedPickupCoords, setResolvedPickupCoords] = useState<{ lat: number; lng: number } | null>(
    null,
  );
  const [resolvedDropCoords, setResolvedDropCoords] = useState<{ lat: number; lng: number } | null>(
    null,
  );
  const [carrierPickupOtp, setCarrierPickupOtp] = useState('');
  const [carrierPickupOtpError, setCarrierPickupOtpError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const targetId = id || outletCtx?.primaryActiveAssignment?.id;
  const currentPartnerId = partner?.partnerId || partner?.id || null;

  const { data: assignment, isLoading } = useQuery<DeliveryAssignment | null>({
    queryKey: ['delivery-assignment-detail', currentPartnerId, targetId || 'latest'],
    queryFn: async () => {
      if (targetId) {
        const resp = await api.get(`/delivery/assignments/${targetId}`);
        return resp.data?.data || null;
      }
      const listResp = await api.get('/delivery/assignments?scope=active');
      const items = listResp.data?.data?.items || [];
      return items[0] || null;
    },
    refetchInterval: 10_000,
  });

  useEffect(() => {
    setCheckedItems({});
    setResolvedPickupCoords(null);
    setResolvedDropCoords(null);
    setCopiedTarget(null);
    setCarrierPickupOtp('');
    setCarrierPickupOtpError(null);
  }, [assignment?.id]);

  const handlePickupCoordsResolved = useCallback((coords: { lat: number; lng: number } | null) => {
    setResolvedPickupCoords(coords);
  }, []);

  const handleDropCoordsResolved = useCallback((coords: { lat: number; lng: number } | null) => {
    setResolvedDropCoords(coords);
  }, []);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['delivery-me'] });
    queryClient.invalidateQueries({ queryKey: ['delivery-assignment-detail'] });
    queryClient.invalidateQueries({ queryKey: ['delivery-active-assignments'] });
    queryClient.invalidateQueries({ queryKey: ['delivery-available-orders'] });
    queryClient.invalidateQueries({ queryKey: ['delivery-history-assignments'] });
    queryClient.invalidateQueries({ queryKey: ['delivery-earnings'] });
  };

  const progressMutation = useMutation({
    mutationFn: async (
      arg: DeliveryAssignmentStatus | { status: DeliveryAssignmentStatus; pickupOtp?: string },
    ) => {
      const nextStatus = typeof arg === 'string' ? arg : arg.status;
      const pickupOtp = typeof arg === 'string' ? undefined : arg.pickupOtp;
      const liveCoords = outletCtx?.geo?.isGpsReady ? outletCtx.geo.coords : null;
      const resp = await api.patch(`/delivery/assignments/${assignment!.id}/status`, {
        status: nextStatus,
        lat: liveCoords?.lat,
        lng: liveCoords?.lng,
        ...(pickupOtp ? { pickupOtp } : {}),
      });
      return resp.data?.data as DeliveryAssignment;
    },
    onSuccess: (_updated, arg) => {
      const nextStatus = typeof arg === 'string' ? arg : arg.status;
      setActionError(null);
      setCarrierPickupOtpError(null);
      if (nextStatus === 'picked_up') {
        playConfirmationChime();
      }
      invalidate();
    },
    onError: (err: unknown, arg) => {
      const nextStatus = typeof arg === 'string' ? arg : arg.status;
      const axiosErr = err as { response?: { data?: { error?: { code?: string; message?: string } } } };
      const msg = axiosErr.response?.data?.error?.message || 'Failed to update delivery status.';
      const code = axiosErr.response?.data?.error?.code;
      if (
        nextStatus === 'picked_up' &&
        (code === 'INVALID_PICKUP_OTP' || code === 'PICKUP_OTP_REQUIRED')
      ) {
        setCarrierPickupOtpError(msg);
      } else {
        setActionError(msg);
      }
    },
  });

  const acceptMutation = useMutation({
    mutationFn: async () => {
      await markNativeAssignmentHandled(assignment!.id);
      const resp = await api.post(`/delivery/assignments/${assignment!.id}/accept`);
      return resp.data?.data as DeliveryAssignment;
    },
    onSuccess: () => {
      setActionError(null);
      stopOrderBellAlert();
      updatePartnerProfile({ availabilityStatus: 'on_delivery' });
      playConfirmationChime();
      invalidate();
    },
    onError: (err: unknown) => {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setActionError(axiosErr.response?.data?.error?.message || 'Could not accept assignment.');
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async () => {
      markSelfRejectedAssignment(assignment!.id);
      await markNativeAssignmentHandled(assignment!.id);
      await api.post(`/delivery/assignments/${assignment!.id}/reject`, {
        reason: 'Declined by delivery partner',
      });
    },
    onSuccess: () => {
      stopOrderBellAlert();
      invalidate();
      navigate('/');
    },
  });

  if (isLoading) {
    return (
      <Box sx={{ py: 10, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  if (!assignment) {
    return (
      <Paper elevation={0} sx={{ p: 4, textAlign: 'center', border: '1px solid #E2E8F0', borderRadius: 2.5 }}>
        <BikeIcon sx={{ fontSize: 42, color: '#94A3B8', mb: 1 }} />
        <Typography variant="h6" sx={{ mb: 0.75 }}>
          No Active Delivery Trip
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
          Claim an available order from the dispatch feed or wait for an assigned task.
        </Typography>
        <Button variant="contained" onClick={() => navigate('/')}>
          Browse Available Orders
        </Button>
      </Paper>
    );
  }

  const isCarrierTask = assignment.taskType === 'carrier';
  const milestones = isCarrierTask ? COMPACT_MILESTONES_CARRIER : COMPACT_MILESTONES_ECOMMERCE;
  const activeMilestoneIdx = resolveMilestoneIndex(assignment.status, milestones);
  const dropUnlocked = isAssignmentDropUnlocked(assignment);
  const isTerminal =
    assignment.status === 'delivered' ||
    assignment.status === 'failed' ||
    assignment.status === 'cancelled';

  const liveRiderCoords = outletCtx?.geo?.isGpsReady ? outletCtx.geo.coords : null;
  const mapRiderCoords = liveRiderCoords || assignment.lastKnownLocation;
  const rawPickupSafe =
    typeof assignment.pickupLocation.lat === 'number' &&
    typeof assignment.pickupLocation.lng === 'number' &&
    !isBroadCountryCentroid(assignment.pickupLocation.lat, assignment.pickupLocation.lng);
  const effectivePickupLocation = {
    ...assignment.pickupLocation,
    lat: rawPickupSafe ? assignment.pickupLocation.lat : resolvedPickupCoords?.lat,
    lng: rawPickupSafe ? assignment.pickupLocation.lng : resolvedPickupCoords?.lng,
  };
  const rawDropSafe =
    typeof assignment.dropLocation.lat === 'number' &&
    typeof assignment.dropLocation.lng === 'number' &&
    !isBroadCountryCentroid(assignment.dropLocation.lat, assignment.dropLocation.lng);
  const effectiveDropLocation = {
    ...assignment.dropLocation,
    lat: rawDropSafe ? assignment.dropLocation.lat : resolvedDropCoords?.lat,
    lng: rawDropSafe ? assignment.dropLocation.lng : resolvedDropCoords?.lng,
  };
  const activeStopCoords = dropUnlocked ? effectiveDropLocation : effectivePickupLocation;
  const displayDistanceKm = calculateStopDistanceKm(
    mapRiderCoords?.lat,
    mapRiderCoords?.lng,
    activeStopCoords.lat,
    activeStopCoords.lng,
  );

  // Strict GPS-only geofence validation for BOTH pickup & customer arrival/delivery
  const pickupBlockReason = evaluateStopGeofence({
    milestone: 'pickup',
    liveRiderCoords,
    pickupLocation: effectivePickupLocation,
  });

  const customerBlockReason = evaluateStopGeofence({
    milestone: 'customer',
    liveRiderCoords,
    pickupLocation: effectivePickupLocation,
    dropLocation: effectiveDropLocation,
  });

  const totalItems = assignment.itemsSummary.length;
  const allItemsChecked = areAllItemsChecked(totalItems, checkedItems);
  const checkedCount = assignment.itemsSummary.filter((_, idx) => Boolean(checkedItems[idx])).length;
  const confirmPickupDisabled = Boolean(pickupBlockReason) || !allItemsChecked;

  const stageTimerLabel =
    assignment.status === 'arrived_pickup'
      ? `Wait ${formatElapsedSince(assignment.arrivedPickupAt, nowMs) || '00:00'}`
      : dropUnlocked && !isTerminal
        ? `Ride ${formatElapsedSince(assignment.pickedUpAt || assignment.acceptedAt, nowMs) || '00:00'}`
        : !isTerminal && assignment.acceptedAt
          ? `Trip ${formatElapsedSince(assignment.acceptedAt, nowMs) || '00:00'}`
          : null;

  const fullPickupAddress = formatStopAddress(assignment.pickupLocation);
  const fullDropAddress = formatStopAddress(assignment.dropLocation);
  const lockedDestinationArea = formatDestinationZone(assignment.dropLocation, assignment.dropAreaLabel);

  const handleCopyAddress = async (text: string, target: 'pickup' | 'drop') => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget((prev) => (prev === target ? null : prev)), 2000);
    } catch {
      // Clipboard unsupported
    }
  };

  const triggerVerifyNudge = () => {
    if (!allItemsChecked) {
      setNudgeVerify(true);
      confirmSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => setNudgeVerify(false), 1800);
    }
  };

  return (
    <Box>
      {/* Top Context Bar */}
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.25 }}>
        <Button
          startIcon={<BackIcon sx={{ fontSize: 17 }} />}
          onClick={() => navigate('/')}
          size="small"
          color="inherit"
          sx={{ px: 0.75, color: '#475569', fontWeight: 700, minHeight: 32 }}
        >
          Orders
        </Button>
        <Stack direction="row" spacing={0.75} alignItems="center">
          {stageTimerLabel && (
            <Chip
              size="small"
              icon={<TimerIcon sx={{ fontSize: '13px !important' }} />}
              label={stageTimerLabel}
              className="tnum"
              sx={{
                height: 24,
                bgcolor: '#EFF6FF',
                color: '#1D4ED8',
                fontWeight: 700,
                fontSize: '0.7rem',
              }}
            />
          )}
          <Chip
            size="small"
            label={assignment.status.replace(/_/g, ' ').toUpperCase()}
            color={assignment.status === 'delivered' ? 'success' : assignment.status === 'failed' ? 'error' : 'primary'}
            sx={{ height: 24, fontWeight: 800, fontSize: '0.68rem' }}
          />
        </Stack>
      </Stack>

      {actionError && (
        <Alert severity="error" onClose={() => setActionError(null)} sx={{ mb: 1.25, borderRadius: 2 }}>
          {actionError}
        </Alert>
      )}

      {/* Compact Manifest Summary & 5-Step Progress Track */}
      <Paper elevation={0} sx={{ p: 1.5, mb: 1.25, border: '1px solid #E2E8F0', borderRadius: 2.5 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
          <Box sx={{ minWidth: 0 }}>
            <Typography className="tnum" sx={{ fontWeight: 800, fontSize: '1rem', color: '#0F172A', lineHeight: 1.2 }}>
              Order #{assignment.orderNumber}
            </Typography>
            {(DELIVERY_FEATURE_FLAGS.earnings || displayDistanceKm !== null) && (
              <Typography variant="caption" className="tnum" sx={{ color: '#64748B', fontWeight: 600 }}>
                {DELIVERY_FEATURE_FLAGS.earnings ? `Payout ${formatRupeesFromPaise(assignment.payoutPaise)}` : ''}
                {displayDistanceKm !== null
                  ? `${DELIVERY_FEATURE_FLAGS.earnings ? ' • ' : ''}~${displayDistanceKm} km to ${
                      dropUnlocked ? 'drop' : assignment.taskType === 'carrier' ? 'pickup' : 'store'
                    }`
                  : ''}
              </Typography>
            )}
            {DELIVERY_FEATURE_FLAGS.earnings &&
              assignment.payoutBreakdown &&
              (assignment.payoutBreakdown.festivalBonusPaise > 0 || assignment.payoutBreakdown.surgeBonusPaise > 0) && (
                <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.4 }}>
                  {assignment.payoutBreakdown.surgeBonusPaise > 0 && (
                    <Chip
                      size="small"
                      label={`${assignment.payoutBreakdown.surgeLabel || 'Surge'} +${formatRupeesFromPaise(assignment.payoutBreakdown.surgeBonusPaise)}`}
                      sx={{ height: 18, fontSize: '0.64rem', fontWeight: 800, bgcolor: '#FEF3C7', color: '#B45309' }}
                    />
                  )}
                  {assignment.payoutBreakdown.festivalBonusPaise > 0 && (
                    <Chip
                      size="small"
                      label={`${assignment.payoutBreakdown.festivalLabel || 'Festival'} +${formatRupeesFromPaise(assignment.payoutBreakdown.festivalBonusPaise)}`}
                      sx={{ height: 18, fontSize: '0.64rem', fontWeight: 800, bgcolor: '#FCE7F3', color: '#BE185D' }}
                    />
                  )}
                </Stack>
              )}
          </Box>
          {assignment.isCod ? (
            <Chip
              size="small"
              label={`COD ${formatRupeesFromPaise(assignment.codAmountPaise)}`}
              className="tnum"
              sx={{ bgcolor: '#FEF3C7', color: '#92400E', fontWeight: 800, height: 24, fontSize: '0.7rem', flexShrink: 0 }}
            />
          ) : (
            <Chip
              size="small"
              label="PREPAID"
              sx={{ bgcolor: '#ECFDF5', color: '#047857', fontWeight: 800, height: 24, fontSize: '0.68rem', flexShrink: 0 }}
            />
          )}
        </Stack>

        <Box
          sx={{
            mt: 1.25,
            display: 'grid',
            gridTemplateColumns: `repeat(${milestones.length}, 1fr)`,
            gap: 0.65,
          }}
        >
          {milestones.map((step, idx) => {
            const done = idx <= activeMilestoneIdx;
            const current = idx === activeMilestoneIdx;
            return (
              <Box key={step.key} sx={{ textAlign: 'center', minWidth: 0 }}>
                <Box
                  sx={{
                    height: 3.5,
                    borderRadius: 999,
                    mb: 0.5,
                    bgcolor: done ? (step.key === 'picked_up' || step.key === 'delivered' ? '#059669' : '#FF7900') : '#E2E8F0',
                  }}
                />
                <Typography
                  variant="caption"
                  noWrap
                  sx={{
                    display: 'block',
                    fontSize: '0.62rem',
                    fontWeight: current ? 800 : 600,
                    color: current ? '#0F172A' : done ? '#475569' : '#94A3B8',
                  }}
                >
                  {step.key === 'in_transit' && assignment.status === 'arrived_customer' ? 'At Door' : step.label}
                </Typography>
              </Box>
            );
          })}
        </Box>
      </Paper>

      {/* Compact Route Map */}
      <Paper elevation={0} sx={{ p: 1, mb: 1.25, border: '1px solid #E2E8F0', borderRadius: 2.5 }}>
        <Suspense fallback={<Box sx={{ height: 210, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><CircularProgress size={26} /></Box>}>
          <DeliveryRouteMap
            pickupLocation={assignment.pickupLocation}
            dropLocation={assignment.dropLocation}
            riderLocation={mapRiderCoords}
            showDrop={dropUnlocked}
            taskType={assignment.taskType}
            onPickupCoordsResolved={handlePickupCoordsResolved}
            onDropCoordsResolved={handleDropCoordsResolved}
          />
        </Suspense>
      </Paper>

      {/* STAGE 1: PICKUP MODE (Before pickup confirmation) */}
      {!dropUnlocked && (
        <Stack spacing={1.25} sx={{ mb: 1.25 }}>
          <Paper
            elevation={0}
            sx={{ p: 1.75, border: '1px solid #FED7AA', bgcolor: '#FFFBF7', borderRadius: 2.5 }}
          >
            {/* Eyebrow + Compact Secondary Actions */}
            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
              <Stack direction="row" spacing={0.65} alignItems="center" sx={{ minWidth: 0 }}>
                <PickupIcon sx={{ color: '#EA580C', fontSize: 16, flexShrink: 0 }} />
                <Typography
                  variant="caption"
                  noWrap
                  sx={{ fontWeight: 800, color: '#C2410C', fontSize: '0.69rem', letterSpacing: '0.04em' }}
                >
                  {assignment.taskType === 'carrier' ? 'STEP 1 • PICKUP FROM SENDER' : 'STEP 1 • PICKUP FROM STORE'}
                </Typography>
              </Stack>

              <Stack direction="row" spacing={0.65} alignItems="center" sx={{ flexShrink: 0 }}>
                <Button
                  size="small"
                  variant="outlined"
                  color="inherit"
                  onClick={() => handleCopyAddress(fullPickupAddress, 'pickup')}
                  startIcon={
                    copiedTarget === 'pickup' ? (
                      <CheckSimpleIcon sx={{ fontSize: '14px !important', color: '#059669' }} />
                    ) : (
                      <CopyIcon sx={{ fontSize: '13px !important' }} />
                    )
                  }
                  sx={{
                    minHeight: 28,
                    px: 1,
                    py: 0.25,
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    borderColor: copiedTarget === 'pickup' ? '#A7F3D0' : '#E2E8F0',
                    bgcolor: copiedTarget === 'pickup' ? '#ECFDF5' : '#FFFFFF',
                    color: copiedTarget === 'pickup' ? '#047857' : '#475569',
                  }}
                >
                  {copiedTarget === 'pickup' ? 'Copied' : 'Copy'}
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  component="a"
                  href={`tel:${assignment.pickupLocation.phone}`}
                  startIcon={<CallIcon sx={{ fontSize: '14px !important' }} />}
                  sx={{
                    minHeight: 28,
                    px: 1.1,
                    py: 0.25,
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    borderColor: '#FDBA74',
                    bgcolor: '#FFFFFF',
                    color: '#C2410C',
                    whiteSpace: 'nowrap',
                    '&:hover': { borderColor: '#EA580C', bgcolor: '#FFF7ED' },
                  }}
                >
                  {assignment.taskType === 'carrier' ? 'Call Sender' : 'Call Store'}
                </Button>
              </Stack>
            </Stack>

            {/* Prominent Store Name + Tight Address */}
            <Typography
              sx={{
                fontSize: '1.14rem',
                fontWeight: 800,
                color: '#0F172A',
                lineHeight: 1.2,
                mt: 0.9,
                mb: 0.4,
              }}
            >
              {assignment.pickupLocation.name}
            </Typography>
            <Typography
              sx={{
                fontSize: '0.82rem',
                lineHeight: 1.35,
                color: '#475569',
              }}
            >
              {fullPickupAddress}
            </Typography>

            {/* Clean Hairline Order Number Row */}
            <Stack
              direction="row"
              justifyContent="space-between"
              alignItems="center"
              sx={{
                mt: 1.25,
                pt: 1.1,
                pb: 1.1,
                borderTop: '1px dashed #FED7AA',
                borderBottom: '1px solid #F1F5F9',
              }}
            >
              <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 700, fontSize: '0.73rem' }}>
                Pickup order
              </Typography>
              <Typography className="tnum" sx={{ fontWeight: 800, fontSize: '0.92rem', color: '#EA580C' }}>
                #{assignment.orderNumber}
              </Typography>
            </Stack>

            {/* Pickup Handover OTP Card (Ecommerce only: Rider tells this code to Seller at pickup) */}
            {assignment.taskType !== 'carrier' &&
              assignment.status !== 'assigned' &&
              !assignment.pickupOtpVerified &&
              assignment.pickupOtp && (
                <Paper
                  elevation={0}
                  sx={{
                    mt: 1.5,
                    p: 1.5,
                    borderRadius: 2,
                    bgcolor: '#EFF6FF',
                    border: '1.5px solid #93C5FD',
                    textAlign: 'center',
                  }}
                >
                  <Typography variant="caption" sx={{ fontWeight: 800, color: '#1E40AF', letterSpacing: '0.06em', display: 'block' }}>
                    PICKUP HANDOVER PASSCODE
                  </Typography>
                  <Typography
                    className="tnum"
                    sx={{ fontSize: '1.75rem', fontWeight: 900, letterSpacing: '0.35em', color: '#0F172A', my: 0.4 }}
                  >
                    {assignment.pickupOtp}
                  </Typography>
                  <Typography variant="caption" sx={{ color: '#1E3A8A', display: 'block', lineHeight: 1.35 }}>
                    Tell this 4-digit code to the seller at pickup. Seller must confirm it before handing over the parcel.
                  </Typography>
                </Paper>
              )}

            {assignment.taskType === 'carrier' && assignment.carrierPackageInfo && (
              <Paper
                elevation={0}
                sx={{
                  mt: 1.2,
                  p: 1.25,
                  borderRadius: 2,
                  bgcolor: '#FFFBEB',
                  border: '1px solid #FDE68A',
                }}
              >
                <Typography variant="caption" sx={{ fontWeight: 800, color: '#92400E', display: 'block', mb: 0.35 }}>
                  VAYGO PARCEL DETAILS {assignment.carrierPackageInfo.isFragile ? '• FRAGILE' : ''}
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 700, color: '#0F172A', fontSize: '0.82rem' }}>
                  {assignment.carrierPackageInfo.description} ({assignment.carrierPackageInfo.weightLabel})
                </Typography>
                {assignment.carrierPackageInfo.deliveryInstructions && (
                  <Typography variant="caption" sx={{ color: '#78350F', display: 'block', mt: 0.35 }}>
                    Instructions: {assignment.carrierPackageInfo.deliveryInstructions}
                  </Typography>
                )}
              </Paper>
            )}

            {/* Unified Product Verification Header + List */}
            <Box
              ref={confirmSectionRef}
              sx={{
                mt: 1.2,
                p: nudgeVerify ? 1 : 0,
                borderRadius: 2,
                bgcolor: nudgeVerify ? '#FFFBEB' : 'transparent',
                outline: nudgeVerify ? '2px solid #F59E0B' : 'none',
                transition: 'outline-color 180ms ease, background-color 180ms ease',
              }}
            >
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                <Typography sx={{ fontWeight: 800, fontSize: '0.82rem', color: '#0F172A' }}>
                  {assignment.taskType === 'carrier' ? 'Confirm parcel' : 'Confirm products'}
                </Typography>
                <Stack
                  direction="row"
                  spacing={0.5}
                  alignItems="center"
                  sx={{
                    px: 1,
                    py: 0.25,
                    borderRadius: 999,
                    bgcolor: allItemsChecked ? '#ECFDF5' : '#FFFBEB',
                    border: `1px solid ${allItemsChecked ? '#A7F3D0' : '#FDE68A'}`,
                  }}
                >
                  {allItemsChecked && <CheckIcon sx={{ fontSize: 13, color: '#059669' }} />}
                  <Typography
                    className="tnum"
                    variant="caption"
                    sx={{
                      fontWeight: 700,
                      fontSize: '0.7rem',
                      color: allItemsChecked ? '#047857' : '#B45309',
                    }}
                  >
                    {checkedCount} of {totalItems} verified
                  </Typography>
                </Stack>
              </Stack>

              {!allItemsChecked && (
                <Stack
                  direction="row"
                  spacing={0.75}
                  alignItems="center"
                  sx={{
                    mb: 0.9,
                    px: 1.1,
                    py: 0.65,
                    borderRadius: 1.75,
                    bgcolor: '#FFFBEB',
                    border: '1px solid #FDE68A',
                  }}
                >
                  <UncheckedBoxIcon sx={{ fontSize: 15, color: '#D97706', flexShrink: 0 }} />
                  <Typography variant="caption" sx={{ color: '#92400E', fontWeight: 600, fontSize: '0.73rem', lineHeight: 1.25 }}>
                    Tap each item below to tick &amp; verify before confirming pickup.
                  </Typography>
                </Stack>
              )}

              <Stack spacing={0.75}>
                {assignment.itemsSummary.map((it, idx) => {
                  const isChecked = Boolean(checkedItems[idx]);
                  return (
                    <Box
                      key={idx}
                      onClick={() => setCheckedItems((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                      sx={{
                        px: 1.1,
                        py: 0.9,
                        borderRadius: 2,
                        bgcolor: isChecked ? '#ECFDF5' : '#FFFFFF',
                        border: `1px solid ${isChecked ? '#6EE7B7' : '#FCD34D'}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 1,
                        cursor: 'pointer',
                        transition: 'background-color 140ms ease, border-color 140ms ease',
                      }}
                    >
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                        <Checkbox
                          checked={isChecked}
                          size="small"
                          color="success"
                          sx={{ p: 0.25, color: isChecked ? '#059669' : '#D97706' }}
                        />
                        {it.image && (
                          <Avatar src={it.image} variant="rounded" sx={{ width: 32, height: 32, flexShrink: 0 }} />
                        )}
                        <Typography variant="body2" sx={{ fontWeight: 600, fontSize: '0.84rem', lineHeight: 1.3, color: '#0F172A' }}>
                          {it.name}
                        </Typography>
                      </Stack>
                      <Chip
                        label={isChecked ? `x${it.quantity}` : `Tap · x${it.quantity}`}
                        size="small"
                        className="tnum"
                        sx={{
                          height: 22,
                          fontWeight: 700,
                          fontSize: '0.7rem',
                          bgcolor: isChecked ? '#D1FAE5' : '#FEF3C7',
                          color: isChecked ? '#065F46' : '#92400E',
                          flexShrink: 0,
                        }}
                      />
                    </Box>
                  );
                })}
              </Stack>
            </Box>
          </Paper>

          {/* Locked Destination Card */}
          <Paper
            elevation={0}
            sx={{ px: 1.75, py: 1.25, border: '1px solid #E2E8F0', bgcolor: '#F8FAFC', borderRadius: 2.5 }}
          >
            <Stack direction="row" spacing={1.25} alignItems="flex-start">
              <Box
                sx={{
                  width: 30,
                  height: 30,
                  borderRadius: 1.75,
                  bgcolor: '#E2E8F0',
                  color: '#64748B',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  mt: 0.15,
                }}
              >
                <LockIcon sx={{ fontSize: 15 }} />
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography
                  variant="caption"
                  sx={{
                    display: 'block',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    color: '#64748B',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}
                >
                  Destination
                </Typography>
                <Typography sx={{ fontWeight: 800, fontSize: '0.94rem', color: '#0F172A', lineHeight: 1.25, my: 0.15 }}>
                  {lockedDestinationArea}
                </Typography>
                <Typography variant="caption" sx={{ display: 'block', fontSize: '0.74rem', color: '#64748B', lineHeight: 1.35 }}>
                  {assignment.taskType === 'carrier'
                    ? 'Receiver address and phone number unlock after pickup confirmation.'
                    : 'Customer address and phone number unlock after pickup confirmation.'}
                </Typography>
              </Box>
            </Stack>
          </Paper>
        </Stack>
      )}

      {/* STAGE 2: CUSTOMER DELIVERY MODE (Unlocked after pickup confirmation) */}
      {dropUnlocked && (
        <Stack spacing={1.25} sx={{ mb: 1.25 }}>
          <Paper
            elevation={0}
            sx={{
              px: 1.5,
              py: 0.9,
              borderRadius: 2.5,
              bgcolor: '#ECFDF5',
              border: '1px solid #A7F3D0',
            }}
          >
            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
              <Stack direction="row" spacing={0.85} alignItems="center" sx={{ minWidth: 0 }}>
                <CheckIcon sx={{ fontSize: 17, color: '#059669', flexShrink: 0 }} />
                <Typography variant="caption" noWrap sx={{ fontWeight: 700, color: '#065F46' }}>
                  Picked up from {assignment.pickupLocation.name}
                  {assignment.pickedUpAt
                    ? ` · ${new Date(assignment.pickedUpAt).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : ''}
                </Typography>
              </Stack>
              <Button
                size="small"
                component="a"
                href={`tel:${assignment.pickupLocation.phone}`}
                sx={{ flexShrink: 0, minHeight: 24, px: 0.75, fontSize: '0.72rem', color: '#047857', fontWeight: 700 }}
              >
                {assignment.taskType === 'carrier' ? 'Call Sender' : 'Call Store'}
              </Button>
            </Stack>
          </Paper>

          <Paper
            elevation={0}
            sx={{ p: 1.75, border: '1px solid #A7F3D0', bgcolor: '#FFFFFF', borderRadius: 2.5 }}
          >
            <Alert
              severity={assignment.isCod ? 'warning' : 'success'}
              sx={{ mb: 1.4, fontWeight: 700, borderRadius: 2, py: 0.35, fontSize: '0.8rem' }}
            >
              {assignment.isCod
                ? `Collect Cash on Delivery: ${formatRupeesFromPaise(assignment.codAmountPaise)}`
                : 'Prepaid Order — Do NOT collect cash from customer.'}
            </Alert>

            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
              <Stack direction="row" spacing={0.65} alignItems="center" sx={{ minWidth: 0 }}>
                <DropIcon sx={{ color: '#059669', fontSize: 17, flexShrink: 0 }} />
                <Typography
                  variant="caption"
                  noWrap
                  sx={{ fontWeight: 800, color: '#047857', fontSize: '0.69rem', letterSpacing: '0.04em' }}
                >
                  {assignment.taskType === 'carrier' ? 'STEP 2 • RECEIVER DROP' : 'STEP 2 • CUSTOMER DROP'}
                </Typography>
              </Stack>
              <Stack direction="row" spacing={0.65} alignItems="center" sx={{ flexShrink: 0 }}>
                <Button
                  size="small"
                  variant="outlined"
                  color="inherit"
                  onClick={() => handleCopyAddress(fullDropAddress, 'drop')}
                  startIcon={
                    copiedTarget === 'drop' ? (
                      <CheckSimpleIcon sx={{ fontSize: '14px !important', color: '#059669' }} />
                    ) : (
                      <CopyIcon sx={{ fontSize: '13px !important' }} />
                    )
                  }
                  sx={{
                    minHeight: 28,
                    px: 1,
                    py: 0.25,
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    borderColor: copiedTarget === 'drop' ? '#A7F3D0' : '#E2E8F0',
                    bgcolor: copiedTarget === 'drop' ? '#ECFDF5' : '#FFFFFF',
                    color: copiedTarget === 'drop' ? '#047857' : '#475569',
                  }}
                >
                  {copiedTarget === 'drop' ? 'Copied' : 'Copy'}
                </Button>
                <Button
                  size="small"
                  variant="contained"
                  color="success"
                  component="a"
                  href={`tel:${assignment.dropLocation.phone}`}
                  startIcon={<CallIcon sx={{ fontSize: '14px !important' }} />}
                  sx={{ minHeight: 28, px: 1.15, py: 0.25, fontSize: '0.72rem', whiteSpace: 'nowrap' }}
                >
                  Call
                </Button>
              </Stack>
            </Stack>

            <Typography sx={{ fontSize: '1.14rem', fontWeight: 800, color: '#0F172A', lineHeight: 1.2, mt: 0.9, mb: 0.4 }}>
              {assignment.dropLocation.name}
            </Typography>
            <Typography sx={{ fontSize: '0.82rem', lineHeight: 1.35, color: '#475569' }}>
              {fullDropAddress}
            </Typography>

            <Divider sx={{ my: 1.25 }} />
            <Typography variant="caption" sx={{ fontWeight: 800, color: '#64748B', display: 'block', mb: 0.6 }}>
              PARCEL ITEMS ({totalItems})
            </Typography>
            <Stack spacing={0.5}>
              {assignment.itemsSummary.map((it, idx) => (
                <Stack key={idx} direction="row" justifyContent="space-between" spacing={1}>
                  <Typography variant="body2" sx={{ fontWeight: 600, fontSize: '0.83rem' }}>
                    {it.name}
                  </Typography>
                  <Typography variant="body2" className="tnum" color="text.secondary" sx={{ flexShrink: 0, fontSize: '0.83rem' }}>
                    x{it.quantity}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </Paper>
        </Stack>
      )}

      {/* Primary Action & Secondary Issue Controls */}
      {!isTerminal && (
        <Paper elevation={0} sx={{ p: 1.5, border: '1px solid #E2E8F0', borderRadius: 2.5 }}>
          <Stack spacing={1.25}>
            {assignment.status === 'assigned' && (
              <Stack direction="row" spacing={1.25}>
                <Button
                  fullWidth
                  size="large"
                  variant="outlined"
                  color="error"
                  disabled={rejectMutation.isPending}
                  onClick={() => rejectMutation.mutate()}
                  startIcon={<RejectIcon />}
                >
                  Decline
                </Button>
                <Button
                  fullWidth
                  size="large"
                  variant="contained"
                  color="success"
                  disabled={acceptMutation.isPending}
                  onClick={() => acceptMutation.mutate()}
                  startIcon={<CheckIcon />}
                >
                  {acceptMutation.isPending ? 'Accepting...' : 'Accept Job'}
                </Button>
              </Stack>
            )}

            {/* Pickup GPS & Geofence Warning */}
            {!dropUnlocked && assignment.status !== 'assigned' && pickupBlockReason && (
              <Alert
                severity={!liveRiderCoords ? 'warning' : 'info'}
                icon={!liveRiderCoords ? <GpsIcon /> : <LocateIcon />}
                action={
                  !liveRiderCoords ? (
                    <Button size="small" color="inherit" onClick={() => outletCtx?.geo?.pingNow()}>
                      Refresh GPS
                    </Button>
                  ) : undefined
                }
                sx={{ borderRadius: 2, py: 0.35, fontSize: '0.78rem' }}
              >
                {pickupBlockReason}
              </Alert>
            )}

            {assignment.status === 'accepted' && (
              <SwipeToConfirmButton
                label="Slide When Arrived at Pickup"
                loadingLabel="Marking Arrived..."
                helperText={
                  assignment.taskType === 'carrier'
                    ? 'Slide once you reach the sender pickup point.'
                    : 'Slide once you reach the store counter.'
                }
                color="orange"
                disabled={Boolean(pickupBlockReason)}
                isLoading={progressMutation.isPending}
                onConfirm={() => progressMutation.mutate('arrived_pickup')}
              />
            )}

            {assignment.status === 'arrived_pickup' && (
              assignment.pickupOtpVerified ? (
                <SwipeToConfirmButton
                  label="Slide to Confirm Pickup"
                  loadingLabel="Unlocking Delivery..."
                  helperText={
                    allItemsChecked
                      ? "Slide to confirm you've collected all items."
                      : `Tick all ${totalItems} item(s) above first to unlock pickup.`
                  }
                  color="green"
                  disabled={confirmPickupDisabled}
                  isLoading={progressMutation.isPending}
                  onBlockedAttempt={triggerVerifyNudge}
                  onConfirm={() => progressMutation.mutate('picked_up')}
                />
              ) : assignment.taskType === 'carrier' ? (
                <Paper
                  elevation={0}
                  sx={{
                    p: 1.75,
                    borderRadius: 2.5,
                    border: '1.5px solid #FF7900',
                    bgcolor: '#FFFBF7',
                  }}
                >
                  <Typography variant="subtitle2" fontWeight={800} sx={{ color: '#C2410C', mb: 0.4 }}>
                    Collect Pickup OTP from Sender
                  </Typography>
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.25 }}>
                    Ask {assignment.pickupLocation.name} for the 4-digit Pickup OTP shown in their E-Shopy VayGo order screen, then enter it below to unlock transit.
                  </Typography>
                  <TextField
                    fullWidth
                    size="small"
                    label="4-Digit Sender Pickup OTP"
                    placeholder="Enter 4-digit OTP"
                    value={carrierPickupOtp}
                    error={Boolean(carrierPickupOtpError)}
                    helperText={carrierPickupOtpError || 'Verify parcel before collecting OTP'}
                    onChange={(e) => {
                      setCarrierPickupOtp(e.target.value.replace(/\D/g, '').slice(0, 4));
                      if (carrierPickupOtpError) setCarrierPickupOtpError(null);
                    }}
                    inputProps={{
                      inputMode: 'numeric',
                      maxLength: 4,
                      style: { fontWeight: 800, letterSpacing: '0.28em', fontSize: '1.05rem' },
                    }}
                    sx={{ mb: 1.35, bgcolor: '#FFFFFF' }}
                  />
                  <Button
                    fullWidth
                    variant="contained"
                    color="success"
                    disabled={progressMutation.isPending || Boolean(pickupBlockReason)}
                    onClick={() => {
                      const clean = carrierPickupOtp.replace(/\D/g, '');
                      if (clean.length !== 4) {
                        setCarrierPickupOtpError('Enter the 4-digit Pickup OTP from the sender.');
                        return;
                      }
                      if (!allItemsChecked) {
                        triggerVerifyNudge();
                        setCarrierPickupOtpError('Tick the parcel checklist item above first.');
                        return;
                      }
                      progressMutation.mutate({ status: 'picked_up', pickupOtp: clean });
                    }}
                    sx={{ py: 1.15, fontWeight: 800 }}
                  >
                    {progressMutation.isPending ? 'Verifying Pickup OTP...' : 'Verify OTP & Confirm Pickup'}
                  </Button>
                </Paper>
              ) : (
                <Alert severity="info" sx={{ borderRadius: 2, fontWeight: 600 }}>
                  Show &amp; tell Pickup Passcode <strong>{assignment.pickupOtp || '----'}</strong> to the seller. Once the seller confirms it on their portal, your delivery route will unlock automatically.
                </Alert>
              )
            )}

            {/* Delivery Ride & Customer GPS Geofence Warning */}
            {assignment.status === 'picked_up' && (
              <>
                {!liveRiderCoords && (
                  <Alert
                    severity="warning"
                    icon={<GpsIcon />}
                    action={
                      <Button size="small" color="inherit" onClick={() => outletCtx?.geo?.pingNow()}>
                        Refresh GPS
                      </Button>
                    }
                    sx={{ borderRadius: 2, py: 0.35, fontSize: '0.78rem' }}
                  >
                    Turn on live GPS before starting your ride to the customer.
                  </Alert>
                )}
                <SwipeToConfirmButton
                  label={assignment.taskType === 'carrier' ? 'Slide to Start Drop Ride' : 'Slide to Start Customer Ride'}
                  loadingLabel="Starting Transit..."
                  helperText={
                    assignment.taskType === 'carrier'
                      ? 'Slide when leaving pickup point with the parcel.'
                      : 'Slide when leaving the store with the parcel.'
                  }
                  color="blue"
                  disabled={!liveRiderCoords}
                  isLoading={progressMutation.isPending}
                  onConfirm={() => progressMutation.mutate('in_transit')}
                />
              </>
            )}

            {(assignment.status === 'in_transit' || assignment.status === 'arrived_customer') &&
              customerBlockReason && (
                <Alert
                  severity={!liveRiderCoords ? 'warning' : 'info'}
                  icon={!liveRiderCoords ? <GpsIcon /> : <LocateIcon />}
                  action={
                    !liveRiderCoords ? (
                      <Button size="small" color="inherit" onClick={() => outletCtx?.geo?.pingNow()}>
                        Refresh GPS
                      </Button>
                    ) : undefined
                  }
                  sx={{ borderRadius: 2, py: 0.35, fontSize: '0.78rem' }}
                >
                  {customerBlockReason}
                </Alert>
              )}

            {assignment.status === 'in_transit' && (
              <SwipeToConfirmButton
                label="Slide When Arrived at Customer"
                loadingLabel="Marking Arrived..."
                helperText="Slide once you arrive at the customer drop pin."
                color="orange"
                disabled={Boolean(customerBlockReason)}
                isLoading={progressMutation.isPending}
                onConfirm={() => progressMutation.mutate('arrived_customer')}
              />
            )}

            {assignment.status === 'arrived_customer' && (
              <Button
                fullWidth
                size="large"
                variant="contained"
                color="success"
                disabled={Boolean(customerBlockReason)}
                onClick={() => setPodOpen(true)}
                startIcon={<CheckIcon />}
                sx={{ fontWeight: 700, py: 1.15 }}
              >
                Verify OTP &amp; Complete Delivery
              </Button>
            )}

            {/* Subdued Secondary Issue Button + Quiet Dispatch Help Link */}
            {assignment.status !== 'assigned' && (
              <Stack spacing={0.75} sx={{ pt: 0.25 }}>
                <Button
                  fullWidth
                  size="small"
                  variant="outlined"
                  startIcon={<IssueIcon sx={{ fontSize: '16px !important', color: '#D97706' }} />}
                  onClick={() => setFailOpen(true)}
                  sx={{
                    minHeight: 36,
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: '#475569',
                    borderColor: '#E2E8F0',
                    bgcolor: '#FFFFFF',
                    '&:hover': {
                      borderColor: '#FCA5A5',
                      bgcolor: '#FEF2F2',
                      color: '#B91C1C',
                    },
                  }}
                >
                  Report an issue
                </Button>
                {DELIVERY_FEATURE_FLAGS.support && (
                  <Button
                    fullWidth
                    size="small"
                    variant="text"
                    startIcon={<SupportIcon sx={{ fontSize: '14px !important' }} />}
                    onClick={() =>
                      navigate(
                        `/support?category=order_delivery&orderNumber=${encodeURIComponent(
                          assignment.orderNumber,
                        )}&assignmentId=${encodeURIComponent(assignment.id)}`,
                      )
                    }
                    sx={{
                      minHeight: 28,
                      fontWeight: 600,
                      fontSize: '0.73rem',
                      color: '#64748B',
                    }}
                  >
                    Dispatch help for #{assignment.orderNumber}
                  </Button>
                )}
              </Stack>
            )}
          </Stack>
        </Paper>
      )}

      {assignment.status === 'cancelled' && (
        <Alert severity="error" sx={{ borderRadius: 2.5 }}>
          <strong>Order Cancelled:</strong> {assignment.failureReason || 'This order was cancelled.'}
        </Alert>
      )}

      {assignment.status === 'delivered' && (
        <Alert severity="success" sx={{ borderRadius: 2.5 }}>
          Delivered on {assignment.deliveredAt ? new Date(assignment.deliveredAt).toLocaleString('en-IN') : 'today'}
          {DELIVERY_FEATURE_FLAGS.earnings
            ? ` • Trip payout ${formatRupeesFromPaise(assignment.payoutPaise)} credited!`
            : '!'}
        </Alert>
      )}

      <ProofOfDeliveryDialog
        open={podOpen}
        assignment={assignment}
        coords={liveRiderCoords}
        onClose={() => setPodOpen(false)}
        onCompleted={() => {
          setPodOpen(false);
          updatePartnerProfile({ availabilityStatus: 'online' });
          playConfirmationChime();
          invalidate();
        }}
      />

      <DeliveryFailureDialog
        open={failOpen}
        assignmentId={assignment.id}
        coords={liveRiderCoords}
        onClose={() => setFailOpen(false)}
        onFailed={() => {
          setFailOpen(false);
          updatePartnerProfile({ availabilityStatus: 'online' });
          invalidate();
          navigate('/');
        }}
      />
    </Box>
  );
}
