import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate, Link as RouterLink } from 'react-router';
import ErrorBoundary from '../components/ErrorBoundary';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  Alert,
  AppBar,
  Avatar,
  Badge,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Paper,
  Stack,
  Switch,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import {
  AccountBalanceWallet as EarningsIcon,
  Android as AndroidIcon,
  DirectionsBike as ActiveTripIcon,
  Download as DownloadIcon,
  GpsOff as GpsOffIcon,
  Inventory2 as OrdersIcon,
  Logout as LogoutIcon,
  Person as ProfileIcon,
  SupportAgent as SupportIcon,
  SystemUpdateAlt as UpdateIcon,
  VerifiedUser as KycIcon,
  WifiOff as OfflineIcon,
} from '@mui/icons-material';
import type { DeliveryAssignment, DeliveryPartnerProfile } from '@ornate/types';
import api from '../api/client';
import { useDeliveryAuthStore } from '../store/auth.store';
import { DELIVERY_FEATURE_FLAGS } from '../config/featureFlags';
import { useGeolocationSync } from '../hooks/useGeolocationSync';
import { useAppReleaseUpdater } from '../hooks/useAppReleaseUpdater';
import { getSignOutBlockReason, useDeliverySignOut } from '../hooks/useDeliverySignOut';
import DeliveryPendingActivationView from '../components/auth/DeliveryPendingActivationView';
import PullToRefreshContainer from '../components/common/PullToRefreshContainer';
import RiderPermissionsGate from '../components/permissions/RiderPermissionsGate';
import AppUpdateDialog from '../components/updates/AppUpdateDialog';
import {
  checkAllNativePermissions,
  consumePendingNativeLaunchRoute,
  consumeSelfRejectedAssignment,
  isAllNativePermissionsGranted,
  openDeviceLocationSettings,
  resolveNextPendingAlert,
  startNativeOrderMonitor,
  startOrderCancelledAlert,
  stopNativeOrderMonitor,
  stopOrderBellAlert,
  stopOrderCancelledAlert,
  subscribeNativeLaunchRoute,
  type NativePermissionsReport,
} from '../utils/orderAlertAudio';

const DRAWER_WIDTH = 250;

const NAV_ITEMS = [
  { label: 'Orders', path: '/', icon: <OrdersIcon /> },
  { label: 'Active Trip', path: '/active', icon: <ActiveTripIcon /> },
  ...(DELIVERY_FEATURE_FLAGS.earnings
    ? [{ label: 'Earnings', path: '/earnings', icon: <EarningsIcon /> }]
    : []),
  { label: 'Profile', path: '/profile', icon: <ProfileIcon /> },
];

