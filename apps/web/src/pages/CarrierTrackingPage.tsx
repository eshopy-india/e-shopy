import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  CircularProgress,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  Paper,
  Stack,
  Typography,
  useTheme,
} from '@mui/material';
import {
  ArrowBack as BackIcon,
  CancelOutlined as CancelIcon,
  Check as CheckIcon,
  LocalShipping as TruckIcon,
  PhoneInTalkOutlined as CallIcon,
  VerifiedUser as OtpIcon,
} from '@mui/icons-material';
import type { CarrierOrder, CarrierOrderStatus } from '@ornate/types';
import api from '../api/client';
import { useAuthStore } from '../store/auth.store';
import { launchCarrierRazorpayCheckout } from '../utils/carrierPayment';
import PageBreadcrumbs from '../components/PageBreadcrumbs';
import CarrierRouteMap from '../components/CarrierRouteMap';

const STAGES = [
  { key: 'searching_rider', label: 'Booked', hint: 'Finding nearest rider' },
  { key: 'rider_assigned', label: 'Assigned', hint: 'Rider notified' },
  { key: 'rider_accepted', label: 'Pickup', hint: 'Rider on the way' },
  { key: 'picked_up', label: 'Picked Up', hint: 'Handover confirmed' },
  { key: 'in_transit', label: 'In Transit', hint: 'Heading to receiver' },
  { key: 'delivered', label: 'Delivered', hint: 'Firebase OTP verified' },
] as const;

function resolveStageIndex(status: CarrierOrderStatus): number {
  switch (status) {
    case 'payment_pending':
    case 'searching_rider':
      return 0;
    case 'rider_assigned':
      return 1;
    case 'rider_accepted':
    case 'arrived_pickup':
      return 2;
    case 'picked_up':
      return 3;
    case 'in_transit':
    case 'arrived_drop':
      return 4;
    case 'delivered':
      return 5;
    default:
      return 0;
  }
}

function formatRupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function CarrierTrackingPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const theme = useTheme();
  const isLight = theme.palette.mode === 'light';
  const queryClient = useQueryClient();

  const [cancelOpen, setCancelOpen] = useState(false);
  const [isPayingPending, setIsPayingPending] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const user = useAuthStore((s) => s.user);

  const {
    data: booking,
    isLoading,
    error,
  } = useQuery<CarrierOrder>({
    queryKey: ['carrier-order-detail', id],
    queryFn: async () => {
      const { data } = await api.get(`/carrier/orders/${id}`);
      return data.data;
    },
    enabled: Boolean(id),
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s && !['delivered', 'cancelled', 'failed'].includes(s) ? 8000 : false;
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async () => {
      await api.post(`/carrier/orders/${id}/cancel`, { reason: 'Cancelled by sender' });
    },
    onSuccess: () => {
      setCancelOpen(false);
      queryClient.invalidateQueries({ queryKey: ['carrier-order-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] });
      queryClient.invalidateQueries({ queryKey: ['my-wallet-balance'] });
    },
  });

  const borderHairline = isLight ? '#E5E7EB' : '#1E293B';
  const surfaceBg = isLight ? '#FFFFFF' : '#111827';
  const subtleBg = isLight ? '#F5F6F7' : '#0B0F19';

  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (error || !booking) {
    return (
      <Container maxWidth="md" sx={{ py: 6 }}>
        <Alert severity="error" sx={{ mb: 2 }}>
          Carrier booking not found.
        </Alert>
        <Button startIcon={<BackIcon />} variant="outlined" onClick={() => navigate('/carrier')}>
          Back to E-Shopy Carrier
        </Button>
      </Container>
    );
  }

  const stageIdx = resolveStageIndex(booking.status);
  const showPickupOtpToSender =
    booking.status !== 'payment_pending' &&
    Boolean(booking.pickupOtp) &&
    !booking.pickupOtpVerified &&
    !['cancelled', 'delivered', 'failed'].includes(booking.status);
  const canCancel = ['payment_pending', 'searching_rider', 'rider_assigned', 'rider_accepted', 'arrived_pickup'].includes(
    booking.status,
  );

  const handleCompletePendingPayment = async () => {
    setPaymentError(null);
    setIsPayingPending(true);
    try {
      await launchCarrierRazorpayCheckout({
        booking,
        userEmail: user?.email,
        onSuccess: async () => {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['carrier-order-detail', id] }),
            queryClient.invalidateQueries({ queryKey: ['my-carrier-orders'] }),
          ]);
          setIsPayingPending(false);
        },
        onError: (msg) => {
          setPaymentError(msg);
          setIsPayingPending(false);
        },
        onDismiss: () => {
          setPaymentError('Razorpay checkout closed before completing payment.');
          setIsPayingPending(false);
        },
      });
    } catch (err: any) {
      setPaymentError(err?.response?.data?.error?.message || err?.message || 'Unable to start payment.');
      setIsPayingPending(false);
    }
  };

  return (
    <Box sx={{ bgcolor: subtleBg, minHeight: '85vh', py: { xs: 2, md: 3.5 } }}>
      <Container maxWidth="lg">
        <PageBreadcrumbs
          items={[
            { label: 'Home', to: '/' },
            { label: 'E-Shopy Carrier', to: '/carrier' },
            { label: `#${booking.bookingCode}` },
          ]}
        />

        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          justifyContent="space-between"
          alignItems={{ xs: 'flex-start', sm: 'center' }}
          spacing={1.5}
          sx={{ mb: 2.5 }}
        >
          <Box>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
              <Typography variant="h5" fontWeight={900} sx={{ fontVariantNumeric: 'tabular-nums' }}>
                Carrier #{booking.bookingCode}
              </Typography>
              <Chip
                size="small"
                label={booking.status.replace(/_/g, ' ').toUpperCase()}
                color={
                  booking.status === 'delivered'
                    ? 'success'
                    : booking.status === 'cancelled' || booking.status === 'failed'
                      ? 'error'
                      : 'warning'
                }
                sx={{ fontWeight: 800 }}
              />
              <Chip size="small" variant="outlined" label={booking.vehicleLabel} sx={{ fontWeight: 700 }} />
            </Stack>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.4 }}>
              {booking.distanceKm} km · {booking.packageInfo.description} ({booking.packageInfo.weightLabel})
            </Typography>
          </Box>

          <Stack direction="row" spacing={1}>
            <Button
              size="small"
              variant="outlined"
              startIcon={<BackIcon />}
              onClick={() => navigate('/carrier')}
            >
              All Bookings
            </Button>
            {canCancel && (
              <Button
                size="small"
                variant="outlined"
                color="error"
                startIcon={<CancelIcon />}
                onClick={() => setCancelOpen(true)}
              >
                Cancel Trip
              </Button>
            )}
          </Stack>
        </Stack>

        {booking.status === 'payment_pending' && (
          <Paper
            elevation={0}
            sx={{
              p: 2.25,
              mb: 2.5,
              border: '1.5px solid #F59E0B',
              bgcolor: isLight ? '#FFFBEB' : 'rgba(245, 158, 11, 0.1)',
              borderRadius: '10px',
            }}
          >
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              justifyContent="space-between"
              alignItems={{ xs: 'flex-start', sm: 'center' }}
              spacing={1.5}
            >
              <Box>
                <Typography variant="subtitle1" fontWeight={800} sx={{ color: '#B45309' }}>
                  Payment Incomplete — Booking Not Dispatched Yet
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.35 }}>
                  Finish paying the remaining{' '}
                  <strong>
                    {formatRupees(booking.pricing?.gatewayAmountPaise ?? booking.pricing?.grandTotalPaise ?? 0)}
                  </strong>{' '}
                  to assign the nearest {booking.vehicleLabel} rider.
                </Typography>
                {paymentError && (
                  <Typography variant="caption" color="error" fontWeight={700} display="block" sx={{ mt: 0.5 }}>
                    {paymentError}
                  </Typography>
                )}
              </Box>
              <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
                <Button
                  variant="outlined"
                  color="error"
                  size="small"
                  disabled={isPayingPending}
                  onClick={() => setCancelOpen(true)}
                >
                  Cancel Draft
                </Button>
                <Button
                  variant="contained"
                  size="small"
                  disabled={isPayingPending}
                  onClick={() => void handleCompletePendingPayment()}
                  sx={{ bgcolor: '#FF7900', fontWeight: 800, '&:hover': { bgcolor: '#E85D04' } }}
                >
                  {isPayingPending
                    ? 'Opening Razorpay...'
                    : `Pay ${formatRupees(booking.pricing?.gatewayAmountPaise ?? booking.pricing?.grandTotalPaise ?? 0)} Now`}
                </Button>
              </Stack>
            </Stack>
          </Paper>
        )}

        {/* 6-Stage Progress Stepper */}
        {booking.status !== 'cancelled' && booking.status !== 'failed' && booking.status !== 'payment_pending' && (
          <Paper
            elevation={0}
            sx={{
              p: 2,
              mb: 2.5,
              border: `1px solid ${borderHairline}`,
              bgcolor: surfaceBg,
              borderRadius: '8px',
              overflowX: 'auto',
            }}
          >
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'repeat(6, minmax(84px, 1fr))',
                gap: 1,
                minWidth: 520,
              }}
            >
              {STAGES.map((st, idx) => {
                const done = idx < stageIdx || booking.status === 'delivered';
                const current = idx === stageIdx && booking.status !== 'delivered';
                return (
                  <Box key={st.key} sx={{ textAlign: 'center' }}>
                    <Box
                      sx={{
                        width: 28,
                        height: 28,
                        mx: 'auto',
                        mb: 0.75,
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.75rem',
                        fontWeight: 800,
                        bgcolor: done ? '#10B981' : current ? '#FF7900' : isLight ? '#E5E7EB' : '#1E293B',
                        color: done || current ? '#FFFFFF' : 'text.secondary',
                      }}
                    >
                      {done ? <CheckIcon sx={{ fontSize: 16 }} /> : idx + 1}
                    </Box>
                    <Typography variant="caption" fontWeight={800} display="block">
                      {st.label}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.67rem' }}>
                      {st.hint}
                    </Typography>
                  </Box>
                );
              })}
            </Box>
          </Paper>
        )}

        <Grid container spacing={2.5}>
          <Grid item xs={12} md={7}>
            <Stack spacing={2}>
              {/* Live Route Map */}
              <Paper
                elevation={0}
                sx={{
                  p: 1.5,
                  border: `1px solid ${borderHairline}`,
                  bgcolor: surfaceBg,
                  borderRadius: '8px',
                }}
              >
                <CarrierRouteMap
                  pickup={booking.pickupLocation}
                  drop={booking.dropLocation}
                  riderLocation={booking.deliveryDetails?.lastKnownLocation}
                  height={{ xs: 290, md: 390 }}
                />
              </Paper>

              {/* Pickup Handover OTP (Sender tells this 4-digit OTP to Rider at pickup) */}
              {showPickupOtpToSender && (
                <Paper
                  elevation={0}
                  sx={{
                    p: 2.25,
                    border: '1.5px solid #FF7900',
                    bgcolor: isLight ? '#FFF7ED' : 'rgba(255, 121, 0, 0.08)',
                    borderRadius: '12px',
                  }}
                >
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                    <OtpIcon sx={{ color: '#FF7900' }} />
                    <Typography variant="subtitle1" fontWeight={800}>
                      Pickup Handover OTP
                    </Typography>
                  </Stack>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                    Tell this 4-digit code to your rider when handing over the parcel. The rider will enter it in their app to confirm pickup.
                  </Typography>
                  <Box
                    sx={{
                      py: 1.25,
                      px: 2,
                      borderRadius: '10px',
                      bgcolor: surfaceBg,
                      border: `1px dashed #FF7900`,
                      textAlign: 'center',
                    }}
                  >
                    <Typography
                      variant="h4"
                      sx={{
                        fontWeight: 900,
                        letterSpacing: '0.45em',
                        pl: '0.45em',
                        color: '#FF7900',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {booking.pickupOtp}
                    </Typography>
                  </Box>
                </Paper>
              )}

              {/* Receiver Firebase OTP Info */}
              <Paper
                elevation={0}
                sx={{
                  p: 2,
                  border: `1px solid ${borderHairline}`,
                  bgcolor: surfaceBg,
                  borderRadius: '8px',
                }}
              >
                <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 0.5 }}>
                  Receiver Delivery Verification (Firebase SMS OTP)
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {booking.deliveryOtpVerified
                    ? `Verified via Firebase SMS OTP on ${booking.deliveryOtpVerifiedPhone || booking.dropLocation.phone}.`
                    : `When the rider arrives at drop-off, a 6-digit Firebase SMS OTP will be sent to receiver +91 ${booking.dropLocation.phone}.`}
                </Typography>
              </Paper>
            </Stack>
          </Grid>

          {/* Right Column: Rider + Stops + Payment */}
          <Grid item xs={12} md={5}>
            <Stack spacing={2}>
              {/* Assigned Rider Card */}
              <Paper
                elevation={0}
                sx={{
                  p: 2.25,
                  border: `1px solid ${borderHairline}`,
                  bgcolor: surfaceBg,
                  borderRadius: '8px',
                }}
              >
                <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.25 }}>
                  Assigned Carrier Rider
                </Typography>
                {booking.deliveryDetails?.partnerName ? (
                  <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1.5}>
                    <Stack direction="row" spacing={1.5} alignItems="center">
                      <Avatar sx={{ bgcolor: '#FF7900', fontWeight: 800 }}>
                        {booking.deliveryDetails.partnerName[0]?.toUpperCase()}
                      </Avatar>
                      <Box>
                        <Typography variant="subtitle2" fontWeight={800}>
                          {booking.deliveryDetails.partnerName}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" display="block">
                          {booking.vehicleLabel} · {booking.deliveryDetails.vehicleNumber || booking.deliveryDetails.partnerId}
                        </Typography>
                      </Box>
                    </Stack>
                    {booking.deliveryDetails.partnerPhone && (
                      <Button
                        size="small"
                        variant="outlined"
                        component="a"
                        href={`tel:${booking.deliveryDetails.partnerPhone}`}
                        startIcon={<CallIcon />}
                      >
                        Call
                      </Button>
                    )}
                  </Stack>
                ) : (
                  <Stack direction="row" spacing={1.25} alignItems="center">
                    <TruckIcon sx={{ color: '#F59E0B' }} />
                    <Typography variant="body2" color="text.secondary">
                      {booking.status === 'searching_rider'
                        ? `Matching closest online ${booking.vehicleLabel} rider near your pickup...`
                        : 'No active rider assigned.'}
                    </Typography>
                  </Stack>
                )}
              </Paper>

              {/* Route & Package Card */}
              <Paper
                elevation={0}
                sx={{
                  p: 2.25,
                  border: `1px solid ${borderHairline}`,
                  bgcolor: surfaceBg,
                  borderRadius: '8px',
                }}
              >
                <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.25 }}>
                  Waybill Details
                </Typography>
                <Stack spacing={1.5}>
                  <Box>
                    <Typography variant="caption" sx={{ fontWeight: 800, color: '#FF7900' }}>
                      PICKUP ({booking.pickupLocation.name} · +91 {booking.pickupLocation.phone})
                    </Typography>
                    <Typography variant="body2">
                      {booking.pickupLocation.line1}
                      {booking.pickupLocation.line2 ? `, ${booking.pickupLocation.line2}` : ''},{' '}
                      {booking.pickupLocation.city} {booking.pickupLocation.pincode}
                    </Typography>
                  </Box>
                  <Divider />
                  <Box>
                    <Typography variant="caption" sx={{ fontWeight: 800, color: '#10B981' }}>
                      DROP ({booking.dropLocation.name} · +91 {booking.dropLocation.phone})
                    </Typography>
                    <Typography variant="body2">
                      {booking.dropLocation.line1}
                      {booking.dropLocation.line2 ? `, ${booking.dropLocation.line2}` : ''},{' '}
                      {booking.dropLocation.city} {booking.dropLocation.pincode}
                    </Typography>
                  </Box>
                  <Divider />
                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Box>
                      <Typography variant="caption" color="text.secondary">
                        Paid via {booking.paymentMethod}
                      </Typography>
                      <Typography variant="subtitle1" fontWeight={900} sx={{ color: '#FF7900', fontVariantNumeric: 'tabular-nums' }}>
                        {formatRupees(booking.pricing.grandTotalPaise)}
                      </Typography>
                    </Box>
                    <Chip
                      size="small"
                      label={booking.paymentStatus.toUpperCase()}
                      color={booking.paymentStatus === 'paid' ? 'success' : 'warning'}
                      sx={{ fontWeight: 800 }}
                    />
                  </Stack>
                </Stack>

                {booking.deliveryDetails?.podPhotoUrl && (
                  <Box sx={{ mt: 2 }}>
                    <Typography variant="caption" fontWeight={800} display="block" sx={{ mb: 0.75 }}>
                      Proof of Delivery
                    </Typography>
                    <Box
                      component="img"
                      src={booking.deliveryDetails.podPhotoUrl}
                      alt="Proof of Delivery"
                      sx={{
                        width: '100%',
                        maxHeight: 180,
                        objectFit: 'cover',
                        borderRadius: '6px',
                        border: `1px solid ${borderHairline}`,
                      }}
                    />
                  </Box>
                )}
              </Paper>
            </Stack>
          </Grid>
        </Grid>
      </Container>

      <Dialog open={cancelOpen} onClose={() => setCancelOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle fontWeight={800}>Cancel Carrier Booking?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            This will release the assigned rider. Any wallet amount used will be refunded to your E-Shopy Wallet immediately.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCancelOpen(false)}>Keep Booking</Button>
          <Button
            color="error"
            variant="contained"
            disabled={cancelMutation.isPending}
            onClick={() => cancelMutation.mutate()}
          >
            {cancelMutation.isPending ? 'Cancelling...' : 'Confirm Cancel'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
