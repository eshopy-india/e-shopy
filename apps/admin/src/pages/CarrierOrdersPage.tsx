import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  AutoAwesome as AutoAssignIcon,
  Edit as EditIcon,
  LocalShipping as CarrierIcon,
  Phone as PhoneIcon,
  Refresh as RefreshIcon,
  Settings as SettingsIcon,
  Star as StarIcon,
  Timeline as TrackIcon,
  TwoWheeler as BikeIcon,
} from '@mui/icons-material';
import type {
  CarrierOrder,
  CarrierOrderStatus,
  CarrierVehicleOptionKey,
  CarrierVehicleRateConfig,
} from '@ornate/types';
import api from '../api/client';
import FilterOptions from '../components/FilterOptions';
import { TablePaginationBar, usePagination } from '../components/PaginatedTable';
import {
  buildDateQueryParams,
  DEFAULT_DATE_FILTER,
  exportRowsToCsv,
  matchesDateFilter,
  matchesSearch,
  useDebouncedValue,
  type DateFilterValue,
} from '../utils/tableFilters';

const CARRIER_STATUSES: CarrierOrderStatus[] = [
  'payment_pending',
  'searching_rider',
  'rider_assigned',
  'rider_accepted',
  'arrived_pickup',
  'picked_up',
  'in_transit',
  'arrived_drop',
  'delivered',
  'failed',
  'cancelled',
];

const VEHICLE_LABELS: Record<CarrierVehicleOptionKey, string> = {
  two_wheeler: 'Two-Wheeler',
  three_wheeler: 'Auto (3-Wheeler)',
  car: 'Car',
  van: 'Van',
  mini_truck: 'Mini Truck',
};

function formatRupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function statusChipColor(
  status: CarrierOrderStatus,
): 'default' | 'warning' | 'info' | 'success' | 'error' {
  if (status === 'delivered') return 'success';
  if (status === 'cancelled' || status === 'failed') return 'error';
  if (status === 'searching_rider' || status === 'payment_pending') return 'warning';
  return 'info';
}

interface CandidateRider {
  id: string;
  partnerId: string;
  name: string;
  mobileNumber: string;
  vehicleType: string;
  vehicleNumber: string;
  availabilityStatus: string;
  rating: number;
  totalDeliveries: number;
  distanceKm?: number;
  isOnline: boolean;
  isBusy: boolean;
  busyOrderNumber?: string | null;
  isGpsFresh: boolean;
}