export default function DeliveryLayout() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { partner, isAuthenticated, updatePartnerProfile } = useDeliveryAuthStore();
  const { attemptSignOut, isSigningOut, signOutError, clearSignOutError } = useDeliverySignOut();
  const { token, refreshToken } = useDeliveryAuthStore();
  const [isTogglingDuty, setIsTogglingDuty] = useState(false);
  const [dutyError, setDutyError] = useState<string | null>(null);
  const [apkInfoDialogOpen, setApkInfoDialogOpen] = useState(false);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [isOnlineNet, setIsOnlineNet] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [permissionsReport, setPermissionsReport] = useState<NativePermissionsReport | null>(null);
  const [permissionsChecked, setPermissionsChecked] = useState(!Capacitor.isNativePlatform());
  const promptedAssignmentIdsRef = useRef<Set<string>>(new Set());
  const autoResumedTripIdRef = useRef<string | null>(null);
  const knownActiveAssignmentsRef = useRef<Map<string, { orderNumber: string; status: string }>>(new Map());
  const hasSeededActiveRef = useRef(false);
  const [cancelledOrderAlert, setCancelledOrderAlert] = useState<{
    id: string;
    orderNumber: string;
    reason?: string;
  } | null>(null);

  const isIncomingOrderRoute = location.pathname.startsWith('/incoming-order/');
  const isNative = Capacitor.isNativePlatform();
  const canAutoApplyOta =
    partner?.availabilityStatus !== 'on_delivery' && !isIncomingOrderRoute;
  const updater = useAppReleaseUpdater({ canAutoApplyOta });

  const refreshNativePermissions = useCallback(async (): Promise<NativePermissionsReport | null> => {
    if (!isNative) {
      setPermissionsChecked(true);
      return null;
    }
    const nextReport = await checkAllNativePermissions();
    if (nextReport) {
      setPermissionsReport(nextReport);
    }
    setPermissionsChecked(true);
    return nextReport;
  }, [isNative]);

  const currentPartnerId = partner?.partnerId || partner?.id || null;
  const isAccountApproved = Boolean(partner && partner.status === 'active' && partner.isActive);

  // Keep partner profile (status, kycStatus, cashInHand) synced live from auth-service
  const { data: livePartner } = useQuery<DeliveryPartnerProfile | null>({
    queryKey: ['delivery-me', currentPartnerId],
    queryFn: async () => {
      const resp = await api.get('/delivery/me');
      return resp.data?.data || null;
    },
    enabled: isAuthenticated && Boolean(currentPartnerId),
    refetchInterval: 30_000,
  });

  useEffect(() => {
    if (livePartner && (!currentPartnerId || livePartner.partnerId === currentPartnerId)) {
      updatePartnerProfile(livePartner);
    }
  }, [livePartner, currentPartnerId, updatePartnerProfile]);

  const {
    data: activeAssignments = [],
    isError: isAssignmentsError,
  } = useQuery<DeliveryAssignment[]>({
    queryKey: ['delivery-active-assignments', currentPartnerId],
    queryFn: async () => {
      const resp = await api.get('/delivery/assignments?scope=active');
      return resp.data?.data?.items || [];
    },
    enabled: isAuthenticated && isAccountApproved,
    refetchInterval: 5_000,
    placeholderData: (prev) => prev,
  });

  const primaryActiveAssignment = activeAssignments?.[0];
  const needsMandatoryPermissions =
    isNative && permissionsReport !== null && !isAllNativePermissionsGranted(permissionsReport);
  const geo = useGeolocationSync(primaryActiveAssignment?.id || null, {
    deferPermissionPrompt: isNative && (!permissionsChecked || needsMandatoryPermissions),
  });

  const { data: supportSummary } = useQuery<{ unreadCount: number; activeCount: number }>({
    queryKey: ['delivery-support-summary', currentPartnerId],
    queryFn: async () => {
      const resp = await api.get('/delivery/support');
      return {
        unreadCount: Number(resp.data?.data?.unreadCount || 0),
        activeCount: Number(resp.data?.data?.activeCount || 0),
      };
    },
    enabled: isAuthenticated && isAccountApproved && DELIVERY_FEATURE_FLAGS.support,
    refetchInterval: 45_000,
  });

  const handleEnableGps = useCallback(async () => {
    geo.pingNow();
    if (isNative) {
      const report = await checkAllNativePermissions().catch(() => null);
      if (report) {
        setPermissionsReport(report);
        if (!report.gpsEnabled) {
          await openDeviceLocationSettings();
        }
      }
    }
  }, [geo, isNative]);

  const isKycVerified = partner?.kycStatus === 'verified';
  const isFullyVerified =
    partner?.status === 'active' && Boolean(partner?.isActive) && isKycVerified;
  const isOnDuty =
    partner?.availabilityStatus === 'online' || partner?.availabilityStatus === 'on_delivery';

  useEffect(() => {
    if (!isAuthenticated || !isAccountApproved) return;
    refreshNativePermissions();

    if (!isNative) return;

    consumePendingNativeLaunchRoute().then((route) => {
      if (route) {
        navigate(route, { replace: true });
      }
    });

    const unsubLaunch = subscribeNativeLaunchRoute((route) => {
      navigate(route);
    });

    const handle = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        refreshNativePermissions();
        geo.pingNow();
        queryClient.invalidateQueries({ queryKey: ['delivery-active-assignments'] });
        consumePendingNativeLaunchRoute().then((route) => {
          if (route) {
            navigate(route, { replace: true });
          }
        });
      }
    });

    return () => {
      unsubLaunch();
      handle.then((h) => h.remove()).catch(() => undefined);
    };
  }, [isAuthenticated, isAccountApproved, isNative, queryClient, navigate, refreshNativePermissions]);

  useEffect(() => {
    if (!isNative) return;
    if (
      !isAuthenticated ||
      !token ||
      !isAccountApproved ||
      !isOnDuty ||
      !permissionsChecked ||
      needsMandatoryPermissions
    ) {
      stopNativeOrderMonitor().catch(() => undefined);
      return;
    }

    const gatewayBase = (import.meta.env.VITE_API_GATEWAY_URL || '').replace(/\/+$/, '');
    const fallbackGateway = (import.meta.env.VITE_API_FALLBACK_URL || '').replace(/\/+$/, '');
    const apiBaseUrl = gatewayBase ? `${gatewayBase}/api/v1` : '';
    const fallbackApiBaseUrl = fallbackGateway ? `${fallbackGateway}/api/v1` : '';
    if (apiBaseUrl || fallbackApiBaseUrl) {
      startNativeOrderMonitor({
        apiBaseUrl,
        fallbackApiBaseUrl,
        authToken: token,
        refreshToken: refreshToken || '',
        partnerId: partner?.partnerId || '',
      }).catch(() => undefined);
    }
  }, [
    isNative,
    isAuthenticated,
    token,
    refreshToken,
    isAccountApproved,
    partner?.partnerId,
    isOnDuty,
    permissionsChecked,
    needsMandatoryPermissions,
  ]);

  useEffect(() => {
    if (!isAuthenticated || !isAccountApproved || needsMandatoryPermissions) return;
    if (isIncomingOrderRoute) return;

    const nextPending = resolveNextPendingAlert(activeAssignments, promptedAssignmentIdsRef.current);
    if (!nextPending) return;

    promptedAssignmentIdsRef.current.add(nextPending.id);
    navigate(`/incoming-order/${nextPending.id}`);
  }, [activeAssignments, isAuthenticated, isAccountApproved, needsMandatoryPermissions, isIncomingOrderRoute, navigate]);

  // Auto-resume active ongoing delivery screen when landing on root feed after app open/relaunch
  useEffect(() => {
    const ongoingTrip = activeAssignments.find((a) => a.status !== 'assigned');
    if (!ongoingTrip) {
      autoResumedTripIdRef.current = null;
      return;
    }
    if (!isAuthenticated || !isAccountApproved || needsMandatoryPermissions) return;
    if (location.pathname !== '/') return;

    if (autoResumedTripIdRef.current !== ongoingTrip.id) {
      autoResumedTripIdRef.current = ongoingTrip.id;
      navigate(`/deliveries/${ongoingTrip.id}`, { replace: true });
    }
  }, [
    activeAssignments,
    isAuthenticated,
    isAccountApproved,
    needsMandatoryPermissions,
    location.pathname,
    navigate,
  ]);

  // Detect mid-trip or pending order cancellations and trigger 12s repeated order_cancel_sound.wav
  useEffect(() => {
    if (!isAuthenticated || !isAccountApproved) return;

    const currentIds = new Set(activeAssignments.map((a) => a.id));
    if (!hasSeededActiveRef.current) {
      hasSeededActiveRef.current = true;
      const seed = new Map<string, { orderNumber: string; status: string }>();
      for (const a of activeAssignments) {
        seed.set(a.id, { orderNumber: a.orderNumber, status: a.status });
      }
      knownActiveAssignmentsRef.current = seed;
      return;
    }

    const vanished: Array<{ id: string; orderNumber: string }> = [];
    for (const [id, meta] of knownActiveAssignmentsRef.current.entries()) {
      if (!currentIds.has(id) && !consumeSelfRejectedAssignment(id)) {
        vanished.push({ id, orderNumber: meta.orderNumber });
      }
    }

    const nextMap = new Map<string, { orderNumber: string; status: string }>();
    for (const a of activeAssignments) {
      nextMap.set(a.id, { orderNumber: a.orderNumber, status: a.status });
    }
    knownActiveAssignmentsRef.current = nextMap;

    if (vanished.length === 0) return;

    let cancelled = false;
    api
      .get('/delivery/assignments?scope=history')
      .then((resp) => {
        if (cancelled) return;
        const historyItems = (resp.data?.data?.items || []) as DeliveryAssignment[];
        const cancelledMatch = historyItems.find(
          (item) => item.status === 'cancelled' && vanished.some((v) => v.id === item.id),
        );
        if (cancelledMatch) {
          setCancelledOrderAlert({
            id: cancelledMatch.id,
            orderNumber: cancelledMatch.orderNumber,
            reason: cancelledMatch.failureReason,
          });
          startOrderCancelledAlert({
            assignmentId: cancelledMatch.id,
            orderNumber: cancelledMatch.orderNumber,
            reason: cancelledMatch.failureReason,
          });
          queryClient.invalidateQueries({ queryKey: ['delivery-me'] });
          queryClient.invalidateQueries({ queryKey: ['delivery-history-assignments'] });
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [activeAssignments, isAuthenticated, isAccountApproved, queryClient]);

  const invalidatePartnerState = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['delivery-me'] }),
      queryClient.invalidateQueries({ queryKey: ['delivery-active-assignments'] }),
      queryClient.invalidateQueries({ queryKey: ['delivery-available-orders'] }),
      queryClient.invalidateQueries({ queryKey: ['delivery-assignment-detail'] }),
      queryClient.invalidateQueries({ queryKey: ['delivery-history-assignments'] }),
      queryClient.invalidateQueries({ queryKey: ['delivery-earnings'] }),
    ]);
  };

  const handlePullRefresh = async () => {
    await Promise.all([invalidatePartnerState(), geo.pingNow(), refreshNativePermissions()]);
  };

  useEffect(() => {
    const onOnline = () => setIsOnlineNet(true);
    const onOffline = () => setIsOnlineNet(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (!partner || partner.status !== 'active' || !partner.isActive) {
    return <DeliveryPendingActivationView />;
  }

  const canToggleOnline =
    isFullyVerified && geo.isGpsReady && partner?.availabilityStatus !== 'on_delivery';

  const handleToggleDuty = async (checked: boolean) => {
    setDutyError(null);

    if (checked) {
      if (!isKycVerified) {
        setDutyError('Complete KYC document uploads and admin verification before going online.');
        return;
      }
      if (!geo.isGpsReady) {
        const freshCoords = await geo.pingNow();
        if (!freshCoords) {
          setDutyError('Live GPS is required to go online. Enable location services and retry.');
          return;
        }
      }
    }

    setIsTogglingDuty(true);
    try {
      const targetStatus = checked ? 'online' : 'offline';
      const coords = checked ? geo.coords || (await geo.pingNow()) : null;
      if (checked && !coords) {
        setDutyError('GPS fix could not be obtained. Cannot switch online while GPS is off.');
        return;
      }

      const resp = await api.patch('/delivery/me/availability', {
        availabilityStatus: targetStatus,
        lat: coords?.lat,
        lng: coords?.lng,
      });
      if (resp.data?.success && resp.data.data) {
        updatePartnerProfile(resp.data.data);
        if (!checked) {
          await stopNativeOrderMonitor();
        }
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setDutyError(
        axiosErr.response?.data?.error?.message || 'Unable to change duty status right now.',
      );
    } finally {
      setIsTogglingDuty(false);
    }
  };

  const handleDownloadApkClick = async () => {
    if (updater.resolvedDownloadUrl) {
      await updater.openDownload();
    } else {
      setApkInfoDialogOpen(true);
    }
  };

  const hasActiveAssignments = activeAssignments.length > 0;
  const signOutBlockReason = getSignOutBlockReason(partner, hasActiveAssignments);

  const handleLogout = async () => {
    const res = await attemptSignOut({ hasActiveAssignments });
    if (!res.ok && res.error) {
      setDutyError(res.error);
    }
  };

  const activeNavIndex = NAV_ITEMS.findIndex((item) =>
    item.path === '/'
      ? location.pathname === '/'
      : location.pathname.startsWith(item.path) ||
        (item.path === '/active' && location.pathname.startsWith('/deliveries/')),
  );

  const drawerContent = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: '#0F172A', color: '#F8FAFC' }}>
      <Toolbar sx={{ px: 3, py: 2 }}>
        <Box
          component="img"
          src="/logo-dark.svg"
          alt="E-Shopy"
          sx={{ height: 32, width: 'auto', maxWidth: 160, objectFit: 'contain' }}
        />
      </Toolbar>

      <Box sx={{ px: 2, py: 1.5, mx: 1.5, my: 1, borderRadius: 2, bgcolor: '#1E293B', border: '1px solid #334155' }}>
        <Typography variant="caption" sx={{ color: '#94A3B8', fontWeight: 700, letterSpacing: '0.05em' }}>
          DELIVERY PARTNER
        </Typography>
        <Typography noWrap variant="subtitle2" sx={{ color: '#FFFFFF', fontWeight: 800 }}>
          {partner?.name}
        </Typography>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.75 }}>
          <Chip
            label={partner?.partnerId || 'DLV'}
            size="small"
            sx={{ bgcolor: '#FF7900', color: '#fff', fontWeight: 800, fontSize: '0.7rem', height: 20 }}
          />
          <Chip
            label={isKycVerified ? 'KYC VERIFIED' : 'KYC PENDING'}
            size="small"
            sx={{
              bgcolor: isKycVerified ? '#065F46' : '#92400E',
              color: '#fff',
              fontWeight: 800,
              fontSize: '0.65rem',
              height: 20,
            }}
          />
        </Stack>
      </Box>

      <Divider sx={{ borderColor: '#1E293B' }} />

      <List sx={{ px: 1.5, py: 2, flex: 1 }}>
        {NAV_ITEMS.map((item) => {
          const isSelected =
            item.path === '/'
              ? location.pathname === '/'
              : location.pathname.startsWith(item.path) ||
                (item.path === '/active' && location.pathname.startsWith('/deliveries/'));
          return (
            <ListItem key={item.path} disablePadding sx={{ mb: 0.75 }}>
              <ListItemButton
                component={RouterLink}
                to={item.path}
                sx={{
                  borderRadius: 2,
                  py: 1.25,
                  bgcolor: isSelected ? '#FF7900' : 'transparent',
                  color: isSelected ? '#FFFFFF' : '#CBD5E1',
                  '&:hover': {
                    bgcolor: isSelected ? '#E85D04' : 'rgba(255,255,255,0.08)',
                    color: '#FFFFFF',
                  },
                }}
              >
                <ListItemIcon sx={{ color: isSelected ? '#FFFFFF' : '#94A3B8', minWidth: 38 }}>
                  {item.icon}
                </ListItemIcon>
                <ListItemText
                  primary={item.label}
                  primaryTypographyProps={{ fontWeight: isSelected ? 800 : 600, fontSize: '0.9rem' }}
                />
              </ListItemButton>
            </ListItem>
          );
        })}

        {/* Rider Support & Queries Link */}
        {DELIVERY_FEATURE_FLAGS.support && (
          <ListItem disablePadding sx={{ mb: 0.75 }}>
            <ListItemButton
              component={RouterLink}
              to="/support"
              sx={{
                borderRadius: 2,
                py: 1.25,
                bgcolor: location.pathname.startsWith('/support') ? '#FF7900' : 'transparent',
                color: location.pathname.startsWith('/support') ? '#FFFFFF' : '#CBD5E1',
                '&:hover': {
                  bgcolor: location.pathname.startsWith('/support') ? '#E85D04' : 'rgba(255,255,255,0.08)',
                  color: '#FFFFFF',
                },
              }}
            >
              <ListItemIcon
                sx={{
                  color: location.pathname.startsWith('/support') ? '#FFFFFF' : '#94A3B8',
                  minWidth: 38,
                }}
              >
                <Badge color="error" badgeContent={supportSummary?.unreadCount || 0} invisible={!supportSummary?.unreadCount}>
                  <SupportIcon />
                </Badge>
              </ListItemIcon>
              <ListItemText
                primary="Support & Queries"
                primaryTypographyProps={{
                  fontWeight: location.pathname.startsWith('/support') ? 800 : 600,
                  fontSize: '0.9rem',
                }}
              />
            </ListItemButton>
          </ListItem>
        )}
      </List>

      <Divider sx={{ borderColor: '#1E293B' }} />
      <Box sx={{ p: 2 }}>
        <Tooltip title={signOutBlockReason || ''}>
          <span>
            <Button
              fullWidth
              variant="outlined"
              color="inherit"
              disabled={isSigningOut || Boolean(signOutBlockReason)}
              startIcon={<LogoutIcon />}
              onClick={handleLogout}
              sx={{ borderColor: '#475569', color: '#E2E8F0' }}
            >
              {isSigningOut ? 'Signing Out...' : 'Sign Out'}
            </Button>
          </span>
        </Tooltip>
        {signOutBlockReason && (
          <Typography variant="caption" sx={{ display: 'block', mt: 0.75, color: '#FBBF24', fontSize: '0.68rem', lineHeight: 1.3 }}>
            {signOutBlockReason}
          </Typography>
        )}
      </Box>
    </Box>
  );

  const toggleDisabledReason = !isKycVerified
    ? 'Complete & verify KYC before going online'
    : !geo.isGpsReady
      ? 'Enable live GPS first before going online'
      : partner?.availabilityStatus === 'on_delivery'
        ? 'Complete active trip before going offline'
        : '';

  if (isIncomingOrderRoute) {
    return (
      <Outlet
        key={currentPartnerId || 'guest'}
        context={{ geo, primaryActiveAssignment, hasActiveAssignments, isKycVerified, isFullyVerified }}
      />
    );
  }

  if (isNative && !permissionsChecked) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: '#F9FAFB' }}>
      {!isMobile && (
        <Drawer
          variant="permanent"
          sx={{
            width: DRAWER_WIDTH,
            flexShrink: 0,
            '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box', border: 'none' },
          }}
        >
          {drawerContent}
        </Drawer>
      )}

      <Box sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {/* Top App Bar */}
        <AppBar
          position="sticky"
          elevation={0}
          sx={{
            bgcolor: 'rgba(255, 255, 255, 0.96)',
            backdropFilter: 'blur(8px)',
            color: '#0F172A',
            borderBottom: '1px solid #E2E8F0',
          }}
        >
          <Toolbar sx={{ justifyContent: 'space-between', px: { xs: 1.5, sm: 3 }, minHeight: 54 }}>
            <Stack direction="row" alignItems="center" spacing={1}>
              {isMobile && (
                <Box component="img" src="/logo.svg" alt="E-Shopy" sx={{ height: 24, width: 'auto' }} />
              )}
              {!isMobile && (
                <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                  E-Shopy Delivery Fleet
                </Typography>
              )}

              {/* Compact GPS telemetry dot indicator */}
              <Tooltip
                title={
                  geo.permissionError ||
                  (geo.coords ? `GPS Active (${geo.coords.lat.toFixed(4)}, ${geo.coords.lng.toFixed(4)})` : 'Tap to enable GPS')
                }
              >
                <Box
                  component="button"
                  type="button"
                  onClick={handleEnableGps}
                  aria-label={geo.isGpsReady ? 'GPS Active' : 'Enable GPS'}
                  sx={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 0.55,
                    px: 0.9,
                    py: 0.35,
                    borderRadius: 999,
                    border: `1px solid ${geo.isGpsReady ? '#E2E8F0' : '#FECACA'}`,
                    bgcolor: geo.isGpsReady ? '#F8FAFC' : '#FEF2F2',
                    cursor: 'pointer',
                    color: geo.isGpsReady ? '#475569' : '#B91C1C',
                  }}
                >
                  <Box
                    sx={{
                      width: 6.5,
                      height: 6.5,
                      borderRadius: '50%',
                      bgcolor:
                        geo.gpsStatus === 'checking'
                          ? '#F59E0B'
                          : geo.isGpsReady
                            ? '#10B981'
                            : '#EF4444',
                    }}
                  />
                  <Typography
                    variant="caption"
                    sx={{ fontWeight: 700, fontSize: '0.68rem', lineHeight: 1, letterSpacing: '0.01em' }}
                  >
                    {geo.gpsStatus === 'checking' ? 'GPS…' : geo.isGpsReady ? 'GPS' : 'GPS Off'}
                  </Typography>
                </Box>
              </Tooltip>
            </Stack>

            {/* Support Shortcut + Clear Trip/Duty Control */}
            <Stack direction="row" alignItems="center" spacing={0.85}>
              {DELIVERY_FEATURE_FLAGS.support && (
                <Tooltip title="Rider Support & Queries">
                  <IconButton
                    size="small"
                    onClick={() => navigate('/support')}
                    aria-label="Rider Support"
                    sx={{
                      width: 32,
                      height: 32,
                      border: '1px solid #E2E8F0',
                      bgcolor: location.pathname.startsWith('/support') ? '#FFF7ED' : '#FFFFFF',
                      color: location.pathname.startsWith('/support') ? '#FF7900' : '#64748B',
                    }}
                  >
                    <Badge
                      color="error"
                      badgeContent={supportSummary?.unreadCount || 0}
                      invisible={!supportSummary?.unreadCount}
                      sx={{ '& .MuiBadge-badge': { fontSize: '0.62rem', minWidth: 15, height: 15 } }}
                    >
                      <SupportIcon sx={{ fontSize: 18 }} />
                    </Badge>
                  </IconButton>
                </Tooltip>
              )}

              {partner?.availabilityStatus === 'on_delivery' ? (
                <Tooltip title="Active delivery in progress">
                  <Box
                    onClick={() => navigate(primaryActiveAssignment ? `/deliveries/${primaryActiveAssignment.id}` : '/active')}
                    role="button"
                    tabIndex={0}
                    sx={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 0.75,
                      px: 1.25,
                      py: 0.55,
                      borderRadius: 999,
                      bgcolor: '#ECFDF5',
                      border: '1px solid #A7F3D0',
                      cursor: 'pointer',
                    }}
                  >
                    <Box
                      className="online-pulse"
                      sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: '#10B981' }}
                    />
                    <Typography variant="caption" sx={{ fontWeight: 800, fontSize: '0.73rem', color: '#047857', lineHeight: 1 }}>
                      On Trip
                    </Typography>
                  </Box>
                </Tooltip>
              ) : (
                <Tooltip title={toggleDisabledReason || (isOnDuty ? 'Switch Offline' : 'Go Online')}>
                  <Box
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 0.6,
                      pl: 1.15,
                      pr: 0.65,
                      py: 0.15,
                      borderRadius: 999,
                      bgcolor: isOnDuty ? '#ECFDF5' : !isFullyVerified || !geo.isGpsReady ? '#FEF2F2' : '#F1F5F9',
                      border: `1px solid ${
                        isOnDuty ? '#6EE7B7' : !isFullyVerified || !geo.isGpsReady ? '#FECACA' : '#CBD5E1'
                      }`,
                      opacity: !canToggleOnline && !isOnDuty ? 0.8 : 1,
                    }}
                  >
                    <Box
                      className={isOnDuty ? 'online-pulse' : undefined}
                      sx={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        bgcolor: isOnDuty ? '#10B981' : !isFullyVerified || !geo.isGpsReady ? '#EF4444' : '#94A3B8',
                      }}
                    />
                    <Typography
                      variant="caption"
                      sx={{
                        fontWeight: 800,
                        fontSize: '0.72rem',
                        color: isOnDuty ? '#047857' : !isFullyVerified || !geo.isGpsReady ? '#991B1B' : '#475569',
                      }}
                    >
                      {isOnDuty
                        ? 'Online'
                        : !isKycVerified
                          ? 'Verify KYC'
                          : !geo.isGpsReady
                            ? 'GPS Req.'
                            : 'Offline'}
                    </Typography>
                    <Switch
                      size="small"
                      checked={isOnDuty}
                      disabled={isTogglingDuty || (!isOnDuty && !canToggleOnline)}
                      onChange={(e) => handleToggleDuty(e.target.checked)}
                      color="success"
                    />
                  </Box>
                </Tooltip>
              )}

              {!isMobile && (
                <Avatar sx={{ width: 32, height: 32, bgcolor: '#FF7900', fontSize: '0.85rem', fontWeight: 800 }}>
                  {partner?.name?.charAt(0)?.toUpperCase() || 'R'}
                </Avatar>
              )}
            </Stack>
          </Toolbar>
        </AppBar>

        {/* Network Offline Banner */}
        {!isOnlineNet && (
          <Alert severity="warning" icon={<OfflineIcon />} sx={{ borderRadius: 0 }}>
            You are currently offline. Reconnect to accept orders and stream live GPS.
          </Alert>
        )}

        {/* API Connectivity Error Banner */}
        {isOnlineNet && isAssignmentsError && (
          <Alert severity="error" sx={{ borderRadius: 0 }}>
            Cannot reach dispatch server right now. Check Wi-Fi or USB <code>adb reverse tcp:4000</code> and pull down to retry.
          </Alert>
        )}

        {/* Duty / Sign-Out Error Banner */}
        {(dutyError || signOutError) && (
          <Alert
            severity="error"
            onClose={() => {
              setDutyError(null);
              clearSignOutError();
            }}
            sx={{ borderRadius: 0 }}
          >
            {dutyError || signOutError}
          </Alert>
        )}

        {/* KYC Verification Gate Banner */}
        {!isKycVerified && (
          <Alert
            severity={partner?.kycStatus === 'rejected' ? 'error' : 'warning'}
            icon={<KycIcon />}
            action={
              <Button
                size="small"
                variant="contained"
                color="warning"
                onClick={() => navigate('/profile')}
                sx={{ whiteSpace: 'nowrap' }}
              >
                {partner?.isKycComplete ? 'View KYC' : 'Upload KYC'}
              </Button>
            }
            sx={{ borderRadius: 0 }}
          >
            {partner?.kycStatus === 'submitted'
              ? 'KYC documents submitted and awaiting admin verification. You can go online once verified.'
              : partner?.kycStatus === 'rejected'
                ? `KYC Rejected: ${partner.kycRejectionReason || 'Please re-upload valid documents.'}`
                : 'KYC Verification Required: Upload your Driving License, Vehicle RC, and Government ID in Profile before going online.'}
          </Alert>
        )}

        {/* GPS Required Gate Banner (suppressed during initial refresh probe or permission wizard) */}
        {!needsMandatoryPermissions && isKycVerified && !geo.isGpsReady && geo.gpsStatus !== 'checking' && (
          <Alert
            severity="error"
            icon={<GpsOffIcon />}
            action={
              <Button
                size="small"
                variant="contained"
                color="error"
                onClick={handleEnableGps}
                sx={{ whiteSpace: 'nowrap' }}
              >
                Enable GPS
              </Button>
            }
            sx={{ borderRadius: 0 }}
          >
            {geo.permissionError || 'GPS is turned off. Enable live location access to switch Online and receive orders.'}
          </Alert>
        )}

        {/* Web Browser -> Capacitor Android APK Download Banner */}
        {!updater.isNative && (
          <Alert
            severity="info"
            icon={<AndroidIcon />}
            action={
              <Button
                size="small"
                variant="contained"
                startIcon={<DownloadIcon />}
                onClick={handleDownloadApkClick}
                sx={{ whiteSpace: 'nowrap' }}
              >
                Download APK
              </Button>
            }
            sx={{ borderRadius: 0 }}
          >
            Use the <strong>E-Shopy Rider Android App</strong> (v{updater.releaseInfo?.versionName || '1.0.5'}) for background GPS &amp; live alerts.
          </Alert>
        )}

        {/* Silent OTA applies automatically when idle (banner only shows briefly while deferred mid-trip) */}
        {updater.isOtaStagedReady && !canAutoApplyOta && (
          <Alert severity="info" icon={<UpdateIcon />} sx={{ borderRadius: 0 }}>
            App update <strong>{updater.otaState.stagedWebVersion || `#${updater.otaState.stagedWebBuild}`}</strong> ready — will apply automatically once your trip finishes.
          </Alert>
        )}

        {/* Native Capacitor -> Optional / Background Download Progress Banner */}
        {updater.hasNativeUpdate && !updater.isForceUpdate && (!updateDismissed || updater.downloadState.status === 'downloading' || updater.downloadState.status === 'ready') && (
          <Alert
            severity={updater.downloadState.status === 'ready' ? 'success' : 'info'}
            icon={<UpdateIcon />}
            onClose={
              updater.downloadState.status === 'downloading'
                ? undefined
                : () => setUpdateDismissed(true)
            }
            action={
              updater.downloadState.status === 'ready' ? (
                <Button
                  size="small"
                  variant="contained"
                  color="success"
                  onClick={() => updater.installDownloadedUpdate()}
                  sx={{ whiteSpace: 'nowrap', fontWeight: 700 }}
                >
                  Install Update
                </Button>
              ) : updater.downloadState.status === 'downloading' ? (
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => updater.openUpdateDialog()}
                  sx={{ whiteSpace: 'nowrap' }}
                >
                  {updater.downloadState.totalBytes > 0 ? `${updater.downloadState.percent}%` : 'Progress'}
                </Button>
              ) : (
                <Button
                  size="small"
                  variant="contained"
                  startIcon={<DownloadIcon />}
                  onClick={() => updater.openUpdateDialog()}
                  sx={{ whiteSpace: 'nowrap' }}
                >
                  Update v{updater.releaseInfo?.versionName}
                </Button>
              )
            }
            sx={{ borderRadius: 0 }}
          >
            {updater.downloadState.status === 'downloading' ? (
              <>
                Downloading <strong>v{updater.releaseInfo?.versionName}</strong> in background (
                {updater.downloadState.totalBytes > 0
                  ? `${updater.downloadState.percent}%`
                  : 'in progress'}
                )...
              </>
            ) : updater.downloadState.status === 'ready' ? (
              <>
                Update <strong>v{updater.releaseInfo?.versionName}</strong> ready to install!
              </>
            ) : (
              <>
                New app update <strong>v{updater.releaseInfo?.versionName}</strong> is available!
              </>
            )}
          </Alert>
        )}

        {/* Main View with Mobile Pull-to-Refresh & Mandatory Permissions Gate */}
        <Box
          component="main"
          sx={{
            flex: 1,
            p: { xs: 1.5, sm: 2.5 },
            pb: { xs: 'calc(76px + env(safe-area-inset-bottom))', md: 4 },
            maxWidth: 960,
            width: '100%',
            mx: 'auto',
          }}
        >
          {needsMandatoryPermissions && permissionsReport ? (
            <RiderPermissionsGate
              report={permissionsReport}
              onRefreshReport={refreshNativePermissions}
            />
          ) : (
            <PullToRefreshContainer onRefresh={handlePullRefresh}>
              <ErrorBoundary key={location.pathname}>
                <Outlet
                  key={currentPartnerId || 'guest'}
                  context={{ geo, primaryActiveAssignment, hasActiveAssignments, isKycVerified, isFullyVerified }}
                />
              </ErrorBoundary>
            </PullToRefreshContainer>
          )}
        </Box>
      </Box>

      {/* Mobile Fixed Bottom Navigation */}
      {isMobile && !needsMandatoryPermissions && (
        <Paper
          elevation={0}
          sx={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            zIndex: 1200,
            bgcolor: 'rgba(255, 255, 255, 0.97)',
            backdropFilter: 'blur(10px)',
            borderTop: '1px solid #E2E8F0',
            boxShadow: '0 -2px 10px rgba(15, 23, 42, 0.04)',
            pb: 'env(safe-area-inset-bottom)',
          }}
        >
          <BottomNavigation
            showLabels
            value={activeNavIndex}
            onChange={(_e, idx) => navigate(NAV_ITEMS[idx].path)}
            sx={{
              height: 58,
              bgcolor: 'transparent',
              '& .MuiBottomNavigationAction-root': {
                color: '#94A3B8',
                minWidth: 0,
                px: 0.5,
                py: 0.75,
                '& .MuiBottomNavigationAction-label': {
                  fontSize: '0.67rem',
                  fontWeight: 600,
                  mt: 0.25,
                },
                '& .MuiSvgIcon-root': {
                  fontSize: 21,
                },
              },
              '& .Mui-selected': {
                color: '#FF7900 !important',
                '& .MuiBottomNavigationAction-label': {
                  fontSize: '0.69rem !important',
                  fontWeight: 800,
                },
              },
            }}
          >
            {NAV_ITEMS.map((item) => (
              <BottomNavigationAction key={item.path} label={item.label} icon={item.icon} />
            ))}
          </BottomNavigation>
        </Paper>
      )}

      {/* In-App Update Dialog (Optional & Mandatory) */}
      <AppUpdateDialog
        open={updater.isUpdateDialogOpen}
        isForceUpdate={updater.isForceUpdate}
        installedVersion={updater.installedVersion}
        installedBuild={updater.installedBuild}
        releaseInfo={updater.releaseInfo}
        downloadState={updater.downloadState}
        installerNotice={updater.installerNotice}
        onStartDownload={() => void updater.startInAppDownload()}
        onCancelDownload={() => void updater.cancelInAppDownload()}
        onInstallUpdate={() => void updater.installDownloadedUpdate()}
        onManualDownload={() => void updater.openManualDownload()}
        onClose={updater.closeUpdateDialog}
      />

      {/* Order Cancelled Alert Dialog (plays order_cancel_sound.wav for 12s) */}
      <Dialog
        open={Boolean(cancelledOrderAlert)}
        onClose={() => {
          stopOrderCancelledAlert();
          setCancelledOrderAlert(null);
        }}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 900, color: '#B91C1C', bgcolor: '#FEF2F2' }}>
          Order #{cancelledOrderAlert?.orderNumber} Cancelled
        </DialogTitle>
        <DialogContent dividers>
          <Alert severity="error" sx={{ mb: 1.5, borderRadius: 2 }}>
            This delivery assignment has been cancelled. Do not proceed to pickup or customer drop.
          </Alert>
          {cancelledOrderAlert?.reason && (
            <Typography variant="body2" color="text.secondary">
              <strong>Reason:</strong> {cancelledOrderAlert.reason}
            </Typography>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button
            fullWidth
            variant="contained"
            color="error"
            onClick={() => {
              stopOrderCancelledAlert();
              setCancelledOrderAlert(null);
              navigate('/');
            }}
            sx={{ fontWeight: 800 }}
          >
            Acknowledge &amp; Stop Alert
          </Button>
        </DialogActions>
      </Dialog>

      {/* APK Download Link Not Configured Info Dialog */}
      <Dialog open={apkInfoDialogOpen} onClose={() => setApkInfoDialogOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
          <AndroidIcon sx={{ color: '#10B981' }} />
          Android APK Link Pending
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ mb: 1.5 }}>
            The Rider APK link is loaded from the database when the app starts,
            but no APK download URL has been saved yet.
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Once an Admin saves the APK URL in <strong>Admin → Rider APK Link</strong>, clicking Download APK will automatically open that file.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button variant="contained" onClick={() => setApkInfoDialogOpen(false)}>
            Got It
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
