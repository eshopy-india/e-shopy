import { useState, useCallback, useEffect, useRef, type FormEvent } from 'react';
import { Outlet, useNavigate, useLocation, Link as RouterLink } from 'react-router';
import ErrorBoundary from '../components/ErrorBoundary.tsx';
import {
  AppBar, Toolbar, IconButton, Typography, InputBase, Badge,
  Box, Drawer, List, ListItem, ListItemText, ListItemButton,
  BottomNavigation, BottomNavigationAction, Paper, useMediaQuery,
  useTheme, Menu, MenuItem, Divider, Avatar, Chip, Stack, Button, Tooltip,
  Fab, Zoom,
} from '@mui/material';
import {
  Search as SearchIcon,
  ShoppingCart as CartIcon,
  FavoriteBorder as WishlistIcon,
  Home as HomeIcon,
  Category as CategoryIcon,
  Person as PersonIcon,
  MoreHoriz as MoreHorizIcon,
  Close as CloseIcon,
  FmdGood as LocationIcon,
  ChevronRight as ChevronRightIcon,
  Inventory2 as OrdersIcon,
  LocalShipping as CarrierIcon,
  HandshakeOutlined as PartnerIcon,
  Logout as LogoutIcon,
  AccountBalanceWalletOutlined as WalletIcon,
  Login as LoginIcon,
  PersonAddOutlined as PersonAddIcon,
} from '@mui/icons-material';
import { useCartStore } from '../store/cart.store';
import { useAuthStore } from '../store/auth.store';
import { useThemeStore } from '../store/theme.store';
import { useUIStore } from '../store/ui.store';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useDebounce } from '../hooks/useDebounce';
import { useActiveCarrierOrdersCount } from '../hooks/useActiveCarrierOrdersCount';
import { DUMMY_CATEGORIES } from '../data/dummyData';
import api from '../api/client';
import Footer from '../components/Footer.tsx';
import SocialLinks from '../components/SocialLinks.tsx';
import PullToRefreshContainer from '../components/PullToRefreshContainer.tsx';
import { getMainLayoutStyles } from './layoutScrollStyles';
import { isNativeApp } from '../utils/platform.ts';

