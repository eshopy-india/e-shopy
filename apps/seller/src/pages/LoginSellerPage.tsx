import React, { useState, useEffect } from 'react';
import { useNavigate, Link as RouterLink } from 'react-router';
import {
  Box,
  Container,
  Paper,
  Typography,
  TextField,
  Button,
  Stack,
  Alert,
  CircularProgress,
  InputAdornment,
  IconButton,
} from '@mui/material';
import {
  Visibility,
  VisibilityOff,
  Login as LoginIcon,
} from '@mui/icons-material';
import api from '../api/client';
import { useSellerAuthStore } from '../store/auth.store';

export default function LoginSellerPage() {
  const navigate = useNavigate();
  const { setAuth, isAuthenticated } = useSellerAuthStore();

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ identifier?: string; password?: string }>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const errors: { identifier?: string; password?: string } = {};
    if (!identifier.trim()) errors.identifier = 'Enter your Seller ID or Mobile Number.';
    if (!password) errors.password = 'Enter your password.';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsLoading(true);
    try {
      const resp = await api.post('/seller/login', {
        identifier: identifier.trim(),
        password,
      }).catch(() => api.post('/store/login', {
        identifier: identifier.trim(),
        password,
      }));

      if (resp.data?.success) {
        const { accessToken, refreshToken, seller, store } = resp.data.data;
        setAuth(accessToken, seller || store, refreshToken);
        navigate('/');
      }
    } catch (err: any) {
      setError(
        err.response?.data?.error?.message || 'Login failed. Please check your credentials.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Box
      sx={{
        minHeight: '100vh',
        bgcolor: '#F8FAFC',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        py: 4,
      }}
    >
      <Container maxWidth="xs">
        <Paper
          elevation={1}
          sx={{
            p: { xs: 3, sm: 4 },
            borderRadius: 3,
            bgcolor: '#FFFFFF',
            textAlign: 'center',
          }}
        >
          {/* Brand Logo */}
          <Box
            component="img"
            src="/logo.svg"
            alt="E-Shopy"
            sx={{ height: 38, width: 'auto', maxWidth: 200, objectFit: 'contain', mx: 'auto', mb: 2 }}
          />

          <Box sx={{ mb: 3 }}>
            <Typography variant="h5" sx={{ fontWeight: 800, color: '#172B30' }}>
              Seller Portal Sign In
            </Typography>
            <Typography variant="body2" sx={{ color: '#64748B', mt: 0.5 }}>
              Manage your products, live inventory, and customer orders
            </Typography>
          </Box>

          {error && (
            <Alert severity="error" sx={{ mb: 2.5, borderRadius: 2, textAlign: 'left' }}>
              {error}
            </Alert>
          )}

          <Box component="form" onSubmit={handleSubmit} noValidate>
            <Stack spacing={2.5}>
              <TextField
                fullWidth
                label="Seller ID or Mobile Number"
                placeholder="e.g. SLR00001 or 9876543210"
                value={identifier}
                error={Boolean(fieldErrors.identifier || error)}
                helperText={fieldErrors.identifier}
                onChange={(e) => {
                  setFieldErrors((prev) => ({ ...prev, identifier: undefined }));
                  setError(null);
                  setIdentifier(e.target.value);
                }}
                autoFocus
              />

              <TextField
                fullWidth
                type={showPassword ? 'text' : 'password'}
                label="Password"
                value={password}
                error={Boolean(fieldErrors.password || error)}
                helperText={fieldErrors.password}
                onChange={(e) => {
                  setFieldErrors((prev) => ({ ...prev, password: undefined }));
                  setError(null);
                  setPassword(e.target.value);
                }}
                InputProps={{
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton onClick={() => setShowPassword(!showPassword)} edge="end">
                        {showPassword ? <VisibilityOff /> : <Visibility />}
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
                disabled={isLoading}
                startIcon={isLoading ? <CircularProgress size={20} color="inherit" /> : <LoginIcon />}
                sx={{ py: 1.25, fontWeight: 800 }}
              >
                {isLoading ? 'Signing In...' : 'Sign In as Seller'}
              </Button>
            </Stack>
          </Box>

          <Box sx={{ mt: 3, pt: 2, borderTop: '1px solid #E2E8F0' }}>
            <Typography variant="body2" sx={{ color: '#64748B' }}>
              Don't have a partner seller account yet?{' '}
              <Button
                component={RouterLink}
                to="/register"
                sx={{ textTransform: 'none', fontWeight: 700, color: '#FF7900' }}
              >
                Register as Seller
              </Button>
            </Typography>
          </Box>
        </Paper>
      </Container>
    </Box>
  );
}

