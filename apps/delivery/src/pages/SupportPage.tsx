import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import {
  Add as AddIcon,
  AddPhotoAlternate as PhotoIcon,
  Close as CloseIcon,
  Forum as ThreadIcon,
  SupportAgent as SupportIcon,
} from '@mui/icons-material';
import type {
  RiderSupportCategory,
  RiderSupportPriority,
  RiderSupportStatus,
  RiderSupportTicket,
} from '@ornate/types';
import api from '../api/client';
import { useDeliveryAuthStore } from '../store/auth.store';

export const SUPPORT_CATEGORY_LABELS: Record<RiderSupportCategory, string> = {
  order_delivery: 'Order / Pickup / Delivery Issue',
  payout_cod: 'Earnings / Payout / COD Issue',
  profile_kyc_change: 'Profile / Bank / KYC Update Request',
  app_technical: 'App Bug / Bell / GPS / Update',
  safety_incident: 'Safety / Emergency / Misbehavior',
  general: 'General Query',
};

export const SUPPORT_STATUS_CONFIG: Record<
  RiderSupportStatus,
  { label: string; color: 'warning' | 'info' | 'error' | 'success' | 'default' }
> = {
  open: { label: 'Open', color: 'warning' },
  in_progress: { label: 'In Progress', color: 'info' },
  waiting_on_rider: { label: 'Reply Needed', color: 'error' },
  resolved: { label: 'Resolved', color: 'success' },
  closed: { label: 'Closed', color: 'default' },
};

const VALID_CATEGORIES = Object.keys(SUPPORT_CATEGORY_LABELS) as RiderSupportCategory[];

