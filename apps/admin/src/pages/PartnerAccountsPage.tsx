import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
  Grid,
  IconButton,
  Paper,
  Snackbar,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  Block as SuspendedIcon,
  CheckCircle as ActiveIcon,
  Delete as DeleteIcon,
  Handshake as PartnerHubIcon,
  HourglassTop as PendingIcon,
  Key as PasswordIcon,
  LocalShipping as VayGoIcon,
  LocalTaxi as TaxiIcon,
  OpenInNew as OpenIcon,
  PhonelinkErase as ResetDeviceIcon,
  Storefront as SellerIcon,
  TwoWheeler as RiderIcon,
  VerifiedUser as KycIcon,
} from '@mui/icons-material';
import type { DeliveryPartnerProfile, TaxiPartnerProfile } from '@ornate/types';
import api from '../api/client';
import FilterOptions, { type DynamicFilterConfig } from '../components/FilterOptions';
import { TablePaginationBar, usePagination } from '../components/PaginatedTable';
import {
  DEFAULT_DATE_FILTER,
  exportRowsToCsv,
  matchesDateFilter,
  matchesSearch,
  useDebouncedValue,
  type DateFilterValue,
} from '../utils/tableFilters';

type PartnerTabKey = 'rider' | 'vaygo' | 'seller' | 'taxi';

interface SellerAccountItem {
  id: string;
  sellerId: string;
  name: string;
  ownerName: string;
  mobileNumber: string;
  email: string;
  typeOfSeller?: string;
  categoryName: string;
  subcategoryName?: string;
  referralCode?: string;
  address?: { city?: string; state?: string; pincode?: string };
  status: 'active' | 'pending_approval' | 'suspended';
  isActive: boolean;
  maxStockLimit?: number;
  currentStockTotal?: number;
  createdAt: string;
}

interface UnifiedPartnerRow {
  id: string;
  code: string;
  name: string;
  subName?: string;
  mobileNumber: string;
  email: string;
  primaryBadge: string;
  secondaryDetail: string;
  city: string;
  pincode: string;
  status: 'active' | 'pending_approval' | 'suspended';
  kycStatus?: 'unverified' | 'submitted' | 'verified' | 'rejected';
  kycRejectionReason?: string;
  vehicleType?: string;
  hasActiveSession?: boolean;
  activeDeviceLabel?: string;
  categoryName?: string;
  tierName?: string;
  createdAt: string;
  rawRider?: DeliveryPartnerProfile;
  rawSeller?: SellerAccountItem;
  rawTaxi?: TaxiPartnerProfile;
}

const TAB_CONFIG: Array<{
  key: PartnerTabKey;
  label: string;
  accent: string;
  Icon: React.ComponentType<{ sx?: any }>;
}> = [
  { key: 'rider', label: 'E-Shopy Rider', accent: '#0F766E', Icon: RiderIcon },
  { key: 'vaygo', label: 'E-Shopy VayGo', accent: '#FF7900', Icon: VayGoIcon },
  { key: 'seller', label: 'E-Shopy Seller', accent: '#1D4ED8', Icon: SellerIcon },
  { key: 'taxi', label: 'ODOO Taxi', accent: '#CA8A04', Icon: TaxiIcon },
];

const DELIVERY_VEHICLE_OPTIONS = [
  { value: 'all', label: 'All Vehicles' },
  { value: 'bike', label: 'Motorbike' },
  { value: 'scooter', label: 'Scooter / EV' },
  { value: 'bicycle', label: 'Bicycle' },
  { value: 'three_wheeler', label: 'Auto (3-Wheeler)' },
  { value: 'car', label: 'Car' },
  { value: 'van', label: 'Van' },
  { value: 'mini_truck', label: 'Mini Truck' },
];

const TAXI_VEHICLE_OPTIONS = [
  { value: 'all', label: 'All Vehicles' },
  { value: 'auto', label: 'Auto Rickshaw' },
  { value: 'bike_taxi', label: 'Bike Taxi' },
  { value: 'hatchback', label: 'Hatchback' },
  { value: 'sedan', label: 'Sedan' },
  { value: 'suv', label: 'SUV' },
  { value: 'luxury', label: 'Luxury' },
];

function resolveInitialTab(param: string | null): PartnerTabKey {
  if (param === 'vaygo' || param === 'seller' || param === 'taxi' || param === 'rider') {
    return param;
  }
  return 'rider';
}

