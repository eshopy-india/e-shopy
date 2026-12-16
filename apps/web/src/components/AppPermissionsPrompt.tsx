import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  Stack,
  Typography,
} from '@mui/material';
import {
  CheckCircle as GrantedIcon,
  LocationOn as LocationIcon,
  NotificationsActive as NotificationIcon,
  Settings as SettingsIcon,
} from '@mui/icons-material';
import { isNativeApp } from '../utils/platform';
import {
  checkNativePermissions,
  openDeviceAppSettings,
  openDeviceLocationSettings,
  requestCoreAppPermissions,
  type StorefrontPermissionsReport,
} from '../utils/permissions';

const SESSION_DISMISS_KEY = 'eshopy_native_perm_prompt_dismissed_v1';

export default function AppPermissionsPrompt() {
  const native = isNativeApp();
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<StorefrontPermissionsReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [awaitingSettings, setAwaitingSettings] = useState(false);
  const [deniedHint, setDeniedHint] = useState<string | null>(null);

  const evaluatePermissions = useCallback(async (showIfPending: boolean) => {
    if (!native) return;
    const latest = await checkNativePermissions();
    if (!latest) return;
    setReport(latest);

    const needsLocation = latest.gps !== 'granted' || !latest.gpsEnabled;
    if (!needsLocation) {
      setOpen(false);
      setDeniedHint(null);
      return;
    }

    if (showIfPending && sessionStorage.getItem(SESSION_DISMISS_KEY) !== '1') {
      setOpen(true);
    }
  }, [native]);

  useEffect(() => {
    if (!native) return;
    const timer = window.setTimeout(() => {
      void evaluatePermissions(true);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [native, evaluatePermissions]);

  // Re-check automatically when returning from Android Settings
  useEffect(() => {
    if (!native || !awaitingSettings) return;
    const handleResume = () => {
      if (document.visibilityState === 'hidden') return;
      setAwaitingSettings(false);
      void evaluatePermissions(false);
    };
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleResume);
    return () => {
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [native, awaitingSettings, evaluatePermissions]);

  if (!native || !open || !report) return null;

  const locationGranted = report.gps === 'granted';
  const gpsOn = report.gpsEnabled;
  const notifGranted = report.notifications === 'granted';

  const handleAllow = async () => {
    setBusy(true);
    setDeniedHint(null);
    try {
      if (locationGranted && !gpsOn) {
        setAwaitingSettings(true);
        await openDeviceLocationSettings();
        return;
      }
      const next = await requestCoreAppPermissions();
      if (next) {
        setReport(next);
        if (next.gps === 'granted' && next.gpsEnabled) {
          setOpen(false);
          return;
        }
        if (next.gps === 'granted' && !next.gpsEnabled) {
          setDeniedHint('Location permission granted! Turn on your phone GPS toggle to continue.');
          return;
        }
        setDeniedHint(
          'Location permission was not granted. You can allow it in App Settings or anytime you open the map.',
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSettings = async () => {
    setAwaitingSettings(true);
    if (locationGranted && !gpsOn) {
      await openDeviceLocationSettings();
    } else {
      await openDeviceAppSettings();
    }
  };

  const handleSkip = () => {
    sessionStorage.setItem(SESSION_DISMISS_KEY, '1');
    setOpen(false);
  };

  return (
    <Dialog open={open} onClose={handleSkip} fullWidth maxWidth="xs">
      <Box sx={{ p: 2.5 }}>
        <Box
          sx={{
            width: 38,
            height: 4,
            borderRadius: 999,
            bgcolor: '#CBD5E1',
            mx: 'auto',
            mb: 1.75,
          }}
        />
        <Typography variant="h6" fontWeight={800} sx={{ mb: 0.5 }}>
          Enable Map &amp; App Permissions
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          E-Shopy uses your location for interactive pickup/drop maps, accurate delivery addresses, and nearby Carrier riders.
        </Typography>

        <Stack spacing={1.25} sx={{ mb: 2 }}>
          <Stack
            direction="row"
            spacing={1.25}
            alignItems="center"
            justifyContent="space-between"
            sx={{ p: 1.25, borderRadius: '8px', border: '1px solid #E5E7EB' }}
          >
            <Stack direction="row" spacing={1.25} alignItems="center">
              <LocationIcon sx={{ color: '#FF7900' }} />
              <Box>
                <Typography variant="subtitle2" fontWeight={800}>
                  Map &amp; GPS Location
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Required for Pin on Map &amp; Carrier pickup
                </Typography>
              </Box>
            </Stack>
            <Chip
              size="small"
              icon={locationGranted && gpsOn ? <GrantedIcon /> : undefined}
              label={locationGranted && gpsOn ? 'Allowed' : !locationGranted ? 'Needed' : 'GPS Off'}
              color={locationGranted && gpsOn ? 'success' : 'warning'}
              sx={{ fontWeight: 700 }}
            />
          </Stack>

          <Stack
            direction="row"
            spacing={1.25}
            alignItems="center"
            justifyContent="space-between"
            sx={{ p: 1.25, borderRadius: '8px', border: '1px solid #E5E7EB' }}
          >
            <Stack direction="row" spacing={1.25} alignItems="center">
              <NotificationIcon sx={{ color: '#0EA5E9' }} />
              <Box>
                <Typography variant="subtitle2" fontWeight={800}>
                  Order &amp; Carrier Alerts
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Live rider arrival and dispatch status updates
                </Typography>
              </Box>
            </Stack>
            <Chip
              size="small"
              icon={notifGranted ? <GrantedIcon /> : undefined}
              label={notifGranted ? 'Allowed' : 'Optional'}
              color={notifGranted ? 'success' : 'default'}
              sx={{ fontWeight: 700 }}
            />
          </Stack>
        </Stack>

        {deniedHint && (
          <Alert severity="warning" sx={{ mb: 1.75, borderRadius: '8px' }}>
            {deniedHint}
          </Alert>
        )}

        <Stack spacing={1}>
          <Button
            fullWidth
            variant="contained"
            disabled={busy}
            onClick={() => void handleAllow()}
            startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <LocationIcon />}
            sx={{ py: 1.2, fontWeight: 800 }}
          >
            {busy
              ? 'Requesting...'
              : locationGranted && !gpsOn
                ? 'Turn On Device GPS'
                : 'Allow Map Permission'}
          </Button>

          {deniedHint && (
            <Button
              fullWidth
              variant="outlined"
              startIcon={<SettingsIcon />}
              onClick={() => void handleOpenSettings()}
              sx={{ fontWeight: 700 }}
            >
              Open App Settings
            </Button>
          )}

          <Button fullWidth color="inherit" onClick={handleSkip} sx={{ fontWeight: 700 }}>
            Not Now
          </Button>
        </Stack>
      </Box>
    </Dialog>
  );
}
