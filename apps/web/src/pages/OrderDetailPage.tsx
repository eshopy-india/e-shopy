import { useState } from 'react';
import { useParams, Link as RouterLink } from 'react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Box,
  Container,
  Typography,
  Paper,
  Grid,
  Chip,
  Button,
  Divider,
  Stack,
  CircularProgress,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Avatar,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import {
  Receipt as InvoiceIcon,
  CancelOutlined as CancelIcon,
  ArrowBack as BackIcon,
  Inventory2Outlined as PackingIcon,
  TwoWheeler as RiderIcon,
  PhoneInTalkOutlined as CallIcon,
  LocationOnOutlined as LocationIcon,
  Check as CheckIcon,
  LocalShippingOutlined as DispatchIcon,
  AccessTime as TimeIcon,
} from '@mui/icons-material';
import api from '../api/client';
import PageBreadcrumbs from '../components/PageBreadcrumbs';
import OrderLiveTrackingMap from '../components/OrderLiveTrackingMap';
import type { DeliveryStopLocation, Order, OrderDeliveryDetails } from '@ornate/types';

const INVOICE_SERVER_URL =
  (import.meta.env.VITE_INVOICE_BASE_URL as string | undefined)?.trim() ||
  'https://server.eshopy.biz';

const TRACKING_STAGES = [
  { key: 'pending', label: 'Order Placed', hint: 'Received by store' },
  { key: 'confirmed', label: 'Confirmed', hint: 'Payment & stock verified' },
  { key: 'packing', label: 'Packing', hint: 'Items being packed securely' },
  { key: 'out_for_delivery', label: 'Out for Delivery', hint: 'Rider on the way' },
  { key: 'delivered', label: 'Delivered', hint: 'Handed over with OTP' },
] as const;

function resolveStageIndex(order: Order, delivery?: OrderDeliveryDetails | null): number {
  const status = order.fulfilmentStatus;
  if (status === 'delivered' || delivery?.status === 'delivered') return 4;
  if (
    status === 'shipped' ||
    delivery?.status === 'picked_up' ||
    delivery?.status === 'in_transit' ||
    delivery?.status === 'arrived_customer'
  ) {
    return 3;
  }
  if (status === 'packed' || delivery?.status === 'assigned' || delivery?.status === 'accepted') {
    return 2;
  }
  if (status === 'processing') return 2;
  if (status === 'confirmed') return 1;
  return 0;
}

