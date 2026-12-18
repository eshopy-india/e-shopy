import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  Box,
  Button,
  Chip,
  Container,
  Drawer,
  Grid,
  IconButton,
  Paper,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import {
  ArrowForward as ArrowIcon,
  CheckCircleOutline as CheckIcon,
  Close as CloseIcon,
  VerifiedUserOutlined as ShieldIcon,
} from '@mui/icons-material';
import PageBreadcrumbs from '../components/PageBreadcrumbs';
import FleetPartnerForm from '../components/partners/FleetPartnerForm';
import SellerPartnerForm from '../components/partners/SellerPartnerForm';
import {
  CarrierServiceIcon,
  DeliveryServiceIcon,
  SellerStoreServiceIcon,
  TaxiServiceIcon,
} from '../components/ServiceIcons';
import { useAppReleaseStore } from '../store/appRelease.store';
import { isNativeApp } from '../utils/platform';

export type PartnerOptionKey = 'rider' | 'vaygo' | 'seller' | 'taxi';

interface PartnerProgramCard {
  key: PartnerOptionKey;
  brandWordmark: string;
  name: string;
  tag: string;
  headline: string;
  highlights: string[];
  vehiclesOrScope: string;
  payoutInfo: string;
  portalLabel: string;
  accent: string;
  LogoComponent: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
}

const PARTNER_PROGRAMS: PartnerProgramCard[] = [
  {
    key: 'rider',
    brandWordmark: 'E-SHOPY FLEET',
    name: 'E-Shopy Rider',
    tag: 'HYPERLOCAL DELIVERY',
    headline: 'Deliver storefront customer orders across your city with instant trip payouts & COD tracking.',
    highlights: [
      'Per-trip base pay + distance pay + surge & festival bonuses',
      'Live GPS routing, pickup verification & customer OTP proof',
      'Withdraw earnings directly via UPI or Bank transfer',
    ],
    vehiclesOrScope: 'Motorbike · Scooter · Bicycle · Auto',
    payoutInfo: 'Per-Trip + Bonus',
    portalLabel: 'E-Shopy Rider APK',
    accent: '#0F766E',
    LogoComponent: DeliveryServiceIcon,
  },
  {
    key: 'vaygo',
    brandWordmark: 'E-SHOPY LOGISTICS',
    name: 'E-Shopy VayGo',
    tag: 'PARCEL & CARGO FLEET',
    headline: 'Accept on-demand parcel, gift, and commercial transport trips from senders in your zone.',
    highlights: [
      'Supports 2-Wheelers up to 1,000 kg Mini Trucks & Vans',
      'Prepaid Online & Wallet bookings — zero COD collection risk',
      'Auto-dispatched to nearest verified VayGo partner',
    ],
    vehiclesOrScope: '2-Wheeler · Auto · Car · Van · Mini Truck',
    payoutInfo: 'Prepaid Share',
    portalLabel: 'Rider / VayGo App',
    accent: '#FF7900',
    LogoComponent: CarrierServiceIcon,
  },
  {
    key: 'seller',
    brandWordmark: 'E-SHOPY MERCHANT',
    name: 'E-Shopy Seller',
    tag: 'STOREFRONT & STOCK HUB',
    headline: 'Operate an authorized storefront hub with exclusive category rights and automated dispatch.',
    highlights: [
      'Manage live catalog inventory & tier stock capacity',
      'Auto-allocation of incoming neighborhood customer orders',
      'Integrated GST invoicing, settlement reports & referrals',
    ],
    vehiclesOrScope: 'Basic · Standard · Advanced · Flagship',
    payoutInfo: 'Order Margin',
    portalLabel: 'seller.eshopy.biz',
    accent: '#1D4ED8',
    LogoComponent: SellerStoreServiceIcon,
  },
  {
    key: 'taxi',
    brandWordmark: 'ODOO MOBILITY',
    name: 'ODOO Taxi',
    tag: 'PASSENGER RIDE FLEET',
    headline: 'Drive passenger city commutes, airport transfers, and hourly cab bookings with zero middlemen.',
    highlights: [
      'Open to Auto Rickshaws, Bike Taxis, Sedans, SUVs & Luxury',
      'Flexible zone preferences across city hubs & airports',
      'Quick KYC onboarding with DL, RC & commercial permit',
    ],
    vehiclesOrScope: 'Auto · Bike Taxi · Hatchback · Sedan · SUV',
    payoutInfo: 'Direct Fare',
    portalLabel: 'Admin KYC Activation',
    accent: '#CA8A04',
    LogoComponent: TaxiServiceIcon,
  },
];

