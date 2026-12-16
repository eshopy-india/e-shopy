import { useEffect, useState } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Container,
  IconButton,
  InputAdornment,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  Login as LoginIcon,
  Visibility,
  VisibilityOff,
} from '@mui/icons-material';
import api from '../api/client';
import { useDeliveryAuthStore } from '../store/auth.store';
import { resolveDeliveryDevicePayload } from '../utils/deviceIdentity';

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { setAuth, isAuthenticated } = useDeliveryAuthStore();
  const isSessionRevoked = new URLSearchParams(location.search).get('reason') === 'session_revoked';

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ identifier?: string; password?: string }>({});

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const nextErrors: { identifier?: string; password?: string } = {};
    if (!identifier.trim()) nextErrors.identifier = 'Enter your Partner ID, Mobile Number, or Email.';
    if (!password) nextErrors.password = 'Enter your password.';
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setIsLoading(true);
    try {
      const devicePayload = await resolveDeliveryDevicePayload();
      const resp = await api.post('/delivery/login', {
        identifier: identifier.trim(),
        password,
        ...devicePayload,
      });

      if (resp.data?.success) {
        const { accessToken, refreshToken, partner } = resp.data.data;
        setAuth(accessToken, partner, refreshToken);
        navigate('/', { replace: true });
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setError(axiosErr.response?.data?.error?.message || 'Invalid login credentials.');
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
        px: 2,
      }}
    >
      <Container maxWidth="xs">
        <Paper
          elevation={0}
          sx={{
            p: { xs: 2.75, sm: 3.5 },
            borderRadius: 3,
            border: '1px solid #E2E8F0',
            textAlign: 'center',
          }}
        >
          <Box
            component="img"
            src="/logo.svg"
            alt="E-Shopy"
            sx={{ height: 34, width: 'auto', mx: 'auto', mb: 1.5 }}
          />
          <Typography variant="h5" sx={{ fontSize: '1.28rem', mb: 0.4 }}>
            Delivery Partner Sign In
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2.5, lineHeight: 1.4, fontSize: '0.8rem' }}>
            Go online, claim deliveries, navigate routes, and track your earnings
          </Typography>

          {isSessionRevoked && !error && (
            <Alert severity="warning" sx={{ mb: 2.5, textAlign: 'left' }}>
              Your session ended because this account was signed out, suspended, or reset by Admin.
            </Alert>
          )}

          {error && (
            <Alert severity="error" sx={{ mb: 2.5, textAlign: 'left' }}>
              {error}
            </Alert>
          )}

          <Box component="form" onSubmit={handleSubmit} noValidate>
            <Stack spacing={2.25}>
              <TextField
                fullWidth
                label="Partner ID, Mobile, or Email"
                placeholder="e.g. DLV00001 or 9876543210"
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
                      <IconButton onClick={() => setShowPassword((prev) => !prev)} edge="end">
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
                startIcon={isLoading ? <CircularProgress size={18} color="inherit" /> : <LoginIcon />}
              >
                {isLoading ? 'Signing In...' : 'Sign In'}
              </Button>
            </Stack>
          </Box>

          <Box sx={{ mt: 3, pt: 2, borderTop: '1px solid #E2E8F0' }}>
            <Typography variant="body2" color="text.secondary">
              New rider?{' '}
              <Button component={RouterLink} to="/register" sx={{ color: '#FF7900', minHeight: 32, p: 0.5 }}>
                Apply as Delivery Partner
              </Button>
            </Typography>
          </Box>
        </Paper>
      </Container>
    </Box>
  );
}
