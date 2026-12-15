import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  LinearProgress,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import {
  Check as AcceptIcon,
  Close as RejectIcon,
  Lock as LockIcon,
  NotificationsActive as BellIcon,
  Storefront as PickupIcon,
  VolumeOff as MuteIcon,
  VolumeUp as SoundOnIcon,
} from '@mui/icons-material';
import type { DeliveryAssignment } from '@ornate/types';
import api from '../api/client';
import { useDeliveryAuthStore } from '../store/auth.store';
import type { GeolocationSyncState } from '../hooks/useGeolocationSync';
import {
  formatDestinationZone,
  formatRupeesFromPaise,
  formatStopAddress,
} from '../utils/navigation';
import {
  ORDER_BELL_DURATION_MS,
  markNativeAssignmentHandled,
  markSelfRejectedAssignment,
  playConfirmationChime,
  startOrderBellAlert,
  stopOrderBellAlert,
} from '../utils/orderAlertAudio';

const TOTAL_RING_SECONDS = ORDER_BELL_DURATION_MS / 1000;

export default function IncomingOrderPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { partner, updatePartnerProfile } = useDeliveryAuthStore();
  const outletCtx = useOutletContext<{
    geo?: GeolocationSyncState;
    isKycVerified?: boolean;
    isFullyVerified?: boolean;
  } | null>();

  const [isRinging, setIsRinging] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState(TOTAL_RING_SECONDS);
  const [actionError, setActionError] = useState<string | null>(null);

  const currentPartnerId = partner?.partnerId || partner?.id || null;
  const cachedAssignment =
    queryClient
      .getQueryData<DeliveryAssignment[]>(['delivery-active-assignments', currentPartnerId])
      ?.find((item) => item.id === id || item.assignmentCode === id || item.orderNumber === id) ||
    undefined;

  const {
    data: assignment,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<DeliveryAssignment | null>({
    queryKey: ['delivery-assignment-detail', currentPartnerId, id],
    initialData: cachedAssignment,
    queryFn: async () => {
      if (!id) return null;
      const resp = await api.get(`/delivery/assignments/${id}`);
      return resp.data?.data || null;
    },
    enabled: Boolean(id),
    refetchInterval: 4_000,
    retry: 2,
  });

  useEffect(() => {
    if (!assignment) return;
    if (assignment.status !== 'assigned') {
      stopOrderBellAlert();
      if (['accepted', 'arrived_pickup', 'picked_up', 'in_transit', 'arrived_customer', 'delivered'].includes(assignment.status)) {
        navigate(`/deliveries/${assignment.id}`, { replace: true });
      } else {
        navigate('/', { replace: true });
      }
    }
  }, [assignment, navigate]);

  useEffect(() => {
    if (!assignment || assignment.status !== 'assigned') return;

    setIsRinging(true);
    setSecondsLeft(TOTAL_RING_SECONDS);

    startOrderBellAlert({
      assignmentId: assignment.id,
      orderNumber: assignment.orderNumber,
      pickupName: assignment.pickupLocation.name,
      pickupCity: assignment.pickupLocation.city,
      payoutText: formatRupeesFromPaise(assignment.payoutPaise),
      durationMs: ORDER_BELL_DURATION_MS,
      onTimeout: () => {
        setIsRinging(false);
        setSecondsLeft(0);
      },
    });

    return () => {
      stopOrderBellAlert();
    };
  }, [assignment?.id, assignment?.status]);

  useEffect(() => {
    if (!isRinging) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          stopOrderBellAlert();
          setIsRinging(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isRinging]);

  const isKycVerified = outletCtx?.isKycVerified ?? partner?.kycStatus === 'verified';
  const isFullyVerified =
    outletCtx?.isFullyVerified ??
    (partner?.status === 'active' && Boolean(partner?.isActive) && isKycVerified);
  const isOnDuty =
    partner?.availabilityStatus === 'online' || partner?.availabilityStatus === 'on_delivery';
  const isGpsReady = outletCtx?.geo?.isGpsReady ?? false;
  const canAccept = isFullyVerified && isOnDuty && isGpsReady;

  const blockedReason = !isKycVerified
    ? 'Complete KYC verification before accepting orders.'
    : !isGpsReady
      ? 'Live GPS is required before accepting this delivery.'
      : !isOnDuty
        ? 'Switch your status to Online before accepting this delivery.'
        : null;

  const acceptMutation = useMutation({
    mutationFn: async () => {
      if (!assignment) throw new Error('Assignment missing');
      await markNativeAssignmentHandled(assignment.id);
      const resp = await api.post(`/delivery/assignments/${assignment.id}/accept`);
      return resp.data?.data as DeliveryAssignment;
    },
    onSuccess: (accepted) => {
      setIsRinging(false);
      setActionError(null);
      updatePartnerProfile({ availabilityStatus: 'on_delivery' });
      playConfirmationChime();
      queryClient.invalidateQueries({ queryKey: ['delivery-me'] });
      queryClient.invalidateQueries({ queryKey: ['delivery-active-assignments'] });
      queryClient.invalidateQueries({ queryKey: ['delivery-available-orders'] });
      navigate(`/deliveries/${accepted.id}`, { replace: true });
    },
    onError: (err: unknown) => {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setActionError(axiosErr.response?.data?.error?.message || 'Could not accept assignment.');
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async () => {
      if (!assignment) return;
      markSelfRejectedAssignment(assignment.id);
      await markNativeAssignmentHandled(assignment.id);
      await api.post(`/delivery/assignments/${assignment.id}/reject`, {
        reason: 'Declined by delivery partner',
      });
    },
    onSuccess: () => {
      setIsRinging(false);
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ['delivery-me'] });
      queryClient.invalidateQueries({ queryKey: ['delivery-active-assignments'] });
      queryClient.invalidateQueries({ queryKey: ['delivery-history-assignments'] });
      navigate('/', { replace: true });
    },
    onError: (err: unknown) => {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setActionError(axiosErr.response?.data?.error?.message || 'Could not decline assignment.');
    },
  });

  const handleGoOnlineQuick = async () => {
    setActionError(null);
    const coords = outletCtx?.geo?.coords || (await outletCtx?.geo?.pingNow());
    if (!coords) {
      setActionError('Enable device GPS to go online and accept this job.');
      return;
    }
    try {
      const resp = await api.patch('/delivery/me/availability', {
        availabilityStatus: 'online',
        lat: coords.lat,
        lng: coords.lng,
      });
      if (resp.data?.success && resp.data.data) {
        updatePartnerProfile(resp.data.data);
      }
    } catch {
      setActionError('Could not switch online right now.');
    }
  };

  if (isLoading && !assignment) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  const errorStatus = (error as { response?: { status?: number } } | null)?.response?.status;
  if (!assignment && isError && errorStatus !== 404) {
    return (
      <Box sx={{ maxWidth: 460, mx: 'auto', py: 6, px: 2, textAlign: 'center' }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Unable to Load Order Details
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          Network connection interrupted while loading this delivery assignment. Tap retry or check your server connection.
        </Typography>
        <Stack direction="row" spacing={1.25} justifyContent="center">
          <Button variant="outlined" onClick={() => navigate('/', { replace: true })}>
            Back to Dispatch
          </Button>
          <Button variant="contained" onClick={() => refetch()}>
            Retry
          </Button>
        </Stack>
      </Box>
    );
  }

  if (!assignment) {
    if (id) {
      markNativeAssignmentHandled(id).catch(() => undefined);
    }
    return (
      <Box sx={{ maxWidth: 460, mx: 'auto', py: 6, px: 2, textAlign: 'center' }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Order Assignment Unavailable
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          This delivery assignment was already handled or cancelled.
        </Typography>
        <Button variant="contained" onClick={() => navigate('/', { replace: true })}>
          Back to Dispatch
        </Button>
      </Box>
    );
  }

  const progressPct = Math.max(0, Math.min(100, (secondsLeft / TOTAL_RING_SECONDS) * 100));
  const totalItemQty = assignment.itemsSummary.reduce(
    (sum, item) => sum + Number(item.quantity || 1),
    0,
  );
  const dropZoneLabel = formatDestinationZone(assignment.dropLocation, assignment.dropAreaLabel);

  return (
    <Box
      sx={{
        minHeight: '100vh',
        bgcolor: '#F8FAFC',
        display: 'flex',
        flexDirection: 'column',
        maxWidth: 540,
        mx: 'auto',
      }}
    >
      {/* Top Urgent Header */}
      <Box sx={{ bgcolor: '#0F172A', color: '#FFFFFF', px: 2, pt: 2, pb: 1.75 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
          <Stack direction="row" alignItems="center" spacing={1.15}>
            <Box
              sx={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                bgcolor: isRinging ? '#FF7900' : '#334155',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <BellIcon fontSize="small" />
            </Box>
            <Box>
              <Typography variant="caption" sx={{ color: '#FDBA74', fontWeight: 800, fontSize: '0.67rem', letterSpacing: '0.06em' }}>
                {assignment.taskType === 'carrier' ? 'INCOMING CARRIER TRIP' : 'INCOMING DELIVERY ORDER'}
              </Typography>
              <Typography className="tnum" sx={{ fontWeight: 800, fontSize: '1.08rem', color: '#FFFFFF', lineHeight: 1.2 }}>
                {assignment.taskType === 'carrier' ? `Carrier #${assignment.orderNumber}` : `Order #${assignment.orderNumber}`}
              </Typography>
            </Box>
          </Stack>

          <Stack direction="row" alignItems="center" spacing={0.75}>
            <Chip
              size="small"
              className="tnum"
              label={isRinging ? `${secondsLeft}s` : 'Muted'}
              sx={{
                bgcolor: isRinging ? '#EA580C' : '#334155',
                color: '#FFFFFF',
                fontWeight: 800,
                minWidth: 48,
                height: 26,
              }}
            />
            <IconButton
              size="small"
              onClick={() => {
                if (isRinging) {
                  stopOrderBellAlert();
                  setIsRinging(false);
                }
              }}
              sx={{ color: '#E2E8F0', bgcolor: 'rgba(255,255,255,0.08)' }}
              aria-label="Mute ringtone"
            >
              {isRinging ? <SoundOnIcon fontSize="small" /> : <MuteIcon fontSize="small" />}
            </IconButton>
          </Stack>
        </Stack>

        <LinearProgress
          variant="determinate"
          value={isRinging ? progressPct : 0}
          sx={{
            mt: 1.5,
            height: 5,
            borderRadius: 999,
            bgcolor: 'rgba(255,255,255,0.14)',
            '& .MuiLinearProgress-bar': {
              bgcolor: secondsLeft <= 8 ? '#EF4444' : '#FF7900',
              borderRadius: 999,
            },
          }}
        />
        <Typography variant="caption" className="tnum" sx={{ color: '#CBD5E1', display: 'block', mt: 0.65, fontSize: '0.73rem' }}>
          {isRinging
            ? `Bell alert playing (${secondsLeft}s) — tap Accept or Decline to stop`
            : 'Bell sound stopped after 30s — Accept or Decline below'}
        </Typography>
      </Box>

      {/* Main Details */}
      <Box sx={{ flex: 1, p: 1.75, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        {actionError && <Alert severity="error">{actionError}</Alert>}

        <Paper elevation={0} sx={{ p: 1.75, borderRadius: 2.5, border: '1px solid #E2E8F0' }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, fontSize: '0.68rem', letterSpacing: '0.04em' }}>
                TRIP PAYOUT
              </Typography>
              <Typography variant="h4" className="tnum" sx={{ fontWeight: 800, color: '#059669', lineHeight: 1.15 }}>
                {formatRupeesFromPaise(assignment.payoutPaise)}
              </Typography>
            </Box>
            <Stack alignItems="flex-end" spacing={0.5}>
              <Chip
                size="small"
                className="tnum"
                label={assignment.isCod ? `COD ${formatRupeesFromPaise(assignment.codAmountPaise)}` : 'PREPAID'}
                sx={{
                  height: 24,
                  fontWeight: 800,
                  fontSize: '0.7rem',
                  bgcolor: assignment.isCod ? '#FEF3C7' : '#ECFDF5',
                  color: assignment.isCod ? '#B45309' : '#047857',
                }}
              />
              <Typography variant="caption" className="tnum" color="text.secondary" sx={{ fontWeight: 700, fontSize: '0.74rem' }}>
                {totalItemQty} {totalItemQty === 1 ? 'item' : 'items'}
                {typeof assignment.distanceKm === 'number' ? ` • ${assignment.distanceKm} km` : ''}
              </Typography>
            </Stack>
          </Stack>
          {assignment.payoutBreakdown && (
            <Stack direction="row" spacing={0.6} flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
              <Chip
                size="small"
                label={`Base ${formatRupeesFromPaise(assignment.payoutBreakdown.basePayPaise)}`}
                sx={{ height: 20, fontSize: '0.66rem', fontWeight: 700, bgcolor: '#F1F5F9', color: '#334155' }}
              />
              {assignment.payoutBreakdown.distancePayPaise > 0 && (
                <Chip
                  size="small"
                  label={`Distance +${formatRupeesFromPaise(assignment.payoutBreakdown.distancePayPaise)}`}
                  sx={{ height: 20, fontSize: '0.66rem', fontWeight: 700, bgcolor: '#EFF6FF', color: '#1D4ED8' }}
                />
              )}
              {assignment.payoutBreakdown.surgeBonusPaise > 0 && (
                <Chip
                  size="small"
                  label={`${assignment.payoutBreakdown.surgeLabel || 'Surge'} +${formatRupeesFromPaise(assignment.payoutBreakdown.surgeBonusPaise)}`}
                  sx={{ height: 20, fontSize: '0.66rem', fontWeight: 800, bgcolor: '#FEF3C7', color: '#B45309' }}
                />
              )}
              {assignment.payoutBreakdown.festivalBonusPaise > 0 && (
                <Chip
                  size="small"
                  label={`${assignment.payoutBreakdown.festivalLabel || 'Festival'} +${formatRupeesFromPaise(assignment.payoutBreakdown.festivalBonusPaise)}`}
                  sx={{ height: 20, fontSize: '0.66rem', fontWeight: 800, bgcolor: '#FCE7F3', color: '#BE185D' }}
                />
              )}
            </Stack>
          )}
        </Paper>

        {/* Pickup Address ONLY */}
        <Paper elevation={0} sx={{ p: 1.75, borderRadius: 2.5, border: '1px solid #FED7AA', bgcolor: '#FFFBF7' }}>
          <Stack direction="row" spacing={0.75} alignItems="center">
            <PickupIcon sx={{ color: '#EA580C', fontSize: 16 }} />
            <Typography variant="caption" sx={{ fontWeight: 800, color: '#C2410C', fontSize: '0.69rem', letterSpacing: '0.04em' }}>
              {assignment.taskType === 'carrier' ? 'PICKUP FROM SENDER' : 'PICKUP FROM STORE'}
            </Typography>
          </Stack>
          <Typography sx={{ fontWeight: 800, fontSize: '1.12rem', color: '#0F172A', lineHeight: 1.2, mt: 0.65, mb: 0.35 }}>
            {assignment.pickupLocation.name}
          </Typography>
          <Typography sx={{ fontSize: '0.82rem', lineHeight: 1.35, color: '#475569' }}>
            {formatStopAddress(assignment.pickupLocation)}
          </Typography>
        </Paper>

        {/* Destination Locked */}
        <Paper elevation={0} sx={{ px: 1.75, py: 1.25, borderRadius: 2.5, border: '1px solid #E2E8F0', bgcolor: '#F8FAFC' }}>
          <Stack direction="row" spacing={1.25} alignItems="flex-start">
            <Box
              sx={{
                width: 28,
                height: 28,
                borderRadius: 1.75,
                bgcolor: '#E2E8F0',
                color: '#64748B',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <LockIcon sx={{ fontSize: 15 }} />
            </Box>
            <Box>
              <Typography variant="caption" sx={{ fontWeight: 800, fontSize: '0.67rem', color: '#64748B', textTransform: 'uppercase', display: 'block' }}>
                Destination
              </Typography>
              <Typography sx={{ fontWeight: 800, fontSize: '0.92rem', color: '#0F172A', lineHeight: 1.25 }}>
                {dropZoneLabel}
              </Typography>
              <Typography variant="caption" sx={{ color: '#64748B', display: 'block', fontSize: '0.73rem', lineHeight: 1.35 }}>
                Customer address and phone number unlock after pickup confirmation.
              </Typography>
            </Box>
          </Stack>
        </Paper>

        {!canAccept && blockedReason && (
          <Alert
            severity="warning"
            action={
              isFullyVerified && (!isGpsReady || !isOnDuty) ? (
                <Button size="small" color="inherit" onClick={handleGoOnlineQuick}>
                  {!isGpsReady ? 'Enable GPS' : 'Go Online'}
                </Button>
              ) : undefined
            }
          >
            {blockedReason}
          </Alert>
        )}
      </Box>

      {/* Bottom Sticky Accept / Decline Controls */}
      <Paper
        elevation={0}
        sx={{
          p: 2,
          borderTop: '1px solid #E5E7EB',
          bgcolor: '#FFFFFF',
          borderRadius: 0,
        }}
      >
        <Stack direction="row" spacing={1.25} sx={{ mb: 1 }}>
          <Button
            fullWidth
            size="large"
            variant="outlined"
            color="error"
            disabled={acceptMutation.isPending || rejectMutation.isPending}
            onClick={() => {
              stopOrderBellAlert();
              setIsRinging(false);
              rejectMutation.mutate();
            }}
            startIcon={rejectMutation.isPending ? <CircularProgress size={16} color="inherit" /> : <RejectIcon />}
          >
            {rejectMutation.isPending ? 'Declining...' : 'Decline'}
          </Button>
          <Button
            fullWidth
            size="large"
            variant="contained"
            color="success"
            disabled={!canAccept || acceptMutation.isPending || rejectMutation.isPending}
            onClick={() => {
              stopOrderBellAlert();
              setIsRinging(false);
              acceptMutation.mutate();
            }}
            startIcon={acceptMutation.isPending ? <CircularProgress size={16} color="inherit" /> : <AcceptIcon />}
          >
            {acceptMutation.isPending ? 'Accepting...' : 'Accept Order'}
          </Button>
        </Stack>

        <Divider sx={{ my: 1 }} />
        <Button
          fullWidth
          size="small"
          color="inherit"
          disabled={acceptMutation.isPending || rejectMutation.isPending}
          onClick={async () => {
            if (assignment) {
              await markNativeAssignmentHandled(assignment.id);
            }
            setIsRinging(false);
            navigate('/', { replace: true });
          }}
          sx={{ color: '#6B7280', fontSize: '0.78rem' }}
        >
          Mute & Decide Later in My Tasks
        </Button>
      </Paper>
    </Box>
  );
}