export default function CarrierOrdersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [statusFilter, setStatusFilter] = useState('all');
  const [vehicleFilter, setVehicleFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ ...DEFAULT_DATE_FILTER });
  const [banner, setBanner] = useState<{ severity: 'success' | 'info' | 'error'; text: string } | null>(null);

  // Dialog states
  const [assignTarget, setAssignTarget] = useState<CarrierOrder | null>(null);
  const [candidates, setCandidates] = useState<CandidateRider[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);

  const [detailTarget, setDetailTarget] = useState<CarrierOrder | null>(null);
  const [statusTarget, setStatusTarget] = useState<CarrierOrder | null>(null);
  const [newStatus, setNewStatus] = useState<CarrierOrderStatus>('searching_rider');
  const [statusNote, setStatusNote] = useState('');

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftRates, setDraftRates] = useState<Record<CarrierVehicleOptionKey, CarrierVehicleRateConfig> | null>(null);

  const { data, isLoading, isFetching, refetch } = useQuery<{
    items: CarrierOrder[];
    summary: {
      total: number;
      searchingRider: number;
      activeInTransit: number;
      delivered: number;
      cancelled: number;
      totalRevenuePaise: number;
    };
  }>({
    queryKey: ['admin-carrier-orders', debouncedSearch, statusFilter, vehicleFilter, paymentFilter, dateFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '150' });
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (vehicleFilter !== 'all') params.set('vehicleKey', vehicleFilter);
      if (paymentFilter !== 'all') params.set('paymentStatus', paymentFilter);
      buildDateQueryParams(params, dateFilter);
      const resp = await api.get(`/admin/carrier/orders?${params.toString()}`);
      return resp.data?.data;
    },
    refetchInterval: 20_000,
  });

  const allOrders = data?.items || [];
  const summary = data?.summary || {
    total: 0,
    searchingRider: 0,
    activeInTransit: 0,
    delivered: 0,
    cancelled: 0,
    totalRevenuePaise: 0,
  };

  const filteredOrders = useMemo(() => {
    return allOrders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (vehicleFilter !== 'all' && o.vehicleKey !== vehicleFilter) return false;
      if (paymentFilter !== 'all' && o.paymentStatus !== paymentFilter) return false;
      if (!matchesDateFilter(o.createdAt, dateFilter)) return false;
      return matchesSearch(search, [
        o.bookingCode,
        o.customerName,
        o.customerPhone,
        o.pickupLocation?.name,
        o.pickupLocation?.city,
        o.dropLocation?.name,
        o.dropLocation?.phone,
        o.dropLocation?.city,
        o.deliveryDetails?.partnerId,
        o.deliveryDetails?.partnerName,
      ]);
    });
  }, [allOrders, statusFilter, vehicleFilter, paymentFilter, dateFilter, search]);

  const pagination = usePagination(filteredOrders, 10);

  const handleOpenAssign = async (order: CarrierOrder) => {
    setAssignTarget(order);
    setAssignError(null);
    setLoadingCandidates(true);
    try {
      const resp = await api.get(`/admin/carrier/orders/${order.id}/candidates`);
      setCandidates(resp.data?.data?.candidates || []);
    } catch (err: any) {
      setAssignError(err.response?.data?.error?.message || 'Failed to load matching riders.');
      setCandidates([]);
    } finally {
      setLoadingCandidates(false);
    }
  };

  const handleAssignPartner = async (partnerId: string) => {
    if (!assignTarget) return;
    setAssigningId(partnerId);
    setAssignError(null);
    try {
      const resp = await api.post(`/admin/carrier/orders/${assignTarget.id}/assign`, { partnerId });
      setBanner({
        severity: 'success',
        text: resp.data?.message || `Assigned rider ${partnerId} to #${assignTarget.bookingCode}.`,
      });
      setAssignTarget(null);
      queryClient.invalidateQueries({ queryKey: ['admin-carrier-orders'] });
      queryClient.invalidateQueries({ queryKey: ['admin-carrier-searching-count'] });
    } catch (err: any) {
      setAssignError(err.response?.data?.error?.message || 'Could not assign rider.');
    } finally {
      setAssigningId(null);
    }
  };

  const autoAssignMutation = useMutation({
    mutationFn: async () => {
      const resp = await api.post('/admin/carrier/orders/auto-assign');
      return resp.data;
    },
    onSuccess: (resp) => {
      setBanner({
        severity: resp.data?.assignedCount > 0 ? 'success' : 'info',
        text: resp.message || 'Auto-assign complete.',
      });
      queryClient.invalidateQueries({ queryKey: ['admin-carrier-orders'] });
      queryClient.invalidateQueries({ queryKey: ['admin-carrier-searching-count'] });
    },
    onError: (err: any) => {
      setBanner({
        severity: 'error',
        text: err.response?.data?.error?.message || 'Batch auto-assign failed.',
      });
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: async () => {
      if (!statusTarget) return;
      await api.patch(`/admin/carrier/orders/${statusTarget.id}/status`, {
        status: newStatus,
        note: statusNote || undefined,
      });
    },
    onSuccess: () => {
      setStatusTarget(null);
      setStatusNote('');
      queryClient.invalidateQueries({ queryKey: ['admin-carrier-orders'] });
      queryClient.invalidateQueries({ queryKey: ['admin-carrier-searching-count'] });
    },
  });

  const handleOpenSettings = async () => {
    setSettingsOpen(true);
    try {
      const resp = await api.get('/admin/carrier/settings');
      setDraftRates(resp.data?.data?.carrierRates || null);
    } catch {
      setDraftRates(null);
    }
  };

  const saveSettingsMutation = useMutation({
    mutationFn: async () => {
      if (!draftRates) return;
      await api.patch('/admin/carrier/settings', { carrierRates: draftRates });
    },
    onSuccess: () => {
      setSettingsOpen(false);
      setBanner({ severity: 'success', text: 'Carrier vehicle rate cards updated.' });
    },
  });

  const handleExportCsv = () => {
    exportRowsToCsv(
      'carrier-orders',
      [
        { header: 'Booking #', value: (o) => o.bookingCode },
        { header: 'Date', value: (o) => new Date(o.createdAt).toLocaleString('en-IN') },
        { header: 'Vehicle', value: (o) => o.vehicleLabel },
        { header: 'Sender', value: (o) => `${o.pickupLocation.name} (${o.pickupLocation.phone})` },
        { header: 'Receiver', value: (o) => `${o.dropLocation.name} (${o.dropLocation.phone})` },
        { header: 'Distance (km)', value: (o) => String(o.distanceKm) },
        { header: 'Rider', value: (o) => o.deliveryDetails?.partnerName ? `${o.deliveryDetails.partnerName} (${o.deliveryDetails.partnerId})` : 'Unassigned' },
        { header: 'Fare (INR)', value: (o) => (o.pricing.grandTotalPaise / 100).toFixed(2) },
        { header: 'Payment', value: (o) => `${o.paymentMethod} (${o.paymentStatus})` },
        { header: 'Status', value: (o) => o.status },
      ],
      filteredOrders,
    );
  };

  return (
    <Box>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        justifyContent="space-between"
        alignItems={{ xs: 'flex-start', sm: 'center' }}
        spacing={1.5}
        sx={{ mb: 3 }}
      >
        <Box>
          <Stack direction="row" spacing={1} alignItems="center">
            <CarrierIcon sx={{ color: '#FF7900', fontSize: 28 }} />
            <Typography variant="h4" fontWeight={900}>
              E-Shopy Carrier Dispatch
            </Typography>
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.35 }}>
            Manage Porter-style parcel &amp; vehicle bookings, nearest-rider auto-assignment, and live trip status.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} flexWrap="wrap">
          <Button
            variant="outlined"
            size="small"
            startIcon={<SettingsIcon />}
            onClick={() => void handleOpenSettings()}
          >
            Vehicle Fare Rates
          </Button>
          <Button
            variant="contained"
            size="small"
            disabled={autoAssignMutation.isPending}
            startIcon={autoAssignMutation.isPending ? <CircularProgress size={14} color="inherit" /> : <AutoAssignIcon />}
            onClick={() => autoAssignMutation.mutate()}
            sx={{ bgcolor: '#FF7900', '&:hover': { bgcolor: '#E85D04' } }}
          >
            Auto-Assign Pending ({summary.searchingRider})
          </Button>
          <IconButton size="small" onClick={() => void refetch()} disabled={isFetching}>
            <RefreshIcon fontSize="small" />
          </IconButton>
        </Stack>
      </Stack>

      {banner && (
        <Alert severity={banner.severity} onClose={() => setBanner(null)} sx={{ mb: 2.5 }}>
          {banner.text}
        </Alert>
      )}

      {/* KPI Strip */}
      <Grid container spacing={2} sx={{ mb: 3 }}>
        {[
          { label: 'Total Bookings', value: summary.total, color: '#0f172a' },
          { label: 'Searching Rider', value: summary.searchingRider, color: '#d97706' },
          { label: 'Active In-Transit', value: summary.activeInTransit, color: '#0284c7' },
          { label: 'Delivered', value: summary.delivered, color: '#059669' },
          { label: 'Carrier Revenue', value: formatRupees(summary.totalRevenuePaise), color: '#FF7900' },
        ].map((kpi) => (
          <Grid item xs={6} sm={4} md={2.4} key={kpi.label}>
            <Paper elevation={0} sx={{ p: 2, border: '1px solid #e2e8f0', borderRadius: 2 }}>
              <Typography variant="caption" color="text.secondary" fontWeight={700}>
                {kpi.label}
              </Typography>
              <Typography variant="h5" fontWeight={900} sx={{ color: kpi.color, mt: 0.4 }}>
                {kpi.value}
              </Typography>
            </Paper>
          </Grid>
        ))}
      </Grid>

      <FilterOptions
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search booking #, sender, receiver, or rider..."
        filters={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            value: statusFilter,
            onChange: setStatusFilter,
            minWidth: 165,
            options: [
              { value: 'all', label: 'All Statuses' },
              ...CARRIER_STATUSES.map((s) => ({
                value: s,
                label: s.replace(/_/g, ' '),
              })),
            ],
          },
          {
            key: 'vehicle',
            label: 'Vehicle',
            type: 'select',
            value: vehicleFilter,
            onChange: setVehicleFilter,
            minWidth: 160,
            options: [
              { value: 'all', label: 'All Vehicles' },
              ...Object.entries(VEHICLE_LABELS).map(([k, lbl]) => ({
                value: k,
                label: lbl,
              })),
            ],
          },
          {
            key: 'payment',
            label: 'Payment',
            type: 'select',
            value: paymentFilter,
            onChange: setPaymentFilter,
            minWidth: 145,
            options: [
              { value: 'all', label: 'All Payments' },
              { value: 'paid', label: 'Paid' },
              { value: 'pending', label: 'Pending' },
              { value: 'refunded', label: 'Refunded' },
            ],
          },
        ]}
        dateFilter={{
          label: 'Booking Date',
          value: dateFilter,
          onChange: setDateFilter,
        }}
        totalCount={allOrders.length}
        filteredCount={filteredOrders.length}
        itemLabel="bookings"
        onRefresh={() => refetch()}
        isRefreshing={isFetching}
        onExportCsv={handleExportCsv}
        exportDisabled={filteredOrders.length === 0}
        onReset={() => {
          setSearch('');
          setStatusFilter('all');
          setVehicleFilter('all');
          setPaymentFilter('all');
          setDateFilter({ ...DEFAULT_DATE_FILTER });
        }}
      />

      <TableContainer component={Paper} elevation={0} sx={{ border: '1px solid #e2e8f0', borderRadius: 2, mt: 2 }}>
        <Table size="small">
          <TableHead sx={{ bgcolor: '#f8fafc' }}>
            <TableRow>
              <TableCell sx={{ fontWeight: 800 }}>Booking</TableCell>
              <TableCell sx={{ fontWeight: 800 }}>Route &amp; Package</TableCell>
              <TableCell sx={{ fontWeight: 800 }}>Vehicle</TableCell>
              <TableCell sx={{ fontWeight: 800 }}>Assigned Rider</TableCell>
              <TableCell sx={{ fontWeight: 800 }}>Fare / Payout</TableCell>
              <TableCell sx={{ fontWeight: 800 }}>Status</TableCell>
              <TableCell align="right" sx={{ fontWeight: 800 }}>Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={7} align="center" sx={{ py: 6 }}>
                  <CircularProgress size={28} />
                </TableCell>
              </TableRow>
            ) : pagination.paginatedRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} align="center" sx={{ py: 6 }}>
                  <Typography variant="body2" color="text.secondary">
                    No Carrier orders match the active filters.
                  </Typography>
                </TableCell>
              </TableRow>
            ) : (
              pagination.paginatedRows.map((order) => (
                <TableRow key={order.id} hover>
                  <TableCell>
                    <Typography variant="subtitle2" fontWeight={800}>
                      #{order.bookingCode}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      {new Date(order.createdAt).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </Typography>
                  </TableCell>
                  <TableCell sx={{ maxWidth: 280 }}>
                    <Typography variant="caption" fontWeight={800} display="block" noWrap>
                      {order.pickupLocation.name} ({order.pickupLocation.city}) → {order.dropLocation.name} ({order.dropLocation.city})
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block" noWrap>
                      {order.distanceKm} km · {order.packageInfo.description}
                      {order.packageInfo.isFragile ? ' · FRAGILE' : ''}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Chip size="small" variant="outlined" label={order.vehicleLabel} sx={{ fontWeight: 700 }} />
                  </TableCell>
                  <TableCell>
                    {order.deliveryDetails?.partnerName ? (
                      <Box>
                        <Typography variant="caption" fontWeight={800} display="block">
                          {order.deliveryDetails.partnerName}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" display="block">
                          {order.deliveryDetails.partnerId} · {order.deliveryDetails.vehicleNumber || order.deliveryDetails.vehicleType}
                        </Typography>
                      </Box>
                    ) : (
                      <Chip
                        size="small"
                        label="Unassigned"
                        color="warning"
                        variant="outlined"
                        sx={{ fontWeight: 700 }}
                      />
                    )}
                  </TableCell>
                  <TableCell>
                    <Typography variant="subtitle2" fontWeight={800}>
                      {formatRupees(order.pricing.grandTotalPaise)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      Rider: {formatRupees(order.pricing.riderPayoutPaise)} · {order.paymentMethod} ({order.paymentStatus})
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={order.status.replace(/_/g, ' ')}
                      color={statusChipColor(order.status)}
                      sx={{ fontWeight: 700, textTransform: 'capitalize' }}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                      <Tooltip title="Assign / Reassign Rider">
                        <span>
                          <IconButton
                            size="small"
                            color="primary"
                            disabled={['delivered', 'cancelled', 'failed'].includes(order.status)}
                            onClick={() => void handleOpenAssign(order)}
                          >
                            <BikeIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                      <Tooltip title="Track & Inspect Waybill">
                        <IconButton size="small" onClick={() => setDetailTarget(order)}>
                          <TrackIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Update Status">
                        <IconButton
                          size="small"
                          onClick={() => {
                            setStatusTarget(order);
                            setNewStatus(order.status);
                            setStatusNote('');
                          }}
                        >
                          <EditIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        <TablePaginationBar
          count={pagination.totalCount}
          page={pagination.page}
          rowsPerPage={pagination.rowsPerPage}
          onPageChange={pagination.setPage}
          onRowsPerPageChange={pagination.setRowsPerPage}
        />
      </TableContainer>

      {/* Assign Rider Dialog */}
      <Dialog open={Boolean(assignTarget)} onClose={() => setAssignTarget(null)} fullWidth maxWidth="sm">
        <DialogTitle fontWeight={800}>
          Assign {assignTarget?.vehicleLabel} Rider · #{assignTarget?.bookingCode}
        </DialogTitle>
        <DialogContent dividers>
          {assignError && <Alert severity="error" sx={{ mb: 1.5 }}>{assignError}</Alert>}
          {loadingCandidates ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
              <CircularProgress />
            </Box>
          ) : candidates.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
              No verified riders matching {assignTarget?.vehicleLabel} found.
            </Typography>
          ) : (
            <Stack spacing={1.25}>
              {candidates.map((c) => (
                <Paper key={c.partnerId} elevation={0} sx={{ p: 1.5, border: '1px solid #e2e8f0', borderRadius: 2 }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1.5}>
                    <Box>
                      <Stack direction="row" spacing={0.75} alignItems="center">
                        <Typography variant="subtitle2" fontWeight={800}>
                          {c.name}
                        </Typography>
                        <Chip
                          size="small"
                          label={c.isBusy ? `Busy (${c.busyOrderNumber})` : c.isOnline ? 'Online' : 'Offline'}
                          color={c.isBusy ? 'warning' : c.isOnline ? 'success' : 'default'}
                          sx={{ height: 20, fontSize: '0.68rem', fontWeight: 700 }}
                        />
                        {typeof c.distanceKm === 'number' && (
                          <Chip size="small" label={`${c.distanceKm} km away`} sx={{ height: 20, fontSize: '0.68rem' }} />
                        )}
                      </Stack>
                      <Typography variant="caption" color="text.secondary" display="block">
                        {c.partnerId} · {c.vehicleType} ({c.vehicleNumber || 'No plate'}) ·{' '}
                        <StarIcon sx={{ fontSize: 12, color: '#f59e0b', verticalAlign: 'middle' }} /> {c.rating.toFixed(1)}
                      </Typography>
                    </Box>
                    <Button
                      size="small"
                      variant="contained"
                      disabled={c.isBusy || assigningId === c.partnerId}
                      onClick={() => void handleAssignPartner(c.partnerId)}
                    >
                      {assigningId === c.partnerId ? 'Assigning...' : 'Assign'}
                    </Button>
                  </Stack>
                </Paper>
              ))}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAssignTarget(null)}>Close</Button>
        </DialogActions>
      </Dialog>

      {/* Details & Live Tracking Dialog */}
      <Dialog open={Boolean(detailTarget)} onClose={() => setDetailTarget(null)} fullWidth maxWidth="sm">
        <DialogTitle fontWeight={800}>Carrier Waybill #{detailTarget?.bookingCode}</DialogTitle>
        <DialogContent dividers>
          {detailTarget && (
            <Stack spacing={1.75}>
              <Box>
                <Typography variant="caption" fontWeight={800} color="primary">
                  PICKUP FROM SENDER
                </Typography>
                <Typography variant="body2" fontWeight={700}>
                  {detailTarget.pickupLocation.name} · {detailTarget.pickupLocation.phone}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {detailTarget.pickupLocation.line1}, {detailTarget.pickupLocation.city} {detailTarget.pickupLocation.pincode}
                </Typography>
              </Box>
              <Divider />
              <Box>
                <Typography variant="caption" fontWeight={800} color="success.main">
                  DELIVER TO RECEIVER
                </Typography>
                <Typography variant="body2" fontWeight={700}>
                  {detailTarget.dropLocation.name} · {detailTarget.dropLocation.phone}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {detailTarget.dropLocation.line1}, {detailTarget.dropLocation.city} {detailTarget.dropLocation.pincode}
                </Typography>
              </Box>
              <Divider />
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Pickup OTP: <strong>{detailTarget.pickupOtp}</strong> (
                    {detailTarget.pickupOtpVerified ? 'Verified' : 'Pending'})
                  </Typography>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Firebase Receiver OTP:{' '}
                    <strong>{detailTarget.deliveryOtpVerified ? `Verified (${detailTarget.deliveryOtpVerifiedPhone || detailTarget.dropLocation.phone})` : 'Awaiting doorstep'}</strong>
                  </Typography>
                </Box>
                {detailTarget.deliveryDetails?.partnerPhone && (
                  <Button
                    size="small"
                    variant="outlined"
                    component="a"
                    href={`tel:${detailTarget.deliveryDetails.partnerPhone}`}
                    startIcon={<PhoneIcon />}
                  >
                    Call Rider
                  </Button>
                )}
              </Stack>
              <Divider />
              <Box>
                <Typography variant="caption" fontWeight={800} display="block" sx={{ mb: 0.75 }}>
                  STATUS TIMELINE
                </Typography>
                <Stack spacing={0.75}>
                  {detailTarget.statusHistory.map((h, i) => (
                    <Typography key={i} variant="caption" color="text.secondary">
                      • <strong>{h.status.replace(/_/g, ' ')}</strong> — {h.note} ({new Date(h.changedAt).toLocaleString('en-IN')})
                    </Typography>
                  ))}
                </Stack>
              </Box>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDetailTarget(null)}>Close</Button>
        </DialogActions>
      </Dialog>

      {/* Update Status Dialog */}
      <Dialog open={Boolean(statusTarget)} onClose={() => setStatusTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle fontWeight={800}>Update Status · #{statusTarget?.bookingCode}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <FormControl fullWidth size="small">
              <InputLabel>Carrier Status</InputLabel>
              <Select
                label="Carrier Status"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as CarrierOrderStatus)}
              >
                {CARRIER_STATUSES.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s.replace(/_/g, ' ')}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField
              fullWidth
              size="small"
              label="Admin Note"
              value={statusNote}
              onChange={(e) => setStatusNote(e.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setStatusTarget(null)}>Cancel</Button>
          <Button
            variant="contained"
            disabled={updateStatusMutation.isPending}
            onClick={() => updateStatusMutation.mutate()}
          >
            Save Status
          </Button>
        </DialogActions>
      </Dialog>

      {/* Vehicle Fare Settings Dialog */}
      <Dialog open={settingsOpen} onClose={() => setSettingsOpen(false)} fullWidth maxWidth="md">
        <DialogTitle fontWeight={800}>Carrier Vehicle Fare Settings (₹)</DialogTitle>
        <DialogContent dividers>
          {!draftRates ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
              <CircularProgress />
            </Box>
          ) : (
            <Stack spacing={2}>
              {(Object.keys(VEHICLE_LABELS) as CarrierVehicleOptionKey[]).map((key) => {
                const rate = draftRates[key];
                if (!rate) return null;
                return (
                  <Paper key={key} elevation={0} sx={{ p: 1.5, border: '1px solid #e2e8f0', borderRadius: 2 }}>
                    <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1 }}>
                      {VEHICLE_LABELS[key]}
                    </Typography>
                    <Grid container spacing={1.25}>
                      <Grid item xs={6} sm={3}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="Base Fare (₹)"
                          value={Math.round(rate.baseFarePaise / 100)}
                          onChange={(e) =>
                            setDraftRates((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    [key]: { ...rate, baseFarePaise: Math.max(0, Number(e.target.value)) * 100 },
                                  }
                                : prev,
                            )
                          }
                        />
                      </Grid>
                      <Grid item xs={6} sm={3}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="Per Km (₹)"
                          value={Math.round(rate.perKmPaise / 100)}
                          onChange={(e) =>
                            setDraftRates((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    [key]: { ...rate, perKmPaise: Math.max(0, Number(e.target.value)) * 100 },
                                  }
                                : prev,
                            )
                          }
                        />
                      </Grid>
                      <Grid item xs={6} sm={3}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="Base Km"
                          value={rate.baseDistanceKm}
                          onChange={(e) =>
                            setDraftRates((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    [key]: { ...rate, baseDistanceKm: Math.max(0, Number(e.target.value)) },
                                  }
                                : prev,
                            )
                          }
                        />
                      </Grid>
                      <Grid item xs={6} sm={3}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="Rider Share (%)"
                          value={rate.riderSharePercent}
                          onChange={(e) =>
                            setDraftRates((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    [key]: { ...rate, riderSharePercent: Math.min(95, Math.max(10, Number(e.target.value))) },
                                  }
                                : prev,
                            )
                          }
                        />
                      </Grid>
                    </Grid>
                  </Paper>
                );
              })}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSettingsOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            disabled={!draftRates || saveSettingsMutation.isPending}
            onClick={() => saveSettingsMutation.mutate()}
          >
            Save Fare Rates
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