function resolvePartnerType(raw: string | null): PartnerOptionKey | null {
  if (raw === 'vaygo' || raw === 'seller' || raw === 'taxi' || raw === 'rider') {
    return raw;
  }
  return null;
}

export default function BecomePartnerPage() {
  const theme = useTheme();
  const isLight = theme.palette.mode === 'light';
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const nativeApp = isNativeApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const [drawerOpen, setDrawerOpen] = useState<boolean>(() => Boolean(resolvePartnerType(searchParams.get('type'))));
  const [activeType, setActiveType] = useState<PartnerOptionKey | null>(() =>
    resolvePartnerType(searchParams.get('type')),
  );

  const releaseInfo = useAppReleaseStore((s) => s.releaseInfo);
  const fetchReleaseOnce = useAppReleaseStore((s) => s.fetchReleaseOnce);

  useEffect(() => {
    void fetchReleaseOnce();
  }, [fetchReleaseOnce]);

  useEffect(() => {
    const queryType = resolvePartnerType(searchParams.get('type'));
    if (queryType) {
      setActiveType(queryType);
      setDrawerOpen(true);
    }
  }, [searchParams]);

  const handleOpenForm = (key: PartnerOptionKey) => {
    setActiveType(key);
    setDrawerOpen(true);
    setSearchParams({ type: key });
  };

  const handleCloseForm = () => {
    setDrawerOpen(false);
    if (searchParams.get('type')) {
      setSearchParams({});
    }
  };

  const activeProgram = PARTNER_PROGRAMS.find((p) => p.key === activeType) || null;
  const ActiveLogo = activeProgram?.LogoComponent;

  const pageBg = isLight ? '#F8FAFC' : '#0B1120';
  const surfaceBg = isLight ? '#FFFFFF' : '#111827';
  const subtleBg = isLight ? '#F8FAFC' : 'rgba(255,255,255,0.03)';
  const hairline = isLight ? '#E2E8F0' : 'rgba(255,255,255,0.08)';
  const inkPrimary = isLight ? '#172B30' : '#F8FAFC';

  return (
    <Box sx={{ bgcolor: pageBg, minHeight: '85vh', py: { xs: 2.5, md: 4.5 }, pb: { xs: 12, md: 8 } }}>
      <Container maxWidth="lg">
        <PageBreadcrumbs
          items={[
            { label: 'Home', to: '/' },
            { label: 'Become a Partner' },
          ]}
        />

        {/* Editorial Dispatch Desk Header */}
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          justifyContent="space-between"
          alignItems={{ xs: 'flex-start', md: 'flex-end' }}
          spacing={2}
          sx={{
            pb: 3,
            mb: 3.5,
            borderBottom: `1px solid ${hairline}`,
          }}
        >
          <Box>
            <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 1 }}>
              <Box
                component="img"
                src={isLight ? '/logo.svg' : '/logo-dark.svg'}
                alt="E-Shopy"
                sx={{ height: 24, width: 'auto', objectFit: 'contain' }}
              />
              <Typography
                variant="overline"
                sx={{ color: '#FF7900', fontWeight: 800, letterSpacing: '0.08em', lineHeight: 1 }}
              >
                PARTNER ECOSYSTEM
              </Typography>
            </Stack>
            <Typography
              variant="h4"
              sx={{
                fontWeight: 900,
                letterSpacing: '-0.025em',
                color: inkPrimary,
                fontSize: { xs: '1.5rem', md: '2.15rem' },
              }}
            >
              Become a Partner
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 680 }}>
              Select your partner program below to open its registration card. Submit your details &amp; KYC documents for Admin verification under Partner Accounts.
            </Typography>
          </Box>

          <Chip
            icon={<ShieldIcon sx={{ fontSize: '16px !important', color: '#10B981 !important' }} />}
            label="Direct Admin Approval · No Middlemen"
            size="small"
            sx={{
              bgcolor: isLight ? '#ECFDF5' : 'rgba(16, 185, 129, 0.14)',
              color: isLight ? '#047857' : '#6EE7B7',
              border: '1px solid rgba(16, 185, 129, 0.3)',
              fontWeight: 700,
              px: 0.75,
            }}
          />
        </Stack>

        {/* 4 Partner Credential Cards with Logos & Detailed Highlights */}
        <Grid container spacing={2.25}>
          {PARTNER_PROGRAMS.map((prog, index) => {
            const Logo = prog.LogoComponent;
            const isSelected = drawerOpen && activeType === prog.key;
            return (
              <Grid item xs={12} md={6} key={prog.key}>
                <Paper
                  elevation={0}
                  onClick={() => handleOpenForm(prog.key)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenForm(prog.key);
                    }
                  }}
                  sx={{
                    p: { xs: 2.25, sm: 2.75 },
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    borderRadius: '12px',
                    cursor: 'pointer',
                    bgcolor: surfaceBg,
                    border: isSelected ? `2px solid ${prog.accent}` : `1px solid ${hairline}`,
                    boxShadow: isSelected
                      ? `0 10px 28px ${prog.accent}22`
                      : '0 1px 3px rgba(15, 23, 42, 0.04)',
                    transition: 'transform 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease',
                    '&:hover': {
                      transform: 'translateY(-2px)',
                      borderColor: prog.accent,
                      boxShadow: `0 8px 24px ${prog.accent}18`,
                    },
                  }}
                >
                  <Box>
                    {/* Card Top: Logo + Wordmark + Index */}
                    <Stack direction="row" justifyContent="space-between" alignItems="flex-start" sx={{ mb: 1.75 }}>
                      <Stack direction="row" spacing={1.5} alignItems="center">
                        <Box
                          sx={{
                            width: 56,
                            height: 56,
                            p: 0.9,
                            borderRadius: '14px',
                            bgcolor: subtleBg,
                            border: `1.5px solid ${prog.accent}33`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Logo />
                        </Box>
                        <Box>
                          <Typography
                            variant="caption"
                            sx={{
                              color: prog.accent,
                              fontWeight: 800,
                              letterSpacing: '0.07em',
                              fontSize: '0.66rem',
                              display: 'block',
                            }}
                          >
                            {prog.brandWordmark}
                          </Typography>
                          <Typography variant="h6" fontWeight={900} sx={{ fontSize: '1.18rem', color: inkPrimary, lineHeight: 1.2 }}>
                            {prog.name}
                          </Typography>
                          <Chip
                            size="small"
                            label={prog.tag}
                            sx={{
                              mt: 0.5,
                              height: 20,
                              fontSize: '0.62rem',
                              fontWeight: 800,
                              letterSpacing: '0.04em',
                              bgcolor: isLight ? '#F1F5F9' : 'rgba(255,255,255,0.06)',
                              color: 'text.secondary',
                            }}
                          />
                        </Box>
                      </Stack>

                      <Typography
                        variant="caption"
                        sx={{
                          fontFamily: 'monospace',
                          fontWeight: 900,
                          fontSize: '0.8rem',
                          color: isSelected ? prog.accent : 'text.secondary',
                          bgcolor: subtleBg,
                          px: 0.9,
                          py: 0.35,
                          borderRadius: '6px',
                          border: `1px solid ${hairline}`,
                        }}
                      >
                        0{index + 1}
                      </Typography>
                    </Stack>

                    <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.87rem', lineHeight: 1.5, mb: 1.75 }}>
                      {prog.headline}
                    </Typography>

                    {/* Detailed Partner Highlights */}
                    <Stack spacing={0.75} sx={{ mb: 2 }}>
                      {prog.highlights.map((point) => (
                        <Stack key={point} direction="row" spacing={1} alignItems="flex-start">
                          <CheckIcon sx={{ fontSize: 16, color: prog.accent, mt: 0.25, flexShrink: 0 }} />
                          <Typography variant="caption" sx={{ fontSize: '0.78rem', color: 'text.primary', lineHeight: 1.4 }}>
                            {point}
                          </Typography>
                        </Stack>
                      ))}
                    </Stack>
                  </Box>

                  {/* Metadata Strip + Register Action */}
                  <Box>
                    <Box
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                        gap: 1,
                        p: 1.25,
                        mb: 1.75,
                        borderRadius: '8px',
                        bgcolor: subtleBg,
                        border: `1px solid ${hairline}`,
                      }}
                    >
                      <Box>
                        <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.66rem', fontWeight: 700, display: 'block' }}>
                          ELIGIBLE SCOPE
                        </Typography>
                        <Typography variant="caption" fontWeight={800} sx={{ fontSize: '0.75rem', color: inkPrimary }} noWrap display="block">
                          {prog.vehiclesOrScope}
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.66rem', fontWeight: 700, display: 'block' }}>
                          PAYOUT &amp; ACCESS
                        </Typography>
                        <Typography variant="caption" fontWeight={800} sx={{ fontSize: '0.75rem', color: prog.accent }} noWrap display="block">
                          {prog.payoutInfo} · {prog.portalLabel}
                        </Typography>
                      </Box>
                    </Box>

                    <Button
                      fullWidth
                      variant={isSelected ? 'contained' : 'outlined'}
                      endIcon={<ArrowIcon />}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenForm(prog.key);
                      }}
                      sx={{
                        borderRadius: '8px',
                        py: 1.05,
                        fontWeight: 800,
                        textTransform: 'none',
                        borderColor: prog.accent,
                        color: isSelected ? '#FFFFFF' : prog.accent,
                        bgcolor: isSelected ? prog.accent : 'transparent',
                        '&:hover': {
                          bgcolor: prog.accent,
                          borderColor: prog.accent,
                          color: '#FFFFFF',
                        },
                      }}
                    >
                      Register for {prog.name}
                    </Button>
                  </Box>
                </Paper>
              </Grid>
            );
          })}
        </Grid>
      </Container>

      {/* Responsive Registration Drawer: Bottom Slide-Up Card on Mobile, Right Slide-Left Card on Desktop */}
      <Drawer
        anchor={isMobile ? 'bottom' : 'right'}
        open={drawerOpen && Boolean(activeProgram)}
        onClose={handleCloseForm}
        PaperProps={{
          sx: isMobile
            ? {
                borderRadius: '20px 20px 0 0',
                maxHeight: '90vh',
                bgcolor: surfaceBg,
                color: inkPrimary,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }
            : {
                width: { md: 640, lg: 720 },
                maxWidth: '94vw',
                height: '100%',
                bgcolor: surfaceBg,
                color: inkPrimary,
                borderLeft: `1px solid ${hairline}`,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              },
        }}
      >
        {/* Mobile grab handle */}
        {isMobile && (
          <Box sx={{ pt: 1.25, pb: 0.25, display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
            <Box sx={{ width: 42, height: 4.5, borderRadius: 999, bgcolor: isLight ? '#CBD5E1' : '#334155' }} />
          </Box>
        )}

        {/* Sticky Branded Header */}
        {activeProgram && ActiveLogo && (
          <Box
            sx={{
              px: { xs: 2, sm: 3 },
              py: 1.75,
              borderBottom: `1px solid ${hairline}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1.5,
              flexShrink: 0,
              bgcolor: surfaceBg,
            }}
          >
            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
              <Box
                sx={{
                  width: 44,
                  height: 44,
                  p: 0.65,
                  borderRadius: '10px',
                  bgcolor: subtleBg,
                  border: `1.5px solid ${activeProgram.accent}44`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <ActiveLogo />
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography
                  variant="caption"
                  sx={{
                    color: activeProgram.accent,
                    fontWeight: 800,
                    letterSpacing: '0.06em',
                    fontSize: '0.64rem',
                    display: 'block',
                  }}
                >
                  {activeProgram.brandWordmark} · {activeProgram.tag}
                </Typography>
                <Typography variant="h6" fontWeight={900} sx={{ fontSize: { xs: '1.05rem', sm: '1.2rem' }, lineHeight: 1.2 }} noWrap>
                  {activeProgram.name} Registration
                </Typography>
              </Box>
            </Stack>

            <IconButton
              onClick={handleCloseForm}
              aria-label="Close registration drawer"
              sx={{
                color: 'text.secondary',
                bgcolor: subtleBg,
                border: `1px solid ${hairline}`,
              }}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </Box>
        )}

        {/* Scrollable Registration Form Body */}
        <Box
          sx={{
            flex: 1,
            overflowY: 'auto',
            px: { xs: 2, sm: 3 },
            py: { xs: 2, sm: 2.75 },
            pb: nativeApp ? 4 : isMobile ? 'calc(24px + env(safe-area-inset-bottom, 0px))' : 4,
          }}
        >
          {activeType === 'rider' && (
            <FleetPartnerForm key="rider" kind="rider" releaseInfo={releaseInfo} embedded />
          )}
          {activeType === 'vaygo' && (
            <FleetPartnerForm key="vaygo" kind="vaygo" releaseInfo={releaseInfo} embedded />
          )}
          {activeType === 'seller' && <SellerPartnerForm key="seller" embedded />}
          {activeType === 'taxi' && (
            <FleetPartnerForm key="taxi" kind="taxi" releaseInfo={releaseInfo} embedded />
          )}
        </Box>
      </Drawer>
    </Box>
  );
}
