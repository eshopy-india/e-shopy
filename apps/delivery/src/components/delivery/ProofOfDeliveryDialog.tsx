import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  CameraAlt as CameraIcon,
  CheckCircle as CheckCircleIcon,
  CurrencyRupee as RupeeIcon,
  Refresh as RefreshIcon,
  Send as SendIcon,
  VerifiedUser as OtpIcon,
} from '@mui/icons-material';
import {
  RecaptchaVerifier,
  signInWithPhoneNumber,
  type ConfirmationResult,
} from 'firebase/auth';
import type { DeliveryAssignment } from '@ornate/types';
import api from '../../api/client';
import { firebaseAuth, isFirebaseConfigured } from '../../lib/firebase';
import { resolveVisibleReceiverName } from '../../utils/navigation';
import { DELIVERY_FEATURE_FLAGS } from '../../config/featureFlags';
import SignaturePad from './SignaturePad';

interface ProofOfDeliveryDialogProps {
  open: boolean;
  assignment: DeliveryAssignment;
  coords?: { lat: number; lng: number } | null;
  onClose: () => void;
  onCompleted: (updated: DeliveryAssignment) => void;
}

export default function ProofOfDeliveryDialog({
  open,
  assignment,
  coords,
  onClose,
  onCompleted,
}: ProofOfDeliveryDialogProps) {
  const isCarrierFirebaseOtp = Boolean(
    assignment.taskType === 'carrier' || assignment.firebaseOtpRequired,
  );
  const otpLength = isCarrierFirebaseOtp ? 6 : 4;

  const [otp, setOtp] = useState('');
  const [recipientName, setRecipientName] = useState(() => resolveVisibleReceiverName(assignment));
  const [notes, setNotes] = useState('');
  const [codCollected, setCodCollected] = useState(!assignment.isCod);
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | undefined>(undefined);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResendingOtp, setIsResendingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [otpNotice, setOtpNotice] = useState<string | null>(null);
  const [otpFocused, setOtpFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const otpInputRef = useRef<HTMLInputElement | null>(null);
  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setCodCollected(!assignment.isCod);
    const unlockedName = resolveVisibleReceiverName(assignment);
    if (unlockedName) {
      setRecipientName(unlockedName);
    }
  }, [open, assignment.id, assignment.status, assignment.isCod, assignment.dropLocation?.name]);

  useEffect(() => {
    setOtp('');
    setNotes('');
    setPhotoUrl(undefined);
    setSignatureDataUrl(undefined);
    setRecipientName(resolveVisibleReceiverName(assignment));
    setCodCollected(!assignment.isCod);
    setOtpNotice(null);
    setResendCooldown(0);
    setConfirmationResult(null);
  }, [assignment.id]);

  useEffect(() => {
    return () => {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore
        }
        recaptchaVerifierRef.current = null;
      }
    };
  }, []);

  const formatReceiverE164 = (phone?: string): string | null => {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 10) return `+91${digits}`;
    if (digits.length > 10 && digits.startsWith('91')) return `+${digits}`;
    if (digits.length >= 10) return `+${digits}`;
    return null;
  };

  const handleSendFirebaseReceiverOtp = async () => {
    if (isResendingOtp || resendCooldown > 0) return;
    if (!isFirebaseConfigured || !firebaseAuth) {
      setError('Firebase is not configured. Check VITE_FIREBASE_* environment variables.');
      return;
    }
    const e164Phone = formatReceiverE164(assignment.dropLocation?.phone);
    if (!e164Phone) {
      setError('Receiver phone number is invalid or not unlocked yet.');
      return;
    }

    setIsResendingOtp(true);
    setError(null);
    setOtpError(null);
    setOtpNotice(null);
    try {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore
        }
        recaptchaVerifierRef.current = null;
      }
      if (!recaptchaContainerRef.current) {
        throw new Error('Verification container not ready.');
      }
      const verifier = new RecaptchaVerifier(firebaseAuth, recaptchaContainerRef.current, {
        size: 'invisible',
      });
      recaptchaVerifierRef.current = verifier;
      const result = await signInWithPhoneNumber(firebaseAuth, e164Phone, verifier);
      setConfirmationResult(result);
      setOtp('');
      setResendCooldown(30);
      setOtpNotice(
        `6-digit Firebase SMS OTP sent to receiver (${e164Phone}). Ask the receiver for the code.`,
      );
      setTimeout(() => otpInputRef.current?.focus(), 100);
    } catch (err: unknown) {
      const fbErr = err as { code?: string; message?: string };
      const code = fbErr?.code || '';
      if (code === 'auth/unauthorized-domain') {
        setError(
          'This domain is not authorized in Firebase Auth. Add this domain under Firebase Console → Authentication → Settings → Authorized domains.',
        );
      } else if (code === 'auth/too-many-requests') {
        setError('Too many OTP attempts for this phone number. Please wait a minute and retry.');
      } else {
        setError(fbErr?.message || 'Failed to send Firebase OTP to receiver phone.');
      }
    } finally {
      setIsResendingOtp(false);
    }
  };

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [resendCooldown]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingPhoto(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('photo', file);
      const resp = await api.post('/delivery/upload-pod', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (resp.data?.success && resp.data.data?.url) {
        setPhotoUrl(resp.data.data.url);
      }
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setPhotoUrl(reader.result);
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleRegenerateOtp = async () => {
    if (isResendingOtp || resendCooldown > 0) return;
    setIsResendingOtp(true);
    setError(null);
    setOtpNotice(null);
    try {
      const resp = await api.post(`/delivery/assignments/${assignment.id}/resend-otp`, {
        regenerate: true,
      });
      const payload = resp.data?.data || {};
      const targets = [
        payload.emailTarget ? `Email (${payload.emailTarget})` : null,
        payload.phoneTarget ? `WhatsApp (${payload.phoneTarget})` : null,
      ]
        .filter(Boolean)
        .join(' & ');

      setOtp('');
      setResendCooldown(Number(payload.cooldownSeconds || 30));
      setOtpNotice(
        targets
          ? `New 4-digit OTP sent to customer via ${targets}. Ask the customer for the latest OTP.`
          : 'New 4-digit OTP generated and sent to the customer.',
      );
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } }; message?: string };
      setError(
        axiosErr.response?.data?.error?.message ||
          axiosErr.message ||
          'Could not generate a new OTP right now.',
      );
    } finally {
      setIsResendingOtp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOtpError(null);

    const cleanOtp = otp.replace(/\D/g, '').trim();
    if (cleanOtp.length < otpLength) {
      setOtpError(
        isCarrierFirebaseOtp
          ? 'Enter the 6-digit Firebase SMS OTP received by the receiver.'
          : 'Enter the 4-digit delivery OTP shared by the customer.',
      );
      return;
    }

    if (assignment.isCod && !codCollected) {
      setError(`Confirm collection of ₹${(assignment.codAmountPaise / 100).toFixed(2)} Cash on Delivery.`);
      return;
    }

    setIsSubmitting(true);
    try {
      let firebaseIdToken: string | undefined;
      if (isCarrierFirebaseOtp) {
        if (!confirmationResult) {
          setOtpError('Tap "Send OTP to Receiver" first to send the Firebase SMS code.');
          setIsSubmitting(false);
          return;
        }
        try {
          const cred = await confirmationResult.confirm(cleanOtp);
          firebaseIdToken = await cred.user.getIdToken();
          await firebaseAuth?.signOut().catch(() => undefined);
        } catch (fbErr: unknown) {
          const errObj = fbErr as { code?: string; message?: string };
          setOtpError(
            errObj?.code === 'auth/invalid-verification-code'
              ? 'Incorrect 6-digit Firebase OTP. Ask the receiver to double-check the SMS.'
              : errObj?.message || 'Firebase OTP verification failed.',
          );
          setIsSubmitting(false);
          return;
        }
      }

      const fallbackName = resolveVisibleReceiverName(assignment) || undefined;
      const resp = await api.post(`/delivery/assignments/${assignment.id}/complete`, {
        otp: isCarrierFirebaseOtp ? undefined : cleanOtp,
        firebaseIdToken,
        photoUrl,
        signatureDataUrl,
        recipientName: recipientName.trim() || fallbackName,
        notes: notes.trim() || undefined,
        codCollected: assignment.isCod ? codCollected : false,
        codCollectedPaise: assignment.isCod ? assignment.codAmountPaise : 0,
        lat: coords?.lat,
        lng: coords?.lng,
      });

      if (resp.data?.success) {
        onCompleted(resp.data.data);
      }
    } catch (err: unknown) {
      const axiosErr = err as {
        response?: { data?: { error?: { code?: string; message?: string } } };
        message?: string;
      };
      const code = axiosErr.response?.data?.error?.code;
      const msg = axiosErr.response?.data?.error?.message || axiosErr.message || 'Failed to complete delivery.';
      if (code === 'INVALID_OTP') {
        setOtpError(`${msg} Tap "Generate New OTP" above to send a fresh code.`);
      } else {
        setError(msg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => !isSubmitting && onClose()}
      fullWidth
      maxWidth="sm"
      scroll="paper"
      PaperProps={{ sx: { borderRadius: 3, mx: 1.5, width: 'calc(100% - 24px)' } }}
    >
      <DialogTitle sx={{ py: 1.5, px: 2.25 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1} flexWrap="wrap">
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 800, fontSize: '1rem', color: '#0F172A', lineHeight: 1.2 }}>
              Complete Delivery
            </Typography>
            <Typography variant="caption" className="tnum" sx={{ color: '#64748B', fontWeight: 600 }}>
              #{assignment.orderNumber}
            </Typography>
          </Box>
          <Chip
            size="small"
            className="tnum"
            label={
              assignment.isCod
                ? `COD ₹${(assignment.codAmountPaise / 100).toLocaleString('en-IN')}`
                : 'PREPAID'
            }
            sx={{
              height: 24,
              fontWeight: 800,
              fontSize: '0.7rem',
              bgcolor: assignment.isCod ? '#FEF3C7' : '#ECFDF5',
              color: assignment.isCod ? '#B45309' : '#047857',
            }}
          />
        </Stack>
      </DialogTitle>
      <Box
        component="form"
        onSubmit={handleSubmit}
        sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}
      >
        <DialogContent dividers sx={{ py: 1.75, px: 2.25 }}>
          <Stack spacing={1.75}>
            {error && <Alert severity="error" sx={{ borderRadius: 2 }}>{error}</Alert>}
            {otpNotice && (
              <Alert severity="success" onClose={() => setOtpNotice(null)} sx={{ borderRadius: 2 }}>
                {otpNotice}
              </Alert>
            )}

            {assignment.isCod && (
              <Paper
                elevation={0}
                sx={{
                  p: 1.5,
                  bgcolor: '#FFFBEB',
                  border: '1px solid #F59E0B',
                  borderRadius: 2,
                }}
              >
                <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.35 }}>
                  <RupeeIcon fontSize="small" sx={{ color: '#B45309' }} />
                  <Typography variant="subtitle2" className="tnum" sx={{ color: '#92400E', fontWeight: 800 }}>
                    Collect Cash on Delivery: ₹
                    {(assignment.codAmountPaise / 100).toLocaleString('en-IN', {
                      minimumFractionDigits: 2,
                    })}
                  </Typography>
                </Stack>
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={codCollected}
                      onChange={(e) => setCodCollected(e.target.checked)}
                      color="warning"
                      size="small"
                    />
                  }
                  label={
                    <Typography variant="body2" sx={{ fontWeight: 700, color: '#78350F', fontSize: '0.82rem' }}>
                      I have collected the full cash amount
                    </Typography>
                  }
                />
              </Paper>
            )}

            <Paper
              elevation={0}
              sx={{
                p: 1.5,
                borderRadius: 2.5,
                bgcolor: '#F8FAFC',
                border: '1px solid #E2E8F0',
              }}
            >
              <Stack
                direction="row"
                alignItems="center"
                justifyContent="space-between"
                spacing={1}
                sx={{ mb: 1.15 }}
              >
                <Stack direction="row" alignItems="center" spacing={0.65} sx={{ minWidth: 0 }}>
                  <OtpIcon sx={{ fontSize: 18, color: '#FF7900', flexShrink: 0 }} />
                  <Typography
                    variant="subtitle2"
                    noWrap
                    sx={{ color: '#0F172A', fontWeight: 800, fontSize: '0.85rem' }}
                  >
                    {isCarrierFirebaseOtp ? 'Receiver Firebase OTP' : 'Customer Delivery OTP'}
                  </Typography>
                </Stack>
                <Button
                  type="button"
                  size="small"
                  variant={isCarrierFirebaseOtp && !confirmationResult ? 'contained' : 'outlined'}
                  disabled={isResendingOtp || resendCooldown > 0 || isSubmitting}
                  onClick={isCarrierFirebaseOtp ? handleSendFirebaseReceiverOtp : handleRegenerateOtp}
                  startIcon={
                    isResendingOtp ? (
                      <CircularProgress size={12} color="inherit" />
                    ) : isCarrierFirebaseOtp ? (
                      <SendIcon sx={{ fontSize: '14px !important' }} />
                    ) : (
                      <RefreshIcon sx={{ fontSize: '14px !important' }} />
                    )
                  }
                  sx={{
                    minHeight: 28,
                    px: 1,
                    py: 0.2,
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    borderRadius: 1.5,
                  }}
                >
                  {isResendingOtp
                    ? 'Sending...'
                    : resendCooldown > 0
                      ? `Resend ${resendCooldown}s`
                      : isCarrierFirebaseOtp
                        ? confirmationResult
                          ? 'Resend Firebase OTP'
                          : 'Send OTP to Receiver'
                        : 'Generate New OTP'}
                </Button>
              </Stack>

              <div ref={recaptchaContainerRef} />

              {/* Tactile OTP Pin Grid (4 digits for Ecommerce, 6 digits for Carrier Firebase SMS) */}
              <Box
                onClick={() => otpInputRef.current?.focus()}
                sx={{
                  position: 'relative',
                  display: 'grid',
                  gridTemplateColumns: `repeat(${otpLength}, minmax(0, 1fr))`,
                  gap: isCarrierFirebaseOtp ? 0.75 : 1.1,
                  maxWidth: isCarrierFirebaseOtp ? 320 : 268,
                  mx: 'auto',
                  cursor: 'text',
                }}
              >
                <input
                  ref={otpInputRef}
                  type="tel"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-label={isCarrierFirebaseOtp ? 'Receiver 6-digit Firebase OTP' : 'Customer 4-digit delivery OTP'}
                  maxLength={otpLength}
                  value={otp}
                  onFocus={() => setOtpFocused(true)}
                  onBlur={() => setOtpFocused(false)}
                  onChange={(e) => {
                    setOtpError(null);
                    setOtp(e.target.value.replace(/\D/g, '').slice(0, otpLength));
                  }}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    opacity: 0,
                    zIndex: 2,
                    cursor: 'text',
                  }}
                />
                {Array.from({ length: otpLength }).map((_, slotIdx) => {
                  const digit = otp[slotIdx] || '';
                  const isCurrentSlot =
                    otpFocused && (otp.length === slotIdx || (otp.length === otpLength && slotIdx === otpLength - 1));
                  const isComplete = otp.length === otpLength;
                  return (
                    <Box
                      key={slotIdx}
                      className="tnum"
                      sx={{
                        height: isCarrierFirebaseOtp ? 46 : 52,
                        borderRadius: 2,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: isCarrierFirebaseOtp ? '1.2rem' : '1.45rem',
                        fontWeight: 800,
                        color: digit ? '#0F172A' : '#CBD5E1',
                        bgcolor: otpError ? '#FEF2F2' : isCurrentSlot ? '#FFF7ED' : '#FFFFFF',
                        border: otpError
                          ? '1.5px solid #DC2626'
                          : isCurrentSlot
                            ? '2px solid #FF7900'
                            : isComplete
                              ? '1.5px solid #059669'
                              : digit
                                ? '1.5px solid #0F172A'
                                : '1.5px solid #CBD5E1',
                        transition: 'border-color 0.12s ease, background-color 0.12s ease',
                      }}
                    >
                      {digit || (isCurrentSlot ? '' : '•')}
                    </Box>
                  );
                })}
              </Box>

              {otpError && (
                <Typography
                  variant="caption"
                  sx={{
                    display: 'block',
                    mt: 0.9,
                    textAlign: 'center',
                    color: '#DC2626',
                    fontWeight: 700,
                    fontSize: '0.74rem',
                  }}
                >
                  {otpError}
                </Typography>
              )}

              <Typography
                variant="caption"
                sx={{
                  display: 'block',
                  mt: 1,
                  textAlign: 'center',
                  color: '#64748B',
                  fontSize: '0.71rem',
                  lineHeight: 1.35,
                }}
              >
                {isCarrierFirebaseOtp ? (
                  <>
                    Tap <strong>Send OTP to Receiver</strong> to send a 6-digit Firebase SMS to{' '}
                    <strong>{assignment.dropLocation?.phone || 'receiver'}</strong>, then enter it above.
                  </>
                ) : (
                  <>
                    Ask customer for their 4-digit code. Not received? Tap <strong>Generate New OTP</strong> to email &amp; WhatsApp a fresh code.
                  </>
                )}
              </Typography>
            </Paper>

            <TextField
              fullWidth
              size="small"
              label="Received By (Customer / Recipient Name)"
              placeholder="Enter recipient name"
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
            />

            {DELIVERY_FEATURE_FLAGS.pod && (
              <>
                <Box>
                  <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569', display: 'block', mb: 0.65 }}>
                    Parcel Photo Proof (Optional)
                  </Typography>
                  <Button
                    component="label"
                    variant="outlined"
                    fullWidth
                    size="small"
                    disabled={isUploadingPhoto}
                    startIcon={isUploadingPhoto ? <CircularProgress size={16} /> : <CameraIcon />}
                  >
                    {isUploadingPhoto ? 'Uploading Photo...' : photoUrl ? 'Retake / Replace Photo' : 'Capture / Upload Photo'}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      hidden
                      onChange={handlePhotoUpload}
                    />
                  </Button>
                  {photoUrl && (
                    <Box sx={{ mt: 1, borderRadius: 2, overflow: 'hidden', border: '1px solid #E2E8F0', maxHeight: 132 }}>
                      <img
                        src={photoUrl}
                        alt="POD Preview"
                        style={{ width: '100%', maxHeight: 132, objectFit: 'cover', display: 'block' }}
                      />
                    </Box>
                  )}
                </Box>

                <SignaturePad onChange={setSignatureDataUrl} />
              </>
            )}

            <TextField
              fullWidth
              size="small"
              multiline
              rows={2}
              label="Handover Notes (Optional)"
              placeholder="e.g. Handed over at gate"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 2.25, py: 1.5, bgcolor: '#FFFFFF', gap: 1 }}>
          <Button onClick={onClose} disabled={isSubmitting} color="inherit" sx={{ fontWeight: 700 }}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            color="success"
            disabled={isSubmitting || isUploadingPhoto}
            startIcon={isSubmitting ? <CircularProgress size={18} color="inherit" /> : <CheckCircleIcon />}
            sx={{ flex: 1, fontWeight: 800 }}
          >
            {isSubmitting ? 'Verifying...' : 'Confirm Delivery'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