function formatRelativeTime(iso?: string): string {
  if (!iso) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function OrderDetailPage() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const { id } = useParams();
  const queryClient = useQueryClient();
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);

  const {
    data: order,
    isLoading,
    error,
  } = useQuery<Order>({
    queryKey: ['order-detail', id],
    queryFn: async () => {
      const { data } = await api.get(`/orders/${id}`);
      return data.data;
    },
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const status = query.state.data?.fulfilmentStatus;
      return status && status !== 'delivered' && status !== 'cancelled' ? 15000 : false;
    },
  });

  const isTerminal =
    order?.fulfilmentStatus === 'delivered' || order?.fulfilmentStatus === 'cancelled';

  const { data: liveDelivery } = useQuery<OrderDeliveryDetails | null>({
    queryKey: ['order-delivery-live', id],
    queryFn: async () => {
      const { data } = await api.get(`/orders/${id}/delivery`);
      return data.data ?? null;
    },
    enabled: Boolean(id && order && order.fulfilmentStatus !== 'cancelled'),
    refetchInterval: isTerminal ? false : 10000,
  });

  const cancelMutation = useMutation({
    mutationFn: async () => {
      await api.post(`/orders/${id}/cancel`, { reason: 'Cancelled by customer' });
    },
    onSuccess: () => {
      setCancelDialogOpen(false);
      queryClient.invalidateQueries({ queryKey: ['order-detail', id] });
    },
  });

  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 16 }}>
        <CircularProgress sx={{ color: '#FF7900' }} />
      </Box>
    );
  }

  if (error || !order) {
    return (
      <Container maxWidth="md" sx={{ py: 12, textAlign: 'center' }}>
        <Typography variant="h5" fontWeight={800} sx={{ mb: 2 }}>
          Order not found
        </Typography>
        <Button variant="contained" component={RouterLink} to="/orders" sx={{ bgcolor: '#FF7900' }}>
          Back to Orders
        </Button>
      </Container>
    );
  }

  const delivery = liveDelivery || order.deliveryDetails || null;
  const isCancelled = order.fulfilmentStatus === 'cancelled';
  const stageIdx = resolveStageIndex(order, delivery);
  const isPackingConfirmed =
    order.fulfilmentStatus === 'packed' ||
    order.fulfilmentStatus === 'shipped' ||
    order.fulfilmentStatus === 'delivered' ||
    Boolean(delivery && delivery.status !== 'cancelled');
  const isPickedUp =
    delivery?.status === 'picked_up' ||
    delivery?.status === 'in_transit' ||
    delivery?.status === 'arrived_customer' ||
    delivery?.status === 'delivered' ||
    order.fulfilmentStatus === 'shipped' ||
    order.fulfilmentStatus === 'delivered';

  const invoiceUrl = `${INVOICE_SERVER_URL.replace(/\/+$/, '')}/api/v1/invoices/${encodeURIComponent(
    order.orderNumber || order.id,
  )}/html`;

  const shippingAddressText = [
    order.shippingAddress?.line1,
    order.shippingAddress?.city,
    order.shippingAddress?.state,
    order.shippingAddress?.pincode,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Box sx={{ bgcolor: '#F8FAFC', minHeight: '100%', py: { xs: 2.5, md: 5 }, pb: { xs: 10, md: 6 } }}>
      <Container maxWidth="lg">
        <PageBreadcrumbs
          items={[
            { label: 'Home', to: '/' },
            { label: 'My Orders', to: '/orders' },
            { label: `Order #${order.orderNumber}` },
          ]}
        />

        {/* Top Dispatch Header */}
        <Paper
          elevation={0}
          sx={{
            p: { xs: 2.25, md: 3 },
            mb: 3,
            borderRadius: '14px',
            border: '1px solid #E2E8F0',
            bgcolor: '#FFFFFF',
          }}
        >
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: { xs: 'flex-start', sm: 'center' },
              flexDirection: { xs: 'column', sm: 'row' },
              gap: 2,
            }}
          >
            <Box>
              <Button
                component={RouterLink}
                to="/orders"
                startIcon={<BackIcon sx={{ fontSize: 17 }} />}
                sx={{
                  mb: 0.75,
                  pl: 0,
                  color: '#64748B',
                  textTransform: 'none',
                  fontWeight: 600,
                  minHeight: 0,
                  '&:hover': { color: '#FF7900', bgcolor: 'transparent' },
                }}
              >
                All Orders
              </Button>
              <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1.25}>
                <Typography
                  variant={isMobile ? 'h5' : 'h4'}
                  fontWeight={800}
                  letterSpacing="-0.025em"
                  color="#0F172A"
                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  #{order.orderNumber}
                </Typography>
                <Chip
                  size="small"
                  label={
                    isCancelled
                      ? 'Cancelled'
                      : TRACKING_STAGES[stageIdx]?.label || order.fulfilmentStatus
                  }
                  sx={{
                    fontWeight: 800,
                    fontSize: '0.72rem',
                    bgcolor: isCancelled
                      ? '#FEE2E2'
                      : stageIdx === 4
                        ? '#DCFCE7'
                        : '#FFF7ED',
                    color: isCancelled ? '#B91C1C' : stageIdx === 4 ? '#15803D' : '#C2410C',
                    border: '1px solid',
                    borderColor: isCancelled
                      ? '#FECACA'
                      : stageIdx === 4
                        ? '#BBF7D0'
                        : '#FED7AA',
                  }}
                />
              </Stack>
              <Typography variant="caption" sx={{ color: '#64748B', display: 'block', mt: 0.5 }}>
                Placed {new Date(order.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
              </Typography>
            </Box>

            <Stack direction="row" spacing={1.25} flexWrap="wrap" useFlexGap>
              <Button
                variant="outlined"
                startIcon={<InvoiceIcon />}
                href={invoiceUrl}
                target="_blank"
                rel="noopener noreferrer"
                sx={{
                  borderRadius: '10px',
                  fontWeight: 700,
                  textTransform: 'none',
                  borderColor: '#CBD5E1',
                  color: '#0F172A',
                  '&:hover': { borderColor: '#FF7900', color: '#FF7900', bgcolor: '#FFF7ED' },
                }}
              >
                View Tax Invoice
              </Button>

              {!isCancelled && order.fulfilmentStatus === 'pending' && (
                <Button
                  variant="outlined"
                  color="error"
                  startIcon={<CancelIcon />}
                  onClick={() => setCancelDialogOpen(true)}
                  disabled={cancelMutation.isPending}
                  sx={{ borderRadius: '10px', fontWeight: 700, textTransform: 'none' }}
                >
                  Cancel Order
                </Button>
              )}
            </Stack>
          </Box>

          {/* 5-Stage Dispatch Rail */}
          <Divider sx={{ my: 2.5, borderColor: '#F1F5F9' }} />

          {isCancelled ? (
            <Alert severity="error" sx={{ borderRadius: '10px', fontWeight: 600 }}>
              This order was cancelled. Any eligible refund is processed back to your original payment method or wallet.
            </Alert>
          ) : isMobile ? (
            <Stack spacing={0}>
              {TRACKING_STAGES.map((stage, idx) => {
                const done = idx < stageIdx;
                const active = idx === stageIdx;
                return (
                  <Box key={stage.key} sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5 }}>
                    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <Box
                        sx={{
                          width: 24,
                          height: 24,
                          borderRadius: '50%',
                          bgcolor: done || active ? '#FF7900' : '#F1F5F9',
                          border: active ? '3px solid #FFEDD5' : 'none',
                          color: done || active ? '#FFFFFF' : '#94A3B8',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '0.72rem',
                          fontWeight: 800,
                        }}
                      >
                        {done ? <CheckIcon sx={{ fontSize: 14 }} /> : idx + 1}
                      </Box>
                      {idx < TRACKING_STAGES.length - 1 && (
                        <Box
                          sx={{
                            width: 2,
                            height: 24,
                            bgcolor: idx < stageIdx ? '#FF7900' : '#E2E8F0',
                          }}
                        />
                      )}
                    </Box>
                    <Box sx={{ pb: idx < TRACKING_STAGES.length - 1 ? 2 : 0 }}>
                      <Typography
                        variant="body2"
                        fontWeight={active ? 800 : done ? 700 : 500}
                        sx={{ color: active ? '#FF7900' : done ? '#0F172A' : '#94A3B8', lineHeight: 1.25 }}
                      >
                        {stage.label}
                      </Typography>
                      <Typography variant="caption" sx={{ color: active ? '#475569' : '#94A3B8' }}>
                        {stage.hint}
                      </Typography>
                    </Box>
                  </Box>
                );
              })}
            </Stack>
          ) : (
            <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${TRACKING_STAGES.length}, 1fr)`, gap: 1 }}>
              {TRACKING_STAGES.map((stage, idx) => {
                const done = idx < stageIdx;
                const active = idx === stageIdx;
                return (
                  <Box key={stage.key} sx={{ position: 'relative' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                      <Box
                        sx={{
                          width: 26,
                          height: 26,
                          borderRadius: '50%',
                          bgcolor: done || active ? '#FF7900' : '#F1F5F9',
                          boxShadow: active ? '0 0 0 4px #FFEDD5' : 'none',
                          color: done || active ? '#FFFFFF' : '#94A3B8',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '0.75rem',
                          fontWeight: 800,
                          flexShrink: 0,
                        }}
                      >
                        {done ? <CheckIcon sx={{ fontSize: 15 }} /> : idx + 1}
                      </Box>
                      {idx < TRACKING_STAGES.length - 1 && (
                        <Box
                          sx={{
                            flex: 1,
                            height: 2,
                            ml: 1,
                            bgcolor: idx < stageIdx ? '#FF7900' : '#E2E8F0',
                          }}
                        />
                      )}
                    </Box>
                    <Typography
                      variant="caption"
                      fontWeight={active ? 800 : done ? 700 : 600}
                      sx={{
                        display: 'block',
                        color: active ? '#FF7900' : done ? '#0F172A' : '#94A3B8',
                      }}
                    >
                      {stage.label}
                    </Typography>
                    <Typography variant="caption" sx={{ color: '#94A3B8', fontSize: '0.7rem' }}>
                      {stage.hint}
                    </Typography>
                  </Box>
                );
              })}
            </Box>
          )}
        </Paper>

        <Grid container spacing={3}>
          {/* Left Column: Live Tracking / Packing Hero + Ordered Items */}
          <Grid item xs={12} md={8}>
            {!isCancelled && !isPackingConfirmed && (
              <Paper
                elevation={0}
                sx={{
                  p: { xs: 2.5, md: 3 },
                  mb: 3,
                  borderRadius: '14px',
                  border: '1px solid #FED7AA',
                  bgcolor: '#FFFBEB',
                }}
              >
                <Stack direction="row" spacing={2} alignItems="flex-start">
                  <Box
                    sx={{
                      width: 44,
                      height: 44,
                      borderRadius: '12px',
                      bgcolor: '#FF7900',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <PackingIcon />
                  </Box>
                  <Box>
                    <Typography variant="subtitle1" fontWeight={800} color="#0F172A">
                      {order.fulfilmentStatus === 'processing'
                        ? 'Your order is currently being packed'
                        : order.fulfilmentStatus === 'confirmed'
                          ? 'Order confirmed — queued for warehouse packing'
                          : 'Order received — awaiting confirmation'}
                    </Typography>
                    <Typography variant="body2" sx={{ color: '#475569', mt: 0.5, lineHeight: 1.5 }}>
                      Once packing is confirmed, a delivery partner will be assigned and their live GPS location, contact details, and 4-digit delivery PIN will appear right here.
                    </Typography>
                  </Box>
                </Stack>
              </Paper>
            )}

            {!isCancelled && isPackingConfirmed && (
              <Paper
                elevation={0}
                sx={{
                  p: { xs: 2, md: 2.5 },
                  mb: 3,
                  borderRadius: '14px',
                  border: '1px solid #E2E8F0',
                  bgcolor: '#FFFFFF',
                }}
              >
                <Stack
                  direction="row"
                  justifyContent="space-between"
                  alignItems="center"
                  flexWrap="wrap"
                  gap={1}
                  sx={{ mb: 2 }}
                >
                  <Stack direction="row" alignItems="center" spacing={1}>
                    <DispatchIcon sx={{ color: '#FF7900', fontSize: 20 }} />
                    <Typography variant="subtitle1" fontWeight={800} color="#0F172A">
                      Live Delivery Tracking
                    </Typography>
                  </Stack>
                  {delivery?.lastKnownLocation?.updatedAt && (
                    <Stack direction="row" alignItems="center" spacing={0.5}>
                      <TimeIcon sx={{ fontSize: 14, color: '#64748B' }} />
                      <Typography
                        variant="caption"
                        sx={{ color: '#64748B', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
                      >
                        GPS updated {formatRelativeTime(delivery.lastKnownLocation.updatedAt)}
                      </Typography>
                    </Stack>
                  )}
                </Stack>

                <OrderLiveTrackingMap
                  riderLocation={delivery?.lastKnownLocation}
                  pickupLocation={delivery?.pickupLocation}
                  dropLocation={
                    (delivery as (OrderDeliveryDetails & { dropLocation?: DeliveryStopLocation }) | null)
                      ?.dropLocation ?? null
                  }
                  fallbackAddressText={shippingAddressText}
                  isPickedUp={isPickedUp}
                />

                {/* Rider Info & OTP Strip */}
                <Box
                  sx={{
                    mt: 2,
                    p: { xs: 2, sm: 2.25 },
                    borderRadius: '12px',
                    border: '1px solid #E2E8F0',
                    bgcolor: '#F8FAFC',
                    display: 'flex',
                    flexDirection: { xs: 'column', sm: 'row' },
                    alignItems: { xs: 'stretch', sm: 'center' },
                    justifyContent: 'space-between',
                    gap: 2,
                  }}
                >
                  {delivery?.partnerName ? (
                    <Stack direction="row" spacing={1.5} alignItems="center">
                      <Avatar
                        sx={{
                          bgcolor: '#0F172A',
                          color: '#FFFFFF',
                          width: 44,
                          height: 44,
                          fontWeight: 800,
                        }}
                      >
                        {delivery.partnerName.slice(0, 1).toUpperCase()}
                      </Avatar>
                      <Box>
                        <Typography variant="subtitle2" fontWeight={800} color="#0F172A">
                          {delivery.partnerName}
                        </Typography>
                        <Typography variant="caption" sx={{ color: '#64748B', display: 'block' }}>
                          {delivery.vehicleType ? delivery.vehicleType.toUpperCase() : 'Delivery Partner'}
                          {delivery.vehicleNumber ? ` • ${delivery.vehicleNumber}` : ''}
                        </Typography>
                        {delivery.partnerPhone && (
                          <Button
                            component="a"
                            href={`tel:${delivery.partnerPhone}`}
                            size="small"
                            startIcon={<CallIcon sx={{ fontSize: 15 }} />}
                            sx={{
                              mt: 0.5,
                              px: 1.25,
                              py: 0.25,
                              borderRadius: '8px',
                              bgcolor: '#FFFFFF',
                              border: '1px solid #CBD5E1',
                              color: '#0F172A',
                              textTransform: 'none',
                              fontWeight: 700,
                              fontSize: '0.75rem',
                              '&:hover': { borderColor: '#FF7900', color: '#FF7900' },
                            }}
                          >
                            Call {delivery.partnerPhone}
                          </Button>
                        )}
                      </Box>
                    </Stack>
                  ) : (
                    <Stack direction="row" spacing={1.5} alignItems="center">
                      <RiderIcon sx={{ color: '#FF7900', fontSize: 28 }} />
                      <Box>
                        <Typography variant="subtitle2" fontWeight={800} color="#0F172A">
                          Packed & Ready for Pickup
                        </Typography>
                        <Typography variant="caption" sx={{ color: '#64748B' }}>
                          Assigning nearest available rider to your route.
                        </Typography>
                      </Box>
                    </Stack>
                  )}

                  {delivery?.deliveryOtp && delivery.status !== 'delivered' && (
                    <Box
                      sx={{
                        px: 2.25,
                        py: 1.25,
                        borderRadius: '10px',
                        bgcolor: '#FFFFFF',
                        border: '1.5px dashed #FB923C',
                        textAlign: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Typography
                        variant="caption"
                        sx={{ color: '#64748B', fontWeight: 700, display: 'block', fontSize: '0.68rem' }}
                      >
                        DELIVERY PIN
                      </Typography>
                      <Typography
                        variant="h5"
                        fontWeight={900}
                        color="#EA580C"
                        letterSpacing="0.2em"
                        sx={{ fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}
                      >
                        {delivery.deliveryOtp}
                      </Typography>
                    </Box>
                  )}
                </Box>
              </Paper>
            )}

            {/* Ordered Items Manifest */}
            <Paper
              elevation={0}
              sx={{
                p: { xs: 2.25, md: 3 },
                borderRadius: '14px',
                border: '1px solid #E2E8F0',
                bgcolor: '#FFFFFF',
              }}
            >
              <Typography variant="subtitle1" fontWeight={800} color="#0F172A" sx={{ mb: 2 }}>
                Ordered Items ({order.items?.length || 0})
              </Typography>

              <Stack divider={<Divider sx={{ borderColor: '#F1F5F9' }} />} spacing={1.75}>
                {order.items?.map((item, idx) => (
                  <Box key={idx} sx={{ display: 'flex', gap: 2, alignItems: 'center', pt: idx > 0 ? 0.5 : 0 }}>
                    <Box
                      sx={{
                        width: 60,
                        height: 60,
                        borderRadius: '10px',
                        overflow: 'hidden',
                        bgcolor: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        flexShrink: 0,
                      }}
                    >
                      <img
                        src={
                          item.image ||
                          'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=200&q=80'
                        }
                        alt={item.name}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    </Box>
                    <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                      <Typography variant="subtitle2" fontWeight={700} color="#0F172A" noWrap>
                        {item.name}
                      </Typography>
                      <Typography variant="caption" sx={{ color: '#64748B', display: 'block' }}>
                        SKU: {item.sku} · Qty: {item.quantity}
                      </Typography>
                    </Box>
                    <Typography
                      variant="subtitle2"
                      fontWeight={800}
                      color="#0F172A"
                      sx={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}
                    >
                      ₹{(item.lineTotal / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                    </Typography>
                  </Box>
                ))}
              </Stack>
            </Paper>
          </Grid>

          {/* Right Column: Destination & Payment Breakdown */}
          <Grid item xs={12} md={4}>
            <Paper
              elevation={0}
              sx={{
                p: { xs: 2.25, md: 3 },
                borderRadius: '14px',
                border: '1px solid #E2E8F0',
                bgcolor: '#FFFFFF',
                mb: 3,
              }}
            >
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
                <LocationIcon sx={{ fontSize: 18, color: '#FF7900' }} />
                <Typography variant="subtitle2" fontWeight={800} color="#0F172A">
                  DELIVERY DESTINATION
                </Typography>
              </Stack>
              <Typography variant="body2" fontWeight={700} color="#0F172A">
                {order.shippingAddress?.name}
              </Typography>
              <Typography variant="body2" sx={{ color: '#475569', mt: 0.5, lineHeight: 1.5 }}>
                {order.shippingAddress?.line1} {order.shippingAddress?.line2}
              </Typography>
              <Typography variant="body2" sx={{ color: '#475569' }}>
                {order.shippingAddress?.city}, {order.shippingAddress?.state} - {order.shippingAddress?.pincode}
              </Typography>
              <Typography variant="body2" sx={{ color: '#64748B', mt: 0.75, fontVariantNumeric: 'tabular-nums' }}>
                Phone: {order.shippingAddress?.phone}
              </Typography>
            </Paper>

            <Paper
              elevation={0}
              sx={{
                p: { xs: 2.25, md: 3 },
                borderRadius: '14px',
                border: '1px solid #E2E8F0',
                bgcolor: '#FFFFFF',
              }}
            >
              <Typography variant="subtitle2" fontWeight={800} color="#0F172A" sx={{ mb: 2 }}>
                PAYMENT RECEIPT
              </Typography>

              <Stack spacing={1.25}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="#64748B">
                    Subtotal (Incl. GST)
                  </Typography>
                  <Typography variant="body2" fontWeight={600} sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    ₹{((order.pricing?.subtotal || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="#64748B">
                    Shipping
                  </Typography>
                  <Typography variant="body2" fontWeight={600} sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {order.pricing?.shippingCharge === 0
                      ? 'FREE'
                      : `₹${((order.pricing?.shippingCharge || 0) / 100).toLocaleString('en-IN', {
                          maximumFractionDigits: 2,
                        })}`}
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography variant="body2" color="#64748B">
                    Taxes (GST)
                  </Typography>
                  <Chip
                    label="Included in price"
                    size="small"
                    sx={{
                      height: 20,
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      bgcolor: 'rgba(22, 163, 74, 0.1)',
                      color: '#16A34A',
                    }}
                  />
                </Box>
                <Divider sx={{ my: 1, borderColor: '#F1F5F9' }} />
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <Typography variant="subtitle1" fontWeight={800} color="#0F172A">
                    Total Paid
                  </Typography>
                  <Typography
                    variant="h5"
                    fontWeight={900}
                    color="#FF7900"
                    sx={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    ₹{((order.pricing?.grandTotal || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </Typography>
                </Box>
              </Stack>

              <Box sx={{ mt: 2, pt: 1.5, borderTop: '1px dashed #E2E8F0', display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="#64748B">
                  Method: <strong style={{ color: '#0F172A' }}>{order.paymentMethod?.toUpperCase()}</strong>
                </Typography>
                <Typography variant="caption" color="#64748B">
                  Status: <strong style={{ color: '#0F172A' }}>{order.paymentStatus?.toUpperCase()}</strong>
                </Typography>
              </Box>
            </Paper>
          </Grid>
        </Grid>

        {/* Cancel Order Confirmation Dialog */}
        <Dialog open={cancelDialogOpen} onClose={() => setCancelDialogOpen(false)} maxWidth="xs" fullWidth>
          <DialogTitle fontWeight={800}>Cancel Order #{order.orderNumber}?</DialogTitle>
          <DialogContent>
            <Typography variant="body2" color="text.secondary">
              Are you sure you want to cancel this order? Any paid amount will be refunded according to our cancellation policy.
            </Typography>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setCancelDialogOpen(false)}>Keep Order</Button>
            <Button
              variant="contained"
              color="error"
              onClick={() => cancelMutation.mutate()}
              disabled={cancelMutation.isPending}
            >
              {cancelMutation.isPending ? 'Cancelling...' : 'Confirm Cancellation'}
            </Button>
          </DialogActions>
        </Dialog>
      </Container>
    </Box>
  );
}
