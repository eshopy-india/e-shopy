import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Container,
  Divider,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import {
  CheckCircle as VerifiedIcon,
  HourglassTop as PendingIcon,
  Lock as LockIcon,
  Login as LoginIcon,
  Logout as LogoutIcon,
  MyLocation as GpsIcon,
  OpenInNew as OpenIcon,
  PersonAdd as RegisterIcon,
  Refresh as RefreshIcon,
  Send as SendIcon,
  TwoWheeler as BikeIcon,
  UploadFile as UploadIcon,
  Visibility,
  VisibilityOff,
  WarningAmber as WarningIcon,
} from '@mui/icons-material';
import type { DeliveryPartnerProfile, DeliveryVehicleType } from '@ornate/types';
import api from '../api/client';
import { useDeliveryAuthStore } from '../store/auth.store';
import { resolveDeliveryDevicePayload } from '../utils/deviceIdentity';
import WebApkDownloadHero from '../components/web/WebApkDownloadHero';

const VEHICLE_OPTIONS: Array<{ value: DeliveryVehicleType; label: string }> = [
  { value: 'bike', label: 'Motorbike' },
  { value: 'scooter', label: 'Scooter / EV' },
  { value: 'bicycle', label: 'Bicycle' },
  { value: 'car', label: 'Car' },
  { value: 'van', label: 'Delivery Van' },
];