export default function StorefrontLayout() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const nativeApp = isNativeApp();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const { user, isAuthenticated, clearAuth } = useAuthStore();

  // Guard: Storefront only permits customer accounts. If an admin user ever slips into state, immediately purge.
  useEffect(() => {
    if (user && user.role !== 'customer') {
      clearAuth();
      queryClient.clear();
    }
  }, [user, clearAuth, queryClient]);
  const itemCount = useCartStore((s) => s.itemCount);
  const activeCarrierCount = useActiveCarrierOrdersCount();
  const { mode } = useThemeStore();
  const isLight = mode === 'light';
  const mobileSearchOpen = useUIStore((s) => s.mobileSearchOpen);
  const toggleMobileSearch = useUIStore((s) => s.toggleMobileSearch);
  const openMobileSearch = useUIStore((s) => s.openMobileSearch);

  const { data: walletData } = useQuery({
    queryKey: ['my-wallet-balance'],
    queryFn: async () => {
      try {
        const { data } = await api.get('/wallet/balance');
        return data.data as { balance: number; balanceRupees: number };
      } catch {
        return null;
      }
    },
    enabled: isAuthenticated,
    staleTime: 1000 * 30,
  });

  // Synchronize authenticated user profile (level, walletBalance, etc.) from database
  useQuery({
    queryKey: ['auth-me-sync'],
    queryFn: async () => {
      try {
        const { data } = await api.get('/auth/me');
        if (data.data) {
          if (data.data.role !== 'customer') {
            clearAuth();
            queryClient.clear();
            return null;
          }
          const currentToken = useAuthStore.getState().accessToken;
          if (currentToken) {
            useAuthStore.getState().setAuth(currentToken, {
              ...useAuthStore.getState().user,
              ...data.data,
            });
          }
        }
        return data.data;
      } catch {
        return null;
      }
    },
    enabled: isAuthenticated && user?.role === 'customer',
    staleTime: 1000 * 30,
  });

  const walletBalancePaise = walletData?.balance ?? (user?.walletBalance ?? 0);
  const walletBalanceRupees = (walletBalancePaise / 100).toFixed(2);

  const [searchValue, setSearchValue] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);

  const debouncedSearch = useDebounce(searchValue, 250);

  const { data: apiSuggestions } = useQuery({
    queryKey: ['search-suggestions', debouncedSearch],
    queryFn: async () => {
      const { data } = await api.get(`/search/suggestions?q=${encodeURIComponent(debouncedSearch)}`);
      return data.data as Array<{ type: string; label: string; slug?: string }>;
    },
    enabled: debouncedSearch.length >= 2,
  });

  const suggestions = apiSuggestions ?? [];

  const { data: apiCategories } = useQuery({
    queryKey: ['categories-header'],
    queryFn: async () => {
      try {
        const { data } = await api.get('/categories?parent=null');
        const list = Array.isArray(data.data) ? data.data : [];
        if (list.length > 0) return list as Array<{ id: string; name: string; slug: string; description?: string }>;
      } catch (err) {
        console.warn('Header categories fetch failed, using fallback', err);
      }
      return DUMMY_CATEGORIES;
    },
    staleTime: 1000 * 60 * 10,
  });

  const categories = apiCategories ?? DUMMY_CATEGORIES;

  const handleSearch = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      if (searchValue.trim()) {
        navigate(`/search?q=${encodeURIComponent(searchValue.trim())}`);
        setSearchValue('');
      }
    },
    [searchValue, navigate],
  );

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // ignore
    }
    clearAuth();
    queryClient.clear();
    setAnchorEl(null);
    setDrawerOpen(false);
    navigate('/login', { replace: true });
  };

  const getBottomNavValue = () => {
    if (drawerOpen) return 3;
    if (location.pathname === '/' && location.search.includes('tab=categories')) return 1;
    if (location.pathname.startsWith('/categories')) return 1;
    if (location.pathname === '/') return 0;
    if (location.pathname.startsWith('/orders')) return 2;
    return -1;
  };

  const layoutStyles = getMainLayoutStyles(isMobile, location.pathname);

  return (
    <Box
      sx={{
        ...layoutStyles.outer,
        bgcolor: 'background.default',
      }}
    >
      {/* ---- Desktop Top Banner ---- */}
      {/* {true && (
        <Box
          sx={{
            bgcolor: isLight ? '#172B30' : '#0B0F19',
            color: '#FFFFFF',
            py: 0.8,
            px: 4,
            fontSize: '0.8125rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: `1px solid ${isLight ? 'rgba(255,255,255,0.08)' : '#1E293B'}`,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, color: '#F3F4F6' }}>
              <LocationIcon sx={{ fontSize: 16, color: '#FF7900' }} />
              <span>Deliver to <strong>Mumbai 400021</strong> - Next Day Delivery Available</span>
            </Box>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, color: '#E5E7EB' }}>
            <span>Express Shipping on Orders Over ₹500</span>
          </Box>
        </Box>
      )} */}

      {/* ---- Main Desktop Header ---- */}
      {!isMobile && (
        <AppBar
          position="sticky"
          elevation={0}
          sx={{
            bgcolor: isLight ? 'rgba(255, 255, 255, 0.98)' : 'rgba(15, 23, 42, 0.98)',
            backdropFilter: 'blur(16px)',
            borderBottom: `1px solid ${isLight ? '#E5E7EB' : 'rgba(255, 255, 255, 0.08)'}`,
            color: isLight ? '#172B30' : '#FFFFFF',
            width: '100%',
            maxWidth: '100vw',
          }}
        >
          {/* Row 1: Logo, Search & Actions */}
          <Toolbar sx={{ px: { xs: 2, md: 5 }, py: 1.25, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            {/* Brand Logo */}
            <Box
              component={RouterLink}
              to="/"
              sx={{
                display: 'flex',
                alignItems: 'center',
                textDecoration: 'none',
                mr: 3,
                flexShrink: 0,
                '&:hover img': {
                  transform: 'scale(1.04)',
                },
              }}
            >
              <Box
                component="img"
                src={isLight ? '/logo.svg' : '/logo-dark.svg'}
                alt="E-Shopy"
                sx={{
                  height: 40,
                  width: 'auto',
                  maxWidth: 160,
                  objectFit: 'contain',
                  transition: 'transform 0.2s ease',
                }}
              />
            </Box>

            {/* Live Search Bar */}
            <Box sx={{ position: 'relative', flex: 1, maxWidth: 640, mx: { md: 2, lg: 4 } }}>
              <Box
                component="form"
                onSubmit={handleSearch}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  bgcolor: isLight ? '#F5F6F7' : 'rgba(255, 255, 255, 0.08)',
                  borderRadius: 2.5,
                  px: 2,
                  py: 0.8,
                  border: `1px solid ${isLight ? '#E5E7EB' : 'rgba(255, 255, 255, 0.12)'}`,
                  '&:focus-within': {
                    bgcolor: isLight ? '#FFFFFF' : 'rgba(255, 255, 255, 0.14)',
                    borderColor: '#FF7900',
                    boxShadow: '0 0 0 3px rgba(255, 121, 0, 0.15)',
                  },
                  transition: 'all 0.2s',
                }}
              >
                <SearchIcon sx={{ color: isLight ? '#9CA3AF' : 'rgba(255,255,255,0.6)', mr: 1.5, fontSize: 20 }} />
                <InputBase
                  placeholder="Search flagship gear, watches, apparel…"
                  value={searchValue}
                  onChange={(e) => setSearchValue(e.target.value)}
                  fullWidth
                  sx={{
                    color: isLight ? '#172B30' : 'white',
                    fontSize: '0.875rem',
                    '& input::placeholder': { color: isLight ? '#9CA3AF' : 'rgba(255,255,255,0.5)', opacity: 1 },
                  }}
                />
              </Box>

              {/* Autocomplete Suggestions Dropdown */}
              {suggestions && suggestions.length > 0 && debouncedSearch.length >= 2 && (
                <Paper
                  elevation={8}
                  sx={{
                    position: 'absolute',
                    top: 'calc(100% + 8px)',
                    left: 0,
                    right: 0,
                    zIndex: 1300,
                    bgcolor: isLight ? '#FFFFFF' : '#1e293b',
                    color: isLight ? '#172B30' : 'white',
                    borderRadius: '8px',
                    border: `1px solid ${isLight ? '#E5E7EB' : 'rgba(255,255,255,0.1)'}`,
                    overflow: 'hidden',
                    p: 1,
                  }}
                >
                  {suggestions.slice(0, 5).map((sug, idx) => (
                    <Box
                      key={`${sug.type}-${sug.label}-${idx}`}
                      onClick={() => {
                        setSearchValue(sug.label);
                        navigate(`/search?q=${encodeURIComponent(sug.label)}`);
                      }}
                      sx={{
                        p: 1.5,
                        borderRadius: '6px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '0.875rem',
                        '&:hover': { bgcolor: isLight ? '#F5F6F7' : 'rgba(255,255,255,0.08)' },
                      }}
                    >
                      <span>{sug.label}</span>
                      <Chip label={sug.type} size="small" sx={{ height: 18, fontSize: 10, bgcolor: isLight ? '#E5E7EB' : '#334155', color: isLight ? '#374151' : '#cbd5e1' }} />
                    </Box>
                  ))}
                </Paper>
              )}
            </Box>

            {/* Quick Actions */}
            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ flexShrink: 0 }}>
              <IconButton
                component={RouterLink}
                to="/wishlist"
                sx={{
                  color: isLight ? '#374151' : 'white',
                  bgcolor: isLight ? '#F5F6F7' : 'rgba(255,255,255,0.05)',
                  border: `1px solid ${isLight ? '#E5E7EB' : 'transparent'}`,
                  '&:hover': { bgcolor: isLight ? '#E5E7EB' : 'rgba(255,255,255,0.12)', color: '#FF7900' },
                }}
              >
                <WishlistIcon fontSize="small" />
              </IconButton>

              <IconButton
                component={RouterLink}
                to="/cart"
                sx={{
                  color: isLight ? '#374151' : 'white',
                  bgcolor: isLight ? '#F5F6F7' : 'rgba(255,255,255,0.05)',
                  border: `1px solid ${isLight ? '#E5E7EB' : 'transparent'}`,
                  '&:hover': { bgcolor: isLight ? '#E5E7EB' : 'rgba(255,255,255,0.12)', color: '#FF7900' },
                }}
              >
                <Badge
                  badgeContent={itemCount}
                  sx={{
                    '& .MuiBadge-badge': {
                      fontWeight: 800,
                      fontSize: '0.75rem',
                      height: 20,
                      minWidth: 20,
                      bgcolor: '#FF7900',
                      color: 'white',
                    },
                  }}
                >
                  <CartIcon fontSize="small" />
                </Badge>
              </IconButton>

              {/* Wallet Pill Button beside Cart Icon */}
              {isAuthenticated && (
                <Tooltip title="My Wallet Balance - Click to manage">
                  <Button
                    component={RouterLink}
                    to="/wallet"
                    size="small"
                    startIcon={
                      <WalletIcon
                        sx={{ fontSize: '1.15rem !important', color: '#FF7900' }}
                      />
                    }
                    sx={{
                      textTransform: 'none',
                      fontWeight: 700,
                      fontSize: '0.8125rem',
                      color: isLight ? '#1F2937' : '#F9FAFB',
                      bgcolor: isLight ? '#F5F6F7' : 'rgba(255,255,255,0.06)',
                      border: `1px solid ${isLight ? '#E5E7EB' : 'rgba(255,255,255,0.1)'}`,
                      borderRadius: '20px',
                      px: 1.5,
                      py: 0.5,
                      minHeight: 36,
                      '&:hover': {
                        bgcolor: isLight ? 'rgba(255, 121, 0, 0.08)' : 'rgba(255, 121, 0, 0.15)',
                        borderColor: '#FF7900',
                        color: '#FF7900',
                      },
                      transition: 'all 0.2s',
                    }}
                  >
                    ₹{walletBalanceRupees}
                  </Button>
                </Tooltip>
              )}

              {/* User Avatar Menu */}
              <IconButton
                onClick={(e) => setAnchorEl(e.currentTarget)}
                sx={{ ml: 0.5, p: 0.5 }}
              >
                <Avatar
                  src={user?.profilePicture || user?.avatar}
                  sx={{
                    width: 36,
                    height: 36,
                    bgcolor: isAuthenticated ? '#FF7900' : isLight ? '#F5F6F7' : '#334155',
                    color: isAuthenticated ? '#FFFFFF' : isLight ? '#172B30' : '#FFFFFF',
                    border: `1px solid ${isLight ? '#E5E7EB' : 'transparent'}`,
                    fontSize: '0.9rem',
                    fontWeight: 700,
                  }}
                >
                  {isAuthenticated && user?.name?.[0] ? user.name[0].toUpperCase() : <PersonIcon fontSize="small" />}
                </Avatar>
              </IconButton>
            </Stack>
          </Toolbar>

          {/* Row 2: Category Navigation Strip */}
          <Box
            sx={{
              bgcolor: isLight ? 'rgba(248, 250, 252, 0.95)' : 'rgba(30, 41, 59, 0.95)',
              borderTop: `1px solid ${isLight ? '#E5E7EB' : 'rgba(255, 255, 255, 0.08)'}`,
              px: { xs: 2, md: 5 },
              py: 0.75,
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              overflowX: 'auto',
              '&::-webkit-scrollbar': { display: 'none' },
              msOverflowStyle: 'none',
              scrollbarWidth: 'none',
            }}
          >
            <Typography
              component={RouterLink}
              to="/search"
              sx={{
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                flexShrink: 0,
                fontSize: '0.8125rem',
                fontWeight: 700,
                color: location.pathname === '/search' ? '#FF7900' : isLight ? '#475569' : '#CBD5E1',
                textDecoration: 'none',
                px: 1.25,
                py: 0.5,
                borderRadius: '6px',
                bgcolor: location.pathname === '/search' ? (isLight ? 'rgba(255, 121, 0, 0.08)' : 'rgba(255, 121, 0, 0.15)') : 'transparent',
                '&:hover': { color: '#FF7900', bgcolor: isLight ? '#F1F5F9' : 'rgba(255, 255, 255, 0.06)' },
                transition: 'all 0.15s',
              }}
            >
              All Categories
            </Typography>

            <Divider orientation="vertical" flexItem sx={{ height: 16, my: 'auto', borderColor: isLight ? '#E2E8F0' : '#334155' }} />

            {categories?.map((cat) => (
              <Typography
                key={cat.id}
                component={RouterLink}
                to={`/categories/${cat.slug}`}
                sx={{
                  whiteSpace: 'nowrap',
                  display: 'inline-flex',
                  alignItems: 'center',
                  flexShrink: 0,
                  fontSize: '0.8125rem',
                  fontWeight: 600,
                  color: location.pathname === `/categories/${cat.slug}`
                    ? '#FF7900'
                    : isLight ? '#475569' : '#CBD5E1',
                  textDecoration: 'none',
                  px: 1.25,
                  py: 0.5,
                  borderRadius: '6px',
                  bgcolor: location.pathname === `/categories/${cat.slug}`
                    ? (isLight ? 'rgba(255, 121, 0, 0.08)' : 'rgba(255, 121, 0, 0.15)')
                    : 'transparent',
                  '&:hover': {
                    color: '#FF7900',
                    bgcolor: isLight ? '#F1F5F9' : 'rgba(255, 255, 255, 0.06)',
                  },
                  transition: 'all 0.15s',
                }}
              >
                {cat.name}
              </Typography>
            ))}
          </Box>
        </AppBar>
      )}

      {/* ---- Mobile Header (App Style) ---- */}
      {isMobile && (
        <Box sx={{ flexShrink: 0, zIndex: 1200 }}>
          <AppBar
            position="static"
            elevation={0}
            sx={{
              bgcolor: isLight ? '#FFFFFF' : '#0F172A',
              color: isLight ? '#172B30' : '#FFFFFF',
              borderBottom: `1px solid ${isLight ? '#E5E7EB' : 'rgba(255, 255, 255, 0.08)'}`,
              pt: nativeApp ? '6px' : 0,
            }}
          >
            <Toolbar sx={{ px: 2, minHeight: 56, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Box
                component={RouterLink}
                to="/"
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  textDecoration: 'none',
                }}
              >
                <Box
                  component="img"
                  src="/logo.svg"
                  alt="E-Shopy"
                  sx={{
                    height: 32,
                    width: 'auto',
                    maxWidth: 130,
                    objectFit: 'contain',
                  }}
                />
              </Box>

              <Stack direction="row" spacing={0.75} alignItems="center">
                {isAuthenticated && (
                  <Button
                    component={RouterLink}
                    to="/wallet"
                    size="small"
                    startIcon={
                      <WalletIcon
                        sx={{ fontSize: '1rem !important', color: '#FF7900' }}
                      />
                    }
                    sx={{
                      textTransform: 'none',
                      fontWeight: 800,
                      fontSize: '0.75rem',
                      color: isLight ? '#1F2937' : '#F9FAFB',
                      bgcolor: isLight ? '#F5F6F7' : 'rgba(255,255,255,0.08)',
                      border: `1px solid ${isLight ? '#E5E7EB' : 'rgba(255,255,255,0.12)'}`,
                      borderRadius: '16px',
                      px: 1,
                      py: 0.25,
                      minHeight: 30,
                      '&:hover': {
                        bgcolor: isLight ? 'rgba(255, 121, 0, 0.08)' : 'rgba(255, 121, 0, 0.15)',
                        borderColor: '#FF7900',
                        color: '#FF7900',
                      },
                      transition: 'all 0.2s',
                    }}
                  >
                    ₹{walletBalanceRupees}
                  </Button>
                )}

                {/* Search toggle button on top right, immediately left of light/dark toggle */}
                <IconButton
                  onClick={() => {
                    if (location.pathname !== '/' && location.pathname !== '/search') {
                      navigate('/?tab=categories');
                      openMobileSearch();
                    } else {
                      toggleMobileSearch();
                    }
                  }}
                  size="small"
                  aria-label="Search"
                  sx={{
                    color: mobileSearchOpen ? '#FF7900' : (isLight ? '#374151' : '#F8FAFC'),
                    p: 0.75,
                    bgcolor: mobileSearchOpen ? (isLight ? 'rgba(255,121,0,0.1)' : 'rgba(255,121,0,0.22)') : 'transparent',
                    borderRadius: '8px',
                    transition: 'all 0.2s',
                  }}
                >
                  <SearchIcon fontSize="small" sx={{ color: mobileSearchOpen ? '#FF7900' : 'inherit' }} />
                </IconButton>

                <IconButton
                  component={RouterLink}
                  to="/cart"
                  sx={{ color: isLight ? '#172B30' : 'white', p: 0.75 }}
                >
                  <Badge
                    badgeContent={itemCount}
                    sx={{
                      '& .MuiBadge-badge': {
                        bgcolor: '#FF7900',
                        color: 'white',
                        fontWeight: 800,
                        fontSize: '0.7rem',
                      },
                    }}
                  >
                    <CartIcon fontSize="small" />
                  </Badge>
                </IconButton>

                <IconButton
                  component={RouterLink}
                  to={isAuthenticated ? '/account' : '/login'}
                  aria-label={isAuthenticated ? 'My Account' : 'Sign In'}
                  sx={{ p: 0.25, ml: 0.25 }}
                >
                  <Avatar
                    src={user?.profilePicture || user?.avatar}
                    alt={user?.name || 'Profile'}
                    sx={{
                      width: 30,
                      height: 30,
                      bgcolor: '#FF7900',
                      color: 'white',
                      fontSize: '0.82rem',
                      fontWeight: 800,
                      border: `1.5px solid ${isLight ? 'rgba(255, 121, 0, 0.35)' : 'rgba(255, 255, 255, 0.2)'}`,
                    }}
                  >
                    {isAuthenticated && user?.name?.[0] ? user.name[0].toUpperCase() : <PersonIcon sx={{ fontSize: 18 }} />}
                  </Avatar>
                </IconButton>
              </Stack>
            </Toolbar>
          </AppBar>
        </Box>
      )}

      {/* Mobile More Bottom Sheet (Slide-up card replacing left sidebar) */}
      <Drawer
        anchor="bottom"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        PaperProps={{
          sx: {
            borderRadius: '20px 20px 0 0',
            maxHeight: '86vh',
            bgcolor: isLight ? '#FFFFFF' : '#0F172A',
            color: isLight ? '#172B30' : 'white',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          },
        }}
      >
        <Box sx={{ pt: 1.25, pb: 0.25, display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
          <Box sx={{ width: 38, height: 4, borderRadius: 999, bgcolor: isLight ? '#CBD5E1' : '#334155' }} />
        </Box>
        <Box sx={{ px: 2.5, py: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: `1px solid ${isLight ? '#E5E7EB' : '#1E293B'}`, flexShrink: 0 }}>
          <Box
            component="img"
            src="/logo.svg"
            alt="E-Shopy"
            sx={{
              height: 30,
              width: 'auto',
              maxWidth: 124,
              objectFit: 'contain',
            }}
          />
          <IconButton sx={{ color: isLight ? '#64748B' : '#94A3B8' }} onClick={() => setDrawerOpen(false)}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>

        <Box sx={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', pb: nativeApp ? '12px' : 'env(safe-area-inset-bottom, 0px)' }}>

        {/* User Card in Drawer */}
        <Box sx={{ p: 2.5, bgcolor: isLight ? '#F5F6F7' : '#1E293B', borderBottom: `1px solid ${isLight ? '#E5E7EB' : '#334155'}` }}>
          {isAuthenticated ? (
            <Box>
              <Stack direction="row" spacing={1.5} alignItems="center">
                <Avatar src={user?.profilePicture || user?.avatar} sx={{ bgcolor: '#FF7900', color: 'white', width: 44, height: 44, fontWeight: 700 }}>
                  {user?.name?.[0]?.toUpperCase()}
                </Avatar>
                <Box sx={{ overflow: 'hidden' }}>
                  <Typography variant="subtitle2" fontWeight={800} color={isLight ? '#172B30' : 'white'} noWrap>{user?.name}</Typography>
                  <Typography variant="caption" sx={{ color: isLight ? '#64748B' : '#94A3B8' }} noWrap>{user?.email}</Typography>
                </Box>
              </Stack>

              {/* Wallet Information Banner inside Drawer */}
              <Box
                component={RouterLink}
                to="/wallet"
                onClick={() => setDrawerOpen(false)}
                sx={{
                  mt: 2,
                  p: 1.5,
                  borderRadius: 2,
                  bgcolor: isLight ? '#FFFFFF' : '#0F172A',
                  border: '1px solid',
                  borderColor: isLight ? 'rgba(255, 121, 0, 0.35)' : 'rgba(255, 121, 0, 0.45)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  textDecoration: 'none',
                  color: 'inherit',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
                  transition: 'all 0.2s',
                  '&:hover': {
                    borderColor: '#FF7900',
                    transform: 'translateY(-1px)',
                  },
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                  <Box
                    sx={{
                      width: 34,
                      height: 34,
                      borderRadius: 1.5,
                      bgcolor: 'rgba(255, 121, 0, 0.15)',
                      color: '#FF7900',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <WalletIcon sx={{ fontSize: 20 }} />
                  </Box>
                  <Box>
                    <Typography variant="caption" sx={{ color: isLight ? '#64748B' : '#94A3B8', fontWeight: 600, display: 'block', fontSize: '0.7rem' }}>
                      Wallet Balance
                    </Typography>
                    <Typography variant="subtitle2" sx={{ fontWeight: 800, color: '#FF7900', lineHeight: 1.1 }}>
                      ₹{walletBalanceRupees}
                    </Typography>
                  </Box>
                </Box>
                <Chip
                  label="Manage"
                  size="small"
                  sx={{
                    bgcolor: '#FF7900',
                    color: 'white',
                    fontWeight: 700,
                    fontSize: '0.675rem',
                    height: 22,
                    cursor: 'pointer',
                  }}
                />
              </Box>
            </Box>
          ) : (
            <Box>
              <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1, color: isLight ? '#172B30' : 'white' }}>Welcome to E-Shopy</Typography>
              <Button
                variant="contained"
                size="small"
                fullWidth
                component={RouterLink}
                to="/login"
                onClick={() => setDrawerOpen(false)}
                sx={{ bgcolor: '#FF7900', color: 'white', fontWeight: 700, borderRadius: 1, py: 1, '&:hover': { bgcolor: '#E85D04' } }}
              >
                Sign In / Register
              </Button>
            </Box>
          )}
        </Box>

        {/* Authenticated Quick Links */}
        {isAuthenticated && (
          <List sx={{ px: 1.5, pt: 1.5, pb: 0.5 }}>
            <ListItem disablePadding>
              <ListItemButton
                component={RouterLink}
                to="/wallet"
                onClick={() => setDrawerOpen(false)}
                sx={{
                  borderRadius: 2,
                  py: 1,
                  bgcolor: location.pathname === '/wallet' ? (isLight ? 'rgba(255, 121, 0, 0.08)' : 'rgba(255, 121, 0, 0.15)') : 'transparent',
                  '&:hover': { bgcolor: isLight ? '#F5F6F7' : 'rgba(255,255,255,0.06)' },
                }}
              >
                <WalletIcon sx={{ color: '#FF7900', mr: 1.5, fontSize: 20 }} />
                <ListItemText
                  primary="My Wallet"
                  primaryTypographyProps={{ fontSize: '0.9rem', fontWeight: 700, color: isLight ? '#172B30' : 'white' }}
                />
                <Chip
                  label={`₹${walletBalanceRupees}`}
                  size="small"
                  sx={{
                    fontWeight: 700,
                    fontSize: '0.725rem',
                    bgcolor: 'rgba(255, 121, 0, 0.15)',
                    color: '#FF7900',
                    height: 22,
                  }}
                />
              </ListItemButton>
            </ListItem>

            <ListItem disablePadding sx={{ mt: 0.5 }}>
              <ListItemButton
                component={RouterLink}
                to="/orders"
                onClick={() => setDrawerOpen(false)}
                sx={{ borderRadius: 2, py: 1 }}
              >
                <OrdersIcon sx={{ color: '#64748B', mr: 1.5, fontSize: 20 }} />
                <ListItemText
                  primary="My Orders"
                  primaryTypographyProps={{ fontSize: '0.9rem', fontWeight: 600, color: isLight ? '#172B30' : 'white' }}
                />
                <ChevronRightIcon sx={{ color: '#9CA3AF', fontSize: 18 }} />
              </ListItemButton>
            </ListItem>

            <ListItem disablePadding sx={{ mt: 0.5 }}>
              <ListItemButton
                component={RouterLink}
                to="/account"
                onClick={() => setDrawerOpen(false)}
                sx={{ borderRadius: 2, py: 1 }}
              >
                <PersonIcon sx={{ color: '#64748B', mr: 1.5, fontSize: 20 }} />
                <ListItemText
                  primary="My Account & Addresses"
                  primaryTypographyProps={{ fontSize: '0.9rem', fontWeight: 600, color: isLight ? '#172B30' : 'white' }}
                />
                <ChevronRightIcon sx={{ color: '#9CA3AF', fontSize: 18 }} />
              </ListItemButton>
            </ListItem>
            <Divider sx={{ my: 1 }} />
          </List>
        )}

        {/* Services & Partner Ecosystem */}
        <List sx={{ px: 1.5, pt: 1, pb: 0.5 }}>
          <Typography variant="caption" sx={{ px: 2, color: isLight ? '#6B7280' : '#64748b', fontWeight: 800, letterSpacing: '0.05em' }}>
            SERVICES &amp; PARTNERS
          </Typography>
          <ListItem disablePadding sx={{ mt: 0.5 }}>
            <ListItemButton
              component={RouterLink}
              to="/vaygo"
              onClick={() => setDrawerOpen(false)}
              sx={{ borderRadius: 2, py: 1 }}
            >
              <CarrierIcon sx={{ color: '#FF7900', mr: 1.5, fontSize: 20 }} />
              <ListItemText
                primary="E-Shopy VayGo"
                primaryTypographyProps={{ fontSize: '0.9rem', fontWeight: 700, color: isLight ? '#172B30' : 'white' }}
              />
              {activeCarrierCount > 0 && (
                <Chip
                  label={`${activeCarrierCount} active`}
                  size="small"
                  sx={{
                    mr: 0.75,
                    height: 20,
                    fontWeight: 800,
                    fontSize: '0.68rem',
                    bgcolor: '#FF7900',
                    color: '#FFFFFF',
                  }}
                />
              )}
              <ChevronRightIcon sx={{ color: '#9CA3AF', fontSize: 18 }} />
            </ListItemButton>
          </ListItem>

          <ListItem disablePadding sx={{ mt: 0.5 }}>
            <ListItemButton
              component={RouterLink}
              to="/partners"
              onClick={() => setDrawerOpen(false)}
              sx={{ borderRadius: 2, py: 1 }}
            >
              <PartnerIcon sx={{ color: '#FF7900', mr: 1.5, fontSize: 20 }} />
              <ListItemText
                primary="Become a Partner"
                secondary="Rider · VayGo · Seller · ODOO Taxi"
                primaryTypographyProps={{ fontSize: '0.9rem', fontWeight: 700, color: isLight ? '#172B30' : 'white' }}
                secondaryTypographyProps={{ fontSize: '0.72rem' }}
              />
              <ChevronRightIcon sx={{ color: '#9CA3AF', fontSize: 18 }} />
            </ListItemButton>
          </ListItem>
          <Divider sx={{ my: 1 }} />
        </List>

        {/* Category Links */}
        <List sx={{ px: 1.5, py: 1 }}>
          <Typography variant="caption" sx={{ px: 2, color: isLight ? '#6B7280' : '#64748b', fontWeight: 800, letterSpacing: '0.05em' }}>
            DEPARTMENTS
          </Typography>
          {categories?.map((cat) => (
            <ListItem key={cat.id} disablePadding sx={{ mt: 0.5 }}>
              <ListItemButton
                component={RouterLink}
                to={`/categories/${cat.slug}`}
                onClick={() => setDrawerOpen(false)}
                sx={{
                  borderRadius: 2,
                  py: 1,
                  '&:hover': { bgcolor: isLight ? '#F5F6F7' : 'rgba(255,255,255,0.06)' },
                }}
              >
                <ListItemText
                  primary={cat.name}
                  primaryTypographyProps={{ fontSize: '0.9rem', fontWeight: 600, color: isLight ? '#172B30' : 'white' }}
                />
                <ChevronRightIcon sx={{ color: isLight ? '#9CA3AF' : '#64748b', fontSize: 18 }} />
              </ListItemButton>
            </ListItem>
          ))}
        </List>

        <Box sx={{ mt: 'auto', p: 2, borderTop: `1px solid ${isLight ? '#E5E7EB' : '#1E293B'}`, display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.25, pb: 1, borderBottom: `1px dashed ${isLight ? '#E5E7EB' : '#1E293B'}` }}>
            <Typography
              component={RouterLink}
              to="/privacy-policy"
              onClick={() => setDrawerOpen(false)}
              variant="caption"
              sx={{ color: isLight ? '#64748B' : '#94A3B8', textDecoration: 'none', fontWeight: 600, '&:hover': { color: '#FF7900' } }}
            >
              Privacy Policy
            </Typography>
            <Typography
              component={RouterLink}
              to="/terms-and-conditions"
              onClick={() => setDrawerOpen(false)}
              variant="caption"
              sx={{ color: isLight ? '#64748B' : '#94A3B8', textDecoration: 'none', fontWeight: 600, '&:hover': { color: '#FF7900' } }}
            >
              Terms
            </Typography>
            <Typography
              component={RouterLink}
              to="/data-deletion-requests"
              onClick={() => setDrawerOpen(false)}
              variant="caption"
              sx={{ color: isLight ? '#64748B' : '#94A3B8', textDecoration: 'none', fontWeight: 600, '&:hover': { color: '#FF7900' } }}
            >
              Data Deletion
            </Typography>
            <Typography
              component={RouterLink}
              to="/contact"
              onClick={() => setDrawerOpen(false)}
              variant="caption"
              sx={{ color: isLight ? '#64748B' : '#94A3B8', textDecoration: 'none', fontWeight: 600, '&:hover': { color: '#FF7900' } }}
            >
              Contact Us
            </Typography>
          </Box>
          <Box sx={{ py: 0.5 }}>
            <SocialLinks variant="surface" size="small" label="Follow Us" justifyContent="center" />
          </Box>
          {isAuthenticated && (
            <Button
              onClick={handleLogout}
              fullWidth
              variant="outlined"
              color="error"
              size="small"
              startIcon={<LogoutIcon />}
              sx={{
                borderColor: isLight ? 'rgba(217, 45, 32, 0.35)' : 'rgba(248, 113, 113, 0.4)',
                color: isLight ? '#D92D20' : '#F87171',
                bgcolor: isLight ? 'rgba(217, 45, 32, 0.04)' : 'rgba(217, 45, 32, 0.08)',
                borderRadius: 1,
                fontWeight: 700,
                py: 1,
                '&:hover': {
                  borderColor: '#D92D20',
                  bgcolor: isLight ? 'rgba(217, 45, 32, 0.1)' : 'rgba(217, 45, 32, 0.18)',
                },
              }}
            >
              Sign Out
            </Button>
          )}
        </Box>
        </Box>
      </Drawer>

      {/* Account Menu */}
      <Menu
        id="account-menu"
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={() => setAnchorEl(null)}
        transformOrigin={{ horizontal: 'right', vertical: 'top' }}
        anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
        MenuListProps={{ sx: { p: 0 } }}
        PaperProps={{
          elevation: 6,
          sx: {
            mt: 1.5,
            minWidth: isAuthenticated ? 230 : 285,
            borderRadius: '12px',
            p: isAuthenticated ? 1 : 0,
            border: `1px solid ${isLight ? '#e2e8f0' : 'rgba(255,255,255,0.1)'}`,
            boxShadow: isLight
              ? '0 12px 32px rgba(0, 0, 0, 0.12), 0 2px 6px rgba(0,0,0,0.04)'
              : '0 12px 32px rgba(0, 0, 0, 0.45)',
          },
        }}
      >
        {isAuthenticated ? [
          <Box key="header" sx={{ px: 2, py: 1.5 }}>
            <Typography variant="subtitle2" fontWeight={800}>{user?.name}</Typography>
            <Typography variant="caption" color="text.secondary">{user?.email}</Typography>
          </Box>,
          <Divider key="div1" sx={{ my: 1 }} />,
          <MenuItem key="orders" component={RouterLink} to="/orders" onClick={() => setAnchorEl(null)} sx={{ borderRadius: 1.5 }}>
            <OrdersIcon fontSize="small" sx={{ mr: 1.5, color: '#64748b' }} />
            My Orders
          </MenuItem>,
          <MenuItem key="wishlist" component={RouterLink} to="/wishlist" onClick={() => setAnchorEl(null)} sx={{ borderRadius: 1.5 }}>
            <WishlistIcon fontSize="small" sx={{ mr: 1.5, color: '#64748b' }} />
            My Wishlist
          </MenuItem>,
          <MenuItem
            key="wallet"
            component={RouterLink}
            to="/wallet"
            onClick={() => setAnchorEl(null)}
            sx={{
              borderRadius: 1.5,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center' }}>
              <WalletIcon fontSize="small" sx={{ mr: 1.5, color: '#FF7900' }} />
              My Wallet
            </Box>
            <Chip
              label={`₹${walletBalanceRupees}`}
              size="small"
              sx={{
                fontWeight: 700,
                fontSize: '0.725rem',
                bgcolor: isLight ? 'rgba(255, 121, 0, 0.1)' : 'rgba(255, 121, 0, 0.2)',
                color: '#FF7900',
                border: '1px solid rgba(255, 121, 0, 0.3)',
                height: 22,
              }}
            />
          </MenuItem>,
          <MenuItem key="account" component={RouterLink} to="/account" onClick={() => setAnchorEl(null)} sx={{ borderRadius: 1.5 }}>
            <PersonIcon fontSize="small" sx={{ mr: 1.5, color: '#64748b' }} />
            Profile
          </MenuItem>,
          <Divider key="div2" sx={{ my: 1 }} />,
          <MenuItem key="logout" onClick={handleLogout} sx={{ borderRadius: 1.5, color: 'error.main', fontWeight: 600 }}>
            <LogoutIcon fontSize="small" sx={{ mr: 1.5 }} />
            Sign Out
          </MenuItem>,
        ] : (
          <Box sx={{ p: 2, minWidth: 275, maxWidth: 310 }}>
            {/* Header */}
            <Box sx={{ mb: 1.75 }}>
              <Typography
                variant="subtitle2"
                sx={{
                  fontWeight: 800,
                  fontSize: '0.95rem',
                  color: isLight ? '#172B30' : '#FFFFFF',
                  lineHeight: 1.3,
                }}
              >
                Welcome to E-Shopy
              </Typography>
              <Typography
                variant="caption"
                sx={{
                  color: isLight ? '#64748B' : '#94A3B8',
                  display: 'block',
                  mt: 0.5,
                  fontSize: '0.78rem',
                  lineHeight: 1.4,
                }}
              >
                Sign in to track orders, earn referral margins & manage your wallet.
              </Typography>
            </Box>

            {/* Action Buttons */}
            <Stack spacing={1.25} sx={{ mb: 1.5 }}>
              <Button
                component={RouterLink}
                to="/login"
                onClick={() => setAnchorEl(null)}
                variant="contained"
                fullWidth
                startIcon={<LoginIcon sx={{ fontSize: '1.1rem !important' }} />}
                sx={{
                  bgcolor: '#FF7900',
                  color: '#FFFFFF',
                  fontWeight: 800,
                  fontSize: '0.875rem',
                  textTransform: 'none',
                  borderRadius: '10px',
                  py: 1,
                  boxShadow: '0 4px 14px rgba(255, 121, 0, 0.35)',
                  '&:hover': {
                    bgcolor: '#E06B00',
                    boxShadow: '0 6px 18px rgba(255, 121, 0, 0.45)',
                  },
                }}
              >
                Sign In
              </Button>

              <Button
                component={RouterLink}
                to="/register"
                onClick={() => setAnchorEl(null)}
                variant="outlined"
                fullWidth
                startIcon={<PersonAddIcon sx={{ fontSize: '1.1rem !important' }} />}
                sx={{
                  borderColor: isLight ? '#FF7900' : '#FF7900',
                  color: '#FF7900',
                  fontWeight: 700,
                  fontSize: '0.875rem',
                  textTransform: 'none',
                  borderRadius: '10px',
                  py: 0.85,
                  borderWidth: '1.5px',
                  bgcolor: isLight ? 'rgba(255, 121, 0, 0.04)' : 'rgba(255, 121, 0, 0.08)',
                  '&:hover': {
                    borderWidth: '1.5px',
                    borderColor: '#E06B00',
                    bgcolor: isLight ? 'rgba(255, 121, 0, 0.1)' : 'rgba(255, 121, 0, 0.16)',
                  },
                }}
              >
                Create New Account
              </Button>
            </Stack>

            <Divider sx={{ my: 1.25 }} />

            {/* Quick Access Menu Items */}
            <Typography
              variant="caption"
              sx={{
                px: 0.5,
                fontWeight: 700,
                color: isLight ? '#94A3B8' : '#64748B',
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
                fontSize: '0.675rem',
              }}
            >
              Quick Access
            </Typography>

            <Box sx={{ mt: 0.5, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
              <MenuItem
                component={RouterLink}
                to="/orders"
                onClick={() => setAnchorEl(null)}
                sx={{
                  borderRadius: '8px',
                  py: 0.75,
                  px: 1,
                  fontSize: '0.825rem',
                  fontWeight: 600,
                  color: isLight ? '#334155' : '#CBD5E1',
                  '&:hover': { bgcolor: isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)' },
                }}
              >
                <OrdersIcon sx={{ fontSize: '1.05rem', mr: 1.25, color: '#64748B' }} />
                My Orders
              </MenuItem>
              <MenuItem
                component={RouterLink}
                to="/wishlist"
                onClick={() => setAnchorEl(null)}
                sx={{
                  borderRadius: '8px',
                  py: 0.75,
                  px: 1,
                  fontSize: '0.825rem',
                  fontWeight: 600,
                  color: isLight ? '#334155' : '#CBD5E1',
                  '&:hover': { bgcolor: isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)' },
                }}
              >
                <WishlistIcon sx={{ fontSize: '1.05rem', mr: 1.25, color: '#64748B' }} />
                My Wishlist
              </MenuItem>
              <MenuItem
                component={RouterLink}
                to="/wallet"
                onClick={() => setAnchorEl(null)}
                sx={{
                  borderRadius: '8px',
                  py: 0.75,
                  px: 1,
                  fontSize: '0.825rem',
                  fontWeight: 600,
                  color: isLight ? '#334155' : '#CBD5E1',
                  '&:hover': { bgcolor: isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)' },
                }}
              >
                <WalletIcon sx={{ fontSize: '1.05rem', mr: 1.25, color: '#FF7900' }} />
                Wallet & Commissions
              </MenuItem>
            </Box>
          </Box>
        )}
      </Menu>

      {/* Main Page Outlet */}
      <Box component="main" ref={mainScrollRef} sx={layoutStyles.main}>
        <Box sx={layoutStyles.outletWrapper}>
          {isMobile && !layoutStyles.isSplitMobile ? (
            <PullToRefreshContainer
              scrollContainerRef={mainScrollRef}
              onRefresh={async () => {
                await queryClient.invalidateQueries();
                await queryClient.refetchQueries({ type: 'active' });
              }}
            >
              <ErrorBoundary key={location.pathname}>
                <Outlet />
              </ErrorBoundary>
            </PullToRefreshContainer>
          ) : (
            <ErrorBoundary key={location.pathname}>
              <Outlet />
            </ErrorBoundary>
          )}
        </Box>
      </Box>

      {/* Global Footer on Desktop only (Mobile uses the More bottom sheet like native app) */}
      {!isMobile && !nativeApp && <Footer />}

      {/* ---- Mobile Native Bottom App Bar (Android / iOS feel) ---- */}
      {isMobile && (
        <Paper
          elevation={8}
          sx={{
            flexShrink: 0,
            zIndex: 1100,
            bgcolor: isLight ? 'rgba(255, 255, 255, 0.98)' : 'rgba(15, 23, 42, 0.98)',
            backdropFilter: 'blur(20px)',
            borderTop: `1px solid ${isLight ? '#E5E7EB' : 'rgba(255, 255, 255, 0.08)'}`,
            paddingBottom: nativeApp ? '4px' : 'env(safe-area-inset-bottom, 0px)',
          }}
        >
          <BottomNavigation
            value={getBottomNavValue()}
            showLabels
            sx={{
              height: 60,
              bgcolor: 'transparent',
              '& .MuiBottomNavigationAction-root': {
                color: isLight ? '#64748B' : '#94A3B8',
                minWidth: 'auto',
                py: 0.5,
                '&.Mui-selected': {
                  color: '#FF7900',
                  fontWeight: 800,
                },
                '& .MuiBottomNavigationAction-label': {
                  fontSize: '0.7rem',
                  fontWeight: 600,
                  mt: 0.25,
                },
              },
            }}
          >
            <BottomNavigationAction
              label="Home"
              icon={<HomeIcon />}
              component={RouterLink}
              to="/"
            />
            <BottomNavigationAction
              label="Categories"
              icon={<CategoryIcon />}
              component={RouterLink}
              to="/?tab=categories"
            />
            <BottomNavigationAction
              label="My Orders"
              icon={<OrdersIcon />}
              component={RouterLink}
              to={isAuthenticated ? '/orders' : '/login'}
            />
            <BottomNavigationAction
              label="More"
              icon={
                <Badge
                  badgeContent={activeCarrierCount}
                  max={99}
                  invisible={activeCarrierCount <= 0}
                  sx={{
                    '& .MuiBadge-badge': {
                      bgcolor: '#FF7900',
                      color: '#FFFFFF',
                      fontWeight: 900,
                      fontSize: '0.62rem',
                      minWidth: 16,
                      height: 16,
                    },
                  }}
                >
                  <MoreHorizIcon />
                </Badge>
              }
              onClick={() => setDrawerOpen(true)}
            />
          </BottomNavigation>
        </Paper>
      )}

      {/* ---- Floating Cart Button ---- */}
      <Zoom in={itemCount > 0 && !location.pathname.startsWith('/cart') && !location.pathname.startsWith('/checkout') && !location.pathname.startsWith('/carrier')}>
        <Fab
          component={RouterLink}
          to="/cart"
          aria-label="Open cart"
          sx={{
            position: 'fixed',
            bottom: isMobile ? 'calc(68px + env(safe-area-inset-bottom, 0px))' : 28,
            right: 24,
            zIndex: 1050,
            bgcolor: '#FF7900',
            color: '#fff',
            '&:hover': { bgcolor: '#E85D04', transform: 'scale(1.08)' },
            boxShadow: '0 8px 24px rgba(255, 121, 0, 0.4)',
            transition: 'transform 0.2s ease, background-color 0.2s ease',
          }}
        >
          <Badge
            badgeContent={itemCount}
            sx={{
              '& .MuiBadge-badge': {
                bgcolor: '#fff',
                color: '#FF7900',
                fontWeight: 800,
                fontSize: '0.7rem',
                minWidth: 18,
                height: 18,
              },
            }}
          >
            <CartIcon />
          </Badge>
        </Fab>
      </Zoom>
    </Box>
  );
}
