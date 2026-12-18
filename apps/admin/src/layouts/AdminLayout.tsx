import React, { useState } from 'react';
import { Outlet, useNavigate, useLocation, Link as RouterLink } from 'react-router';
import ErrorBoundary from '../components/ErrorBoundary.tsx';
import { useQuery } from '@tanstack/react-query';
import {
  Badge,
  Box, Drawer, AppBar, Toolbar, List, Typography, Divider,
  ListItem, ListItemButton, ListItemIcon, ListItemText, Chip,
  Avatar, Button, Container, IconButton, Stack, useMediaQuery, useTheme,
} from '@mui/material';
import {
  Dashboard as DashboardIcon,
  Inventory2 as ProductsIcon,
  Category as CategoriesIcon,
  ShoppingCart as OrdersIcon,
  Warehouse as InventoryIcon,
  ReceiptLong as InvoicesIcon,
  People as CustomersIcon,
  LocalOffer as CouponsIcon,
  ContactMail as ContactMailIcon,
  History as AuditIcon,
  Logout as LogoutIcon,
  Storefront as StorefrontIcon,
  SupportAgent as SupportIcon,
  TwoWheeler as DeliveryIcon,
  LocalShipping as CarrierIcon,
  Handshake as PartnerAccountsIcon,
  AccountBalanceWallet as PayoutIcon,
  Shield as PrivacyIcon,
  Menu as MenuIcon,
  Close as CloseIcon,
  Android as AndroidIcon,
  AccountTree as AccountTreeIcon,
  WhatsApp as WhatsAppIcon,
} from '@mui/icons-material';
import { useAdminAuthStore } from '../store/auth.store';
import api from '../api/client';

const DRAWER_WIDTH = 260;

const NAV_ITEMS = [
  { text: 'Dashboard', path: '/', icon: <DashboardIcon /> },
  { text: 'Products & Pricing', path: '/products', icon: <ProductsIcon /> },
  { text: 'Categories', path: '/categories', icon: <CategoriesIcon /> },
  { text: 'Partner Accounts', path: '/partner-accounts', icon: <PartnerAccountsIcon /> },
  { text: 'Partner Sellers', path: '/sellers', icon: <StorefrontIcon /> },
  { text: 'Delivery Partners', path: '/delivery-partners', icon: <DeliveryIcon /> },
  { text: 'E-Shopy VayGo', path: '/carrier-orders', icon: <CarrierIcon /> },
  { text: 'Rider Payouts', path: '/rider-withdrawals', icon: <PayoutIcon /> },
  { text: 'Rider Support', path: '/rider-support', icon: <SupportIcon /> },
  // { text: 'Rider APK Link', path: '/rider-apk', icon: <AndroidIcon /> },
  // { text: 'Rider Test', path: '/rider-test', icon: <DeliveryIcon /> },
  { text: 'Orders & Fulfillment', path: '/orders', icon: <OrdersIcon /> },
  { text: 'Live Inventory', path: '/inventory', icon: <InventoryIcon /> },
  { text: 'Tax Invoices', path: '/invoices', icon: <InvoicesIcon /> },
  { text: 'Customers', path: '/customers', icon: <CustomersIcon /> },
  // { text: 'Members Overview', path: '/members-overview', icon: <AccountTreeIcon /> },
  { text: 'DPDP Privacy Requests', path: '/data-deletion-requests', icon: <PrivacyIcon /> },
  { text: 'Inquiries & Messages', path: '/contact-messages', icon: <ContactMailIcon /> },
  { text: 'Coupons & Promos', path: '/coupons', icon: <CouponsIcon /> },
  { text: 'Audit Logs', path: '/audit-logs', icon: <AuditIcon /> },
  // { text: 'WhatsApp Test', path: '/whatsapp-test', icon: <WhatsAppIcon /> },
];