export default function PartnerAccountsPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<PartnerTabKey>(() =>
    resolveInitialTab(searchParams.get('tab')),
  );

  // Shared filter state (reset cleanly when switching tab via helper)
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [statusFilter, setStatusFilter] = useState('all');
  const [kycFilter, setKycFilter] = useState('all');
  const [vehicleFilter, setVehicleFilter] = useState('all');
  const [sellerTierFilter, setSellerTierFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ ...DEFAULT_DATE_FILTER });
  const [sortBy, setSortBy] = useState('newest');

  // Action dialogs & snackbar
  const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({
    open: false,
    message: '',
    severity: 'success',
  });
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [kycTarget, setKycTarget] = useState<UnifiedPartnerRow | null>(null);
  const [kycRejectReason, setKycRejectReason] = useState('');
  const [kycRejectError, setKycRejectError] = useState<string | null>(null);
  const [isUpdatingKyc, setIsUpdatingKyc] = useState(false);

  const [pwdTarget, setPwdTarget] = useState<UnifiedPartnerRow | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [isSavingPwd, setIsSavingPwd] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<UnifiedPartnerRow | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Queries for all 4 partner categories
  const {
    data: riders = [],
    isLoading: ridersLoading,
    refetch: refetchRiders,
  } = useQuery<DeliveryPartnerProfile[]>({
    queryKey: ['admin-partner-accounts', 'rider'],
    queryFn: async () => {
      const resp = await api.get('/admin/delivery-partners?partnerProgram=rider');
      return Array.isArray(resp.data?.data) ? resp.data.data : [];
    },
  });

  const {
    data: vaygoPartners = [],
    isLoading: vaygoLoading,
    refetch: refetchVaygo,
  } = useQuery<DeliveryPartnerProfile[]>({
    queryKey: ['admin-partner-accounts', 'vaygo'],
    queryFn: async () => {
      const resp = await api.get('/admin/delivery-partners?partnerProgram=vaygo');
      return Array.isArray(resp.data?.data) ? resp.data.data : [];
    },
  });

  const {
    data: sellers = [],
    isLoading: sellersLoading,
    refetch: refetchSellers,
  } = useQuery<SellerAccountItem[]>({
    queryKey: ['admin-partner-accounts', 'seller'],
    queryFn: async () => {
      const resp = await api.get('/admin/sellers');
      return Array.isArray(resp.data?.data) ? resp.data.data : [];
    },
  });

  const {
    data: taxiPartners = [],
    isLoading: taxiLoading,
    refetch: refetchTaxi,
  } = useQuery<TaxiPartnerProfile[]>({
    queryKey: ['admin-partner-accounts', 'taxi'],
    queryFn: async () => {
      const resp = await api.get('/admin/taxi-partners');
      return Array.isArray(resp.data?.data) ? resp.data.data : [];
    },
  });

  const pendingCounts: Record<PartnerTabKey, number> = useMemo(
    () => ({
      rider: riders.filter((r) => r.status === 'pending_approval').length,
      vaygo: vaygoPartners.filter((v) => v.status === 'pending_approval').length,
      seller: sellers.filter((s) => s.status === 'pending_approval').length,
      taxi: taxiPartners.filter((t) => t.status === 'pending_approval').length,
    }),
    [riders, vaygoPartners, sellers, taxiPartners],
  );

  const normalizeDeliveryRow = (p: DeliveryPartnerProfile): UnifiedPartnerRow => ({
    id: p.id,
    code: p.partnerId,
    name: p.name,
    subName: p.vehicleModel || undefined,
    mobileNumber: p.mobileNumber,
    email: p.email,
    primaryBadge: `${String(p.vehicleType || '').replace(/_/g, ' ').toUpperCase()}`,
    secondaryDetail: `${p.vehicleNumber}${p.commercialPermitNumber ? ` · ${p.commercialPermitNumber}` : ''}`,
    city: p.city || '—',
    pincode: p.pincode || '',
    status: p.status,
    kycStatus: p.kycStatus || 'unverified',
    kycRejectionReason: p.kycRejectionReason,
    vehicleType: p.vehicleType,
    hasActiveSession: p.hasActiveSession,
    activeDeviceLabel: p.activeDeviceLabel,
    createdAt: p.createdAt,
    rawRider: p,
  });

  const currentTabRows: UnifiedPartnerRow[] = useMemo(() => {
    if (activeTab === 'rider') return riders.map(normalizeDeliveryRow);
    if (activeTab === 'vaygo') return vaygoPartners.map(normalizeDeliveryRow);
    if (activeTab === 'taxi') {
      return taxiPartners.map((t) => ({
        id: t.id,
        code: t.partnerId,
        name: t.name,
        subName: t.vehicleModel || undefined,
        mobileNumber: t.mobileNumber,
        email: t.email,
        primaryBadge: String(t.vehicleType || '').replace(/_/g, ' ').toUpperCase(),
        secondaryDetail: `${t.vehicleNumber}${t.commercialPermitNumber ? ` · ${t.commercialPermitNumber}` : ''}`,
        city: t.city || '—',
        pincode: t.pincode || '',
        status: t.status,
        kycStatus: t.kycStatus || 'unverified',
        kycRejectionReason: t.kycRejectionReason,
        vehicleType: t.vehicleType,
        createdAt: t.createdAt,
        rawTaxi: t,
      }));
    }
    return sellers.map((s) => ({
      id: s.id,
      code: s.sellerId,
      name: s.name,
      subName: `Owner: ${s.ownerName}`,
      mobileNumber: s.mobileNumber,
      email: s.email,
      primaryBadge: s.categoryName || 'General',
      secondaryDetail: `${s.typeOfSeller || 'Standard'} · ${s.subcategoryName || 'Assigned'}`,
      city: s.address?.city || '—',
      pincode: s.address?.pincode || '',
      status: s.status,
      categoryName: s.categoryName,
      tierName: s.typeOfSeller,
      createdAt: s.createdAt,
      rawSeller: s,
    }));
  }, [activeTab, riders, vaygoPartners, sellers, taxiPartners]);

  const isCurrentLoading =
    activeTab === 'rider'
      ? ridersLoading
      : activeTab === 'vaygo'
        ? vaygoLoading
        : activeTab === 'seller'
          ? sellersLoading
          : taxiLoading;

  const refreshActiveTab = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-partner-accounts-pending'] });
    if (activeTab === 'rider') return refetchRiders();
    if (activeTab === 'vaygo') return refetchVaygo();
    if (activeTab === 'seller') return refetchSellers();
    return refetchTaxi();
  };

  const resetFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setKycFilter('all');
    setVehicleFilter('all');
    setSellerTierFilter('all');
    setDateFilter({ ...DEFAULT_DATE_FILTER });
    setSortBy('newest');
  };

  const handleTabChange = (nextTab: PartnerTabKey) => {
    setActiveTab(nextTab);
    setSearchParams({ tab: nextTab });
    resetFilters();
  };

  const filteredRows = useMemo(() => {
    const rows = currentTabRows.filter((row) => {
      if (
        !matchesSearch(debouncedSearch, [
          row.code,
          row.name,
          row.subName,
          row.mobileNumber,
          row.email,
          row.primaryBadge,
          row.secondaryDetail,
          row.city,
          row.pincode,
        ])
      ) {
        return false;
      }
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (activeTab !== 'seller') {
        if (kycFilter !== 'all' && row.kycStatus !== kycFilter) return false;
        if (vehicleFilter !== 'all' && row.vehicleType !== vehicleFilter) return false;
      } else if (sellerTierFilter !== 'all') {
        if (!String(row.tierName || '').toLowerCase().includes(sellerTierFilter.toLowerCase())) {
          return false;
        }
      }
      if (!matchesDateFilter(row.createdAt, dateFilter)) return false;
      return true;
    });

    rows.sort((a, b) => {
      if (sortBy === 'oldest') {
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }
      if (sortBy === 'name_asc') {
        return a.name.localeCompare(b.name);
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return rows;
  }, [
    currentTabRows,
    debouncedSearch,
    statusFilter,
    kycFilter,
    vehicleFilter,
    sellerTierFilter,
    dateFilter,
    sortBy,
    activeTab,
  ]);

  const pagination = usePagination(filteredRows, 10);

  const summary = useMemo(() => {
    const total = currentTabRows.length;
    const active = currentTabRows.filter((r) => r.status === 'active').length;
    const pending = currentTabRows.filter((r) => r.status === 'pending_approval').length;
    const kycVerified =
      activeTab === 'seller'
        ? currentTabRows.filter((r) => r.status === 'suspended').length
        : currentTabRows.filter((r) => r.kycStatus === 'verified').length;
    return { total, active, pending, fourthCount: kycVerified };
  }, [currentTabRows, activeTab]);

  // API endpoints mapped by tab
  const getBaseAdminPath = (tab: PartnerTabKey) => {
    if (tab === 'seller') return '/admin/sellers';
    if (tab === 'taxi') return '/admin/taxi-partners';
    return '/admin/delivery-partners';
  };

  const handleStatusChange = async (
    row: UnifiedPartnerRow,
    nextStatus: 'active' | 'pending_approval' | 'suspended',
  ) => {
    setBusyRowId(row.id);
    try {
      await api.patch(`${getBaseAdminPath(activeTab)}/${row.id}/status`, { status: nextStatus });
      setToast({
        open: true,
        message: `${row.name} (${row.code}) marked as ${nextStatus.replace(/_/g, ' ')}.`,
        severity: 'success',
      });
      await refreshActiveTab();
    } catch (err: any) {
      setToast({
        open: true,
        message: err?.response?.data?.error?.message || 'Failed to update partner status.',
        severity: 'error',
      });
    } finally {
      setBusyRowId(null);
    }
  };

  const handleResetDeviceSession = async (row: UnifiedPartnerRow) => {
    setBusyRowId(row.id);
    try {
      const resp = await api.post(`/admin/delivery-partners/${row.id}/reset-session`);
      setToast({
        open: true,
        message: resp.data?.message || `Device lock reset for ${row.name}.`,
        severity: 'success',
      });
      await refreshActiveTab();
    } catch (err: any) {
      setToast({
        open: true,
        message: err?.response?.data?.error?.message || 'Failed to reset device lock.',
        severity: 'error',
      });
    } finally {
      setBusyRowId(null);
    }
  };

  const handleUpdateKyc = async (nextKyc: 'verified' | 'rejected') => {
    if (!kycTarget) return;
    if (nextKyc === 'rejected' && !kycRejectReason.trim()) {
      setKycRejectError('Provide a rejection reason so the partner knows what to re-upload.');
      return;
    }
    setKycRejectError(null);
    setIsUpdatingKyc(true);
    try {
      await api.patch(`${getBaseAdminPath(activeTab)}/${kycTarget.id}/kyc`, {
        kycStatus: nextKyc,
        reason: nextKyc === 'rejected' ? kycRejectReason.trim() : undefined,
      });
      setToast({
        open: true,
        message:
          nextKyc === 'verified'
            ? `KYC verified and ${kycTarget.name} activated.`
            : `KYC rejected for ${kycTarget.name}.`,
        severity: 'success',
      });
      setKycTarget(null);
      setKycRejectReason('');
      await refreshActiveTab();
    } catch (err: any) {
      setToast({
        open: true,
        message: err?.response?.data?.error?.message || 'Failed to update KYC status.',
        severity: 'error',
      });
    } finally {
      setIsUpdatingKyc(false);
    }
  };

  const handleResetPassword = async () => {
    if (!pwdTarget) return;
    if (newPassword.trim().length < 6) {
      setPwdError('Password must be at least 6 characters.');
      return;
    }
    setPwdError(null);
    setIsSavingPwd(true);
    try {
      await api.patch(`${getBaseAdminPath(activeTab)}/${pwdTarget.id}/password`, {
        password: newPassword.trim(),
      });
      setToast({
        open: true,
        message: `Password updated for ${pwdTarget.name} (${pwdTarget.code}).`,
        severity: 'success',
      });
      setPwdTarget(null);
      setNewPassword('');
    } catch (err: any) {
      setPwdError(err?.response?.data?.error?.message || 'Failed to reset password.');
    } finally {
      setIsSavingPwd(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await api.delete(`${getBaseAdminPath(activeTab)}/${deleteTarget.id}`);
      setToast({
        open: true,
        message: `Removed ${deleteTarget.name} (${deleteTarget.code}).`,
        severity: 'success',
      });
      setDeleteTarget(null);
      await refreshActiveTab();
    } catch (err: any) {
      setToast({
        open: true,
        message: err?.response?.data?.error?.message || 'Failed to delete account.',
        severity: 'error',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const filterConfigs: DynamicFilterConfig[] = useMemo(() => {
    const base: DynamicFilterConfig[] = [
      {
        key: 'status',
        label: 'Account Status',
        type: 'chips',
        value: statusFilter,
        onChange: setStatusFilter,
        options: [
          { value: 'all', label: 'All' },
          { value: 'pending_approval', label: 'Pending Approval' },
          { value: 'active', label: 'Active' },
          { value: 'suspended', label: 'Suspended' },
        ],
      },
    ];

    if (activeTab !== 'seller') {
      base.push(
        {
          key: 'kyc',
          label: 'KYC Status',
          type: 'select',
          value: kycFilter,
          onChange: setKycFilter,
          minWidth: 150,
          options: [
            { value: 'all', label: 'All KYC' },
            { value: 'verified', label: 'Verified' },
            { value: 'submitted', label: 'Submitted' },
            { value: 'unverified', label: 'Unverified' },
            { value: 'rejected', label: 'Rejected' },
          ],
        },
        {
          key: 'vehicle',
          label: 'Vehicle',
          type: 'select',
          value: vehicleFilter,
          onChange: setVehicleFilter,
          minWidth: 155,
          options: activeTab === 'taxi' ? TAXI_VEHICLE_OPTIONS : DELIVERY_VEHICLE_OPTIONS,
        },
      );
    } else {
      base.push({
        key: 'tier',
        label: 'Seller Tier',
        type: 'select',
        value: sellerTierFilter,
        onChange: setSellerTierFilter,
        minWidth: 155,
        options: [
          { value: 'all', label: 'All Tiers' },
          { value: 'Basic', label: 'Basic' },
          { value: 'Standard', label: 'Standard' },
          { value: 'Advanced', label: 'Advanced' },
          { value: 'Flagship', label: 'Flagship' },
          { value: 'Wholesale', label: 'Wholesale' },
        ],
      });
    }

    return base;
  }, [activeTab, statusFilter, kycFilter, vehicleFilter, sellerTierFilter]);

  const kycDocsForDialog = useMemo(() => {
    if (!kycTarget) return [];
    const docs = (kycTarget.rawRider?.kycDocuments || kycTarget.rawTaxi?.kycDocuments || {}) as Record<
      string,
      string | undefined
    >;
    return [
      { label: 'Driving License Photo', url: docs.drivingLicenseUrl },
      { label: 'Vehicle RC Photo', url: docs.vehicleRcUrl },
      { label: 'Government ID Proof', url: docs.idProofUrl },
      { label: 'Partner Photo', url: docs.profilePhotoUrl },
      ...(docs.permitUrl
        ? [{ label: 'Commercial Permit / Badge', url: docs.permitUrl }]
        : []),
    ];
  }, [kycTarget]);

  return (
    <Box sx={{ p: { xs: 1.5, md: 3 } }}>
      {/* Header */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        justifyContent="space-between"
        alignItems={{ xs: 'flex-start', sm: 'center' }}
        spacing={1.5}
        sx={{ mb: 2.5 }}
      >
        <Box>
          <Stack direction="row" spacing={1} alignItems="center">
            <PartnerHubIcon sx={{ color: '#FF7900', fontSize: 28 }} />
            <Typography variant="h4" fontWeight={900}>
              Partner Accounts
            </Typography>
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.35 }}>
            Review KYC credentials, activate pending partner applications, and manage Rider, VayGo, Seller &amp; ODOO Taxi accounts.
          </Typography>
        </Box>
      </Stack>

      {/* 4 Partner Program Tabs */}
      <Paper elevation={0} sx={{ border: '1px solid #e2e8f0', borderRadius: 2, mb: 2.5, overflow: 'hidden' }}>
        <Tabs
          value={activeTab}
          onChange={(_e, val) => handleTabChange(val as PartnerTabKey)}
          variant="scrollable"
          scrollButtons="auto"
          sx={{
            px: 1,
            bgcolor: '#F8FAFC',
            '& .MuiTabs-indicator': { height: 3, bgcolor: '#FF7900' },
            '& .MuiTab-root': {
              minHeight: 54,
              fontWeight: 800,
              textTransform: 'none',
              fontSize: '0.88rem',
            },
            '& .Mui-selected': { color: '#0F172A !important' },
          }}
        >
          {TAB_CONFIG.map((tab) => {
            const Icon = tab.Icon;
            const pending = pendingCounts[tab.key];
            return (
              <Tab
                key={tab.key}
                value={tab.key}
                icon={<Icon sx={{ fontSize: 18, color: tab.accent }} />}
                iconPosition="start"
                label={
                  <Stack direction="row" spacing={1} alignItems="center">
                    <span>{tab.label}</span>
                    {pending > 0 && (
                      <Chip
                        size="small"
                        label={pending}
                        color="warning"
                        sx={{ height: 20, fontWeight: 900, fontSize: '0.7rem' }}
                      />
                    )}
                  </Stack>
                }
              />
            );
          })}
        </Tabs>
      </Paper>

      {/* KPI Summary Strip */}
      <Grid container spacing={2} sx={{ mb: 2.5 }}>
        <Grid item xs={6} sm={3}>
          <Paper elevation={0} sx={{ p: 2, border: '1px solid #e2e8f0', borderRadius: 2 }}>
            <Typography variant="caption" color="text.secondary" fontWeight={700}>
              TOTAL ACCOUNTS
            </Typography>
            <Typography variant="h5" fontWeight={900} sx={{ mt: 0.4 }}>
              {summary.total}
            </Typography>
          </Paper>
        </Grid>
        <Grid item xs={6} sm={3}>
          <Paper elevation={0} sx={{ p: 2, border: '1px solid #e2e8f0', borderRadius: 2 }}>
            <Typography variant="caption" color="text.secondary" fontWeight={700}>
              PENDING ACTIVATION
            </Typography>
            <Typography variant="h5" fontWeight={900} color="warning.main" sx={{ mt: 0.4 }}>
              {summary.pending}
            </Typography>
          </Paper>
        </Grid>
        <Grid item xs={6} sm={3}>
          <Paper elevation={0} sx={{ p: 2, border: '1px solid #e2e8f0', borderRadius: 2 }}>
            <Typography variant="caption" color="text.secondary" fontWeight={700}>
              ACTIVE ACCOUNTS
            </Typography>
            <Typography variant="h5" fontWeight={900} color="success.main" sx={{ mt: 0.4 }}>
              {summary.active}
            </Typography>
          </Paper>
        </Grid>
        <Grid item xs={6} sm={3}>
          <Paper elevation={0} sx={{ p: 2, border: '1px solid #e2e8f0', borderRadius: 2 }}>
            <Typography variant="caption" color="text.secondary" fontWeight={700}>
              {activeTab === 'seller' ? 'SUSPENDED' : 'KYC VERIFIED'}
            </Typography>
            <Typography
              variant="h5"
              fontWeight={900}
              color={activeTab === 'seller' ? 'error.main' : 'info.main'}
              sx={{ mt: 0.4 }}
            >
              {summary.fourthCount}
            </Typography>
          </Paper>
        </Grid>
      </Grid>

      {/* Filter Bar */}
      <FilterOptions
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search ID, name, mobile, email, vehicle/category, city, pincode..."
        filters={filterConfigs}
        dateFilter={{
          label: 'Joined',
          value: dateFilter,
          onChange: setDateFilter,
        }}
        sort={{
          value: sortBy,
          onChange: setSortBy,
          options: [
            { value: 'newest', label: 'Newest Joined' },
            { value: 'oldest', label: 'Oldest Joined' },
            { value: 'name_asc', label: 'Name: A → Z' },
          ],
        }}
        totalCount={currentTabRows.length}
        filteredCount={filteredRows.length}
        itemLabel={`${TAB_CONFIG.find((t) => t.key === activeTab)?.label || 'partner'} accounts`}
        onRefresh={() => void refreshActiveTab()}
        isRefreshing={isCurrentLoading}
        onReset={resetFilters}
        onExportCsv={() =>
          exportRowsToCsv(
            `partner-accounts-${activeTab}`,
            [
              { header: 'Partner ID', value: (r) => r.code },
              { header: 'Name', value: (r) => r.name },
              { header: 'Mobile', value: (r) => r.mobileNumber },
              { header: 'Email', value: (r) => r.email },
              { header: 'Category / Vehicle', value: (r) => `${r.primaryBadge} (${r.secondaryDetail})` },
              { header: 'City', value: (r) => `${r.city} ${r.pincode}` },
              { header: 'Status', value: (r) => r.status },
              { header: 'Joined', value: (r) => new Date(r.createdAt).toLocaleDateString('en-IN') },
            ],
            filteredRows,
          )
        }
        exportDisabled={filteredRows.length === 0}
      />

      {/* Paginated Partner Accounts Table */}
      <Paper elevation={0} sx={{ border: '1px solid #e2e8f0', borderRadius: 2, overflow: 'hidden' }}>
        {isCurrentLoading ? (
          <Box sx={{ py: 8, textAlign: 'center' }}>
            <CircularProgress />
          </Box>
        ) : filteredRows.length === 0 ? (
          <Box sx={{ py: 7, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              {currentTabRows.length === 0
                ? `No ${TAB_CONFIG.find((t) => t.key === activeTab)?.label} registrations yet.`
                : 'No accounts match the active filters.'}
            </Typography>
          </Box>
        ) : (
          <>
            <TableContainer>
              <Table size="small">
                <TableHead sx={{ bgcolor: '#f8fafc' }}>
                  <TableRow>
                    <TableCell sx={{ fontWeight: 800 }}>Partner</TableCell>
                    <TableCell sx={{ fontWeight: 800 }}>
                      {activeTab === 'seller' ? 'Category & Tier' : 'Vehicle & Details'}
                    </TableCell>
                    <TableCell sx={{ fontWeight: 800 }}>Location</TableCell>
                    {activeTab !== 'seller' && <TableCell sx={{ fontWeight: 800 }}>KYC</TableCell>}
                    <TableCell sx={{ fontWeight: 800 }}>Account</TableCell>
                    <TableCell sx={{ fontWeight: 800 }}>Joined</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 800 }}>
                      Actions
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pagination.paginatedRows.map((row) => {
                    const isBusy = busyRowId === row.id;
                    return (
                      <TableRow key={row.id} hover>
                        <TableCell>
                          <Typography variant="subtitle2" fontWeight={800}>
                            {row.name}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" display="block">
                            <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 700 }}>
                              {row.code}
                            </Box>{' '}
                            · +91 {row.mobileNumber}
                          </Typography>
                          {row.subName && (
                            <Typography variant="caption" color="text.secondary" display="block">
                              {row.subName}
                            </Typography>
                          )}
                          {row.hasActiveSession && (
                            <Typography variant="caption" sx={{ color: '#0284C7', fontWeight: 700, fontSize: '0.67rem' }}>
                              Device: {row.activeDeviceLabel || 'Signed In'}
                            </Typography>
                          )}
                        </TableCell>

                        <TableCell>
                          <Typography variant="body2" fontWeight={700}>
                            {row.primaryBadge}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" display="block">
                            {row.secondaryDetail}
                          </Typography>
                        </TableCell>

                        <TableCell>
                          <Typography variant="body2" fontWeight={600}>
                            {row.city}
                          </Typography>
                          {row.pincode && (
                            <Typography variant="caption" color="text.secondary">
                              {row.pincode}
                            </Typography>
                          )}
                        </TableCell>

                        {activeTab !== 'seller' && (
                          <TableCell>
                            <Chip
                              size="small"
                              icon={<KycIcon sx={{ fontSize: '14px !important' }} />}
                              label={(row.kycStatus || 'unverified').toUpperCase()}
                              onClick={() => {
                                setKycTarget(row);
                                setKycRejectReason(row.kycRejectionReason || '');
                                setKycRejectError(null);
                              }}
                              color={
                                row.kycStatus === 'verified'
                                  ? 'success'
                                  : row.kycStatus === 'rejected'
                                    ? 'error'
                                    : row.kycStatus === 'submitted'
                                      ? 'info'
                                      : 'warning'
                              }
                              sx={{ fontWeight: 800, fontSize: 10, cursor: 'pointer' }}
                            />
                          </TableCell>
                        )}

                        <TableCell>
                          <Chip
                            size="small"
                            icon={
                              row.status === 'active' ? (
                                <ActiveIcon sx={{ fontSize: '14px !important' }} />
                              ) : row.status === 'suspended' ? (
                                <SuspendedIcon sx={{ fontSize: '14px !important' }} />
                              ) : (
                                <PendingIcon sx={{ fontSize: '14px !important' }} />
                              )
                            }
                            label={row.status.replace(/_/g, ' ').toUpperCase()}
                            color={
                              row.status === 'active'
                                ? 'success'
                                : row.status === 'suspended'
                                  ? 'error'
                                  : 'warning'
                            }
                            sx={{ fontWeight: 800, fontSize: 10 }}
                          />
                        </TableCell>

                        <TableCell>
                          <Typography variant="caption" color="text.secondary">
                            {new Date(row.createdAt).toLocaleDateString('en-IN')}
                          </Typography>
                        </TableCell>

                        <TableCell align="right">
                          <Stack direction="row" spacing={0.5} justifyContent="flex-end" alignItems="center">
                            {activeTab !== 'seller' && (
                              <Button
                                size="small"
                                variant="outlined"
                                onClick={() => {
                                  setKycTarget(row);
                                  setKycRejectReason(row.kycRejectionReason || '');
                                  setKycRejectError(null);
                                }}
                                sx={{ fontSize: '0.7rem', py: 0.25, minWidth: 50 }}
                              >
                                KYC
                              </Button>
                            )}

                            {(activeTab === 'rider' || activeTab === 'vaygo') && row.hasActiveSession && (
                              <Tooltip title="Reset Device Lock">
                                <IconButton
                                  size="small"
                                  color="info"
                                  disabled={isBusy}
                                  onClick={() => void handleResetDeviceSession(row)}
                                >
                                  <ResetDeviceIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}

                            <Tooltip title="Reset Password">
                              <IconButton
                                size="small"
                                color="primary"
                                onClick={() => {
                                  setPwdTarget(row);
                                  setNewPassword('');
                                  setPwdError(null);
                                }}
                              >
                                <PasswordIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>

                            {row.status !== 'active' ? (
                              <Button
                                size="small"
                                variant="contained"
                                color="success"
                                disabled={isBusy}
                                onClick={() => void handleStatusChange(row, 'active')}
                                sx={{ fontSize: '0.7rem', py: 0.25 }}
                              >
                                {isBusy ? '...' : 'Activate'}
                              </Button>
                            ) : (
                              <Button
                                size="small"
                                variant="outlined"
                                color="warning"
                                disabled={isBusy}
                                onClick={() => void handleStatusChange(row, 'suspended')}
                                sx={{ fontSize: '0.7rem', py: 0.25 }}
                              >
                                Suspend
                              </Button>
                            )}

                            <Tooltip title="Delete Account">
                              <IconButton
                                size="small"
                                color="error"
                                onClick={() => setDeleteTarget(row)}
                              >
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </Stack>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePaginationBar
              count={pagination.totalCount}
              page={pagination.page}
              rowsPerPage={pagination.rowsPerPage}
              onPageChange={pagination.setPage}
              onRowsPerPageChange={pagination.setRowsPerPage}
            />
          </>
        )}
      </Paper>

      {/* KYC Verification Dialog */}
      <Dialog open={Boolean(kycTarget)} onClose={() => !isUpdatingKyc && setKycTarget(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
          <KycIcon color="primary" />
          Review Partner KYC — {kycTarget?.name} ({kycTarget?.code})
        </DialogTitle>
        <DialogContent dividers>
          {kycTarget && (
            <Stack spacing={2}>
              <Alert severity={kycTarget.kycStatus === 'verified' ? 'success' : 'info'}>
                Vehicle: <strong>{kycTarget.primaryBadge}</strong> · {kycTarget.secondaryDetail} · DL:{' '}
                <strong>
                  {kycTarget.rawRider?.kycDocuments?.drivingLicenseNumber ||
                    kycTarget.rawTaxi?.kycDocuments?.drivingLicenseNumber ||
                    'Not provided'}
                </strong>
              </Alert>

              {kycDocsForDialog.map((doc) => (
                <Paper
                  key={doc.label}
                  elevation={0}
                  sx={{ p: 1.5, border: '1px solid #e2e8f0', borderRadius: 2, bgcolor: '#f8fafc' }}
                >
                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Typography variant="body2" fontWeight={700}>
                      {doc.label}
                    </Typography>
                    {doc.url ? (
                      <Button
                        size="small"
                        component="a"
                        href={doc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        endIcon={<OpenIcon fontSize="small" />}
                      >
                        View Document
                      </Button>
                    ) : (
                      <Chip size="small" label="Not Uploaded" color="warning" />
                    )}
                  </Stack>
                </Paper>
              ))}

              <TextField
                fullWidth
                size="small"
                label="Rejection Reason (Required if rejecting)"
                value={kycRejectReason}
                error={Boolean(kycRejectError)}
                helperText={kycRejectError}
                onChange={(e) => {
                  setKycRejectError(null);
                  setKycRejectReason(e.target.value);
                }}
              />
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setKycTarget(null)} disabled={isUpdatingKyc}>
            Close
          </Button>
          <Button
            color="error"
            variant="outlined"
            disabled={isUpdatingKyc}
            onClick={() => void handleUpdateKyc('rejected')}
          >
            Reject KYC
          </Button>
          <Button
            color="success"
            variant="contained"
            disabled={isUpdatingKyc}
            onClick={() => void handleUpdateKyc('verified')}
          >
            Verify &amp; Activate
          </Button>
        </DialogActions>
      </Dialog>

      {/* Reset Password Dialog */}
      <Dialog open={Boolean(pwdTarget)} onClose={() => !isSavingPwd && setPwdTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle fontWeight={800}>Reset Password · {pwdTarget?.code}</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            size="small"
            type="password"
            label="New Password (min 6 characters)"
            value={newPassword}
            error={Boolean(pwdError)}
            helperText={pwdError}
            onChange={(e) => {
              setPwdError(null);
              setNewPassword(e.target.value);
            }}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPwdTarget(null)} disabled={isSavingPwd}>
            Cancel
          </Button>
          <Button variant="contained" disabled={isSavingPwd} onClick={() => void handleResetPassword()}>
            {isSavingPwd ? 'Saving...' : 'Update Password'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Confirm Dialog */}
      <Dialog open={Boolean(deleteTarget)} onClose={() => !isDeleting && setDeleteTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle fontWeight={800}>Delete Partner Account?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Permanently delete <strong>{deleteTarget?.name}</strong> ({deleteTarget?.code})? This cannot be undone.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteTarget(null)} disabled={isDeleting}>
            Cancel
          </Button>
          <Button color="error" variant="contained" disabled={isDeleting} onClick={() => void handleConfirmDelete()}>
            {isDeleting ? 'Deleting...' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={toast.open}
        autoHideDuration={4000}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          severity={toast.severity}
          onClose={() => setToast((t) => ({ ...t, open: false }))}
          sx={{ fontWeight: 700 }}
        >
          {toast.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
