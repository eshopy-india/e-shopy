import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useOutletContext } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Badge,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Grid,
  InputAdornment,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  Android as AndroidIcon,
  CheckCircle as VerifiedIcon,
  Download as DownloadIcon,
  Lock as LockIcon,
  Logout as LogoutIcon,
  OpenInNew as OpenIcon,
  Save as SaveIcon,
  Send as SendIcon,
  SupportAgent as SupportIcon,
  UploadFile as UploadIcon,
} from '@mui/icons-material';
import type { DeliveryVehicleType } from '@ornate/types';
import api from '../api/client';
import { useDeliveryAuthStore } from '../store/auth.store';
import { DELIVERY_FEATURE_FLAGS } from '../config/featureFlags';
import { useAppReleaseUpdater } from '../hooks/useAppReleaseUpdater';
import { getSignOutBlockReason, useDeliverySignOut } from '../hooks/useDeliverySignOut';
import {
  checkAllNativePermissions,
  requestNativeFullScreenIntentPermission,
  type NativePermissionsReport,
} from '../utils/orderAlertAudio';

export default function ProfilePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const bankSectionRef = useRef<HTMLDivElement | null>(null);
  const { partner, updatePartnerProfile } = useDeliveryAuthStore();
  const outletCtx = useOutletContext<{ hasActiveAssignments?: boolean } | null>();
  const { attemptSignOut, isSigningOut, signOutError } = useDeliverySignOut();
  const updater = useAppReleaseUpdater();

  const [name, setName] = useState(partner?.name || '');
  const [email, setEmail] = useState(partner?.email || '');
  const [vehicleType, setVehicleType] = useState<DeliveryVehicleType>(partner?.vehicleType || 'bike');
  const [vehicleNumber, setVehicleNumber] = useState(partner?.vehicleNumber || '');
  const [servicePincodes, setServicePincodes] = useState((partner?.servicePincodes || []).join(', '));
  const [licenseNumber, setLicenseNumber] = useState(partner?.kycDocuments?.drivingLicenseNumber || '');
  const [accountHolderName, setAccountHolderName] = useState(partner?.bankDetails?.accountHolderName || '');
  const [accountNumber, setAccountNumber] = useState(partner?.bankDetails?.accountNumber || '');
  const [ifscCode, setIfscCode] = useState(partner?.bankDetails?.ifscCode || '');
  const [upiId, setUpiId] = useState(partner?.bankDetails?.upiId || '');
  const [isSaving, setIsSaving] = useState(false);
  const [isResubmittingKyc, setIsResubmittingKyc] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [permReport, setPermReport] = useState<NativePermissionsReport | null>(null);

  const kycStatus = partner?.kycStatus || 'unverified';
  const effectiveVehicleType = partner?.vehicleType || vehicleType;
  const isBicycle = effectiveVehicleType === 'bicycle';

  // Server-authoritative locks: any already-populated field stays read-only forever for riders
  const isNameLocked = Boolean(partner?.name?.trim());
  const isEmailLocked = Boolean(partner?.email?.trim());
  const isVehicleTypeLocked = Boolean(partner?.vehicleType);
  const isVehicleNumberLocked = Boolean(partner?.vehicleNumber?.trim());
  const isLicenseNumberLocked =
    Boolean(partner?.kycDocuments?.drivingLicenseNumber?.trim()) || kycStatus === 'verified';
  const isServicePincodesLocked =
    Array.isArray(partner?.servicePincodes) && partner.servicePincodes.length > 0;
  const isBankHolderLocked = Boolean(partner?.bankDetails?.accountHolderName?.trim());
  const isBankAccountLocked = Boolean(partner?.bankDetails?.accountNumber?.trim());
  const isIfscLocked = Boolean(partner?.bankDetails?.ifscCode?.trim());
  const isUpiLocked = Boolean(partner?.bankDetails?.upiId?.trim());

  const hasAnyEditableField =
    !isNameLocked ||
    !isEmailLocked ||
    !isVehicleTypeLocked ||
    !isVehicleNumberLocked ||
    !isLicenseNumberLocked ||
    !isServicePincodesLocked ||
    !isBankHolderLocked ||
    !isBankAccountLocked ||
    !isIfscLocked ||
    !isUpiLocked;

  const lastPartnerIdRef = useRef<string | null>(partner?.partnerId || null);

  // Sync server-authoritative fields and always reset stale form data when switching rider identity
  useEffect(() => {
    if (!partner) {
      lastPartnerIdRef.current = null;
      return;
    }

    const identityChanged = lastPartnerIdRef.current !== (partner.partnerId || null);
    if (identityChanged) {
      lastPartnerIdRef.current = partner.partnerId || null;
      setName(partner.name || '');
      setEmail(partner.email || '');
      setVehicleType(partner.vehicleType || 'bike');
      setVehicleNumber(partner.vehicleNumber || '');
      setServicePincodes((partner.servicePincodes || []).join(', '));
      setLicenseNumber(partner.kycDocuments?.drivingLicenseNumber || '');
      setAccountHolderName(partner.bankDetails?.accountHolderName || '');
      setAccountNumber(partner.bankDetails?.accountNumber || '');
      setIfscCode(partner.bankDetails?.ifscCode || '');
      setUpiId(partner.bankDetails?.upiId || '');
      setMessage(null);
      return;
    }

    if (partner.name?.trim()) setName(partner.name);
    if (partner.email?.trim()) setEmail(partner.email);
    if (partner.vehicleType) setVehicleType(partner.vehicleType);
    if (partner.vehicleNumber?.trim()) setVehicleNumber(partner.vehicleNumber);
    if (Array.isArray(partner.servicePincodes) && partner.servicePincodes.length > 0) {
      setServicePincodes(partner.servicePincodes.join(', '));
    }
    if (partner.kycDocuments?.drivingLicenseNumber?.trim()) {
      setLicenseNumber(partner.kycDocuments.drivingLicenseNumber);
    }
    if (partner.bankDetails?.accountHolderName?.trim()) {
      setAccountHolderName(partner.bankDetails.accountHolderName);
    }
    if (partner.bankDetails?.accountNumber?.trim()) {
      setAccountNumber(partner.bankDetails.accountNumber);
    }
    if (partner.bankDetails?.ifscCode?.trim()) {
      setIfscCode(partner.bankDetails.ifscCode);
    }
    if (partner.bankDetails?.upiId?.trim()) {
      setUpiId(partner.bankDetails.upiId);
    }
  }, [partner]);

  useEffect(() => {
    if (location.hash === '#bank-details' && bankSectionRef.current) {
      bankSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash]);

  useEffect(() => {
    if (!updater.isNative) return;
    checkAllNativePermissions()
      .then((res) => {
        if (res) setPermReport(res);
      })
      .catch(() => undefined);
  }, [updater.isNative]);

  const { data: supportMeta } = useQuery<{ unreadCount: number; activeCount: number }>({
    queryKey: ['delivery-support-summary', partner?.partnerId || partner?.id || null],
    queryFn: async () => {
      const resp = await api.get('/delivery/support');
      return {
        unreadCount: Number(resp.data?.data?.unreadCount || 0),
        activeCount: Number(resp.data?.data?.activeCount || 0),
      };
    },
    enabled: DELIVERY_FEATURE_FLAGS.support,
    refetchInterval: 45_000,
  });

  const requiredDocs = isBicycle
    ? [{ key: 'idProofUrl' as const, label: 'Government ID Proof (Aadhaar / PAN / Voter ID)' }]
    : [
        { key: 'drivingLicenseUrl' as const, label: 'Driving License Photo' },
        { key: 'vehicleRcUrl' as const, label: 'Vehicle RC Photo' },
        { key: 'idProofUrl' as const, label: 'Government ID Proof' },
      ];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasAnyEditableField) return;
    setMessage(null);

    const payload: Record<string, unknown> = {};
    if (!isNameLocked && name.trim()) payload.name = name.trim();
    if (!isEmailLocked && email.trim()) payload.email = email.trim().toLowerCase();
    if (!isVehicleTypeLocked && vehicleType) payload.vehicleType = vehicleType;
    if (!isVehicleNumberLocked && vehicleNumber.trim()) {
      payload.vehicleNumber = vehicleNumber.trim().toUpperCase();
    }
    if (!isServicePincodesLocked && servicePincodes.trim()) {
      payload.servicePincodes = servicePincodes.trim();
    }
    if (!isLicenseNumberLocked && licenseNumber.trim()) {
      payload.kycDocuments = { drivingLicenseNumber: licenseNumber.trim().toUpperCase() };
    }

    const bankPayload: Record<string, string> = {};
    if (!isBankHolderLocked && accountHolderName.trim()) {
      bankPayload.accountHolderName = accountHolderName.trim();
    }
    if (!isBankAccountLocked && accountNumber.trim()) {
      bankPayload.accountNumber = accountNumber.trim();
    }
    if (!isIfscLocked && ifscCode.trim()) {
      bankPayload.ifscCode = ifscCode.trim().toUpperCase();
    }
    if (!isUpiLocked && upiId.trim()) {
      bankPayload.upiId = upiId.trim();
    }

    const anyBankTyped = Boolean(
      (!isBankHolderLocked && accountHolderName.trim()) ||
        (!isBankAccountLocked && accountNumber.trim()) ||
        (!isIfscLocked && ifscCode.trim()),
    );
    const completeBank =
      (isBankHolderLocked || Boolean(accountHolderName.trim())) &&
      (isBankAccountLocked || Boolean(accountNumber.trim())) &&
      (isIfscLocked || Boolean(ifscCode.trim()));

    if (anyBankTyped && !completeBank) {
      setMessage({
        type: 'error',
        text: 'Enter Account Holder Name, Account Number, and IFSC Code together — fields lock permanently once saved.',
      });
      return;
    }

    if (Object.keys(bankPayload).length > 0) {
      payload.bankDetails = bankPayload;
    }

    if (Object.keys(payload).length === 0) {
      setMessage({
        type: 'error',
        text: 'Enter at least one empty field above to save.',
      });
      return;
    }

    setIsSaving(true);
    try {
      const resp = await api.patch('/delivery/me', payload);
      if (resp.data?.success && resp.data.data) {
        updatePartnerProfile(resp.data.data);
        queryClient.invalidateQueries({ queryKey: ['delivery-earnings'] });
        setMessage({
          type: 'success',
          text: 'Empty details saved and locked permanently. Use Support Query if changes are needed later.',
        });
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setMessage({
        type: 'error',
        text: axiosErr.response?.data?.error?.message || 'Failed to update profile.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleUploadDoc = async (docType: 'drivingLicenseUrl' | 'vehicleRcUrl' | 'idProofUrl', file?: File) => {
    if (!file) return;
    setUploadingField(docType);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.append('docType', docType);
      formData.append('file', file);
      const resp = await api.post('/delivery/me/documents', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (resp.data?.success && resp.data.data?.partner) {
        updatePartnerProfile(resp.data.data.partner);
        setMessage({
          type: 'success',
          text:
            kycStatus === 'rejected'
              ? 'Corrected document uploaded. Once all blurry docs are replaced, tap Resubmit KYC below.'
              : 'KYC document uploaded and locked.',
        });
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setMessage({
        type: 'error',
        text: axiosErr.response?.data?.error?.message || 'Could not upload document.',
      });
    } finally {
      setUploadingField(null);
    }
  };

  const handleResubmitKyc = async () => {
    setIsResubmittingKyc(true);
    setMessage(null);
    try {
      const resp = await api.post('/delivery/me/resubmit-kyc');
      if (resp.data?.success && resp.data.data) {
        updatePartnerProfile(resp.data.data);
        setMessage({
          type: 'success',
          text: 'Corrected KYC documents submitted for Admin review.',
        });
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setMessage({
        type: 'error',
        text: axiosErr.response?.data?.error?.message || 'Could not resubmit KYC.',
      });
    } finally {
      setIsResubmittingKyc(false);
    }
  };

  const hasActiveAssignments = Boolean(outletCtx?.hasActiveAssignments);
  const signOutBlockReason = getSignOutBlockReason(partner, hasActiveAssignments);

  const handleLogout = async () => {
    await attemptSignOut({ hasActiveAssignments });
  };

  const lockEndAdornment = (locked: boolean) =>
    locked
      ? {
          readOnly: true,
          endAdornment: (
            <InputAdornment position="end">
              <LockIcon sx={{ fontSize: 16, color: '#64748B' }} />
            </InputAdornment>
          ),
        }
      : undefined;

  const lockedFieldSx = (locked: boolean) =>
    locked ? { '& .MuiInputBase-root': { bgcolor: '#F8FAFC', color: '#334155' } } : undefined;

  return (
    <Box>
      <Typography variant="h5" sx={{ fontSize: '1.22rem', mb: 0.25 }}>
        Partner Profile &amp; KYC
      </Typography>
      <Typography variant="caption" className="tnum" color="text.secondary" sx={{ display: 'block', mb: 1.75, fontSize: '0.78rem' }}>
        Rider ID: <strong>{partner?.partnerId}</strong> • Mobile: <strong>{partner?.mobileNumber}</strong>
      </Typography>

      {message && (
        <Alert severity={message.type} onClose={() => setMessage(null)} sx={{ mb: 1.75, borderRadius: 2.5 }}>
          {message.text}
        </Alert>
      )}

      {/* Overall Verification Banner */}
      <Paper
        elevation={0}
        sx={{
          p: 1.65,
          mb: 1.75,
          borderRadius: 2.5,
          border: `1px solid ${kycStatus === 'verified' ? '#A7F3D0' : kycStatus === 'rejected' ? '#FCA5A5' : '#FDE68A'}`,
          bgcolor: kycStatus === 'verified' ? '#ECFDF5' : kycStatus === 'rejected' ? '#FEF2F2' : '#FFFBEB',
        }}
      >
        <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
          <Stack direction="row" spacing={1} alignItems="center">
            <VerifiedIcon
              sx={{
                fontSize: 20,
                color: kycStatus === 'verified' ? '#059669' : kycStatus === 'rejected' ? '#DC2626' : '#D97706',
              }}
            />
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 800, fontSize: '0.88rem', color: '#0F172A' }}>
                Verification: {kycStatus.replace('_', ' ').toUpperCase()}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.35, display: 'block' }}>
                {kycStatus === 'verified'
                  ? 'Verified account. Profile and KYC documents are permanently locked.'
                  : kycStatus === 'submitted'
                    ? 'All required KYC documents uploaded & locked. Awaiting Admin verification.'
                    : kycStatus === 'rejected'
                      ? `Rejected: ${partner?.kycRejectionReason || 'Re-upload flagged documents below and resubmit.'}`
                      : 'Upload all required KYC documents (and fill empty fields) for verification.'}
              </Typography>
            </Box>
          </Stack>
          <Chip
            size="small"
            label={kycStatus === 'verified' ? 'VERIFIED & LOCKED' : kycStatus.toUpperCase()}
            color={kycStatus === 'verified' ? 'success' : kycStatus === 'rejected' ? 'error' : 'warning'}
            sx={{ height: 22, fontWeight: 800, fontSize: '0.67rem' }}
          />
        </Stack>
      </Paper>

      <Paper elevation={0} sx={{ p: { xs: 1.75, sm: 2.5 }, border: '1px solid #E2E8F0', borderRadius: 2.5, mb: 1.75 }}>
        <Box component="form" onSubmit={handleSave} autoComplete="off">
          <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} sx={{ mb: 2 }}>
            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                Vehicle, Contact &amp; Service Zone
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Saved details are locked for rider safety. Only blank fields can be filled once.
              </Typography>
            </Box>
            {DELIVERY_FEATURE_FLAGS.support && (
              <Button
                size="small"
                variant="text"
                startIcon={<SupportIcon />}
                onClick={() => navigate('/support?category=profile_kyc_change')}
                sx={{ fontWeight: 700 }}
              >
                Request Change
              </Button>
            )}
          </Stack>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                label="Full Name"
                value={name}
                disabled={isNameLocked}
                onChange={(e) => setName(e.target.value)}
                InputProps={lockEndAdornment(isNameLocked)}
                sx={lockedFieldSx(isNameLocked)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                label="Email Address"
                type="email"
                placeholder="name@example.com"
                value={email}
                disabled={isEmailLocked}
                helperText={!isEmailLocked ? 'Empty — enter carefully, locks permanently once saved' : undefined}
                onChange={(e) => setEmail(e.target.value)}
                InputProps={lockEndAdornment(isEmailLocked)}
                sx={lockedFieldSx(isEmailLocked)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                select
                fullWidth
                label="Vehicle Type"
                value={vehicleType}
                disabled={isVehicleTypeLocked}
                onChange={(e) => setVehicleType(e.target.value as DeliveryVehicleType)}
                sx={lockedFieldSx(isVehicleTypeLocked)}
              >
                <MenuItem value="bike">Two-Wheeler (Motorbike)</MenuItem>
                <MenuItem value="scooter">Scooter / EV Two-Wheeler</MenuItem>
                <MenuItem value="bicycle">Bicycle</MenuItem>
                <MenuItem value="three_wheeler">Three-Wheeler / Auto</MenuItem>
                <MenuItem value="car">Motor Vehicle (Car)</MenuItem>
                <MenuItem value="van">Delivery Van</MenuItem>
                <MenuItem value="mini_truck">Mini Truck / Tempo</MenuItem>
              </TextField>
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                label="Vehicle Number"
                value={vehicleNumber}
                disabled={isVehicleNumberLocked}
                onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                InputProps={lockEndAdornment(isVehicleNumberLocked)}
                sx={lockedFieldSx(isVehicleNumberLocked)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                label="Driving License Number"
                value={licenseNumber}
                disabled={isLicenseNumberLocked}
                helperText={!isLicenseNumberLocked ? 'Empty — enter carefully, locks permanently once saved' : undefined}
                onChange={(e) => setLicenseNumber(e.target.value.toUpperCase())}
                InputProps={lockEndAdornment(isLicenseNumberLocked)}
                sx={lockedFieldSx(isLicenseNumberLocked)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                label="Serviceable Pincodes"
                value={servicePincodes}
                disabled={isServicePincodesLocked}
                helperText={!isServicePincodesLocked ? 'Comma separated pincodes — locks once saved' : undefined}
                onChange={(e) => setServicePincodes(e.target.value)}
                InputProps={lockEndAdornment(isServicePincodesLocked)}
                sx={lockedFieldSx(isServicePincodesLocked)}
              />
            </Grid>
          </Grid>

          <Divider sx={{ my: 3 }} />
          <Box id="bank-details" ref={bankSectionRef} sx={{ scrollMarginTop: 84 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 0.5 }}>
              Payout Bank / UPI Details
            </Typography>
          </Box>
          <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 2 }}>
            Empty bank or UPI fields can be submitted once; once saved they are locked against tampering.
          </Typography>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                label="Account Holder Name"
                value={accountHolderName}
                disabled={isBankHolderLocked}
                helperText={!isBankHolderLocked ? 'Locks after save' : undefined}
                onChange={(e) => setAccountHolderName(e.target.value)}
                inputProps={{ autoComplete: 'off' }}
                InputProps={lockEndAdornment(isBankHolderLocked)}
                sx={lockedFieldSx(isBankHolderLocked)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                label="Bank Account Number"
                value={accountNumber}
                disabled={isBankAccountLocked}
                helperText={!isBankAccountLocked ? 'Locks after save' : undefined}
                onChange={(e) => setAccountNumber(e.target.value)}
                inputProps={{ autoComplete: 'off' }}
                InputProps={lockEndAdornment(isBankAccountLocked)}
                sx={lockedFieldSx(isBankAccountLocked)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                label="IFSC Code"
                value={ifscCode}
                disabled={isIfscLocked}
                helperText={!isIfscLocked ? 'Locks after save' : undefined}
                onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                inputProps={{ autoComplete: 'off' }}
                InputProps={lockEndAdornment(isIfscLocked)}
                sx={lockedFieldSx(isIfscLocked)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                label="UPI ID"
                placeholder="name@upi"
                value={upiId}
                disabled={isUpiLocked}
                helperText={!isUpiLocked ? 'Empty — locks permanently after save' : undefined}
                onChange={(e) => setUpiId(e.target.value)}
                inputProps={{ autoComplete: 'off' }}
                InputProps={lockEndAdornment(isUpiLocked)}
                sx={lockedFieldSx(isUpiLocked)}
              />
            </Grid>
          </Grid>

          {hasAnyEditableField ? (
            <Button
              type="submit"
              variant="contained"
              disabled={isSaving}
              startIcon={isSaving ? <CircularProgress size={16} color="inherit" /> : <SaveIcon />}
              sx={{ mt: 3 }}
            >
              {isSaving ? 'Saving & Locking...' : 'Save Empty Details'}
            </Button>
          ) : (
            <Alert
              severity="info"
              icon={<LockIcon fontSize="small" />}
              sx={{ mt: 3, borderRadius: 2 }}
              action={
                DELIVERY_FEATURE_FLAGS.support ? (
                  <Button
                    size="small"
                    color="inherit"
                    sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}
                    onClick={() => navigate('/support?category=profile_kyc_change')}
                  >
                    Raise Query
                  </Button>
                ) : undefined
              }
            >
              All profile &amp; payout fields are locked.
              {DELIVERY_FEATURE_FLAGS.support ? ' Raise a Support Query if any correction is required.' : ''}
            </Alert>
          )}
        </Box>
      </Paper>

      <Paper elevation={0} sx={{ p: { xs: 2.25, sm: 3 }, border: '1px solid #E2E8F0', borderRadius: 3, mb: 2.5 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} sx={{ mb: 2 }}>
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
              KYC Document Uploads
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {kycStatus === 'verified'
                ? 'Documents are verified and permanently locked.'
                : kycStatus === 'rejected'
                  ? 'Replace any rejected documents below, then tap Resubmit KYC for Review.'
                  : 'Uploaded documents lock automatically once saved.'}
            </Typography>
          </Box>
          {DELIVERY_FEATURE_FLAGS.support && (
            <Button
              size="small"
              variant="text"
              startIcon={<SupportIcon />}
              onClick={() => navigate('/support?category=profile_kyc_change')}
              sx={{ fontWeight: 700 }}
            >
              Need Doc Update?
            </Button>
          )}
        </Stack>

        <Stack spacing={1.5}>
          {requiredDocs.map((doc) => {
            const url = partner?.kycDocuments?.[doc.key];
            const isUploaded = Boolean(url);
            const canUploadOrReplace = !isUploaded ? kycStatus !== 'verified' : kycStatus === 'rejected';

            return (
              <Stack
                key={doc.key}
                direction="row"
                justifyContent="space-between"
                alignItems="center"
                flexWrap="wrap"
                gap={1}
                sx={{ p: 1.5, bgcolor: '#F8FAFC', borderRadius: 2, border: '1px solid #E2E8F0' }}
              >
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {doc.label}
                  </Typography>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.5 }}>
                    <Chip
                      size="small"
                      label={
                        isUploaded
                          ? kycStatus === 'verified'
                            ? 'Verified'
                            : kycStatus === 'rejected'
                              ? 'Uploaded (Editable while Rejected)'
                              : 'Uploaded'
                          : 'Required'
                      }
                      color={isUploaded ? (kycStatus === 'rejected' ? 'warning' : 'success') : 'warning'}
                      sx={{ height: 20, fontSize: '0.68rem', fontWeight: 700 }}
                    />
                    {url && (
                      <Button
                        size="small"
                        component="a"
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        endIcon={<OpenIcon sx={{ fontSize: 13 }} />}
                        sx={{ minHeight: 24, py: 0, px: 0.5, fontSize: '0.72rem' }}
                      >
                        View
                      </Button>
                    )}
                  </Stack>
                </Box>

                {canUploadOrReplace ? (
                  <Button
                    component="label"
                    size="small"
                    variant="outlined"
                    disabled={uploadingField === doc.key}
                    startIcon={uploadingField === doc.key ? <CircularProgress size={14} /> : <UploadIcon />}
                  >
                    {isUploaded ? 'Replace' : 'Upload'}
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => handleUploadDoc(doc.key, e.target.files?.[0])}
                    />
                  </Button>
                ) : (
                  <Chip
                    size="small"
                    icon={<LockIcon sx={{ fontSize: '14px !important' }} />}
                    label={kycStatus === 'verified' ? 'Verified & Locked' : 'Locked'}
                    sx={{
                      bgcolor: '#E2E8F0',
                      color: '#334155',
                      fontWeight: 700,
                      fontSize: '0.72rem',
                    }}
                  />
                )}
              </Stack>
            );
          })}
        </Stack>

        {kycStatus === 'rejected' && partner?.isKycComplete && (
          <Button
            fullWidth
            variant="contained"
            color="warning"
            disabled={isResubmittingKyc}
            startIcon={isResubmittingKyc ? <CircularProgress size={16} color="inherit" /> : <SendIcon />}
            onClick={handleResubmitKyc}
            sx={{ mt: 2, fontWeight: 800 }}
          >
            {isResubmittingKyc ? 'Resubmitting KYC...' : 'Resubmit Corrected KYC for Review'}
          </Button>
        )}
      </Paper>

      {/* Rider Help & Support Queries Card */}
      {DELIVERY_FEATURE_FLAGS.support && (
        <Paper elevation={0} sx={{ p: { xs: 1.75, sm: 2.5 }, border: '1px solid #E2E8F0', borderRadius: 2.5, mb: 1.75 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1.25}>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Stack direction="row" spacing={0.85} alignItems="center" flexWrap="wrap">
                <SupportIcon sx={{ color: '#FF7900', fontSize: 19 }} />
                <Typography variant="subtitle1" sx={{ fontWeight: 800, fontSize: '0.94rem' }}>
                  Help &amp; Support Queries
                </Typography>
                {(supportMeta?.unreadCount ?? 0) > 0 && (
                  <Chip
                    size="small"
                    color="error"
                    label={`${supportMeta!.unreadCount} New Reply`}
                    sx={{ height: 20, fontSize: '0.67rem', fontWeight: 800 }}
                  />
                )}
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.35, mt: 0.2 }}>
                {supportMeta?.activeCount
                  ? `${supportMeta.activeCount} active ticket(s) — report order, payout, app, or KYC change issues.`
                  : 'Raise a ticket for order issues, COD/payout disputes, app bugs, or locked profile updates.'}
              </Typography>
            </Box>
            <Badge color="error" badgeContent={supportMeta?.unreadCount || 0} invisible={!supportMeta?.unreadCount}>
              <Button
                size="small"
                variant="contained"
                startIcon={<SupportIcon />}
                onClick={() => navigate('/support')}
                sx={{ fontWeight: 700 }}
              >
                Open Support
              </Button>
            </Badge>
          </Stack>
        </Paper>
      )}

      {/* Android App Download / Version Card */}
      <Paper elevation={0} sx={{ p: { xs: 1.75, sm: 2.5 }, border: '1px solid #E2E8F0', borderRadius: 2.5, mb: 1.75 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1.5}>
          <Box>
            <Stack direction="row" spacing={1} alignItems="center">
              <AndroidIcon sx={{ color: '#10B981' }} />
              <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                E-Shopy Rider Android App
              </Typography>
            </Stack>
            <Typography variant="caption" color="text.secondary">
              {updater.isNative
                ? `Installed: v${updater.installedVersion} (${updater.installedBuild}) • ${
                    updater.otaState.activeWebVersion
                      ? `OTA Active: ${updater.otaState.activeWebVersion}`
                      : 'Built-in APK bundle'
                  } • Latest: v${updater.releaseInfo?.versionName || '1.0.5'}`
                : `Latest APK Release: v${updater.releaseInfo?.versionName || '1.0.5'} (${updater.releaseInfo?.isConfigured ? 'Ready to download' : 'Download URL not configured yet'})`}
            </Typography>
          </Box>
          {updater.isNative ? (
            <Button
              size="small"
              variant={updater.hasNativeUpdate || updater.isOtaStagedReady ? 'contained' : 'outlined'}
              color={
                (updater.hasNativeUpdate && updater.downloadState.status === 'ready') || updater.isOtaStagedReady
                  ? 'success'
                  : 'primary'
              }
              disabled={updater.isLoading}
              startIcon={updater.isLoading ? <CircularProgress size={16} color="inherit" /> : <DownloadIcon />}
              onClick={async () => {
                if (updater.hasNativeUpdate && updater.downloadState.status === 'ready') {
                  await updater.installDownloadedUpdate();
                } else if (updater.isOtaStagedReady) {
                  await updater.applyStagedOtaNow();
                } else if (updater.hasNativeUpdate) {
                  updater.openUpdateDialog();
                } else {
                  const latest = await updater.refetch();
                  if (latest && latest.versionCode > updater.installedBuild) {
                    updater.openUpdateDialog();
                  } else if (
                    latest?.webBundleUrl &&
                    latest.webBuild &&
                    latest.webBuild > updater.otaState.activeWebBuild
                  ) {
                    setMessage({
                      type: 'success',
                      text: `Updating automatically to ${latest.webVersion || `#${latest.webBuild}`}...`,
                    });
                  } else {
                    setMessage({
                      type: 'success',
                      text: `You are on the latest version (v${updater.installedVersion}${updater.otaState.activeWebVersion ? ` / OTA ${updater.otaState.activeWebVersion}` : ''}).`,
                    });
                  }
                }
              }}
            >
              {updater.isLoading
                ? 'Checking...'
                : updater.hasNativeUpdate && updater.downloadState.status === 'ready'
                  ? 'Install Update'
                  : updater.hasNativeUpdate && updater.downloadState.status === 'downloading'
                    ? `Downloading ${updater.downloadState.percent}%`
                    : updater.isOtaStagedReady
                      ? 'Apply Quick Update'
                      : updater.hasNativeUpdate
                        ? `Update v${updater.releaseInfo?.versionName}`
                        : 'Check Updates'}
            </Button>
          ) : (
            <Button
              size="small"
              variant="contained"
              disabled={!updater.resolvedDownloadUrl}
              startIcon={<DownloadIcon />}
              onClick={() => updater.openDownload()}
            >
              Download APK
            </Button>
          )}
        </Stack>

        {updater.isNative && permReport?.fullScreenIntent === 'denied' && permReport.overlay === 'granted' && (
          <Alert
            severity="info"
            sx={{ mt: 2, borderRadius: 2 }}
            action={
              <Button
                size="small"
                color="inherit"
                sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}
                onClick={() => {
                  requestNativeFullScreenIntentPermission().then(() => {
                    window.setTimeout(() => {
                      checkAllNativePermissions()
                        .then((r) => {
                          if (r) setPermReport(r);
                        })
                        .catch(() => undefined);
                    }, 700);
                  });
                }}
              >
                Enable (Optional)
              </Button>
            }
          >
            Lockscreen Overlay is active. Full-Screen Intent is optional for extra Android 14+ lockscreen wake-up.
          </Alert>
        )}
      </Paper>

      {(signOutBlockReason || signOutError) && (
        <Alert severity="warning" sx={{ mb: 1.25, borderRadius: 2 }}>
          {signOutError || signOutBlockReason}
        </Alert>
      )}

      <Button
        fullWidth
        variant="outlined"
        color="error"
        disabled={isSigningOut || Boolean(signOutBlockReason)}
        startIcon={isSigningOut ? <CircularProgress size={16} color="inherit" /> : <LogoutIcon />}
        onClick={handleLogout}
      >
        {isSigningOut
          ? 'Signing Out...'
          : partner?.availabilityStatus === 'on_delivery' || hasActiveAssignments
            ? 'Sign Out Blocked (Active Trip)'
            : partner?.availabilityStatus === 'online'
              ? 'Go Offline to Sign Out'
              : 'Sign Out of Delivery App'}
      </Button>
    </Box>
  );
}
