import { useState, type FormEvent } from 'react';
import axios from 'axios';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
  useTheme,
} from '@mui/material';
import {
  CheckCircleOutline as CheckIcon,
  Download as DownloadIcon,
  MyLocation as GpsIcon,
  OpenInNew as OpenIcon,
  UploadFile as UploadIcon,
  Visibility,
  VisibilityOff,
} from '@mui/icons-material';
import type { DeliveryAppReleaseInfo } from '@ornate/types';

export type FleetPartnerKind = 'rider' | 'vaygo' | 'taxi';

const API_BASE = import.meta.env.VITE_API_GATEWAY_URL
  ? `${import.meta.env.VITE_API_GATEWAY_URL.replace(/\/+$/, '')}/api/v1`
  : '/api/v1';

const DELIVERY_PORTAL_URL = (
  import.meta.env.VITE_DELIVERY_PORTAL_URL || 'https://delivery.eshopy.biz'
).replace(/\/+$/, '');

const DEFAULT_R2_APK_URL = 'https://pub-2672d8e5cfda4a9193da020fa13dc9ac.r2.dev/E-Shopy-Rider.apk';

const partnerApi = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
  timeout: 15000,
});

interface VehicleOption {
  value: string;
  label: string;
}

interface FleetMeta {
  title: string;
  subtitle: string;
  badgeText: string;
  accentColor: string;
  registerEndpoint: string;
  uploadEndpoint: string;
  partnerProgram?: 'rider' | 'vaygo';
  vehicleOptions: VehicleOption[];
  defaultVehicle: string;
  showModelField: boolean;
  showPermitField: boolean;
  requireDl: boolean;
  areaLabel: string;
  areaPlaceholder: string;
  postTitle: string;
  postNote: string;
  showRiderAppLinks: boolean;
}

const FLEET_CONFIG: Record<FleetPartnerKind, FleetMeta> = {
  rider: {
    title: 'E-Shopy Rider Registration',
    subtitle: 'Deliver local storefront orders across your city on Bike, Scooter, Bicycle, or Auto.',
    badgeText: 'E-COMMERCE FLEET',
    accentColor: '#0F766E',
    registerEndpoint: '/delivery/register',
    uploadEndpoint: '/delivery/me/documents',
    partnerProgram: 'rider',
    vehicleOptions: [
      { value: 'bike', label: 'Motorbike (Two-Wheeler)' },
      { value: 'scooter', label: 'Scooter / EV' },
      { value: 'bicycle', label: 'Bicycle' },
      { value: 'three_wheeler', label: 'Auto (3-Wheeler)' },
      { value: 'car', label: 'Car' },
      { value: 'van', label: 'Delivery Van' },
    ],
    defaultVehicle: 'bike',
    showModelField: false,
    showPermitField: false,
    requireDl: false,
    areaLabel: 'Preferred Delivery Pincodes (comma separated)',
    areaPlaceholder: '560001, 560002, 560034',
    postTitle: 'E-Shopy Rider Application Submitted',
    postNote: 'Upload your KYC photos below so Admin can activate your Rider ID in Partner Accounts.',
    showRiderAppLinks: true,
  },
  vaygo: {
    title: 'E-Shopy VayGo Partner Registration',
    subtitle: 'On-demand parcel, gift, and commercial goods transport — Two-Wheeler to Mini Truck.',
    badgeText: 'VAYGO LOGISTICS',
    accentColor: '#FF7900',
    registerEndpoint: '/delivery/register',
    uploadEndpoint: '/delivery/me/documents',
    partnerProgram: 'vaygo',
    vehicleOptions: [
      { value: 'bike', label: 'Two-Wheeler (Bike / Express)' },
      { value: 'scooter', label: 'Scooter / EV Two-Wheeler' },
      { value: 'three_wheeler', label: 'Auto (3-Wheeler Cargo)' },
      { value: 'car', label: 'Car (Sedan / Hatchback)' },
      { value: 'van', label: 'Delivery Van (Up to 500 kg)' },
      { value: 'mini_truck', label: 'Mini Truck / Tempo (Up to 1000 kg)' },
    ],
    defaultVehicle: 'three_wheeler',
    showModelField: true,
    showPermitField: true,
    requireDl: true,
    areaLabel: 'Preferred Operating Pincodes (comma separated)',
    areaPlaceholder: '560001, 560034, 560100',
    postTitle: 'E-Shopy VayGo Partner Application Submitted',
    postNote:
      'Upload KYC docs below. Once activated in Admin Partner Accounts, sign in on E-Shopy Rider App to accept VayGo trips.',
    showRiderAppLinks: true,
  },
  taxi: {
    title: 'ODOO Taxi Partner Registration',
    subtitle: 'Join the ODOO Taxi passenger fleet for city cab rides, airport drops, and auto trips.',
    badgeText: 'PASSENGER MOBILITY',
    accentColor: '#CA8A04',
    registerEndpoint: '/taxi-partners/register',
    uploadEndpoint: '/taxi-partners/me/documents',
    vehicleOptions: [
      { value: 'auto', label: 'Auto Rickshaw' },
      { value: 'bike_taxi', label: 'Bike Taxi' },
      { value: 'hatchback', label: 'Cab — Hatchback (Mini)' },
      { value: 'sedan', label: 'Cab — Sedan (Prime)' },
      { value: 'suv', label: 'Cab — SUV (6–7 Seater)' },
      { value: 'luxury', label: 'Cab — Executive / Luxury' },
    ],
    defaultVehicle: 'sedan',
    showModelField: true,
    showPermitField: true,
    requireDl: true,
    areaLabel: 'Operating City Zones / Hubs (comma separated)',
    areaPlaceholder: 'Airport, MG Road, Indiranagar, Electronic City',
    postTitle: 'ODOO Taxi Partner Application Submitted',
    postNote: 'Upload your driving license, RC, and ID proof below for Admin verification & activation.',
    showRiderAppLinks: false,
  },
};

