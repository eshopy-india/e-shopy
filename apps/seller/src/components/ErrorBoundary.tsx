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
import { useSellerAuthStore } from '../store/auth.store';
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
    console.error('Unhandled seller portal error:', error, errorInfo);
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
      useSellerAuthStore.getState().clearAuth();
    } catch {
      localStorage.removeItem('eshopy_seller_token');
      localStorage.removeItem('eshopy_seller_refresh_token');
      localStorage.removeItem('eshopy_seller_data');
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
            bgcolor: '#172B30',
          }}
        >
          <Container maxWidth="sm">
            <Paper
              elevation={0}
              sx={{
                p: { xs: 3, sm: 4 },
                borderRadius: '16px',
                bgcolor: '#FFFFFF',
                border: '1px solid #E5E7EB',
                boxShadow: '0 20px 45px rgba(0, 0, 0, 0.35)',
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2.5 }}>
                <Chip
                  icon={<ErrorIcon sx={{ fontSize: '16px !important', color: '#D92D20 !important' }} />}
                  label="SELLER PORTAL RECOVERY"
                  size="small"
                  sx={{
                    bgcolor: '#FEF3F2',
                    color: '#D92D20',
                    fontWeight: 800,
                    fontSize: '0.72rem',
                    border: '1px solid #FECDCA',
                  }}
                />
                <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 700 }}>
                  E-Shopy Seller
                </Typography>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 900, color: '#172B30', mb: 1 }}>
                {chunkError ? 'New Seller Portal Version Available' : 'Something went unexpectedly wrong'}
              </Typography>
              <Typography variant="body2" sx={{ color: '#4B5563', lineHeight: 1.6, mb: 3 }}>
                {chunkError
                  ? 'A newer version of the seller dashboard was deployed. Click Reload to continue.'
                  : 'We safely caught an unexpected error rendering this screen. Reload or return to your seller dashboard.'}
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
                    borderRadius: '8px',
                    '&:hover': { bgcolor: '#E85D04' },
                  }}
                >
                  Reload Page
                </Button>
                <Button
                  variant="outlined"
                  startIcon={<HomeIcon />}
                  onClick={this.handleGoHome}
                  sx={{ borderColor: '#E5E7EB', color: '#172B30', fontWeight: 700, borderRadius: '8px' }}
                >
                  Dashboard
                </Button>
                <Button
                  variant="outlined"
                  color="error"
                  startIcon={<LogoutIcon />}
                  onClick={this.handleLogout}
                  sx={{ fontWeight: 700, borderRadius: '8px', ml: { sm: 'auto !important' } }}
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
                sx={{ color: '#6B7280', fontWeight: 600, textTransform: 'none', p: 0 }}
              >
                {showDetails ? 'Hide technical error details' : 'Show technical error details'}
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