export default function SupportPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const partnerId = useDeliveryAuthStore((s) => s.partner?.partnerId || s.partner?.id || null);

  const [tab, setTab] = useState<'all' | 'active' | 'completed'>('all');
  const [createOpen, setCreateOpen] = useState(false);

  const [category, setCategory] = useState<RiderSupportCategory>('general');
  const [priority, setPriority] = useState<RiderSupportPriority>('normal');
  const [subject, setSubject] = useState('');
  const [messageText, setMessageText] = useState('');
  const [relatedOrderNumber, setRelatedOrderNumber] = useState('');
  const [relatedAssignmentId, setRelatedAssignmentId] = useState('');
  const [fieldGroup, setFieldGroup] = useState('Bank / UPI Details');
  const [requestedValue, setRequestedValue] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ subject?: string; message?: string }>({});

  useEffect(() => {
    const paramCategory = searchParams.get('category') as RiderSupportCategory | null;
    const paramOrder = searchParams.get('orderNumber');
    const paramAssign = searchParams.get('assignmentId');
    const paramField = searchParams.get('fieldGroup');

    if (paramCategory && VALID_CATEGORIES.includes(paramCategory)) {
      setCategory(paramCategory);
      setPriority(
        paramCategory === 'safety_incident'
          ? 'urgent'
          : paramCategory === 'order_delivery'
            ? 'high'
            : 'normal',
      );
      if (paramOrder) setRelatedOrderNumber(paramOrder);
      if (paramAssign) setRelatedAssignmentId(paramAssign);
      if (paramField) setFieldGroup(paramField);
      if (paramCategory === 'profile_kyc_change') {
        setSubject((prev) => prev || 'Request to update locked profile / KYC details');
      } else if (paramCategory === 'order_delivery' && paramOrder) {
        setSubject((prev) => prev || `Order issue for ${paramOrder}`);
      }
      setCreateOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const { data, isLoading } = useQuery<{
    items: RiderSupportTicket[];
    total: number;
    unreadCount: number;
    activeCount: number;
  }>({
    queryKey: ['delivery-support-tickets', partnerId, tab],
    queryFn: async () => {
      const qs = tab !== 'all' ? `?status=${tab}` : '';
      const resp = await api.get(`/delivery/support${qs}`);
      return resp.data.data;
    },
    refetchInterval: 30_000,
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const formData = new FormData();
      formData.append('category', category);
      formData.append('priority', priority);
      formData.append('subject', subject.trim());
      formData.append('message', messageText.trim());
      if (relatedOrderNumber.trim()) formData.append('relatedOrderNumber', relatedOrderNumber.trim());
      if (relatedAssignmentId.trim()) formData.append('relatedAssignmentId', relatedAssignmentId.trim());
      if (category === 'profile_kyc_change' && requestedValue.trim()) {
        formData.append(
          'requestedFieldChange',
          JSON.stringify({
            fieldGroup,
            requestedValue: requestedValue.trim(),
          }),
        );
      }
      files.slice(0, 3).forEach((f) => formData.append('attachments', f));

      const resp = await api.post('/delivery/support', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return resp.data.data as RiderSupportTicket;
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['delivery-support-tickets'] });
      queryClient.invalidateQueries({ queryKey: ['delivery-support-summary'] });
      setCreateOpen(false);
      setSubject('');
      setMessageText('');
      setRelatedOrderNumber('');
      setRelatedAssignmentId('');
      setRequestedValue('');
      setFiles([]);
      setFormError(null);
      navigate(`/support/${created.id}`);
    },
    onError: (err: unknown) => {
      const axiosErr = err as { response?: { data?: { error?: { message?: string } } } };
      setFormError(axiosErr.response?.data?.error?.message || 'Failed to submit support query.');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const errors: { subject?: string; message?: string } = {};
    if (subject.trim().length < 4) {
      errors.subject = 'Please enter a subject (at least 4 characters).';
    }
    if (messageText.trim().length < 5) {
      errors.message = 'Please describe the issue clearly (at least 5 characters).';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    createMutation.mutate();
  };

  const handleFilePick = (selected: FileList | null) => {
    if (!selected) return;
    const incoming = Array.from(selected).filter((f) => f.type.startsWith('image/'));
    setFiles((prev) => [...prev, ...incoming].slice(0, 3));
  };

  const tickets = data?.items || [];

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1.25} sx={{ mb: 1.5 }}>
        <Box>
          <Typography variant="h5" sx={{ fontSize: '1.22rem', fontWeight: 800 }}>
            Rider Support &amp; Queries
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.78rem' }}>
            Raise queries for order issues, COD/payouts, app bugs, or locked profile updates
          </Typography>
        </Box>
        <Button
          size="small"
          variant="contained"
          startIcon={<AddIcon />}
          onClick={() => {
            setFormError(null);
            setCreateOpen(true);
          }}
          sx={{ fontWeight: 800 }}
        >
          Raise New Query
        </Button>
      </Stack>

      {(data?.unreadCount ?? 0) > 0 && (
        <Alert severity="info" icon={<SupportIcon />} sx={{ mb: 1.5, borderRadius: 2.5, py: 0.4 }}>
          You have <strong className="tnum">{data!.unreadCount}</strong> ticket(s) with an unread response from Support.
        </Alert>
      )}

      <Paper elevation={0} sx={{ border: '1px solid #E2E8F0', borderRadius: 2.5, overflow: 'hidden', mb: 2 }}>
        <Tabs
          value={tab}
          onChange={(_e, v) => setTab(v)}
          variant="fullWidth"
          sx={{
            minHeight: 42,
            borderBottom: '1px solid #E2E8F0',
            '& .MuiTab-root': { minHeight: 42, py: 0.75, fontSize: '0.79rem', fontWeight: 700 },
          }}
        >
          <Tab label="All Queries" value="all" />
          <Tab label={`Active${data?.activeCount ? ` (${data.activeCount})` : ''}`} value="active" className="tnum" />
          <Tab label="Resolved" value="completed" />
        </Tabs>

        {isLoading ? (
          <Box sx={{ py: 8, textAlign: 'center' }}>
            <CircularProgress size={30} />
          </Box>
        ) : tickets.length === 0 ? (
          <Box sx={{ py: 7, px: 3, textAlign: 'center' }}>
            <SupportIcon sx={{ fontSize: 44, color: '#CBD5E1', mb: 1 }} />
            <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 0.5 }}>
              No support queries yet
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Facing an issue with a delivery, payout, or locked KYC field? Raise a ticket and track replies here.
            </Typography>
            <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setCreateOpen(true)}>
              Raise First Query
            </Button>
          </Box>
        ) : (
          <Stack divider={<Box sx={{ borderBottom: '1px solid #F1F5F9' }} />}>
            {tickets.map((ticket) => {
              const statusCfg = SUPPORT_STATUS_CONFIG[ticket.status] || SUPPORT_STATUS_CONFIG.open;
              return (
                <Box
                  key={ticket.id}
                  onClick={() => navigate(`/support/${ticket.id}`)}
                  sx={{
                    p: 2,
                    cursor: 'pointer',
                    bgcolor: ticket.hasUnreadAdminReply ? '#FFF7ED' : '#FFFFFF',
                    '&:hover': { bgcolor: '#F8FAFC' },
                  }}
                >
                  <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={1} sx={{ mb: 0.75 }}>
                    <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap">
                      <Typography variant="caption" sx={{ fontWeight: 800, color: '#0F172A' }}>
                        {ticket.ticketNumber}
                      </Typography>
                      <Chip
                        size="small"
                        label={statusCfg.label}
                        color={statusCfg.color}
                        sx={{ height: 20, fontSize: '0.68rem', fontWeight: 800 }}
                      />
                      {ticket.hasUnreadAdminReply && (
                        <Chip
                          size="small"
                          color="error"
                          label="New Reply"
                          sx={{ height: 20, fontSize: '0.68rem', fontWeight: 800 }}
                        />
                      )}
                      {ticket.priority === 'urgent' || ticket.priority === 'high' ? (
                        <Chip
                          size="small"
                          variant="outlined"
                          color={ticket.priority === 'urgent' ? 'error' : 'warning'}
                          label={ticket.priority.toUpperCase()}
                          sx={{ height: 20, fontSize: '0.65rem', fontWeight: 800 }}
                        />
                      ) : null}
                    </Stack>
                    <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
                      {new Date(ticket.lastMessageAt).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </Typography>
                  </Stack>

                  <Typography variant="subtitle2" sx={{ fontWeight: 800, color: '#0F172A' }}>
                    {ticket.subject}
                  </Typography>

                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" sx={{ mt: 0.5, mb: 0.5 }}>
                    <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 600 }}>
                      {SUPPORT_CATEGORY_LABELS[ticket.category]}
                    </Typography>
                    {ticket.relatedOrderNumber && (
                      <Chip
                        size="small"
                        variant="outlined"
                        label={ticket.relatedOrderNumber}
                        sx={{ height: 18, fontSize: '0.65rem', fontWeight: 700 }}
                      />
                    )}
                  </Stack>

                  {ticket.lastMessagePreview && (
                    <Stack direction="row" spacing={0.5} alignItems="center">
                      <ThreadIcon sx={{ fontSize: 13, color: '#94A3B8' }} />
                      <Typography variant="caption" color="text.secondary" noWrap sx={{ maxWidth: '100%' }}>
                        {ticket.lastMessageBy === 'admin' ? 'Support: ' : ''}
                        {ticket.lastMessagePreview}
                      </Typography>
                    </Stack>
                  )}
                </Box>
              );
            })}
          </Stack>
        )}
      </Paper>

      {/* Create Query Dialog */}
      <Dialog
        open={createOpen}
        onClose={() => !createMutation.isPending && setCreateOpen(false)}
        maxWidth="sm"
        fullWidth
        PaperProps={{ sx: { borderRadius: 3 } }}
      >
        <DialogTitle sx={{ fontWeight: 800, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          Raise Support Query
          <IconButton size="small" onClick={() => !createMutation.isPending && setCreateOpen(false)}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <Box component="form" onSubmit={handleSubmit} noValidate>
          <DialogContent dividers>
            <Stack spacing={2}>
              {formError && <Alert severity="error">{formError}</Alert>}

              <TextField
                select
                fullWidth
                label="Issue Category"
                value={category}
                onChange={(e) => {
                  const val = e.target.value as RiderSupportCategory;
                  setCategory(val);
                  if (val === 'safety_incident') setPriority('urgent');
                  else if (val === 'order_delivery') setPriority('high');
                  else setPriority('normal');
                }}
              >
                {VALID_CATEGORIES.map((cat) => (
                  <MenuItem key={cat} value={cat}>
                    {SUPPORT_CATEGORY_LABELS[cat]}
                  </MenuItem>
                ))}
              </TextField>

              <TextField
                select
                fullWidth
                label="Priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as RiderSupportPriority)}
              >
                <MenuItem value="low">Low</MenuItem>
                <MenuItem value="normal">Normal</MenuItem>
                <MenuItem value="high">High</MenuItem>
                <MenuItem value="urgent">Urgent / Safety</MenuItem>
              </TextField>

              {category === 'order_delivery' && (
                <TextField
                  fullWidth
                  label="Related Order / Trip Code (Optional)"
                  placeholder="#ORD-123456"
                  value={relatedOrderNumber}
                  onChange={(e) => setRelatedOrderNumber(e.target.value)}
                />
              )}

              {category === 'profile_kyc_change' && (
                <Stack spacing={1.5} sx={{ p: 1.5, bgcolor: '#F8FAFC', borderRadius: 2, border: '1px solid #E2E8F0' }}>
                  <TextField
                    select
                    fullWidth
                    size="small"
                    label="Locked Section to Update"
                    value={fieldGroup}
                    onChange={(e) => setFieldGroup(e.target.value)}
                  >
                    <MenuItem value="Bank / UPI Details">Bank Account / IFSC / UPI ID</MenuItem>
                    <MenuItem value="Vehicle Type / Number">Vehicle Type / RC Number</MenuItem>
                    <MenuItem value="Driving License">Driving License Number / Photo</MenuItem>
                    <MenuItem value="Government ID / RC">Government ID or Vehicle RC Photo</MenuItem>
                    <MenuItem value="Name / Email / Pincodes">Full Name, Email, or Service Pincodes</MenuItem>
                  </TextField>
                  <TextField
                    fullWidth
                    size="small"
                    label="New Correct Value / Correction Needed"
                    placeholder="e.g. Correct Vehicle Number is KA01XX9999"
                    value={requestedValue}
                    onChange={(e) => setRequestedValue(e.target.value)}
                  />
                </Stack>
              )}

              <TextField
                fullWidth
                required
                label="Subject"
                placeholder="Brief summary of the issue"
                value={subject}
                error={Boolean(fieldErrors.subject)}
                helperText={fieldErrors.subject}
                onChange={(e) => {
                  setFieldErrors((prev) => ({ ...prev, subject: undefined }));
                  setSubject(e.target.value);
                }}
              />

              <TextField
                fullWidth
                required
                multiline
                minRows={3}
                label="Describe Issue Details"
                placeholder="Explain clearly what happened or what update is needed..."
                value={messageText}
                error={Boolean(fieldErrors.message)}
                helperText={fieldErrors.message}
                onChange={(e) => {
                  setFieldErrors((prev) => ({ ...prev, message: undefined }));
                  setMessageText(e.target.value);
                }}
              />

              <Box>
                <Button
                  component="label"
                  size="small"
                  variant="outlined"
                  startIcon={<PhotoIcon />}
                  disabled={files.length >= 3}
                >
                  Attach Photos / Screenshots ({files.length}/3)
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    hidden
                    onChange={(e) => handleFilePick(e.target.files)}
                  />
                </Button>
                {files.length > 0 && (
                  <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ mt: 1 }}>
                    {files.map((file, idx) => (
                      <Chip
                        key={`${file.name}-${idx}`}
                        size="small"
                        label={file.name}
                        onDelete={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                      />
                    ))}
                  </Stack>
                )}
              </Box>
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, py: 2 }}>
            <Button onClick={() => setCreateOpen(false)} disabled={createMutation.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={createMutation.isPending} sx={{ fontWeight: 800 }}>
              {createMutation.isPending ? 'Submitting...' : 'Submit Query'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}