type KycDocKey =
  | 'drivingLicenseUrl'
  | 'vehicleRcUrl'
  | 'idProofUrl'
  | 'profilePhotoUrl'
  | 'permitUrl';

interface RegisteredPartnerResult {
  partnerId: string;
  name: string;
  mobileNumber: string;
  vehicleType: string;
  vehicleNumber: string;
  status: string;
  kycStatus?: string;
  kycDocuments?: Record<string, string | undefined>;
}

function getErrorMessage(err: unknown, fallback: string): string {
  const axiosErr = err as { response?: { data?: { error?: { message?: string }; message?: string } } };
  return (
    axiosErr.response?.data?.error?.message ||
    axiosErr.response?.data?.message ||
    fallback
  );
}

interface FleetPartnerFormProps {
  kind: FleetPartnerKind;
  releaseInfo?: DeliveryAppReleaseInfo | null;
  embedded?: boolean;
}

export default function FleetPartnerForm({ kind, releaseInfo, embedded = false }: FleetPartnerFormProps) {
  const theme = useTheme();
  const isLight = theme.palette.mode === 'light';
  const cfg = FLEET_CONFIG[kind];

  const [name, setName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [vehicleType, setVehicleType] = useState(cfg.defaultVehicle);
  const [vehicleModel, setVehicleModel] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [drivingLicenseNumber, setDrivingLicenseNumber] = useState('');
  const [commercialPermitNumber, setCommercialPermitNumber] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');
  const [serviceZones, setServiceZones] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [registrationToken, setRegistrationToken] = useState<string | null>(null);
  const [registeredPartner, setRegisteredPartner] = useState<RegisteredPartnerResult | null>(null);
  const [uploadingField, setUploadingField] = useState<KycDocKey | null>(null);
  const [kycNotice, setKycNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const isBicycle = kind === 'rider' && vehicleType === 'bicycle';

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleCaptureGps = () => {
    setFormError(null);
    if (!navigator.geolocation) {
      setFormError('Geolocation is not supported on this device.');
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
        setFormError('Could not retrieve GPS location. You can still submit without coordinates.');
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const errors: Record<string, string> = {};
    const digits = mobileNumber.replace(/\D/g, '').slice(-10);
    const resolvedVehicleNumber =
      vehicleNumber.trim().toUpperCase() || (isBicycle ? 'BICYCLE' : '');

    if (name.trim().length < 2) errors.name = 'Full name must be at least 2 characters.';
    if (digits.length !== 10) errors.mobileNumber = 'Enter a valid 10-digit mobile number.';
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = 'Enter a valid email address.';
    }
    if (password.length < 6) errors.password = 'Password must be at least 6 characters.';
    if (!isBicycle && resolvedVehicleNumber.length < 3) {
      errors.vehicleNumber = 'Vehicle registration number is required.';
    }
    if (cfg.showModelField && vehicleModel.trim().length < 2) {
      errors.vehicleModel = 'Enter vehicle make & model (e.g., Bajaj RE, Swift Dzire).';
    }
    if (cfg.requireDl && drivingLicenseNumber.trim().length < 4) {
      errors.drivingLicenseNumber = 'Driving license number is required.';
    }
    if (!city.trim()) errors.city = 'City is required.';
    if (!stateName.trim()) errors.state = 'State is required.';
    if (pincode.trim().length !== 6) errors.pincode = 'Enter a valid 6-digit pincode.';

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        mobileNumber: digits,
        email: email.trim() || undefined,
        password,
        vehicleType,
        vehicleNumber: resolvedVehicleNumber,
        drivingLicenseNumber: drivingLicenseNumber.trim().toUpperCase() || undefined,
        city: city.trim(),
        state: stateName.trim(),
        pincode: pincode.trim(),
        lat: coords?.lat,
        lng: coords?.lng,
      };

      if (cfg.partnerProgram) {
        payload.partnerProgram = cfg.partnerProgram;
        payload.servicePincodes = serviceZones;
      } else {
        payload.serviceAreas = serviceZones;
      }

      if (vehicleModel.trim()) payload.vehicleModel = vehicleModel.trim();
      if (commercialPermitNumber.trim()) {
        payload.commercialPermitNumber = commercialPermitNumber.trim().toUpperCase();
      }

      const resp = await partnerApi.post(cfg.registerEndpoint, payload);
      if (resp.data?.success && resp.data?.data) {
        setRegistrationToken(resp.data.data.accessToken || null);
        setRegisteredPartner(resp.data.data.partner);
        setKycNotice(null);
      }
    } catch (err) {
      setFormError(getErrorMessage(err, 'Registration failed. Please review your details.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUploadDoc = async (docType: KycDocKey, file?: File) => {
    if (!file || !registrationToken) return;
    setUploadingField(docType);
    setKycNotice(null);
    try {
      const formData = new FormData();
      formData.append('docType', docType);
      formData.append('file', file);
      const resp = await partnerApi.post(cfg.uploadEndpoint, formData, {
        headers: {
          Authorization: `Bearer ${registrationToken}`,
          'Content-Type': 'multipart/form-data',
        },
      });
      if (resp.data?.success && resp.data?.data?.partner) {
        setRegisteredPartner(resp.data.data.partner);
        setKycNotice({ type: 'success', text: 'Document uploaded and attached to your application.' });
      }
    } catch (err) {
      setKycNotice({
        type: 'error',
        text: getErrorMessage(err, 'Document upload failed. Try a smaller image file.'),
      });
    } finally {
      setUploadingField(null);
    }
  };

  const handleReset = () => {
    setRegisteredPartner(null);
    setRegistrationToken(null);
    setKycNotice(null);
    setFormError(null);
    setFieldErrors({});
    setName('');
    setMobileNumber('');
    setEmail('');
    setPassword('');
    setVehicleModel('');
    setVehicleNumber('');
    setDrivingLicenseNumber('');
    setCommercialPermitNumber('');
    setCity('');
    setStateName('');
    setPincode('');
    setServiceZones('');
    setCoords(null);
  };

  const docRows: Array<{ key: KycDocKey; label: string; hint: string }> = isBicycle
    ? [
        { key: 'idProofUrl', label: 'Government ID Proof', hint: 'Aadhaar, PAN, or Voter ID' },
        { key: 'profilePhotoUrl', label: 'Partner Photo', hint: 'Clear front-facing photo' },
      ]
    : [
        { key: 'drivingLicenseUrl', label: 'Driving License Photo', hint: 'Front side showing DL number & validity' },
        { key: 'vehicleRcUrl', label: 'Vehicle RC Photo', hint: 'Registration certificate matching plate number' },
        { key: 'idProofUrl', label: 'Government ID Proof', hint: 'Aadhaar, PAN, or Voter ID' },
        { key: 'profilePhotoUrl', label: 'Partner Photo', hint: 'Clear front-facing photo' },
        ...(kind === 'taxi'
          ? [{ key: 'permitUrl' as KycDocKey, label: 'Commercial Permit / Badge (Optional)', hint: 'Yellow-board permit or taxi badge' }]
          : []),
      ];

  const surfaceBg = isLight ? '#FFFFFF' : '#111827';
  const hairline = isLight ? '#E2E8F0' : 'rgba(255,255,255,0.1)';
  const apkDownloadHref = releaseInfo?.apkUrl?.trim() || DEFAULT_R2_APK_URL;

  if (registeredPartner) {
    return (
      <Paper
        elevation={0}
        sx={
          embedded
            ? { p: 0, bgcolor: 'transparent' }
            : { p: { xs: 2.25, sm: 3.5 }, borderRadius: '10px', border: `1px solid ${hairline}`, bgcolor: surfaceBg }
        }
      >
        <Stack spacing={2.5}>
          <Paper
            elevation={0}
            sx={{
              p: 2.25,
              borderRadius: '8px',
              border: '1.5px solid #10B981',
              bgcolor: isLight ? '#ECFDF5' : 'rgba(16, 185, 129, 0.1)',
            }}
          >
            <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1.5} alignItems={{ sm: 'center' }}>
              <Box>
                <Typography variant="overline" sx={{ color: '#047857', fontWeight: 800, display: 'block', lineHeight: 1.2 }}>
                  PARTNER CREDENTIAL PASS
                </Typography>
                <Typography variant="h6" fontWeight={900} sx={{ mt: 0.25 }}>
                  {cfg.postTitle}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.4 }}>
                  Partner ID:{' '}
                  <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 800, color: 'text.primary' }}>
                    {registeredPartner.partnerId}
                  </Box>{' '}
                  · {registeredPartner.name} · +91 {registeredPartner.mobileNumber}
                </Typography>
              </Box>
              <Chip
                size="small"
                color="warning"
                label="PENDING ADMIN ACTIVATION"
                sx={{ fontWeight: 800, alignSelf: { xs: 'flex-start', sm: 'center' } }}
              />
            </Stack>
          </Paper>

          <Typography variant="body2" color="text.secondary">
            {cfg.postNote}
          </Typography>

          {kycNotice && (
            <Alert severity={kycNotice.type} onClose={() => setKycNotice(null)} sx={{ borderRadius: '8px' }}>
              {kycNotice.text}
            </Alert>
          )}

          <Box>
            <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.5 }}>
              Upload KYC Documents
            </Typography>
            <Grid container spacing={1.5}>
              {docRows.map((doc) => {
                const uploadedUrl = registeredPartner.kycDocuments?.[doc.key];
                const isUploading = uploadingField === doc.key;
                return (
                  <Grid item xs={12} sm={6} key={doc.key}>
                    <Paper
                      elevation={0}
                      sx={{
                        p: 1.5,
                        borderRadius: '8px',
                        border: `1px solid ${uploadedUrl ? '#10B981' : hairline}`,
                        bgcolor: isLight ? '#F8FAFC' : 'rgba(255,255,255,0.03)',
                      }}
                    >
                      <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1} sx={{ mb: 1 }}>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="body2" fontWeight={800}>
                            {doc.label}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {doc.hint}
                          </Typography>
                        </Box>
                        {uploadedUrl && <CheckIcon color="success" fontSize="small" />}
                      </Stack>
                      <Button
                        component="label"
                        size="small"
                        variant={uploadedUrl ? 'outlined' : 'contained'}
                        fullWidth
                        disabled={isUploading}
                        startIcon={isUploading ? <CircularProgress size={14} color="inherit" /> : <UploadIcon />}
                        sx={{
                          fontWeight: 700,
                          textTransform: 'none',
                          bgcolor: uploadedUrl ? undefined : '#FF7900',
                          '&:hover': { bgcolor: uploadedUrl ? undefined : '#E85D04' },
                        }}
                      >
                        {isUploading ? 'Uploading...' : uploadedUrl ? 'Replace Photo' : 'Upload Photo'}
                        <input
                          hidden
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleUploadDoc(doc.key, e.target.files?.[0])}
                        />
                      </Button>
                    </Paper>
                  </Grid>
                );
              })}
            </Grid>
          </Box>

          <Divider />

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} justifyContent="space-between">
            {cfg.showRiderAppLinks && (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25}>
                <Button
                  variant="contained"
                  startIcon={<DownloadIcon />}
                  onClick={() => window.open(apkDownloadHref, '_blank', 'noopener,noreferrer')}
                  sx={{ bgcolor: '#172B30', fontWeight: 700, textTransform: 'none', '&:hover': { bgcolor: '#0E1C20' } }}
                >
                  {releaseInfo?.versionName ? `Download Rider APK (v${releaseInfo.versionName})` : 'Download Rider APK'}
                </Button>
                <Button
                  variant="outlined"
                  component="a"
                  href={DELIVERY_PORTAL_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  endIcon={<OpenIcon fontSize="small" />}
                  sx={{ fontWeight: 700, textTransform: 'none' }}
                >
                  Rider Portal (delivery.eshopy.biz)
                </Button>
              </Stack>
            )}
            <Button variant="text" onClick={handleReset} sx={{ fontWeight: 700, textTransform: 'none' }}>
              Register Another Partner
            </Button>
          </Stack>
        </Stack>
      </Paper>
    );
  }

  return (
    <Paper
      elevation={0}
      sx={
        embedded
          ? { p: 0, bgcolor: 'transparent' }
          : { p: { xs: 2.25, sm: 3.5 }, borderRadius: '10px', border: `1px solid ${hairline}`, bgcolor: surfaceBg }
      }
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        {!embedded && (
        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 1.5,
            pb: 2,
            mb: 2.5,
            borderBottom: `1px solid ${hairline}`,
          }}
        >
          <Box>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
              <Chip
                size="small"
                label={cfg.badgeText}
                sx={{
                  height: 22,
                  fontSize: '0.66rem',
                  fontWeight: 800,
                  bgcolor: `${cfg.accentColor}1A`,
                  color: cfg.accentColor,
                  border: `1px solid ${cfg.accentColor}44`,
                }}
              />
              <Typography variant="h6" fontWeight={900} sx={{ fontSize: { xs: '1.05rem', sm: '1.2rem' } }}>
                {cfg.title}
              </Typography>
            </Stack>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.4 }}>
              {cfg.subtitle}
            </Typography>
          </Box>
          {cfg.showRiderAppLinks && (
            <Typography variant="caption" color="text.secondary">
              Already active?{' '}
              <Box
                component="a"
                href={DELIVERY_PORTAL_URL}
                target="_blank"
                rel="noopener noreferrer"
                sx={{ color: '#FF7900', fontWeight: 700, textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
              >
                Sign in at delivery.eshopy.biz
              </Box>
            </Typography>
          )}
        </Box>
        )}

        {formError && (
          <Alert severity="error" sx={{ mb: 2.5, borderRadius: '8px' }}>
            {formError}
          </Alert>
        )}

        <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.5 }}>
          1. Partner Account Details
        </Typography>
        <Grid container spacing={2} sx={{ mb: 3 }}>
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              required
              size="small"
              label="Full Name"
              value={name}
              error={Boolean(fieldErrors.name)}
              helperText={fieldErrors.name}
              onChange={(e) => {
                clearFieldError('name');
                setName(e.target.value);
              }}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              required
              size="small"
              label="Mobile Number"
              placeholder="10-digit mobile"
              value={mobileNumber}
              error={Boolean(fieldErrors.mobileNumber)}
              helperText={fieldErrors.mobileNumber}
              onChange={(e) => {
                clearFieldError('mobileNumber');
                setMobileNumber(e.target.value.replace(/\D/g, '').slice(0, 10));
              }}
              inputProps={{ maxLength: 10, inputMode: 'numeric' }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Typography variant="body2" fontWeight={700} color="text.secondary">
                      +91
                    </Typography>
                  </InputAdornment>
                ),
              }}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              size="small"
              type="email"
              label="Email (Optional)"
              value={email}
              error={Boolean(fieldErrors.email)}
              helperText={fieldErrors.email}
              onChange={(e) => {
                clearFieldError('email');
                setEmail(e.target.value);
              }}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              required
              size="small"
              type={showPassword ? 'text' : 'password'}
              label="Password (min 6 chars)"
              value={password}
              error={Boolean(fieldErrors.password)}
              helperText={fieldErrors.password}
              onChange={(e) => {
                clearFieldError('password');
                setPassword(e.target.value);
              }}
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />
          </Grid>
        </Grid>

        <Divider sx={{ my: 2.5 }} />

        <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.5 }}>
          2. Vehicle &amp; License Credentials
        </Typography>
        <Grid container spacing={2} sx={{ mb: 3 }}>
          <Grid item xs={12} sm={6}>
            <TextField
              select
              fullWidth
              required
              size="small"
              label="Vehicle Type"
              value={vehicleType}
              onChange={(e) => setVehicleType(e.target.value)}
            >
              {cfg.vehicleOptions.map((opt) => (
                <MenuItem key={opt.value} value={opt.value}>
                  {opt.label}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          {cfg.showModelField && (
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                required
                size="small"
                label="Vehicle Make & Model"
                placeholder={kind === 'taxi' ? 'e.g., Swift Dzire, Bajaj RE' : 'e.g., Tata Ace, Activa 6G'}
                value={vehicleModel}
                error={Boolean(fieldErrors.vehicleModel)}
                helperText={fieldErrors.vehicleModel}
                onChange={(e) => {
                  clearFieldError('vehicleModel');
                  setVehicleModel(e.target.value);
                }}
              />
            </Grid>
          )}
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              required={!isBicycle}
              size="small"
              label={isBicycle ? 'Bicycle / Frame Tag (Optional)' : 'Vehicle Registration Number'}
              placeholder={isBicycle ? 'BICYCLE' : 'KA01AB1234'}
              value={vehicleNumber}
              error={Boolean(fieldErrors.vehicleNumber)}
              helperText={fieldErrors.vehicleNumber}
              onChange={(e) => {
                clearFieldError('vehicleNumber');
                setVehicleNumber(e.target.value.toUpperCase());
              }}
            />
          </Grid>
          <Grid item xs={12} sm={cfg.showPermitField ? 6 : 6}>
            <TextField
              fullWidth
              required={cfg.requireDl}
              size="small"
              label={isBicycle ? 'Driving License Number (Optional)' : 'Driving License Number'}
              placeholder="DL-XXXXXXXXXXXX"
              value={drivingLicenseNumber}
              error={Boolean(fieldErrors.drivingLicenseNumber)}
              helperText={fieldErrors.drivingLicenseNumber}
              onChange={(e) => {
                clearFieldError('drivingLicenseNumber');
                setDrivingLicenseNumber(e.target.value.toUpperCase());
              }}
            />
          </Grid>
          {cfg.showPermitField && (
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                size="small"
                label="Commercial Permit / Badge Number (Optional)"
                placeholder="Yellow-board / commercial permit ID"
                value={commercialPermitNumber}
                onChange={(e) => setCommercialPermitNumber(e.target.value.toUpperCase())}
              />
            </Grid>
          )}
        </Grid>

        <Divider sx={{ my: 2.5 }} />

        <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.5 }}>
          3. Base City &amp; Operating Zone
        </Typography>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={4}>
            <TextField
              fullWidth
              required
              size="small"
              label="City"
              value={city}
              error={Boolean(fieldErrors.city)}
              helperText={fieldErrors.city}
              onChange={(e) => {
                clearFieldError('city');
                setCity(e.target.value);
              }}
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              fullWidth
              required
              size="small"
              label="State"
              value={stateName}
              error={Boolean(fieldErrors.state)}
              helperText={fieldErrors.state}
              onChange={(e) => {
                clearFieldError('state');
                setStateName(e.target.value);
              }}
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              fullWidth
              required
              size="small"
              label="Base Pincode"
              value={pincode}
              error={Boolean(fieldErrors.pincode)}
              helperText={fieldErrors.pincode}
              onChange={(e) => {
                clearFieldError('pincode');
                setPincode(e.target.value.replace(/\D/g, '').slice(0, 6));
              }}
              inputProps={{ maxLength: 6, inputMode: 'numeric' }}
            />
          </Grid>
          <Grid item xs={12}>
            <TextField
              fullWidth
              size="small"
              label={cfg.areaLabel}
              placeholder={cfg.areaPlaceholder}
              value={serviceZones}
              onChange={(e) => setServiceZones(e.target.value)}
            />
          </Grid>
          <Grid item xs={12}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} justifyContent="space-between">
              <Button
                type="button"
                variant="outlined"
                size="small"
                startIcon={isLocating ? <CircularProgress size={14} /> : <GpsIcon />}
                disabled={isLocating}
                onClick={handleCaptureGps}
                sx={{ textTransform: 'none', fontWeight: 700, alignSelf: 'flex-start' }}
              >
                {coords ? `GPS Captured (${coords.lat}, ${coords.lng})` : 'Capture Current GPS Coordinates'}
              </Button>
              <Button
                type="submit"
                variant="contained"
                size="large"
                disabled={isSubmitting}
                sx={{
                  bgcolor: '#FF7900',
                  color: '#FFFFFF',
                  fontWeight: 800,
                  px: 3.5,
                  py: 1.2,
                  borderRadius: '8px',
                  textTransform: 'none',
                  '&:hover': { bgcolor: '#E85D04' },
                }}
              >
                {isSubmitting ? 'Submitting Application...' : 'Submit Partner Application'}
              </Button>
            </Stack>
          </Grid>
        </Grid>
      </Box>
    </Paper>
  );
}
