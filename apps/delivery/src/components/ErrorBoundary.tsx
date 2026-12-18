import { Component, type ErrorInfo, type ReactNode } from 'react';
import {
  Box,
  Button,
  Chip,
  Collapse,
  Container,
  Divider,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import {
  Code as CodeIcon,
  ErrorOutline as ErrorIcon,
  ExpandLess as ExpandLessIcon,
  ExpandMore as ExpandMoreIcon,
  Home as HomeIcon,
  Logout as LogoutIcon,
  Refresh as RefreshIcon,
} from '@mui/icons-material';
import { useDeliveryAuthStore } from '../store/auth.store';
import { clearChunkReloadGuard, isChunkLoadError } from '../utils/lazyWithRetry';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  showDetails: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
    showDetails: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      error,
      errorInfo: null,
      showDetails: false,
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Unhandled delivery app error:', error, errorInfo);
    this.setState({ errorInfo });
  }

  private handleReset = () => {
    clearChunkReloadGuard();
    this.setState({ hasError: false, error: null, errorInfo: null });
    window.location.reload();
  };

  private handleGoHome = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    window.location.href = '/';
  };

  private handleLogout = () => {
    try {
      useDeliveryAuthStore.getState().clearAuth();
    } catch {
      localStorage.removeItem('eshopy_delivery_token');
      localStorage.removeItem('eshopy_delivery_refresh_token');
      localStorage.removeItem('eshopy_delivery_partner');
    }
    window.location.href = '/login';
  };

  private toggleDetails = () => {
    this.setState((prev) => ({ showDetails: !prev.showDetails }));
  };

  public render() {
    if (this.state.hasError) {
      const { error, errorInfo, showDetails } = this.state;
      const chunkError = isChunkLoadError(error);

      return (
        <Box
          sx={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            p: { xs: 2, sm: 4 },
            bgcolor: '#0F172A',
          }}
        >
          <Container maxWidth="sm">
            <Paper
              elevation={0}
              sx={{
                p: { xs: 3, sm: 4 },
                borderRadius: '16px',
                bgcolor: '#FFFFFF',
                border: '1px solid #E2E8F0',
                boxShadow: '0 20px 45px rgba(0, 0, 0, 0.35)',
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2.5 }}>
                <Chip
                  icon={<ErrorIcon sx={{ fontSize: '16px !important', color: '#D92D20 !important' }} />}
                  label="APP RECOVERY"
                  size="small"
                  sx={{
                    bgcolor: '#FEF3F2',
                    color: '#D92D20',
                    fontWeight: 800,
                    fontSize: '0.72rem',
                    border: '1px solid #FECDCA',
                  }}
                />
                <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 700 }}>
                  E-Shopy Rider
                </Typography>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 900, color: '#0F172A', mb: 1 }}>
                {chunkError ? 'New Rider App Update Ready' : 'Something went unexpectedly wrong'}
              </Typography>
              <Typography variant="body2" sx={{ color: '#475569', lineHeight: 1.6, mb: 3 }}>
                {chunkError
                  ? 'A newer version of E-Shopy Rider was published. Tap Reload to load the latest view.'
                  : 'We recovered safely from a rendering issue. Reload or return to your dispatch feed to continue your shift.'}
              </Typography>

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2.5 }}>
                <Button
                  variant="contained"
                  startIcon={<RefreshIcon />}
                  onClick={this.handleReset}
                  sx={{
                    bgcolor: '#FF7900',
                    color: '#FFFFFF',
                    fontWeight: 700,
                    borderRadius: '10px',
                    '&:hover': { bgcolor: '#E85D04' },
                  }}
                >
                  Reload App
                </Button>
                <Button
                  variant="outlined"
                  startIcon={<HomeIcon />}
                  onClick={this.handleGoHome}
                  sx={{ borderColor: '#CBD5E1', color: '#0F172A', fontWeight: 700, borderRadius: '10px' }}
                >
                  Dispatch Feed
                </Button>
                <Button
                  variant="outlined"
                  color="error"
                  startIcon={<LogoutIcon />}
                  onClick={this.handleLogout}
                  sx={{ fontWeight: 700, borderRadius: '10px', ml: { sm: 'auto !important' } }}
                >
                  Sign Out
                </Button>
              </Stack>

              <Divider sx={{ my: 2 }} />
              <Button
                size="small"
                startIcon={<CodeIcon sx={{ fontSize: 16 }} />}
                endIcon={showDetails ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                onClick={this.toggleDetails}
                sx={{ color: '#64748B', fontWeight: 600, textTransform: 'none', p: 0 }}
              >
                {showDetails ? 'Hide error details' : 'Show error details'}
              </Button>
              <Collapse in={showDetails}>
                <Box
                  sx={{
                    mt: 1.5,
                    p: 1.5,
                    bgcolor: '#0F172A',
                    color: '#F8FAFC',
                    borderRadius: '8px',
                    overflowX: 'auto',
                    fontFamily: 'monospace',
                    fontSize: '0.75rem',
                  }}
                >
                  <Typography variant="caption" sx={{ color: '#F87171', fontWeight: 700, display: 'block', mb: 0.75 }}>
                    {error?.toString()}
                  </Typography>
                  {errorInfo?.componentStack && (
                    <pre style={{ margin: 0, whiteSpace: 'pre-wrap', color: '#94A3B8' }}>
                      {errorInfo.componentStack}
                    </pre>
                  )}
                </Box>
              </Collapse>
            </Paper>
          </Container>
        </Box>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
