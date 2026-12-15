import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Grid,
  IconButton,
  InputAdornment,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import {
  AccountBalance as BankIcon,
  AccountBalanceWallet as WalletIcon,
  ArrowForward as ArrowIcon,
  Cancel as CancelIcon,
  CheckCircle as TripIcon,
  CurrencyRupee as RupeeIcon,
  QrCode2 as UpiIcon,
  ReceiptLong as LedgerIcon,
  Refresh as RefreshIcon,
  Send as SendIcon,
  Star as StarIcon,
  WarningAmber as WarningIcon,
} from '@mui/icons-material';
import type {
  DeliveryEarningsSummary,
  DeliveryWithdrawalMethod,
  DeliveryWithdrawalStatus,
} from '@ornate/types';
import api from '../api/client';
import { useDeliveryAuthStore } from '../store/auth.store';

const formatRupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const maskAccountLast4 = (accountNumber?: string) => {
  const digits = String(accountNumber || '').replace(/\s+/g, '');
  if (digits.length <= 4) return digits;
  return `••••${digits.slice(-4)}`;
};

const WITHDRAWAL_STATUS_CFG: Record<
  DeliveryWithdrawalStatus,
  { label: string; bgcolor: string; color: string; border: string }
> = {
  pending: { label: 'PENDING REVIEW', bgcolor: '#FFFBEB', color: '#B45309', border: '#FDE68A' },
  approved: { label: 'APPROVED', bgcolor: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE' },
  paid: { label: 'PAID', bgcolor: '#ECFDF5', color: '#047857', border: '#A7F3D0' },
  rejected: { label: 'REJECTED', bgcolor: '#FEF2F2', color: '#B91C1C', border: '#FECACA' },
  cancelled: { label: 'CANCELLED', bgcolor: '#F1F5F9', color: '#475569', border: '#E2E8F0' },
};

export default function EarningsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const partnerId = useDeliveryAuthStore((s) => s.partner?.partnerId || s.partner?.id || null);

  const [activityTab, setActivityTab] = useState<'trips' | 'withdrawals'>('trips');
  const [amountInput, setAmountInput] = useState('');
  const [riderNote, setRiderNote] = useState('');
  const [selectedMethod, setSelectedMethod] = useState<DeliveryWithdrawalMethod | null>(null);
  const [withdrawFeedback, setWithdrawFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const {
    data,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery<DeliveryEarningsSummary>({
    queryKey: ['delivery-earnings', partnerId],
    queryFn: async () => {
      const resp = await api.get('/delivery/earnings');
      return resp.data.data;
    },
    refetchInterval: 45_000,
  });

  const resolvedMethod: DeliveryWithdrawalMethod = useMemo(() => {
    if (selectedMethod === 'bank_transfer' && data?.hasBankAccount) return 'bank_transfer';
    if (selectedMethod === 'upi' && data?.hasUpi) return 'upi';
    if (data?.hasBankAccount) return 'bank_transfer';
    return 'upi';
  }, [selectedMethod, data?.hasBankAccount, data?.hasUpi]);

  const availablePaise = data?.availableBalancePaise ?? 0;
  const pendingPaise = data?.pendingWithdrawalPaise ?? 0;
  const maxRequestablePaise = Math.max(0, availablePaise - pendingPaise);
  const minWithdrawalPaise = data?.minWithdrawalPaise ?? 100;
  const parsedAmountRupees = Number(amountInput);
  const parsedAmountPaise =
    amountInput.trim() !== '' && Number.isFinite(parsedAmountRupees)
      ? Math.round(parsedAmountRupees * 100)
      : 0;

  const withdrawMutation = useMutation({
    mutationFn: async () => {
      const resp = await api.post('/delivery/earnings/withdraw', {
        amountPaise: parsedAmountPaise,
        payoutMethod: resolvedMethod,
        riderNote: riderNote.trim() || undefined,
      });
      return resp.data as {
        success: boolean;
        message?: string;
        data?: { summary?: DeliveryEarningsSummary };
      };
    },
    onSuccess: (payload) => {
      if (payload.data?.summary) {
        queryClient.setQueryData(['delivery-earnings', partnerId], payload.data.summary);
      } else {
        queryClient.invalidateQueries({ queryKey: ['delivery-earnings'] });
      }
      setAmountInput('');
      setRiderNote('');
      setActivityTab('withdrawals');
      setWithdrawFeedback({
        type: 'success',
        text:
          payload.message ||
          'Withdrawal request submitted! Status: Pending — it will be paid within 3 business days after Admin sends the money.',
      });
    },
    onError: (err: unknown) => {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } }; message?: string };
      setWithdrawFeedback({
        type: 'error',
        text:
          axiosErr.response?.data?.error?.message ||
          axiosErr.message ||
          'Failed to submit withdrawal request.',
      });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async (withdrawalId: string) => {
      const resp = await api.post(`/delivery/earnings/withdrawals/${withdrawalId}/cancel`);
      return resp.data as {
        success: boolean;
        message?: string;
        data?: { summary?: DeliveryEarningsSummary };
      };
    },
    onSuccess: (payload) => {
      if (payload.data?.summary) {
        queryClient.setQueryData(['delivery-earnings', partnerId], payload.data.summary);
      } else {
        queryClient.invalidateQueries({ queryKey: ['delivery-earnings'] });
      }
      setWithdrawFeedback({
        type: 'success',
        text: payload.message || 'Pending withdrawal cancelled.',
      });
    },
    onError: (err: unknown) => {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setWithdrawFeedback({
        type: 'error',
        text: axiosErr.response?.data?.error?.message || 'Could not cancel withdrawal request.',
      });
    },
  });

  const handleWithdrawSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawFeedback(null);
    if (!data?.hasBankDetails) {
      setWithdrawFeedback({
        type: 'error',
        text: 'Please add your Bank Account or UPI details in Profile before withdrawing.',
      });
      return;
    }
    if (parsedAmountPaise < minWithdrawalPaise) {
      setWithdrawFeedback({
        type: 'error',
        text: `Minimum withdrawal is ${formatRupees(minWithdrawalPaise)}.`,
      });
      return;
    }
    if (parsedAmountPaise > maxRequestablePaise) {
      setWithdrawFeedback({
        type: 'error',
        text:
          pendingPaise > 0
            ? `You already have ${formatRupees(pendingPaise)} pending payout. Maximum new request is ${formatRupees(maxRequestablePaise)}.`
            : `Amount cannot exceed wallet balance (${formatRupees(availablePaise)}).`,
      });
      return;
    }
    withdrawMutation.mutate();
  };

  if (isLoading) {
    return (
      <Box sx={{ py: 10, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  if (isError || !data) {
    return (
      <Paper elevation={0} sx={{ p: 3, border: '1px solid #FECACA', bgcolor: '#FEF2F2', borderRadius: 3 }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 800, color: '#991B1B', mb: 0.5 }}>
          Could not load your earnings ledger
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Check your connection and retry to inspect completed trip payouts and withdrawable balance.
        </Typography>
        <Button variant="contained" color="error" startIcon={<RefreshIcon />} onClick={() => refetch()}>
          Retry Loading Ledger
        </Button>
      </Paper>
    );
  }

  const quickPresetsPaise = [10000, 25000, 50000].filter((p) => p <= maxRequestablePaise && p >= minWithdrawalPaise);
  const withdrawals = data.recentWithdrawals || [];

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
        <Box>
          <Typography variant="h5" sx={{ fontSize: '1.22rem', mb: 0.15 }}>
            Earnings &amp; COD Ledger
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.78rem' }}>
            Track trip payouts, request bank withdrawals, and manage COD balance
          </Typography>
        </Box>
        <IconButton
          size="small"
          onClick={() => refetch()}
          disabled={isFetching}
          aria-label="Refresh earnings ledger"
          sx={{ border: '1px solid #E2E8F0', bgcolor: '#FFFFFF' }}
        >
          <RefreshIcon fontSize="small" />
        </IconButton>
      </Stack>

      {data.cashInHandPaise > 0 && (
        <Alert severity="warning" icon={<WalletIcon />} sx={{ mb: 1.75, borderRadius: 2.5, py: 0.5 }}>
          <strong className="tnum">Cash in Hand (COD): {formatRupees(data.cashInHandPaise)}</strong> — Deposit collected COD cash at your E-Shopy hub or settle with admin.
        </Alert>
      )}

      {/* Withdrawable Passbook Hero */}
      <Paper
        elevation={0}
        sx={{
          p: 2.25,
          mb: 1.75,
          borderRadius: 3,
          color: '#FFFFFF',
          background: 'linear-gradient(135deg, #172B30 0%, #0F2024 100%)',
          border: '1px solid #243D44',
        }}
      >
        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={1}>
          <Box>
            <Typography
              variant="caption"
              sx={{
                fontWeight: 700,
                letterSpacing: '0.07em',
                color: '#94A3B8',
                fontSize: '0.67rem',
                display: 'block',
              }}
            >
              WALLET BALANCE
            </Typography>
            <Typography
              variant="h4"
              className="tnum"
              sx={{
                fontWeight: 800,
                fontSize: '1.9rem',
                color: '#FFFFFF',
                lineHeight: 1.15,
                mt: 0.35,
              }}
            >
              {formatRupees(availablePaise)}
            </Typography>
          </Box>
          <Chip
            size="small"
            icon={<LedgerIcon sx={{ fontSize: '14px !important', color: '#FFA04D !important' }} />}
            label={`${data.completedTrips} ${data.completedTrips === 1 ? 'Trip' : 'Trips'}`}
            className="tnum"
            sx={{
              bgcolor: 'rgba(255,255,255,0.09)',
              color: '#F8FAFC',
              fontWeight: 700,
              fontSize: '0.72rem',
            }}
          />
        </Stack>

        <Box
          sx={{
            mt: 1.75,
            pt: 1.35,
            borderTop: '1px solid rgba(255,255,255,0.1)',
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 1,
          }}
        >
          <Box>
            <Typography variant="caption" sx={{ color: '#94A3B8', fontSize: '0.65rem', display: 'block' }}>
              TOTAL EARNED
            </Typography>
            <Typography variant="subtitle2" className="tnum" sx={{ color: '#FFFFFF', fontWeight: 800, fontSize: '0.84rem' }}>
              {formatRupees(data.totalEarningsPaise)}
            </Typography>
          </Box>
          <Box>
            <Typography variant="caption" sx={{ color: '#94A3B8', fontSize: '0.65rem', display: 'block' }}>
              PENDING PAYOUT
            </Typography>
            <Typography variant="subtitle2" className="tnum" sx={{ color: '#FBBF24', fontWeight: 800, fontSize: '0.84rem' }}>
              {formatRupees(data.pendingWithdrawalPaise)}
            </Typography>
          </Box>
          <Box>
            <Typography variant="caption" sx={{ color: '#94A3B8', fontSize: '0.65rem', display: 'block' }}>
              PAID OUT
            </Typography>
            <Typography variant="subtitle2" className="tnum" sx={{ color: '#34D399', fontWeight: 800, fontSize: '0.84rem' }}>
              {formatRupees(data.withdrawnPaise)}
            </Typography>
          </Box>
        </Box>
      </Paper>

      {/* Bank Status & Withdraw Money Panel */}
      <Paper
        elevation={0}
        component="form"
        onSubmit={handleWithdrawSubmit}
        sx={{ p: 1.85, mb: 2, border: '1px solid #E2E8F0', borderRadius: 2.5, bgcolor: '#FFFFFF' }}
      >
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.25 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 800, fontSize: '0.94rem' }}>
            Withdraw Earnings
          </Typography>
          <Chip
            size="small"
            icon={
              data.hasBankDetails ? (
                <BankIcon sx={{ fontSize: '14px !important' }} />
              ) : (
                <WarningIcon sx={{ fontSize: '14px !important' }} />
              )
            }
            label={data.hasBankDetails ? 'Payout Linked' : 'Bank Details Missing'}
            color={data.hasBankDetails ? 'success' : 'warning'}
            sx={{ height: 22, fontWeight: 800, fontSize: '0.67rem' }}
          />
        </Stack>

        {pendingPaise > 0 && (
          <Alert severity="info" sx={{ mb: 1.35, borderRadius: 2 }}>
            <strong>Pending Payout: {formatRupees(pendingPaise)}</strong> — Your request is pending and will be paid within <strong>3 business days</strong>. Wallet balance updates once Admin transfers the amount and marks it as Paid.
          </Alert>
        )}

        {withdrawFeedback && (
          <Alert
            severity={withdrawFeedback.type}
            onClose={() => setWithdrawFeedback(null)}
            sx={{ mb: 1.25, borderRadius: 2 }}
          >
            {withdrawFeedback.text}
          </Alert>
        )}

        {!data.hasBankDetails ? (
          <Alert
            severity="warning"
            icon={<WarningIcon />}
            sx={{ mb: 1.5, borderRadius: 2 }}
            action={
              <Button
                size="small"
                variant="contained"
                color="warning"
                endIcon={<ArrowIcon sx={{ fontSize: '14px !important' }} />}
                onClick={() => navigate('/profile#bank-details')}
                sx={{ whiteSpace: 'nowrap', fontWeight: 800 }}
              >
                Update Bank Details
              </Button>
            }
          >
            <strong>Bank / UPI details not added.</strong> Please update your Bank Account or UPI details in Profile before requesting a withdrawal.
          </Alert>
        ) : (
          <Paper
            elevation={0}
            sx={{
              p: 1.25,
              mb: 1.35,
              borderRadius: 2,
              bgcolor: '#F8FAFC',
              border: '1px solid #E2E8F0',
            }}
          >
            <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1} flexWrap="wrap">
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748B', fontSize: '0.66rem', display: 'block' }}>
                  TRANSFER TO
                </Typography>
                {resolvedMethod === 'bank_transfer' && data.hasBankAccount ? (
                  <Typography variant="body2" className="tnum" sx={{ fontWeight: 800, color: '#0F172A' }}>
                    {data.bankDetails?.accountHolderName} • {maskAccountLast4(data.bankDetails?.accountNumber)} ({data.bankDetails?.ifscCode})
                  </Typography>
                ) : (
                  <Typography variant="body2" className="tnum" sx={{ fontWeight: 800, color: '#0F172A' }}>
                    UPI ID: {data.bankDetails?.upiId}
                  </Typography>
                )}
              </Box>

              {data.hasBankAccount && data.hasUpi && (
                <ToggleButtonGroup
                  size="small"
                  exclusive
                  value={resolvedMethod}
                  onChange={(_e, val) => val && setSelectedMethod(val)}
                >
                  <ToggleButton value="bank_transfer" sx={{ py: 0.35, px: 1, fontSize: '0.72rem', fontWeight: 700 }}>
                    <BankIcon sx={{ fontSize: 14, mr: 0.4 }} /> Bank
                  </ToggleButton>
                  <ToggleButton value="upi" sx={{ py: 0.35, px: 1, fontSize: '0.72rem', fontWeight: 700 }}>
                    <UpiIcon sx={{ fontSize: 14, mr: 0.4 }} /> UPI
                  </ToggleButton>
                </ToggleButtonGroup>
              )}
            </Stack>
          </Paper>
        )}

        <TextField
          fullWidth
          type="number"
          label="Enter Withdraw Amount"
          placeholder={
            maxRequestablePaise >= minWithdrawalPaise
              ? `Up to ₹${(maxRequestablePaise / 100).toFixed(2)}`
              : pendingPaise > 0
                ? 'Existing request pending payout'
                : 'No withdrawable balance yet'
          }
          value={amountInput}
          disabled={!data.hasBankDetails || maxRequestablePaise < minWithdrawalPaise || withdrawMutation.isPending}
          onChange={(e) => setAmountInput(e.target.value)}
          inputProps={{ min: minWithdrawalPaise / 100, max: maxRequestablePaise / 100, step: '0.01' }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <Typography sx={{ fontWeight: 800, color: '#0F172A' }}>₹</Typography>
              </InputAdornment>
            ),
            className: 'tnum',
          }}
          sx={{ mb: 1 }}
        />

        {data.hasBankDetails && maxRequestablePaise >= minWithdrawalPaise && (
          <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mb: 1.25 }}>
            {quickPresetsPaise.map((preset) => (
              <Chip
                key={preset}
                size="small"
                clickable
                variant="outlined"
                className="tnum"
                label={`₹${(preset / 100).toFixed(0)}`}
                onClick={() => setAmountInput(String(preset / 100))}
                sx={{ fontWeight: 700, fontSize: '0.74rem' }}
              />
            ))}
            <Chip
              size="small"
              clickable
              color="primary"
              variant="outlined"
              className="tnum"
              label={`Max ${formatRupees(maxRequestablePaise)}`}
              onClick={() => setAmountInput((maxRequestablePaise / 100).toFixed(2))}
              sx={{ fontWeight: 800, fontSize: '0.74rem' }}
            />
          </Stack>
        )}

        {data.hasBankDetails && maxRequestablePaise >= minWithdrawalPaise && (
          <TextField
            fullWidth
            size="small"
            label="Note for Admin (Optional)"
            placeholder="e.g. Weekly payout request"
            value={riderNote}
            disabled={withdrawMutation.isPending}
            onChange={(e) => setRiderNote(e.target.value)}
            sx={{ mb: 1.35 }}
          />
        )}

        <Button
          type="submit"
          fullWidth
          variant="contained"
          disabled={
            !data.hasBankDetails ||
            maxRequestablePaise < minWithdrawalPaise ||
            parsedAmountPaise < minWithdrawalPaise ||
            parsedAmountPaise > maxRequestablePaise ||
            withdrawMutation.isPending
          }
          startIcon={withdrawMutation.isPending ? <CircularProgress size={16} color="inherit" /> : <SendIcon />}
          sx={{ fontWeight: 800 }}
        >
          {withdrawMutation.isPending
            ? 'Sending Request...'
            : !data.hasBankDetails
              ? 'Update Bank Details to Withdraw'
              : maxRequestablePaise < minWithdrawalPaise
                ? pendingPaise > 0
                  ? 'Payout Pending (Paid within 3 Days)'
                  : 'Complete Deliveries to Withdraw'
                : 'Send Withdraw Request'}
        </Button>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.9, textAlign: 'center', fontSize: '0.71rem' }}>
          Payouts are reviewed by Admin and paid within 3 business days. Your wallet balance updates after Admin marks the payout as Paid.
        </Typography>
      </Paper>

      {/* 2x2 Summary KPI Strip */}
      <Grid container spacing={1.25} sx={{ mb: 2 }}>
        <Grid item xs={6} sm={3}>
          <Paper
            elevation={0}
            sx={{ p: 1.5, border: '1px solid #E2E8F0', borderLeft: '3px solid #10B981', borderRadius: 2.5 }}
          >
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, fontSize: '0.67rem' }}>
              TODAY
            </Typography>
            <Typography variant="h6" className="tnum" sx={{ fontWeight: 800, color: '#059669', mt: 0.35, fontSize: '1.08rem' }}>
              {formatRupees(data.todayEarningsPaise)}
            </Typography>
          </Paper>
        </Grid>
        <Grid item xs={6} sm={3}>
          <Paper
            elevation={0}
            sx={{ p: 1.5, border: '1px solid #E2E8F0', borderLeft: '3px solid #FF7900', borderRadius: 2.5 }}
          >
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, fontSize: '0.67rem' }}>
              LAST 7 DAYS
            </Typography>
            <Typography variant="h6" className="tnum" sx={{ fontWeight: 800, color: '#EA580C', mt: 0.35, fontSize: '1.08rem' }}>
              {formatRupees(data.weekEarningsPaise)}
            </Typography>
          </Paper>
        </Grid>
        <Grid item xs={6} sm={3}>
          <Paper elevation={0} sx={{ p: 1.5, border: '1px solid #E2E8F0', borderRadius: 2.5 }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, fontSize: '0.67rem' }}>
              LIFETIME EARNINGS
            </Typography>
            <Typography variant="h6" className="tnum" sx={{ fontWeight: 800, mt: 0.35, fontSize: '1.08rem', color: '#0F172A' }}>
              {formatRupees(data.totalEarningsPaise)}
            </Typography>
          </Paper>
        </Grid>
        <Grid item xs={6} sm={3}>
          <Paper elevation={0} sx={{ p: 1.5, border: '1px solid #E2E8F0', borderRadius: 2.5 }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, fontSize: '0.67rem' }}>
              TRIPS / RATING
            </Typography>
            <Stack direction="row" spacing={0.85} alignItems="center" sx={{ mt: 0.35 }}>
              <Typography variant="h6" className="tnum" sx={{ fontWeight: 800, fontSize: '1.08rem', color: '#0F172A' }}>
                {data.completedTrips}
              </Typography>
              <Chip
                size="small"
                className="tnum"
                icon={<StarIcon sx={{ fontSize: '13px !important', color: '#F59E0B' }} />}
                label={(data.rating ?? 5.0).toFixed(1)}
                sx={{ fontWeight: 800, height: 21, fontSize: '0.7rem' }}
              />
            </Stack>
          </Paper>
        </Grid>
      </Grid>

      {/* Trips vs Withdrawals Activity Tabs */}
      <Paper elevation={0} sx={{ border: '1px solid #E2E8F0', borderRadius: 2.5, overflow: 'hidden', mb: 1.5 }}>
        <Tabs
          value={activityTab}
          onChange={(_e, v) => setActivityTab(v)}
          variant="fullWidth"
          sx={{
            minHeight: 42,
            borderBottom: '1px solid #E2E8F0',
            '& .MuiTab-root': { minHeight: 42, py: 0.75, fontSize: '0.79rem', fontWeight: 700 },
          }}
        >
          <Tab className="tnum" label={`Completed Trips (${data.recentTrips.length})`} value="trips" />
          <Tab className="tnum" label={`Withdrawals (${withdrawals.length})`} value="withdrawals" />
        </Tabs>
      </Paper>

      {activityTab === 'trips' ? (
        <Stack spacing={1.05}>
          {data.recentTrips.length === 0 ? (
            <Paper elevation={0} sx={{ p: 4, textAlign: 'center', border: '1px solid #E2E8F0', borderRadius: 2.5 }}>
              <RupeeIcon sx={{ fontSize: 38, color: '#94A3B8', mb: 0.75 }} />
              <Typography variant="body2" color="text.secondary">
                Complete your first delivery to see itemized trip payouts here.
              </Typography>
            </Paper>
          ) : (
            data.recentTrips.map((trip) => (
              <Paper
                key={trip.id}
                elevation={0}
                sx={{ p: 1.5, border: '1px solid #E2E8F0', borderRadius: 2.5, bgcolor: '#FFFFFF' }}
              >
                <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                  <Stack direction="row" spacing={1.1} alignItems="center" sx={{ minWidth: 0 }}>
                    <TripIcon sx={{ color: '#059669', fontSize: 20, flexShrink: 0 }} />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="subtitle2" className="tnum" sx={{ fontWeight: 800, color: '#0F172A' }}>
                        Order #{trip.orderNumber}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.73rem' }}>
                        {trip.dropCity || 'Delivery'}
                        {typeof trip.distanceKm === 'number' ? ` (${trip.distanceKm} km)` : ''} •{' '}
                        {trip.deliveredAt ? new Date(trip.deliveredAt).toLocaleString('en-IN') : ''}
                      </Typography>
                      {trip.payoutBreakdown &&
                        (trip.payoutBreakdown.festivalBonusPaise > 0 || trip.payoutBreakdown.surgeBonusPaise > 0) && (
                          <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.4 }}>
                            {trip.payoutBreakdown.surgeBonusPaise > 0 && (
                              <Chip
                                size="small"
                                label={`${trip.payoutBreakdown.surgeLabel || 'Surge'} +${formatRupees(trip.payoutBreakdown.surgeBonusPaise)}`}
                                sx={{ height: 18, fontSize: '0.63rem', fontWeight: 800, bgcolor: '#FEF3C7', color: '#B45309' }}
                              />
                            )}
                            {trip.payoutBreakdown.festivalBonusPaise > 0 && (
                              <Chip
                                size="small"
                                label={`${trip.payoutBreakdown.festivalLabel || 'Festival'} +${formatRupees(trip.payoutBreakdown.festivalBonusPaise)}`}
                                sx={{ height: 18, fontSize: '0.63rem', fontWeight: 800, bgcolor: '#FCE7F3', color: '#BE185D' }}
                              />
                            )}
                          </Stack>
                        )}
                    </Box>
                  </Stack>
                  <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                    <Typography variant="subtitle2" className="tnum" sx={{ fontWeight: 800, color: '#047857' }}>
                      +{formatRupees(trip.payoutPaise + (trip.tipPaise || 0))}
                    </Typography>
                    {trip.codCollectedPaise > 0 && (
                      <Typography variant="caption" className="tnum" sx={{ color: '#B45309', display: 'block', fontWeight: 700, fontSize: '0.7rem' }}>
                        COD {formatRupees(trip.codCollectedPaise)}
                      </Typography>
                    )}
                  </Box>
                </Stack>
              </Paper>
            ))
          )}
        </Stack>
      ) : (
        <Stack spacing={1.05}>
          {withdrawals.length === 0 ? (
            <Paper elevation={0} sx={{ p: 4, textAlign: 'center', border: '1px solid #E2E8F0', borderRadius: 2.5 }}>
              <BankIcon sx={{ fontSize: 38, color: '#94A3B8', mb: 0.75 }} />
              <Typography variant="body2" color="text.secondary">
                No withdrawal requests submitted yet. Enter an amount above once bank details are linked.
              </Typography>
            </Paper>
          ) : (
            withdrawals.map((wd) => {
              const cfg = WITHDRAWAL_STATUS_CFG[wd.status] || WITHDRAWAL_STATUS_CFG.pending;
              const destLabel =
                wd.payoutMethod === 'upi'
                  ? `UPI • ${wd.bankDetailsSnapshot?.upiId || '—'}`
                  : `Bank • ${maskAccountLast4(wd.bankDetailsSnapshot?.accountNumber)} (${wd.bankDetailsSnapshot?.ifscCode || '—'})`;

              return (
                <Paper
                  key={wd.id}
                  elevation={0}
                  sx={{ p: 1.5, border: '1px solid #E2E8F0', borderRadius: 2.5, bgcolor: '#FFFFFF' }}
                >
                  <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                    <Box sx={{ minWidth: 0 }}>
                      <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap">
                        <Typography variant="subtitle2" className="tnum" sx={{ fontWeight: 800, color: '#0F172A' }}>
                          {wd.requestCode}
                        </Typography>
                        <Chip
                          size="small"
                          label={cfg.label}
                          sx={{
                            height: 20,
                            fontSize: '0.65rem',
                            fontWeight: 800,
                            bgcolor: cfg.bgcolor,
                            color: cfg.color,
                            border: `1px solid ${cfg.border}`,
                          }}
                        />
                      </Stack>
                      <Typography variant="caption" className="tnum" color="text.secondary" sx={{ display: 'block', mt: 0.35, fontSize: '0.73rem' }}>
                        {destLabel} • {new Date(wd.requestedAt).toLocaleString('en-IN')}
                      </Typography>
                    </Box>
                    <Typography variant="subtitle1" className="tnum" sx={{ fontWeight: 800, color: '#0F172A', flexShrink: 0 }}>
                      {formatRupees(wd.amountPaise)}
                    </Typography>
                  </Stack>

                  {(wd.status === 'pending' || wd.status === 'approved') && (
                    <Typography variant="caption" sx={{ display: 'block', mt: 0.65, color: '#B45309', fontWeight: 700 }}>
                      Pending — will be paid within 3 business days after Admin sends the money.
                    </Typography>
                  )}

                  {wd.transactionRef && (
                    <Typography variant="caption" className="tnum" sx={{ display: 'block', mt: 0.65, color: '#047857', fontWeight: 700 }}>
                      UTR / Reference: {wd.transactionRef}
                    </Typography>
                  )}

                  {wd.adminNote && (
                    <Typography
                      variant="caption"
                      sx={{
                        display: 'block',
                        mt: 0.5,
                        color: wd.status === 'rejected' ? '#B91C1C' : '#475569',
                        fontWeight: wd.status === 'rejected' ? 700 : 500,
                      }}
                    >
                      Admin Note: {wd.adminNote}
                    </Typography>
                  )}

                  {wd.status === 'pending' && (
                    <Box sx={{ mt: 1, textAlign: 'right' }}>
                      <Button
                        size="small"
                        color="inherit"
                        variant="outlined"
                        disabled={cancelMutation.isPending}
                        startIcon={<CancelIcon sx={{ fontSize: '14px !important' }} />}
                        onClick={() => cancelMutation.mutate(wd.id)}
                        sx={{ minHeight: 28, fontSize: '0.72rem', fontWeight: 700 }}
                      >
                        Cancel Request
                      </Button>
                    </Box>
                  )}
                </Paper>
              );
            })
          )}
        </Stack>
      )}
    </Box>
  );
}
