import {
  Box,
  Button,
  Dialog,
  IconButton,
  LinearProgress,
  Slide,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import type { TransitionProps } from '@mui/material/transitions';
import { Close as CloseIcon } from '@mui/icons-material';
import { forwardRef, type ReactElement, type Ref } from 'react';
import { useWebAppUpdater } from '../hooks/useWebAppUpdater';

const SheetTransition = forwardRef(function SheetTransition(
  props: TransitionProps & { children: ReactElement },
  ref: Ref<unknown>,
) {
  return <Slide direction="up" ref={ref} {...props} />;
});

export default function AppUpdateBanner() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const { updateAvailable, remoteRelease, downloadState, startUpdate, dismissBanner } =
    useWebAppUpdater(true);

  if (!updateAvailable || !remoteRelease) {
    return null;
  }

  const isDownloading = downloadState.status === 'downloading';

  return (
    <Dialog
      open
      onClose={isDownloading ? undefined : dismissBanner}
      TransitionComponent={SheetTransition}
      fullWidth
      maxWidth="xs"
      sx={{
        '& .MuiDialog-container': {
          alignItems: isMobile ? 'flex-end' : 'center',
        },
      }}
      PaperProps={{
        sx: {
          m: isMobile ? 0 : 2,
          width: '100%',
          maxWidth: isMobile ? '100%' : 420,
          borderRadius: isMobile ? '22px 22px 0 0' : '20px',
          p: { xs: 3, sm: 3.5 },
          pb: isMobile ? 'calc(24px + env(safe-area-inset-bottom, 0px))' : 3.5,
          boxShadow: '0 -12px 40px rgba(15, 23, 42, 0.18)',
          position: 'relative',
        },
      }}
    >
      {!isDownloading && (
        <IconButton
          aria-label="Close update prompt"
          onClick={dismissBanner}
          size="small"
          sx={{ position: 'absolute', top: 14, right: 14, color: '#64748B' }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      )}

      <Typography variant="h6" fontWeight={800} color="#0F172A" sx={{ pr: 4, mb: 1 }}>
        Update Available — v{remoteRelease.versionName}
      </Typography>
      <Typography variant="body2" sx={{ color: '#475569', lineHeight: 1.55, mb: 2.5 }}>
        {downloadState.error ||
          'A newer version of E-Shopy is ready with performance improvements and the latest checkout experience.'}
      </Typography>

      {isDownloading ? (
        <Box sx={{ py: 1 }}>
          <LinearProgress
            variant={downloadState.progress > 0 ? 'determinate' : 'indeterminate'}
            value={downloadState.progress}
            sx={{
              height: 8,
              borderRadius: 4,
              bgcolor: '#FFEDD5',
              '& .MuiLinearProgress-bar': { bgcolor: '#FF7900' },
            }}
          />
          <Typography
            variant="caption"
            sx={{ color: '#64748B', mt: 1, display: 'block', fontWeight: 600 }}
          >
            Downloading update… {downloadState.progress}%
          </Typography>
        </Box>
      ) : (
        <Button
          fullWidth
          variant="contained"
          onClick={() => void startUpdate()}
          sx={{
            bgcolor: '#0F172A',
            color: '#FFFFFF',
            borderRadius: '999px',
            py: 1.4,
            fontWeight: 800,
            fontSize: '0.9rem',
            letterSpacing: '0.04em',
            boxShadow: 'none',
            '&:hover': { bgcolor: '#1E293B', boxShadow: 'none' },
          }}
        >
          UPDATE NOW
        </Button>
      )}

      <Typography
        variant="caption"
        sx={{ color: '#94A3B8', display: 'block', textAlign: 'center', mt: 1.75 }}
      >
        Installs directly over your current E-Shopy app.
      </Typography>
    </Dialog>
  );
}
