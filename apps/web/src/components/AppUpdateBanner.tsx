import { Alert, Box, Button, LinearProgress, Snackbar, Typography } from '@mui/material';
import { SystemUpdateAlt as UpdateIcon } from '@mui/icons-material';
import { useWebAppUpdater } from '../hooks/useWebAppUpdater';

export default function AppUpdateBanner() {
  const { updateAvailable, remoteRelease, downloadState, startUpdate, dismissBanner } =
    useWebAppUpdater(true);

  if (!updateAvailable || !remoteRelease) {
    return null;
  }

  const isDownloading = downloadState.status === 'downloading';

  return (
    <Snackbar
      open
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      sx={{ bottom: { xs: 76, md: 24 }, zIndex: 1400 }}
    >
      <Alert
        severity="info"
        icon={<UpdateIcon sx={{ color: '#FF7900' }} />}
        onClose={isDownloading ? undefined : dismissBanner}
        sx={{
          width: '100%',
          maxWidth: 420,
          borderRadius: '14px',
          bgcolor: '#FFFFFF',
          color: '#0F172A',
          border: '1px solid #FED7AA',
          boxShadow: '0 12px 32px rgba(15, 23, 42, 0.16)',
          '& .MuiAlert-message': { width: '100%' },
        }}
      >
        <Typography variant="subtitle2" fontWeight={800}>
          Update Available (v{remoteRelease.versionName})
        </Typography>
        <Typography variant="caption" sx={{ color: '#64748B', display: 'block', mb: 1 }}>
          {downloadState.error || 'A newer version of E-Shopy is ready to install.'}
        </Typography>

        {isDownloading ? (
          <Box sx={{ mt: 0.5 }}>
            <LinearProgress
              variant={downloadState.progress > 0 ? 'determinate' : 'indeterminate'}
              value={downloadState.progress}
              sx={{
                height: 6,
                borderRadius: 3,
                bgcolor: '#FFEDD5',
                '& .MuiLinearProgress-bar': { bgcolor: '#FF7900' },
              }}
            />
            <Typography variant="caption" sx={{ color: '#64748B', mt: 0.5, display: 'block' }}>
              Downloading… {downloadState.progress}%
            </Typography>
          </Box>
        ) : (
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button
              size="small"
              variant="contained"
              onClick={() => void startUpdate()}
              sx={{
                bgcolor: '#FF7900',
                color: '#FFFFFF',
                textTransform: 'none',
                fontWeight: 700,
                borderRadius: '8px',
                '&:hover': { bgcolor: '#E85D04' },
              }}
            >
              Update Now
            </Button>
            <Button
              size="small"
              variant="text"
              onClick={dismissBanner}
              sx={{ textTransform: 'none', color: '#64748B', fontWeight: 600 }}
            >
              Later
            </Button>
          </Box>
        )}
      </Alert>
    </Snackbar>
  );
}
