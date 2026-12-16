import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Radio,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { WarningAmberRounded as WarningIcon } from '@mui/icons-material';
import api from '../../api/client';

const FAILURE_REASONS = [
  'Customer unavailable / phone unreachable',
  'Incorrect or incomplete delivery address',
  'Customer refused to accept order / COD',
  'Premises closed / gate locked',
  'Package damaged in transit',
  'Other',
];

interface DeliveryFailureDialogProps {
  open: boolean;
  assignmentId: string;
  coords?: { lat: number; lng: number } | null;
  onClose: () => void;
  onFailed: () => void;
}

export default function DeliveryFailureDialog({
  open,
  assignmentId,
  coords,
  onClose,
  onFailed,
}: DeliveryFailureDialogProps) {
  const [selectedReason, setSelectedReason] = useState(FAILURE_REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [customReasonError, setCustomReasonError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const reason = selectedReason === 'Other' ? customReason.trim() : selectedReason;
    if (!reason) {
      setCustomReasonError('Please enter issue details.');
      return;
    }
    setCustomReasonError(null);

    setIsSubmitting(true);
    setError(null);
    try {
      const resp = await api.patch(`/delivery/assignments/${assignmentId}/status`, {
        status: 'failed',
        reason,
        note: reason,
        lat: coords?.lat,
        lng: coords?.lng,
      });
      if (resp.data?.success) {
        onFailed();
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } }; message?: string };
      setError(axiosErr.response?.data?.error?.message || axiosErr.message || 'Failed to report exception.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => !isSubmitting && onClose()}
      fullWidth
      maxWidth="xs"
      PaperProps={{ sx: { borderRadius: 3 } }}
    >
      <DialogTitle sx={{ fontWeight: 800, fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 1, pb: 1 }}>
        <Box
          sx={{
            width: 30,
            height: 30,
            borderRadius: 2,
            bgcolor: '#FEF2F2',
            color: '#DC2626',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <WarningIcon fontSize="small" />
        </Box>
        Report an Issue
      </DialogTitle>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogContent dividers sx={{ pt: 1.5, pb: 2 }}>
          <Stack spacing={1}>
            {error && <Alert severity="error">{error}</Alert>}
            <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 700, mb: 0.25 }}>
              Select issue category
            </Typography>
            <Stack spacing={0.75}>
              {FAILURE_REASONS.map((reason) => {
                const active = selectedReason === reason;
                return (
                  <Box
                    key={reason}
                    onClick={() => setSelectedReason(reason)}
                    sx={{
                      px: 1.25,
                      py: 0.75,
                      borderRadius: 2,
                      border: `1px solid ${active ? '#FCA5A5' : '#E2E8F0'}`,
                      bgcolor: active ? '#FEF2F2' : '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 0.75,
                      cursor: 'pointer',
                    }}
                  >
                    <Radio
                      checked={active}
                      size="small"
                      sx={{ p: 0.25, color: '#94A3B8', '&.Mui-checked': { color: '#DC2626' } }}
                    />
                    <Typography
                      variant="body2"
                      sx={{ fontWeight: active ? 700 : 500, fontSize: '0.82rem', color: '#0F172A' }}
                    >
                      {reason}
                    </Typography>
                  </Box>
                );
              })}
            </Stack>

            {selectedReason === 'Other' && (
              <TextField
                fullWidth
                multiline
                rows={2}
                label="Specify Issue Details"
                value={customReason}
                error={Boolean(customReasonError)}
                helperText={customReasonError}
                onChange={(e) => {
                  setCustomReasonError(null);
                  setCustomReason(e.target.value);
                }}
                required
                sx={{ mt: 1 }}
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 2.5, py: 1.5 }}>
          <Button size="small" color="inherit" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            size="small"
            variant="contained"
            color="error"
            disabled={isSubmitting}
            startIcon={isSubmitting ? <CircularProgress size={14} color="inherit" /> : undefined}
          >
            {isSubmitting ? 'Submitting...' : 'Mark Undelivered'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