export default function AdminLayout() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const navigate = useNavigate();
  const location = useLocation();
  const { user, clearAuth } = useAdminAuthStore();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const canViewRiderSupport = ['support', 'order_manager', 'admin', 'super_admin'].includes(user?.role || '');
  const canViewRiderPayouts = ['finance_manager', 'order_manager', 'admin', 'super_admin'].includes(user?.role || '');
  const { data: riderSupportUnread = 0 } = useQuery<number>({
    queryKey: ['admin-rider-support-unread'],
    queryFn: async () => {
      const resp = await api.get('/admin/delivery-support?unreadOnly=true');
      return Number(resp.data?.data?.counts?.unread || 0);
    },
    enabled: canViewRiderSupport,
    refetchInterval: 45_000,
    retry: false,
  });

  const { data: pendingRiderPayouts = 0 } = useQuery<number>({
    queryKey: ['admin-rider-withdrawals-pending'],
    queryFn: async () => {
      const resp = await api.get('/admin/delivery/withdrawals?status=pending');
      return Number(resp.data?.data?.summary?.pendingCount || 0);
    },
    enabled: canViewRiderPayouts,
    refetchInterval: 45_000,
    retry: false,
  });

  const { data: searchingCarrierCount = 0 } = useQuery<number>({
    queryKey: ['admin-carrier-searching-count'],
    queryFn: async () => {
      const resp = await api.get('/admin/carrier/orders?status=searching_rider&limit=10');
      return Number(resp.data?.data?.summary?.searchingRider || 0);
    },
    enabled: canViewRiderSupport,
    refetchInterval: 30_000,
    retry: false,
  });

  const { data: pendingPartnersCount = 0 } = useQuery<number>({
    queryKey: ['admin-partner-accounts-pending'],
    queryFn: async () => {
      const [dlvRes, sellerRes, taxiRes] = await Promise.all([
        api.get('/admin/delivery-partners?status=pending_approval').catch(() => ({ data: { data: [] } })),
        api.get('/admin/sellers?status=pending_approval').catch(() => ({ data: { data: [] } })),
        api.get('/admin/taxi-partners?status=pending_approval').catch(() => ({ data: { data: [] } })),
      ]);
      const d = Array.isArray(dlvRes.data?.data) ? dlvRes.data.data.length : 0;
      const s = Array.isArray(sellerRes.data?.data) ? sellerRes.data.data.length : 0;
      const t = Array.isArray(taxiRes.data?.data) ? taxiRes.data.data.length : 0;
      return d + s + t;
    },
    enabled: canViewRiderSupport,
    refetchInterval: 45_000,
    retry: false,
  });

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // ignore
    }
    clearAuth();
    navigate('/login');
  };

  const drawerContent = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '100vh', bgcolor: '#0f172a', color: '#f8fafc' }}>
      {/* Brand Header */}
      <Toolbar sx={{ px: 3, py: 2.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <Box
            component="img"
            src="/logo-dark.svg"
            alt="E-Shopy"
            sx={{ height: 35, width: 'auto', maxWidth: 180, objectFit: 'contain' }}
          />
        </Box>
        {isMobile && (
          <IconButton onClick={() => setMobileDrawerOpen(false)} sx={{ color: '#94a3b8' }}>
            <CloseIcon fontSize="small" />
          </IconButton>
        )}
      </Toolbar>

      <Divider sx={{ borderColor: '#1e293b' }} />

      {/* Nav List - Scrollable if window is short, leaving footer pinned */}
      <List sx={{ px: 1.5, py: 1.5, flex: 1, overflowY: 'auto' }}>
        {NAV_ITEMS.map((item) => {
          const isSelected = item.path === '/'
            ? location.pathname === '/'
            : location.pathname.startsWith(item.path);

          return (
            <ListItem key={item.text} disablePadding sx={{ mb: 0.5 }}>
              <ListItemButton
                component={RouterLink}
                to={item.path}
                onClick={() => isMobile && setMobileDrawerOpen(false)}
                sx={{
                  borderRadius: '6px',
                  py: 1.25,
                  px: 2,
                  bgcolor: isSelected ? '#FF7900' : 'transparent',
                  color: isSelected ? '#ffffff' : '#94a3b8',
                  boxShadow: isSelected ? '0 4px 12px rgba(255, 121, 0, 0.35)' : 'none',
                  '&:hover': {
                    bgcolor: isSelected ? '#E85D04' : '#1e293b',
                    color: '#ffffff',
                  },
                  transition: 'all 0.15s ease',
                }}
              >
                <ListItemIcon sx={{ color: isSelected ? '#ffffff' : '#94a3b8', minWidth: 38 }}>
                  {item.path === '/rider-support' ? (
                    <Badge color="error" badgeContent={riderSupportUnread} invisible={!riderSupportUnread}>
                      {item.icon}
                    </Badge>
                  ) : item.path === '/rider-withdrawals' ? (
                    <Badge color="warning" badgeContent={pendingRiderPayouts} invisible={!pendingRiderPayouts}>
                      {item.icon}
                    </Badge>
                  ) : item.path === '/partner-accounts' ? (
                    <Badge color="warning" badgeContent={pendingPartnersCount} invisible={!pendingPartnersCount}>
                      {item.icon}
                    </Badge>
                  ) : item.path === '/carrier-orders' ? (
                    <Badge color="warning" badgeContent={searchingCarrierCount} invisible={!searchingCarrierCount}>
                      {item.icon}
                    </Badge>
                  ) : (
                    item.icon
                  )}
                </ListItemIcon>
                <ListItemText
                  primary={item.text}
                  primaryTypographyProps={{
                    fontSize: '0.875rem',
                    fontWeight: isSelected ? 800 : 600,
                  }}
                />
              </ListItemButton>
            </ListItem>
          );
        })}
      </List>

      <Divider sx={{ borderColor: '#1e293b' }} />

      {/* Storefront Link & User footer */}
      <Box sx={{ p: 2 }}>
        <Button
          component="a"
          href="https://eshopy.biz"
          target="_blank"
          rel="noopener noreferrer"
          startIcon={<StorefrontIcon />}
          fullWidth
          variant="outlined"
          size="small"
          sx={{
            borderColor: '#334155',
            color: '#cbd5e1',
            borderRadius: '6px',
            mb: 2,
            fontWeight: 700,
            textTransform: 'none',
            '&:hover': { borderColor: '#94a3b8', color: 'white', bgcolor: 'rgba(255, 255, 255, 0.05)' },
          }}
        >
          View Live Storefront
        </Button>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 1, py: 1, bgcolor: '#1e293b', borderRadius: '6px' }}>
          <Avatar sx={{ width: 34, height: 34, bgcolor: '#FF7900', fontSize: '0.85rem', fontWeight: 800 }}>
            {user?.name?.[0]?.toUpperCase() || 'A'}
          </Avatar>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="caption" fontWeight={800} color="white" noWrap display="block">
              {user?.name || 'Admin'}
            </Typography>
            <Typography variant="caption" sx={{ color: '#94a3b8', fontSize: 10 }} noWrap display="block">
              {user?.email || 'admin@ornate.dev'}
            </Typography>
          </Box>
          <IconButton size="small" onClick={handleLogout} sx={{ color: '#ef4444' }} title="Sign Out">
            <LogoutIcon fontSize="small" />
          </IconButton>
        </Box>
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: '#f8fafc' }}>
      {/* Desktop Permanent Drawer */}
      {!isMobile && (
        <Drawer
          variant="permanent"
          sx={{
            width: DRAWER_WIDTH,
            flexShrink: 0,
            '& .MuiDrawer-paper': {
              width: DRAWER_WIDTH,
              boxSizing: 'border-box',
              borderRight: '1px solid #1e293b',
              bgcolor: '#0f172a',
              color: '#f8fafc',
              height: '100%',
              minHeight: '100vh',
              overflowX: 'hidden',
            },
          }}
        >
          {drawerContent}
        </Drawer>
      )}

      {/* Mobile Slide-Out Drawer */}
      {isMobile && (
        <Drawer
          variant="temporary"
          open={mobileDrawerOpen}
          onClose={() => setMobileDrawerOpen(false)}
          ModalProps={{ keepMounted: true }}
          sx={{
            '& .MuiDrawer-paper': {
              width: DRAWER_WIDTH,
              boxSizing: 'border-box',
              borderRight: '1px solid #1e293b',
              bgcolor: '#0f172a',
              color: '#f8fafc',
              overflowX: 'hidden',
            },
          }}
        >
          {drawerContent}
        </Drawer>
      )}

      {/* Main Content Area */}
      <Box sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {/* Top Header Bar */}
        <AppBar
          position="sticky"
          elevation={0}
          sx={{
            bgcolor: 'rgba(255, 255, 255, 0.95)',
            backdropFilter: 'blur(12px)',
            borderBottom: '1px solid #e2e8f0',
            color: '#0f172a',
          }}
        >
          <Toolbar sx={{ px: { xs: 2, md: 4 }, display: 'flex', justifyContent: 'space-between' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              {isMobile && (
                <IconButton onClick={() => setMobileDrawerOpen(true)} sx={{ color: '#0f172a' }}>
                  <MenuIcon />
                </IconButton>
              )}
              <Typography variant="subtitle1" fontWeight={800} sx={{ letterSpacing: '-0.02em', color: '#0f172a' }}>
                {NAV_ITEMS.find((n) => n.path === '/' ? location.pathname === '/' : location.pathname.startsWith(n.path))?.text || 'Console'}
              </Typography>
            </Box>

            <Stack direction="row" spacing={1.5} alignItems="center">
              <Chip
                label="SUPER ADMIN"
                size="small"
                sx={{
                  bgcolor: '#f1f5f9',
                  color: '#334155',
                  fontWeight: 800,
                  fontSize: 11,
                  display: { xs: 'none', sm: 'inline-flex' },
                }}
              />
            </Stack>
          </Toolbar>
        </AppBar>

        {/* Content Body */}
        <Box component="main" sx={{ flexGrow: 1, p: { xs: 2, sm: 3, md: 4 } }}>
          <ErrorBoundary key={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </Box>
      </Box>
    </Box>
  );
}
