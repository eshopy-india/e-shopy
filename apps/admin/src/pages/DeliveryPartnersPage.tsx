import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  Grid,
  IconButton,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  Switch,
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
  Add as AddIcon,
  Android as AndroidIcon,
  Block as SuspendedIcon,
  CheckCircle as ActiveIcon,
  CurrencyRupee as SettleIcon,
  Delete as DeleteIcon,
  Edit as EditIcon,
  HourglassTop as PendingIcon,
  Map as MapViewIcon,
  OpenInNew as OpenIcon,
  AccountBalanceWallet as PayoutIcon,
  PhonelinkErase as ResetDeviceIcon,
  TableChart as TableViewIcon,
  Tune as RatesIcon,
  TwoWheeler as BikeIcon,
  VerifiedUser as KycIcon,
} from '@mui/icons-material';
import maplibregl from 'maplibre-gl';
import type { DeliveryAppReleaseInfo, DeliveryPartnerProfile, DeliveryVehicleType } from '@ornate/types';
import api from '../api/client';
import RiderWithdrawalsPanel from '../components/delivery/RiderWithdrawalsPanel';
import RiderPricingPanel, { VEHICLE_META_LIST } from '../components/delivery/RiderPricingPanel';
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

export default function DeliveryPartnersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [partners, setPartners] = useState<DeliveryPartnerProfile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState(() => searchParams.get('partnerId') || '');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [statusFilter, setStatusFilter] = useState('all');
  const [kycFilter, setKycFilter] = useState('all');
  const [dutyFilter, setDutyFilter] = useState('all');
  const [vehicleFilter, setVehicleFilter] = useState('all');
  const [codFilter, setCodFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ ...DEFAULT_DATE_FILTER });
  const [sortBy, setSortBy] = useState('newest');
  const [viewMode, setViewMode] = useState<'table' | 'map' | 'withdrawals' | 'pricing'>(() => {
    const tab = searchParams.get('tab');
    if (tab === 'withdrawals' || tab === 'pricing' || tab === 'map') return tab;
    return 'table';
  });
  const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({
    open: false,
    message: '',
    severity: 'success',
  });

  // Add Partner Dialog
  const [openAddModal, setOpenAddModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [vehicleType, setVehicleType] = useState<DeliveryVehicleType>('bike');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [drivingLicenseNumber, setDrivingLicenseNumber] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [stateName, setStateName] = useState('Karnataka');
  const [pincode, setPincode] = useState('560001');
  const [servicePincodes, setServicePincodes] = useState('560001, 560002');
  const [verifyKycOnCreate, setVerifyKycOnCreate] = useState(false);

  // KYC Review Dialog
  const [kycPartner, setKycPartner] = useState<DeliveryPartnerProfile | null>(null);
  const [kycRejectReason, setKycRejectReason] = useState('');
  const [isUpdatingKyc, setIsUpdatingKyc] = useState(false);

  // Admin Edit Locked Profile & KYC Override Dialog
  const [editPartner, setEditPartner] = useState<DeliveryPartnerProfile | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    mobileNumber: '',
    email: '',
    vehicleType: 'bike' as DeliveryVehicleType,
    vehicleNumber: '',
    city: '',
    state: '',
    pincode: '',
    servicePincodes: '',
    drivingLicenseNumber: '',
    accountHolderName: '',
    accountNumber: '',
    ifscCode: '',
    upiId: '',
    clearDocs: [] as Array<'drivingLicenseUrl' | 'vehicleRcUrl' | 'idProofUrl'>,
    unlockReason: '',
  });

  // Android APK Release Settings Dialog
  const [openReleaseModal, setOpenReleaseModal] = useState(false);
  const [releaseForm, setReleaseForm] = useState({
    versionName: '1.0.0',
    versionCode: '100',
    minSupportedVersionCode: '100',
    apkUrl: '',
    playStoreUrl: '',
    releaseNotes: '',
    forceUpdate: false,
  });
  const [isSavingRelease, setIsSavingRelease] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  const loadPartners = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (kycFilter !== 'all') params.set('kycStatus', kycFilter);
      if (dutyFilter !== 'all') params.set('availability', dutyFilter);
      if (vehicleFilter !== 'all') params.set('vehicleType', vehicleFilter);
      buildDateQueryParams(params, dateFilter);
      const resp = await api.get(`/admin/delivery-partners?${params.toString()}`);
      if (resp.data?.success) {
        setPartners(resp.data.data || []);
      }
    } catch (err) {
      console.error('Failed to load delivery partners', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const partnerParam = searchParams.get('partnerId');
    if (partnerParam) {
      setSearch(partnerParam);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    loadPartners();
  }, [debouncedSearch, statusFilter, kycFilter, dutyFilter, vehicleFilter, dateFilter]);

  const filteredPartners = useMemo(() => {
    const filtered = partners.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      const kyc = p.kycStatus || 'unverified';
      if (kycFilter !== 'all' && kyc !== kycFilter) return false;
      if (dutyFilter !== 'all' && p.availabilityStatus !== dutyFilter) return false;
      if (vehicleFilter !== 'all' && p.vehicleType !== vehicleFilter) return false;
      if (codFilter === 'has_cod' && Number(p.cashInHandPaise || 0) <= 0) return false;
      if (codFilter === 'zero_cod' && Number(p.cashInHandPaise || 0) > 0) return false;
      if (!matchesDateFilter(p.createdAt, dateFilter)) return false;

      return matchesSearch(search, [
        p.partnerId,
        p.name,
        p.mobileNumber,
        p.email,
        p.vehicleNumber,
        p.vehicleType,
        p.city,
        p.state,
        p.pincode,
      ]);
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'oldest') {
        return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
      }
      if (sortBy === 'cod_desc') return Number(b.cashInHandPaise || 0) - Number(a.cashInHandPaise || 0);
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
  }, [partners, statusFilter, kycFilter, dutyFilter, vehicleFilter, codFilter, dateFilter, search, sortBy]);

  const partnersPagination = usePagination(filteredPartners, 10);

  const openEditPartnerModal = (p: DeliveryPartnerProfile) => {
    setEditPartner(p);
    setEditForm({
      name: p.name || '',
      mobileNumber: p.mobileNumber || '',
      email: p.email || '',
      vehicleType: p.vehicleType || 'bike',
      vehicleNumber: p.vehicleNumber || '',
      city: p.city || '',
      state: p.state || '',
      pincode: p.pincode || '',
      servicePincodes: (p.servicePincodes || []).join(', '),
      drivingLicenseNumber: p.kycDocuments?.drivingLicenseNumber || '',
      accountHolderName: p.bankDetails?.accountHolderName || '',
      accountNumber: p.bankDetails?.accountNumber || '',
      ifscCode: p.bankDetails?.ifscCode || '',
      upiId: p.bankDetails?.upiId || '',
      clearDocs: [],
      unlockReason: '',
    });
  };

  const handleSavePartnerEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPartner) return;
    setIsSavingEdit(true);
    try {
      const resp = await api.patch(`/admin/delivery-partners/${editPartner.id}`, {
        name: editForm.name,
        mobileNumber: editForm.mobileNumber,
        email: editForm.email,
        vehicleType: editForm.vehicleType,
        vehicleNumber: editForm.vehicleNumber,
        city: editForm.city,
        state: editForm.state,
        pincode: editForm.pincode,
        servicePincodes: editForm.servicePincodes,
        drivingLicenseNumber: editForm.drivingLicenseNumber,
        bankDetails: {
          accountHolderName: editForm.accountHolderName,
          accountNumber: editForm.accountNumber,
          ifscCode: editForm.ifscCode,
          upiId: editForm.upiId,
        },
        ...(editForm.clearDocs.length > 0
          ? {
              clearKycDocuments: editForm.clearDocs,
              kycRejectionReason: editForm.unlockReason.trim() || undefined,
            }
          : {}),
      });
      if (resp.data?.success) {
        setToast({ open: true, message: 'Rider details updated by Admin.', severity: 'success' });
        setEditPartner(null);
        loadPartners();
      }
    } catch (err: any) {
      setToast({
        open: true,
        message: err?.response?.data?.error?.message || 'Failed to update partner details.',
        severity: 'error',
      });
    } finally {
      setIsSavingEdit(false);
    }
  };

  useEffect(() => {
    if (viewMode !== 'map' || !mapContainerRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
      center: [77.5946, 12.9716],
      zoom: 5,
    });
    map.addControl(new maplibregl.NavigationControl({}), 'top-right');
    mapRef.current = map;

    const bounds = new maplibregl.LngLatBounds();
    let hasCoords = false;

    filteredPartners.forEach((p) => {
      const lat = p.currentLocation?.lat;
      const lng = p.currentLocation?.lng;
      if (typeof lat !== 'number' || typeof lng !== 'number') return;

      hasCoords = true;
      bounds.extend([lng, lat]);

      const el = document.createElement('div');
      el.style.cssText = `width:32px;height:32px;border-radius:50%;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.25);cursor:pointer;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:11px;background:${
        p.availabilityStatus === 'on_delivery'
          ? '#2563EB'
          : p.availabilityStatus === 'online'
            ? '#10B981'
            : '#64748B'
      };`;
      el.textContent = p.partnerId.slice(-2);

      new maplibregl.Marker({ element: el })
        .setLngLat([lng, lat])
        .setPopup(
          new maplibregl.Popup({ offset: 20 }).setHTML(
            `<strong>${p.name}</strong> (${p.partnerId})<br/>Status: ${p.availabilityStatus}<br/>KYC: ${p.kycStatus || 'unverified'}`,
          ),
        )
        .addTo(map);
    });

    if (hasCoords) {
      map.fitBounds(bounds, { padding: 60, maxZoom: 14 });
    }

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [viewMode, filteredPartners]);

  const handleOpenReleaseModal = async () => {
    setOpenReleaseModal(true);
    try {
      const resp = await api.get('/admin/delivery-app-release');
      if (resp.data?.success && resp.data.data) {
        const d = resp.data.data as DeliveryAppReleaseInfo;
        setReleaseForm({
          versionName: d.versionName || '1.0.0',
          versionCode: String(d.versionCode ?? 100),
          minSupportedVersionCode: String(d.minSupportedVersionCode ?? 100),
          apkUrl: d.apkUrl || '',
          playStoreUrl: d.playStoreUrl || '',
          releaseNotes: d.releaseNotes || '',
          forceUpdate: Boolean(d.forceUpdate),
        });
      }
    } catch {
      // keep defaults
    }
  };

  const handleSaveReleaseSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingRelease(true);
    try {
      const resp = await api.put('/admin/delivery-app-release', {
        versionName: releaseForm.versionName.trim(),
        versionCode: Number(releaseForm.versionCode) || 100,
        minSupportedVersionCode: Number(releaseForm.minSupportedVersionCode) || 100,
        apkUrl: releaseForm.apkUrl.trim(),
        playStoreUrl: releaseForm.playStoreUrl.trim(),
        releaseNotes: releaseForm.releaseNotes.trim(),
        forceUpdate: releaseForm.forceUpdate,
      });
      if (resp.data?.success) {
        setToast({ open: true, message: 'Android APK release link saved!', severity: 'success' });
        setOpenReleaseModal(false);
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setToast({
        open: true,
        message: axiosErr.response?.data?.error?.message || 'Failed to save release settings.',
        severity: 'error',
      });
    } finally {
      setIsSavingRelease(false);
    }
  };

  const handleStatusChange = async (id: string, status: string) => {
    try {
      await api.patch(`/admin/delivery-partners/${id}/status`, { status });
      setToast({ open: true, message: `Partner status updated to ${status}.`, severity: 'success' });
      loadPartners();
    } catch {
      setToast({ open: true, message: 'Failed to update partner status.', severity: 'error' });
    }
  };

  const handleUpdateKyc = async (kycStatus: 'verified' | 'rejected') => {
    if (!kycPartner) return;
    if (kycStatus === 'rejected' && !kycRejectReason.trim()) {
      setToast({ open: true, message: 'Please enter a reason to reject KYC.', severity: 'error' });
      return;
    }
    setIsUpdatingKyc(true);
    try {
      await api.patch(`/admin/delivery-partners/${kycPartner.id}/kyc`, {
        kycStatus,
        reason: kycStatus === 'rejected' ? kycRejectReason.trim() : undefined,
      });
      setToast({
        open: true,
        message: kycStatus === 'verified' ? 'Partner KYC verified & approved!' : 'Partner KYC rejected.',
        severity: 'success',
      });
      setKycPartner(null);
      setKycRejectReason('');
      loadPartners();
    } catch {
      setToast({ open: true, message: 'Failed to update KYC status.', severity: 'error' });
    } finally {
      setIsUpdatingKyc(false);
    }
  };

  const handleSettleCod = async (partner: DeliveryPartnerProfile) => {
    if (!window.confirm(`Confirm COD cash deposit of ₹${(partner.cashInHandPaise / 100).toFixed(2)} from ${partner.name}?`)) {
      return;
    }
    try {
      const resp = await api.post(`/admin/delivery-partners/${partner.id}/settle-cod`, {
        amountPaise: partner.cashInHandPaise,
      });
      setToast({
        open: true,
        message: resp.data?.message || 'COD balance settled.',
        severity: 'success',
      });
      loadPartners();
    } catch {
      setToast({ open: true, message: 'Failed to settle COD balance.', severity: 'error' });
    }
  };

  const handleResetDeviceSession = async (p: DeliveryPartnerProfile) => {
    if (
      !window.confirm(
        `Reset active phone session lock for "${p.name}" (${p.partnerId})? The current phone will be signed out immediately.`,
      )
    ) {
      return;
    }
    try {
      const resp = await api.post(`/admin/delivery-partners/${p.id}/reset-session`);
      setToast({
        open: true,
        message: resp.data?.message || 'Device session lock reset.',
        severity: 'success',
      });
      loadPartners();
    } catch {
      setToast({ open: true, message: 'Failed to reset device lock.', severity: 'error' });
    }
  };

  const handleDeletePartner = async (id: string, partnerName: string) => {
    if (!window.confirm(`Delete delivery partner "${partnerName}"?`)) return;
    try {
      await api.delete(`/admin/delivery-partners/${id}`);
      setToast({ open: true, message: 'Delivery partner deleted.', severity: 'success' });
      loadPartners();
    } catch {
      setToast({ open: true, message: 'Failed to delete partner.', severity: 'error' });
    }
  };

  const handleCreatePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    setIsSubmitting(true);
    try {
      const resp = await api.post('/admin/delivery-partners', {
        name: name.trim(),
        mobileNumber: mobileNumber.trim(),
        email: email.trim() || undefined,
        password,
        vehicleType,
        vehicleNumber: vehicleNumber.trim().toUpperCase(),
        drivingLicenseNumber: drivingLicenseNumber.trim(),
        city: city.trim(),
        state: stateName.trim(),
        pincode: pincode.trim(),
        servicePincodes,
        verifyKyc: verifyKycOnCreate,
      });
      if (resp.data?.success) {
        setOpenAddModal(false);
        setName('');
        setMobileNumber('');
        setEmail('');
        setPassword('');
        setVehicleNumber('');
        setDrivingLicenseNumber('');
        setVerifyKycOnCreate(false);
        setToast({ open: true, message: 'Delivery partner created!', severity: 'success' });
        loadPartners();
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setModalError(axiosErr.response?.data?.error?.message || 'Failed to create delivery partner.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const onlineCount = partners.filter(
    (p) => p.availabilityStatus === 'online' || p.availabilityStatus === 'on_delivery',
  ).length;
  const pendingKycCount = partners.filter((p) => p.kycStatus !== 'verified').length;
  const totalCodCash = partners.reduce((sum, p) => sum + (p.cashInHandPaise || 0), 0);

  return (
    <Box>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        justifyContent="space-between"
        alignItems={{ sm: 'center' }}
        gap={2}
        sx={{ mb: 2 }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h5" sx={{ fontWeight: 800, color: '#0f172a' }}>
            Delivery Partners &amp; Fleet
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Verify rider KYC, manage APK links, track GPS, settle COD cash, and configure per-km rates &amp; festival bonuses
          </Typography>
        </Box>

        <Stack direction="row" spacing={1.25} alignItems="center" sx={{ flexShrink: 0 }}>
          <Button
            variant="outlined"
            startIcon={<AndroidIcon />}
            onClick={handleOpenReleaseModal}
            sx={{ fontWeight: 700, borderColor: '#10B981', color: '#047857', whiteSpace: 'nowrap' }}
          >
            APK Release Link
          </Button>

          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setOpenAddModal(true)}
            sx={{ bgcolor: '#FF7900', '&:hover': { bgcolor: '#E85D04' }, fontWeight: 700, whiteSpace: 'nowrap' }}
          >
            Add Rider
          </Button>
        </Stack>
      </Stack>

      <Paper
        elevation={0}
        sx={{
          mb: 2.5,
          px: 1,
          border: '1px solid #e2e8f0',
          borderRadius: 2,
          bgcolor: '#ffffff',
        }}
      >
        <Tabs
          value={viewMode}
          onChange={(_e, val) => setViewMode(val)}
          variant="scrollable"
          scrollButtons="auto"
          sx={{
            minHeight: 44,
            '& .MuiTab-root': {
              minHeight: 44,
              fontWeight: 700,
              textTransform: 'none',
              fontSize: '0.86rem',
            },
          }}
        >
          <Tab value="table" icon={<TableViewIcon fontSize="small" />} iconPosition="start" label="Fleet Table" />
          <Tab value="map" icon={<MapViewIcon fontSize="small" />} iconPosition="start" label="Live Map" />
          <Tab value="withdrawals" icon={<PayoutIcon fontSize="small" />} iconPosition="start" label="Withdrawals" />
          <Tab value="pricing" icon={<RatesIcon fontSize="small" />} iconPosition="start" label="Rates & Incentives" />
        </Tabs>
      </Paper>

      {viewMode === 'withdrawals' ? (
        <RiderWithdrawalsPanel />
      ) : viewMode === 'pricing' ? (
        <RiderPricingPanel />
      ) : (
        <>
          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid item xs={6} sm={3}>
              <Paper elevation={0} sx={{ p: 2, border: '1px solid #e2e8f0', borderRadius: 2 }}>
                <Typography variant="caption" color="text.secondary" fontWeight={700}>TOTAL FLEET</Typography>
                <Typography variant="h5" fontWeight={900}>{partners.length}</Typography>
              </Paper>
            </Grid>
            <Grid item xs={6} sm={3}>
              <Paper elevation={0} sx={{ p: 2, border: '1px solid #e2e8f0', borderRadius: 2 }}>
                <Typography variant="caption" color="text.secondary" fontWeight={700}>ONLINE / ON TRIP</Typography>
                <Typography variant="h5" fontWeight={900} color="success.main">{onlineCount}</Typography>
              </Paper>
            </Grid>
            <Grid item xs={6} sm={3}>
              <Paper elevation={0} sx={{ p: 2, border: '1px solid #e2e8f0', borderRadius: 2 }}>
                <Typography variant="caption" color="text.secondary" fontWeight={700}>KYC PENDING</Typography>
                <Typography variant="h5" fontWeight={900} color="warning.main">{pendingKycCount}</Typography>
              </Paper>
            </Grid>
            <Grid item xs={6} sm={3}>
              <Paper elevation={0} sx={{ p: 2, border: '1px solid #e2e8f0', borderRadius: 2 }}>
                <Typography variant="caption" color="text.secondary" fontWeight={700}>COD CASH IN HAND</Typography>
                <Typography variant="h5" fontWeight={900} color="primary.main">
                  ₹{(totalCodCash / 100).toLocaleString('en-IN')}
                </Typography>
              </Paper>
            </Grid>
          </Grid>

          <FilterOptions
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search partner ID, name, mobile, vehicle, city, pincode..."
            filters={[
              {
                key: 'status',
                label: 'Account Status',
                type: 'select',
                value: statusFilter,
                onChange: setStatusFilter,
                minWidth: 165,
                options: [
                  { value: 'all', label: 'All Accounts' },
                  { value: 'active', label: 'Active' },
                  { value: 'pending_approval', label: 'Pending Approval' },
                  { value: 'suspended', label: 'Suspended' },
                ],
              },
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
                key: 'duty',
                label: 'Duty',
                type: 'select',
                value: dutyFilter,
                onChange: setDutyFilter,
                minWidth: 145,
                options: [
                  { value: 'all', label: 'All Duty' },
                  { value: 'online', label: 'Online' },
                  { value: 'on_delivery', label: 'On Delivery' },
                  { value: 'offline', label: 'Offline' },
                ],
              },
              {
                key: 'vehicle',
                label: 'Vehicle',
                type: 'select',
                value: vehicleFilter,
                onChange: setVehicleFilter,
                minWidth: 140,
                options: [
                  { value: 'all', label: 'All Vehicles' },
                  ...VEHICLE_META_LIST.map((v) => ({ value: v.type, label: v.label })),
                ],
              },
              {
                key: 'cod',
                label: 'COD Cash',
                type: 'select',
                value: codFilter,
                onChange: setCodFilter,
                minWidth: 150,
                options: [
                  { value: 'all', label: 'All COD' },
                  { value: 'has_cod', label: 'COD Pending (> ₹0)' },
                  { value: 'zero_cod', label: 'Settled (₹0)' },
                ],
              },
            ]}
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
                { value: 'cod_desc', label: 'COD Cash: High → Low' },
                { value: 'name_asc', label: 'Name: A → Z' },
              ],
            }}
            totalCount={partners.length}
            filteredCount={filteredPartners.length}
            itemLabel="delivery partners"
            onRefresh={loadPartners}
            isRefreshing={isLoading}
            onExportCsv={() =>
              exportRowsToCsv(
                'delivery-partners',
                [
                  { header: 'Partner ID', value: (p) => p.partnerId },
                  { header: 'Name', value: (p) => p.name },
                  { header: 'Mobile', value: (p) => p.mobileNumber },
                  { header: 'Vehicle', value: (p) => `${p.vehicleType} ${p.vehicleNumber}` },
                  { header: 'City', value: (p) => `${p.city} (${p.pincode})` },
                  { header: 'KYC', value: (p) => p.kycStatus || 'unverified' },
                  { header: 'Duty', value: (p) => p.availabilityStatus },
                  { header: 'Account Status', value: (p) => p.status },
                  { header: 'COD Cash (INR)', value: (p) => ((p.cashInHandPaise || 0) / 100).toFixed(2) },
                ],
                filteredPartners,
              )
            }
            exportDisabled={filteredPartners.length === 0}
          />

          {viewMode === 'map' ? (
            <Paper elevation={0} sx={{ p: 2, border: '1px solid #e2e8f0', borderRadius: 2 }}>
              <Box ref={mapContainerRef} sx={{ width: '100%', height: 480, borderRadius: 2 }} />
            </Paper>
          ) : (
            <Paper elevation={0} sx={{ border: '1px solid #e2e8f0', borderRadius: 2, overflow: 'hidden' }}>
              {isLoading ? (
                <Box sx={{ py: 8, textAlign: 'center' }}>
                  <CircularProgress />
                </Box>
              ) : filteredPartners.length === 0 ? (
                <Box sx={{ py: 7, textAlign: 'center' }}>
                  <Typography variant="body2" color="text.secondary">
                    {partners.length === 0 ? 'No delivery partners registered yet.' : 'No delivery partners match the selected filters.'}
                  </Typography>
                </Box>
              ) : (
                <>
                <TableContainer>
                  <Table size="small">
                    <TableHead sx={{ bgcolor: '#f8fafc' }}>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 800 }}>Partner</TableCell>
                        <TableCell sx={{ fontWeight: 800 }}>Vehicle & Zone</TableCell>
                        <TableCell sx={{ fontWeight: 800 }}>KYC</TableCell>
                        <TableCell sx={{ fontWeight: 800 }}>Duty</TableCell>
                        <TableCell sx={{ fontWeight: 800 }}>Account</TableCell>
                        <TableCell sx={{ fontWeight: 800 }}>COD Cash</TableCell>
                        <TableCell sx={{ fontWeight: 800, textAlign: 'right' }}>Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {partnersPagination.paginatedRows.map((p) => {
                        const kyc = p.kycStatus || 'unverified';
                        return (
                          <TableRow key={p.id} hover>
                            <TableCell>
                              <Typography variant="subtitle2" fontWeight={800}>
                                {p.name}
                              </Typography>
                              <Typography variant="caption" color="text.secondary" display="block">
                                {p.partnerId} • +91 {p.mobileNumber}
                              </Typography>
                              {p.hasActiveSession && (
                                <Typography variant="caption" sx={{ color: '#0284C7', fontWeight: 700, fontSize: '0.67rem' }}>
                                  Locked to: {p.activeDeviceLabel || (p.activeSessionPlatform === 'native' ? 'Android App' : 'Web Browser')}
                                </Typography>
                              )}
                            </TableCell>
                            <TableCell>
                              <Typography variant="body2" fontWeight={700} sx={{ textTransform: 'uppercase' }}>
                                {(VEHICLE_META_LIST.find((v) => v.type === p.vehicleType)?.shortLabel || p.vehicleType)} • {p.vehicleNumber}
                              </Typography>
                              <Typography variant="caption" color="text.secondary">
                                {p.city} ({p.pincode})
                              </Typography>
                            </TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                icon={<KycIcon sx={{ fontSize: '14px !important' }} />}
                                label={kyc.toUpperCase()}
                                onClick={() => {
                                  setKycPartner(p);
                                  setKycRejectReason(p.kycRejectionReason || '');
                                }}
                                color={
                                  kyc === 'verified'
                                    ? 'success'
                                    : kyc === 'rejected'
                                      ? 'error'
                                      : kyc === 'submitted'
                                        ? 'info'
                                        : 'warning'
                                }
                                sx={{ fontWeight: 800, fontSize: 10, cursor: 'pointer' }}
                              />
                            </TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                label={p.availabilityStatus.replace('_', ' ').toUpperCase()}
                                sx={{
                                  fontWeight: 800,
                                  fontSize: 10,
                                  bgcolor:
                                    p.availabilityStatus === 'on_delivery'
                                      ? '#EFF6FF'
                                      : p.availabilityStatus === 'online'
                                        ? '#ECFDF5'
                                        : '#F1F5F9',
                                  color:
                                    p.availabilityStatus === 'on_delivery'
                                      ? '#1D4ED8'
                                      : p.availabilityStatus === 'online'
                                        ? '#047857'
                                        : '#64748B',
                                }}
                              />
                            </TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                icon={
                                  p.status === 'active' ? (
                                    <ActiveIcon sx={{ fontSize: '14px !important' }} />
                                  ) : p.status === 'suspended' ? (
                                    <SuspendedIcon sx={{ fontSize: '14px !important' }} />
                                  ) : (
                                    <PendingIcon sx={{ fontSize: '14px !important' }} />
                                  )
                                }
                                label={p.status.replace('_', ' ').toUpperCase()}
                                color={
                                  p.status === 'active' ? 'success' : p.status === 'suspended' ? 'error' : 'warning'
                                }
                                sx={{ fontWeight: 800, fontSize: 10 }}
                              />
                            </TableCell>
                            <TableCell>
                              <Stack direction="row" spacing={1} alignItems="center">
                                <Typography variant="body2" fontWeight={800} color={p.cashInHandPaise > 0 ? 'warning.dark' : 'text.secondary'}>
                                  ₹{((p.cashInHandPaise || 0) / 100).toFixed(0)}
                                </Typography>
                                {p.cashInHandPaise > 0 && (
                                  <Tooltip title="Mark COD Cash Deposited / Settled">
                                    <IconButton size="small" color="primary" onClick={() => handleSettleCod(p)}>
                                      <SettleIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>
                                )}
                              </Stack>
                            </TableCell>
                            <TableCell sx={{ textAlign: 'right' }}>
                              <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                                <Tooltip title="Edit Locked Profile / Bank / Unlock KYC">
                                  <IconButton size="small" color="primary" onClick={() => openEditPartnerModal(p)}>
                                    <EditIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                                {p.hasActiveSession && (
                                  <Tooltip title="Reset Device Lock (allow rider to sign in on a new phone)">
                                    <IconButton size="small" color="info" onClick={() => handleResetDeviceSession(p)}>
                                      <ResetDeviceIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>
                                )}
                                <Button
                                  size="small"
                                  variant="outlined"
                                  onClick={() => {
                                    setKycPartner(p);
                                    setKycRejectReason(p.kycRejectionReason || '');
                                  }}
                                  sx={{ fontSize: '0.7rem', py: 0.25 }}
                                >
                                  KYC
                                </Button>
                                {p.status !== 'active' && (
                                  <Button
                                    size="small"
                                    variant="contained"
                                    color="success"
                                    onClick={() => handleStatusChange(p.id, 'active')}
                                    sx={{ fontSize: '0.7rem', py: 0.25 }}
                                  >
                                    Approve
                                  </Button>
                                )}
                                {p.status === 'active' && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    color="warning"
                                    onClick={() => handleStatusChange(p.id, 'suspended')}
                                    sx={{ fontSize: '0.7rem', py: 0.25 }}
                                  >
                                    Suspend
                                  </Button>
                                )}
                                <IconButton size="small" color="error" onClick={() => handleDeletePartner(p.id, p.name)}>
                                  <DeleteIcon fontSize="small" />
                                </IconButton>
                              </Stack>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
                <TablePaginationBar
                  count={partnersPagination.totalCount}
                  page={partnersPagination.page}
                  rowsPerPage={partnersPagination.rowsPerPage}
                  onPageChange={partnersPagination.setPage}
                  onRowsPerPageChange={partnersPagination.setRowsPerPage}
                />
                </>
              )}
            </Paper>
          )}
        </>
      )}

      {/* KYC Review Modal */}
      <Dialog open={Boolean(kycPartner)} onClose={() => !isUpdatingKyc && setKycPartner(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
          <KycIcon color="primary" />
          Review Rider KYC — {kycPartner?.name} ({kycPartner?.partnerId})
        </DialogTitle>
        <DialogContent dividers>
          {kycPartner && (
            <Stack spacing={2}>
              <Alert severity={kycPartner.kycStatus === 'verified' ? 'success' : 'info'}>
                Vehicle: <strong style={{ textTransform: 'uppercase' }}>{kycPartner.vehicleType}</strong> ({kycPartner.vehicleNumber}) •
                Driving License #: <strong>{kycPartner.kycDocuments?.drivingLicenseNumber || 'Not provided'}</strong>
              </Alert>

              {[
                { label: 'Driving License Photo', url: kycPartner.kycDocuments?.drivingLicenseUrl },
                { label: 'Vehicle RC Photo', url: kycPartner.kycDocuments?.vehicleRcUrl },
                { label: 'Government ID Proof', url: kycPartner.kycDocuments?.idProofUrl },
              ].map((doc) => (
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
                label="Rejection Reason (Required only if rejecting)"
                value={kycRejectReason}
                onChange={(e) => setKycRejectReason(e.target.value)}
              />
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setKycPartner(null)} disabled={isUpdatingKyc}>
            Close
          </Button>
          <Button
            color="error"
            variant="outlined"
            disabled={isUpdatingKyc}
            onClick={() => handleUpdateKyc('rejected')}
          >
            Reject KYC
          </Button>
          <Button
            color="success"
            variant="contained"
            disabled={isUpdatingKyc}
            onClick={() => handleUpdateKyc('verified')}
          >
            Verify KYC
          </Button>
        </DialogActions>
      </Dialog>

      {/* Admin Override Edit Partner Details Modal */}
      <Dialog open={Boolean(editPartner)} onClose={() => !isSavingEdit && setEditPartner(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
          <EditIcon color="primary" />
          Edit Partner Details — {editPartner?.name} ({editPartner?.partnerId})
        </DialogTitle>
        <Box component="form" onSubmit={handleSavePartnerEdit}>
          <DialogContent dividers>
            <Stack spacing={2}>
              <Alert severity="info">
                Use this panel to fulfill approved rider Support Queries (profile, bank details, or unlocking a locked KYC photo for re-upload).
              </Alert>
              <Grid container spacing={1.5}>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    size="small"
                    required
                    label="Full Name"
                    value={editForm.name}
                    onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    size="small"
                    required
                    label="Mobile Number"
                    value={editForm.mobileNumber}
                    onChange={(e) => setEditForm((f) => ({ ...f, mobileNumber: e.target.value }))}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Email"
                    value={editForm.email}
                    onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    select
                    fullWidth
                    size="small"
                    label="Vehicle Type"
                    value={editForm.vehicleType}
                    onChange={(e) => setEditForm((f) => ({ ...f, vehicleType: e.target.value as DeliveryVehicleType }))}
                  >
                    {VEHICLE_META_LIST.map((v) => (
                      <MenuItem key={v.type} value={v.type}>{v.label}</MenuItem>
                    ))}
                  </TextField>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Vehicle Number"
                    value={editForm.vehicleNumber}
                    onChange={(e) => setEditForm((f) => ({ ...f, vehicleNumber: e.target.value.toUpperCase() }))}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Driving License #"
                    value={editForm.drivingLicenseNumber}
                    onChange={(e) => setEditForm((f) => ({ ...f, drivingLicenseNumber: e.target.value.toUpperCase() }))}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    size="small"
                    label="City"
                    value={editForm.city}
                    onChange={(e) => setEditForm((f) => ({ ...f, city: e.target.value }))}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    size="small"
                    label="State"
                    value={editForm.state}
                    onChange={(e) => setEditForm((f) => ({ ...f, state: e.target.value }))}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Home Pincode"
                    value={editForm.pincode}
                    onChange={(e) => setEditForm((f) => ({ ...f, pincode: e.target.value }))}
                  />
                </Grid>
                <Grid item xs={12}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Service Pincodes (comma separated)"
                    value={editForm.servicePincodes}
                    onChange={(e) => setEditForm((f) => ({ ...f, servicePincodes: e.target.value }))}
                  />
                </Grid>
              </Grid>

              <Divider />
              <Typography variant="caption" fontWeight={800} color="text.secondary">
                BANK &amp; UPI DETAILS
              </Typography>
              <Grid container spacing={1.5}>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Account Holder Name"
                    value={editForm.accountHolderName}
                    onChange={(e) => setEditForm((f) => ({ ...f, accountHolderName: e.target.value }))}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Account Number"
                    value={editForm.accountNumber}
                    onChange={(e) => setEditForm((f) => ({ ...f, accountNumber: e.target.value }))}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    size="small"
                    label="IFSC Code"
                    value={editForm.ifscCode}
                    onChange={(e) => setEditForm((f) => ({ ...f, ifscCode: e.target.value.toUpperCase() }))}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    size="small"
                    label="UPI ID"
                    value={editForm.upiId}
                    onChange={(e) => setEditForm((f) => ({ ...f, upiId: e.target.value }))}
                  />
                </Grid>
              </Grid>

              <Divider />
              <Typography variant="caption" fontWeight={800} color="text.secondary">
                CLEAR / UNLOCK UPLOADED KYC DOCUMENTS FOR RE-UPLOAD
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap">
                {[
                  { key: 'drivingLicenseUrl' as const, label: 'Driving License Photo' },
                  { key: 'vehicleRcUrl' as const, label: 'Vehicle RC Photo' },
                  { key: 'idProofUrl' as const, label: 'Gov ID Proof' },
                ].map((doc) => (
                  <FormControlLabel
                    key={doc.key}
                    control={
                      <Checkbox
                        size="small"
                        checked={editForm.clearDocs.includes(doc.key)}
                        onChange={(e) => {
                          setEditForm((f) => ({
                            ...f,
                            clearDocs: e.target.checked
                              ? [...f.clearDocs, doc.key]
                              : f.clearDocs.filter((x) => x !== doc.key),
                          }));
                        }}
                      />
                    }
                    label={<Typography variant="caption">{doc.label}</Typography>}
                  />
                ))}
              </Stack>
              {editForm.clearDocs.length > 0 && (
                <TextField
                  fullWidth
                  size="small"
                  label="Note shown to rider (optional)"
                  placeholder="e.g. Uploaded wrong RC photo — cleared for re-upload"
                  value={editForm.unlockReason}
                  onChange={(e) => setEditForm((f) => ({ ...f, unlockReason: e.target.value }))}
                />
              )}
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, py: 2 }}>
            <Button onClick={() => setEditPartner(null)} disabled={isSavingEdit}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={isSavingEdit} sx={{ fontWeight: 800 }}>
              {isSavingEdit ? 'Saving...' : 'Save Admin Override'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      {/* Android APK Release Link Modal */}
      <Dialog open={openReleaseModal} onClose={() => !isSavingRelease && setOpenReleaseModal(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
          <AndroidIcon sx={{ color: '#10B981' }} />
          Rider Android APK Release & Redirect Settings
        </DialogTitle>
        <Box component="form" onSubmit={handleSaveReleaseSettings}>
          <DialogContent dividers>
            <Stack spacing={2}>
              <Alert severity="info">
                Paste your <strong>GitHub Releases</strong> or <strong>Cloudflare R2</strong> APK URL below.
                The rider app download endpoint (<code>/api/v1/delivery/app-download</code>) will automatically redirect browsers & in-app updaters to this link.
              </Alert>
              <Grid container spacing={2}>
                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    required
                    size="small"
                    label="Version Name"
                    placeholder="1.0.1"
                    value={releaseForm.versionName}
                    onChange={(e) => setReleaseForm((f) => ({ ...f, versionName: e.target.value }))}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    required
                    type="number"
                    size="small"
                    label="Version Code"
                    value={releaseForm.versionCode}
                    onChange={(e) => setReleaseForm((f) => ({ ...f, versionCode: e.target.value }))}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    required
                    type="number"
                    size="small"
                    label="Min Supported Build"
                    value={releaseForm.minSupportedVersionCode}
                    onChange={(e) => setReleaseForm((f) => ({ ...f, minSupportedVersionCode: e.target.value }))}
                  />
                </Grid>
              </Grid>
              <TextField
                fullWidth
                size="small"
                label="Direct APK Download URL (Cloudflare R2)"
                placeholder="https://pub-2672d8e5cfda4a9193da020fa13dc9ac.r2.dev/E-Shopy-Rider.apk"
                value={releaseForm.apkUrl}
                onChange={(e) => setReleaseForm((f) => ({ ...f, apkUrl: e.target.value }))}
              />
              <TextField
                fullWidth
                size="small"
                label="Google Play Store URL (Optional)"
                placeholder="https://play.google.com/store/apps/details?id=biz.eshopy.delivery"
                value={releaseForm.playStoreUrl}
                onChange={(e) => setReleaseForm((f) => ({ ...f, playStoreUrl: e.target.value }))}
              />
              <TextField
                fullWidth
                multiline
                rows={2}
                size="small"
                label="Release Notes"
                value={releaseForm.releaseNotes}
                onChange={(e) => setReleaseForm((f) => ({ ...f, releaseNotes: e.target.value }))}
              />
              <FormControlLabel
                control={
                  <Switch
                    checked={releaseForm.forceUpdate}
                    onChange={(e) => setReleaseForm((f) => ({ ...f, forceUpdate: e.target.checked }))}
                  />
                }
                label="Force update (block older APK builds until updated)"
              />
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, py: 2 }}>
            <Button onClick={() => setOpenReleaseModal(false)} disabled={isSavingRelease}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={isSavingRelease} sx={{ bgcolor: '#FF7900' }}>
              {isSavingRelease ? 'Saving...' : 'Save APK Release Link'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      {/* Create Delivery Partner Modal */}
      <Dialog open={openAddModal} onClose={() => setOpenAddModal(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
          <BikeIcon sx={{ color: '#FF7900' }} />
          Add Delivery Partner
        </DialogTitle>
        <Box component="form" onSubmit={handleCreatePartner}>
          <DialogContent dividers>
            {modalError && <Alert severity="error" sx={{ mb: 2 }}>{modalError}</Alert>}
            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth required size="small" label="Full Name" value={name} onChange={(e) => setName(e.target.value)} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth required size="small" label="Mobile Number" value={mobileNumber} onChange={(e) => setMobileNumber(e.target.value)} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth size="small" label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth required size="small" type="password" label="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Vehicle Type"
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as DeliveryVehicleType)}
                >
                  {VEHICLE_META_LIST.map((v) => (
                    <MenuItem key={v.type} value={v.type}>{v.label}</MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth required size="small" label="Vehicle Number" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth size="small" label="Driving License #" value={drivingLicenseNumber} onChange={(e) => setDrivingLicenseNumber(e.target.value)} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth required size="small" label="City" value={city} onChange={(e) => setCity(e.target.value)} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth required size="small" label="State" value={stateName} onChange={(e) => setStateName(e.target.value)} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth required size="small" label="Base Pincode" value={pincode} onChange={(e) => setPincode(e.target.value)} />
              </Grid>
              <Grid item xs={12}>
                <TextField fullWidth size="small" label="Service Pincodes (comma separated)" value={servicePincodes} onChange={(e) => setServicePincodes(e.target.value)} />
              </Grid>
              <Grid item xs={12}>
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={verifyKycOnCreate}
                      onChange={(e) => setVerifyKycOnCreate(e.target.checked)}
                    />
                  }
                  label="Mark KYC Verified immediately (Admin override)"
                />
              </Grid>
            </Grid>
          </DialogContent>
          <DialogActions sx={{ px: 3, py: 2 }}>
            <Button onClick={() => setOpenAddModal(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={isSubmitting} sx={{ bgcolor: '#FF7900' }}>
              {isSubmitting ? 'Creating...' : 'Create Rider'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Snackbar open={toast.open} autoHideDuration={4000} onClose={() => setToast((t) => ({ ...t, open: false }))}>
        <Alert severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))}>
          {toast.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