export default function WebRiderPortalPage({ initialMode = 'register' }: { initialMode?: 'register' | 'login' }) {
  const queryClient = useQueryClient();
  const { isAuthenticated, partner, refreshToken, setAuth, updatePartnerProfile, clearAuth } =
    useDeliveryAuthStore();
  const [authTab, setAuthTab] = useState<'register' | 'login'>(initialMode);

  // Registration form state
  const [name, setName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [vehicleType, setVehicleType] = useState<DeliveryVehicleType>('bike');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [drivingLicenseNumber, setDrivingLicenseNumber] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');
  const [servicePincodes, setServicePincodes] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  // Login form state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Logged-in KYC & status refresh state
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [isResubmittingKyc, setIsResubmittingKyc] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const { data: livePartner, isFetching: isRefreshingPartner, refetch } = useQuery<DeliveryPartnerProfile | null>({
    queryKey: ['delivery-web-me', partner?.partnerId || partner?.id || null],
    queryFn: async () => {
      const resp = await api.get('/delivery/me');
      const latest = resp.data?.data || null;
      if (latest) updatePartnerProfile(latest);
      return latest;
    },
    enabled: isAuthenticated && Boolean(partner?.partnerId || partner?.id),
    refetchInterval: 30_000,
  });

  const activePartner = livePartner || partner;

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      setRegisterError('Geolocation is not supported on this browser.');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setIsLocating(false);
      },
      () => {
        setRegisterError('Could not retrieve GPS location.');
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegisterError(null);
    setIsRegistering(true);
    try {
      const devicePayload = await resolveDeliveryDevicePayload();
      const resp = await api.post('/delivery/register', {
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
        lat: coords?.lat,
        lng: coords?.lng,
        ...devicePayload,
      });

      if (resp.data?.success) {
        const { accessToken, refreshToken, partner: createdPartner } = resp.data.data;
        setAuth(accessToken, createdPartner, refreshToken);
        setStatusBanner({
          type: 'success',
          text: `Welcome ${createdPartner.name}! Your Rider ID is ${createdPartner.partnerId}. Upload your KYC documents below to complete verification.`,
        });
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setRegisterError(axiosErr.response?.data?.error?.message || 'Registration failed. Please check all fields.');
    } finally {
      setIsRegistering(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    if (!loginIdentifier.trim() || !loginPassword) {
      setLoginError('Enter your Partner ID / Mobile Number and password.');
      return;
    }
    setIsLoggingIn(true);
    try {
      const devicePayload = await resolveDeliveryDevicePayload();
      const resp = await api.post('/delivery/login', {
        identifier: loginIdentifier.trim(),
        password: loginPassword,
        ...devicePayload,
      });
      if (resp.data?.success) {
        const { accessToken, refreshToken, partner: loggedPartner } = resp.data.data;
        setAuth(accessToken, loggedPartner, refreshToken);
        queryClient.invalidateQueries({ queryKey: ['delivery-web-me'] });
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setLoginError(axiosErr.response?.data?.error?.message || 'Invalid login credentials.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleUploadDoc = async (docType: 'drivingLicenseUrl' | 'vehicleRcUrl' | 'idProofUrl' | 'profilePhotoUrl', file?: File) => {
    if (!file) return;
    setUploadingField(docType);
    setStatusBanner(null);
    try {
      const formData = new FormData();
      formData.append('docType', docType);
      formData.append('file', file);
      const resp = await api.post('/delivery/me/documents', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (resp.data?.success && resp.data.data?.partner) {
        updatePartnerProfile(resp.data.data.partner);
        queryClient.invalidateQueries({ queryKey: ['delivery-web-me'] });
        setStatusBanner({
          type: 'success',
          text: 'Document uploaded successfully!',
        });
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setStatusBanner({
        type: 'error',
        text: axiosErr.response?.data?.error?.message || 'Could not upload document.',
      });
    } finally {
      setUploadingField(null);
    }
  };

  const handleResubmitKyc = async () => {
    setIsResubmittingKyc(true);
    setStatusBanner(null);
    try {
      const resp = await api.post('/delivery/me/resubmit-kyc');
      if (resp.data?.success && resp.data.data) {
        updatePartnerProfile(resp.data.data);
        queryClient.invalidateQueries({ queryKey: ['delivery-web-me'] });
        setStatusBanner({
          type: 'success',
          text: 'KYC documents resubmitted for admin verification.',
        });
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setStatusBanner({
        type: 'error',
        text: axiosErr.response?.data?.error?.message || 'Could not resubmit KYC.',
      });
    } finally {
      setIsResubmittingKyc(false);
    }
  };

  const kycStatus = activePartner?.kycStatus || 'unverified';
  const accountStatus = activePartner?.status || 'pending_approval';
  const isAccountActive = accountStatus === 'active' && Boolean(activePartner?.isActive);
  const isKycVerified = kycStatus === 'verified';
  const isBicycle = activePartner?.vehicleType === 'bicycle';

  const requiredDocs: Array<{ key: 'drivingLicenseUrl' | 'vehicleRcUrl' | 'idProofUrl'; label: string }> = isBicycle
    ? [{ key: 'idProofUrl', label: 'Government ID Proof (Aadhaar / PAN / Voter ID)' }]
    : [
        { key: 'drivingLicenseUrl', label: 'Driving License Photo' },
        { key: 'vehicleRcUrl', label: 'Vehicle Registration Certificate (RC)' },
        { key: 'idProofUrl', label: 'Government ID Proof (Aadhaar / PAN / Voter ID)' },
      ];

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: '#F8FAFC', pb: 6, overflowX: 'hidden' }}>
      {/* Clean Web Header */}
      <Box sx={{ bgcolor: '#FFFFFF', borderBottom: '1px solid #E2E8F0', py: 1.5, mb: 3 }}>
        <Container maxWidth="md">
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Stack direction="row" spacing={1.25} alignItems="center">
              <Box component="img" src="/logo.svg" alt="E-Shopy" sx={{ height: 30, width: 'auto' }} />
              <Chip
                label="RIDER PORTAL"
                size="small"
                sx={{ bgcolor: '#FFF7ED', color: '#C2410C', fontWeight: 800, fontSize: '0.68rem' }}
              />
            </Stack>
            {isAuthenticated && (
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                startIcon={<LogoutIcon />}
                onClick={async () => {
                  try {
                    await api.post('/delivery/logout', refreshToken ? { refreshToken } : {});
                  } catch (err: unknown) {
                    const axiosErr = err as {
                      response?: { status?: number; data?: { error?: { code?: string; message?: string } } };
                    };
                    const status = axiosErr.response?.status;
                    const code = axiosErr.response?.data?.error?.code;
                    if (!(status === 401 && code === 'SESSION_REVOKED')) {
                      setStatusBanner({
                        type: 'error',
                        text:
                          axiosErr.response?.data?.error?.message ||
                          'Could not sign out on server. Check your connection and try again.',
                      });
                      return;
                    }
                  }
                  clearAuth();
                }}
                sx={{ fontWeight: 700, borderColor: '#CBD5E1' }}
              >
                Sign Out
              </Button>
            )}
          </Stack>
        </Container>
      </Box>

      <Container maxWidth="md">
        {/* Big Prominent APK Download Option */}
        <WebApkDownloadHero />

        {isAuthenticated && activePartner ? (
          <Stack spacing={2.5}>
            {statusBanner && (
              <Alert severity={statusBanner.type} onClose={() => setStatusBanner(null)} sx={{ borderRadius: 2 }}>
                {statusBanner.text}
              </Alert>
            )}

            {/* Logged-in Rider Verification & Account Status Card */}
            <Paper elevation={0} sx={{ p: { xs: 2.5, sm: 3.5 }, borderRadius: 3, border: '1px solid #E2E8F0' }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} gap={1.5} sx={{ mb: 2.5 }}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="caption" sx={{ fontWeight: 800, color: '#64748B', letterSpacing: '0.05em' }}>
                    RIDER VERIFICATION STATUS
                  </Typography>
                  <Typography variant="h5" sx={{ fontWeight: 900, color: '#0F172A' }}>
                    {activePartner.name}{' '}
                    <Chip
                      label={activePartner.partnerId}
                      size="small"
                      sx={{ ml: 0.75, bgcolor: '#FF7900', color: '#FFFFFF', fontWeight: 800 }}
                    />
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    +91 {activePartner.mobileNumber} • {(activePartner.vehicleType || 'bike').toUpperCase()} ({activePartner.vehicleNumber}) • {activePartner.city}, {activePartner.pincode}
                  </Typography>
                </Box>
                <Button
                  variant="outlined"
                  size="small"
                  onClick={() => refetch()}
                  disabled={isRefreshingPartner}
                  startIcon={isRefreshingPartner ? <CircularProgress size={14} /> : <RefreshIcon />}
                  sx={{ fontWeight: 700, alignSelf: { xs: 'flex-start', sm: 'center' } }}
                >
                  Refresh Status
                </Button>
              </Stack>

              <Grid container spacing={2} sx={{ mb: 2.5 }}>
                <Grid item xs={12} sm={6}>
                  <Paper elevation={0} sx={{ p: 2, borderRadius: 2, bgcolor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                    <Typography variant="caption" color="text.secondary" fontWeight={700}>
                      ACCOUNT APPROVAL
                    </Typography>
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.75 }}>
                      {isAccountActive ? (
                        <VerifiedIcon sx={{ color: '#10B981' }} />
                      ) : (
                        <PendingIcon sx={{ color: accountStatus === 'suspended' ? '#EF4444' : '#F59E0B' }} />
                      )}
                      <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                        {isAccountActive
                          ? 'Active & Approved'
                          : accountStatus === 'suspended'
                            ? 'Account Suspended'
                            : 'Pending Admin Approval'}
                      </Typography>
                    </Stack>
                  </Paper>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <Paper elevation={0} sx={{ p: 2, borderRadius: 2, bgcolor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                    <Typography variant="caption" color="text.secondary" fontWeight={700}>
                      DOCUMENT / KYC VERIFICATION
                    </Typography>
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.75 }}>
                      {isKycVerified ? (
                        <VerifiedIcon sx={{ color: '#10B981' }} />
                      ) : kycStatus === 'rejected' ? (
                        <WarningIcon sx={{ color: '#EF4444' }} />
                      ) : (
                        <PendingIcon sx={{ color: '#F59E0B' }} />
                      )}
                      <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                        {isKycVerified
                          ? 'Documents Verified'
                          : kycStatus === 'submitted'
                            ? 'Submitted (Under Review)'
                            : kycStatus === 'rejected'
                              ? 'Rejected — Re-upload Required'
                              : 'Documents Pending Upload'}
                      </Typography>
                    </Stack>
                  </Paper>
                </Grid>
              </Grid>

              {isAccountActive && isKycVerified ? (
                <Alert severity="success" sx={{ mb: 2.5, borderRadius: 2, fontWeight: 600 }}>
                  Your account and KYC documents are verified! Download the <strong>E-Shopy Rider Android APK</strong> above and sign in to go online and receive deliveries.
                </Alert>
              ) : kycStatus === 'rejected' ? (
                <Alert severity="error" sx={{ mb: 2.5, borderRadius: 2 }}>
                  <strong>KYC Rejected:</strong> {activePartner.kycRejectionReason || 'Please upload clear document photos below and resubmit.'}
                </Alert>
              ) : (
                <Alert severity="info" sx={{ mb: 2.5, borderRadius: 2 }}>
                  Upload all required KYC documents below. Once verified by an administrator, sign in on the Android APK to start delivering.
                </Alert>
              )}

              <Divider sx={{ my: 2 }} />

              <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 1.5 }}>
                KYC Document Status &amp; Uploads
              </Typography>
              <Stack spacing={1.5}>
                {requiredDocs.map((doc) => {
                  const url = activePartner.kycDocuments?.[doc.key];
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
                                ? isKycVerified
                                  ? 'Verified'
                                  : kycStatus === 'rejected'
                                    ? 'Replaceable (Rejected)'
                                    : 'Uploaded'
                                : 'Missing'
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
                          label={isKycVerified ? 'Verified' : 'Uploaded'}
                          sx={{ bgcolor: '#E2E8F0', color: '#334155', fontWeight: 700, fontSize: '0.72rem' }}
                        />
                      )}
                    </Stack>
                  );
                })}
              </Stack>

              {kycStatus === 'rejected' && activePartner.isKycComplete && (
                <Button
                  fullWidth
                  variant="contained"
                  color="warning"
                  disabled={isResubmittingKyc}
                  onClick={handleResubmitKyc}
                  startIcon={isResubmittingKyc ? <CircularProgress size={16} color="inherit" /> : <SendIcon />}
                  sx={{ mt: 2, fontWeight: 800 }}
                >
                  {isResubmittingKyc ? 'Resubmitting...' : 'Resubmit KYC for Review'}
                </Button>
              )}
            </Paper>
          </Stack>
        ) : (
          /* Logged-out Web View: Registration Form + Sign In to Check Status */
          <Paper elevation={0} sx={{ borderRadius: 3, border: '1px solid #E2E8F0', overflow: 'hidden' }}>
            <Tabs
              value={authTab}
              onChange={(_e, v) => setAuthTab(v)}
              variant="fullWidth"
              sx={{ bgcolor: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}
            >
              <Tab
                value="register"
                icon={<RegisterIcon />}
                iconPosition="start"
                label="Register as E-Shopy Rider"
                sx={{ fontWeight: 800, textTransform: 'none', py: 2 }}
              />
              <Tab
                value="login"
                icon={<LoginIcon />}
                iconPosition="start"
                label="Already Registered? Check Status"
                sx={{ fontWeight: 800, textTransform: 'none', py: 2 }}
              />
            </Tabs>

            <Box sx={{ p: { xs: 2.5, sm: 3.5 } }}>
              {authTab === 'register' ? (
                <Box component="form" onSubmit={handleRegisterSubmit}>
                  <Typography variant="h6" sx={{ fontWeight: 800, mb: 0.5 }}>
                    Rider Registration Form
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
                    Submit your details below. After registering, upload your KYC documents and download the Android APK.
                  </Typography>

                  {registerError && (
                    <Alert severity="error" sx={{ mb: 2.5 }}>
                      {registerError}
                    </Alert>
                  )}

                  <Grid container spacing={2}>
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        required
                        label="Full Name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        fullWidth
                        required
                        label="Mobile Number"
                        placeholder="10-digit mobile"
                        value={mobileNumber}
                        onChange={(e) => setMobileNumber(e.target.value)}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        fullWidth
                        label="Email (Optional)"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </Grid>
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        required
                        type="password"
                        label="Password (min 6 chars)"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        select
                        fullWidth
                        required
                        label="Vehicle Type"
                        value={vehicleType}
                        onChange={(e) => setVehicleType(e.target.value as DeliveryVehicleType)}
                      >
                        {VEHICLE_OPTIONS.map((opt) => (
                          <MenuItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        fullWidth
                        required
                        label="Vehicle Registration #"
                        placeholder="KA01AB1234"
                        value={vehicleNumber}
                        onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                      />
                    </Grid>
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        label="Driving License Number (KYC)"
                        placeholder="DL-XXXXXXXXXXXX"
                        value={drivingLicenseNumber}
                        onChange={(e) => setDrivingLicenseNumber(e.target.value.toUpperCase())}
                      />
                    </Grid>
                    <Grid item xs={12} sm={4}>
                      <TextField fullWidth required label="City" value={city} onChange={(e) => setCity(e.target.value)} />
                    </Grid>
                    <Grid item xs={12} sm={4}>
                      <TextField fullWidth required label="State" value={stateName} onChange={(e) => setStateName(e.target.value)} />
                    </Grid>
                    <Grid item xs={12} sm={4}>
                      <TextField fullWidth required label="Base Pincode" value={pincode} onChange={(e) => setPincode(e.target.value)} />
                    </Grid>
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        label="Preferred Delivery Pincodes (comma separated)"
                        placeholder="560001, 560002, 560034"
                        value={servicePincodes}
                        onChange={(e) => setServicePincodes(e.target.value)}
                      />
                    </Grid>
                    <Grid item xs={12}>
                      <Button
                        fullWidth
                        variant="outlined"
                        onClick={handleCaptureGps}
                        disabled={isLocating}
                        startIcon={isLocating ? <CircularProgress size={16} /> : <GpsIcon />}
                      >
                        {coords
                          ? `GPS Captured (${coords.lat}, ${coords.lng})`
                          : isLocating
                            ? 'Detecting Location...'
                            : 'Capture Current GPS Coordinates (Optional)'}
                      </Button>
                    </Grid>
                  </Grid>

                  <Button
                    fullWidth
                    type="submit"
                    variant="contained"
                    size="large"
                    disabled={isRegistering}
                    startIcon={isRegistering ? <CircularProgress size={18} color="inherit" /> : <BikeIcon />}
                    sx={{ mt: 3, fontWeight: 800, bgcolor: '#FF7900', '&:hover': { bgcolor: '#E85D04' } }}
                  >
                    {isRegistering ? 'Submitting Application...' : 'Submit Rider Registration'}
                  </Button>
                </Box>
              ) : (
                <Box component="form" onSubmit={handleLoginSubmit} sx={{ maxWidth: 440, mx: 'auto' }}>
                  <Typography variant="h6" sx={{ fontWeight: 800, mb: 0.5 }}>
                    Check Rider Status &amp; Documents
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
                    Sign in to see if your KYC documents are verified or upload missing documents. To accept deliveries, use the Android APK.
                  </Typography>

                  {loginError && (
                    <Alert severity="error" sx={{ mb: 2.5 }}>
                      {loginError}
                    </Alert>
                  )}

                  <Stack spacing={2}>
                    <TextField
                      fullWidth
                      label="Partner ID, Mobile, or Email"
                      placeholder="e.g. DLV00001 or 9876543210"
                      value={loginIdentifier}
                      onChange={(e) => setLoginIdentifier(e.target.value)}
                    />
                    <TextField
                      fullWidth
                      type={showLoginPassword ? 'text' : 'password'}
                      label="Password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      InputProps={{
                        endAdornment: (
                          <InputAdornment position="end">
                            <IconButton onClick={() => setShowLoginPassword((prev) => !prev)} edge="end">
                              {showLoginPassword ? <VisibilityOff /> : <Visibility />}
                            </IconButton>
                          </InputAdornment>
                        ),
                      }}
                    />
                    <Button
                      fullWidth
                      type="submit"
                      variant="contained"
                      size="large"
                      disabled={isLoggingIn}
                      startIcon={isLoggingIn ? <CircularProgress size={18} color="inherit" /> : <LoginIcon />}
                      sx={{ fontWeight: 800, bgcolor: '#FF7900', '&:hover': { bgcolor: '#E85D04' } }}
                    >
                      {isLoggingIn ? 'Signing In...' : 'Sign In to View Status'}
                    </Button>
                  </Stack>
                </Box>
              )}
            </Box>
          </Paper>
        )}
      </Container>
    </Box>
  );
}
