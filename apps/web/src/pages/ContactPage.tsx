import React, { useState, type FormEvent } from 'react';
import {
  Box,
  Container,
  Typography,
  Grid,
  Paper,
  TextField,
  Button,
  MenuItem,
  Alert,
  CircularProgress,
  Stack,
  Breadcrumbs,
  Link,
  useTheme,
  InputAdornment,
  Divider,
} from '@mui/material';
import {
  Email as EmailIcon,
  Phone as PhoneIcon,
  Send as SendIcon,
  CheckCircleOutline as CheckCircleIcon,
  SupportAgent as SupportAgentIcon,
  AccessTime as AccessTimeIcon,
  HelpOutline as HelpIcon,
  Business as BusinessIcon,
  CorporateFare as CorporateFareIcon,
} from '@mui/icons-material';
import { Link as RouterLink } from 'react-router';
import api from '../api/client';

const SUBJECT_OPTIONS = [
  'Order & Delivery Inquiry',
  'Payment & Refund Assistance',
  'Vendor / Sponsor Partnership',
  'Product & Warranty Question',
  'Account & Referral Support',
  'General Feedback or Suggestion',
];

export default function ContactPage() {
  const theme = useTheme();
  const isLight = theme.palette.mode === 'light';

  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    subject: SUBJECT_OPTIONS[0],
    message: '',
  });

  const [isLoading, setIsLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; email?: string; message?: string }>({});

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const cleanName = form.name.trim();
    const cleanEmail = form.email.trim();
    const cleanMessage = form.message.trim();

    const errors: { name?: string; email?: string; message?: string } = {};
    if (!cleanName) errors.name = 'Full name is required.';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errors.email = 'Enter a valid email address.';
    }
    if (!cleanMessage) errors.message = 'Please enter your message.';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    setIsLoading(true);
    try {
      const { data } = await api.post('/contact', {
        name: cleanName,
        email: cleanEmail,
        phone: form.phone.trim() || undefined,
        subject: form.subject,
        message: cleanMessage,
      });

      setSuccessMessage(
        data.message ||
        'Thank you for reaching out! Your message has been safely received. Our concierge team will respond shortly.',
      );
      setForm({
        name: '',
        email: '',
        phone: '',
        subject: SUBJECT_OPTIONS[0],
        message: '',
      });
    } catch (err: any) {
      setErrorMessage(
        err.response?.data?.error?.message ||
        'Failed to send your message. Please check your network connection or try again later.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Box sx={{ bgcolor: isLight ? '#f8fafc' : '#090d16', minHeight: '80vh', pb: 10 }}>
      {/* Top Banner */}
      <Box
        sx={{
          bgcolor: isLight ? '#172B30' : '#0B0F19',
          color: '#ffffff',
          py: { xs: 5, md: 7 },
          borderBottom: '1px solid',
          borderColor: isLight ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.05)',
        }}
      >
        <Container maxWidth="lg">
          <Breadcrumbs
            aria-label="breadcrumb"
            sx={{
              mb: 2,
              '& .MuiBreadcrumbs-separator': { color: 'rgba(255, 255, 255, 0.5)' },
            }}
          >
            <Link
              component={RouterLink}
              to="/"
              sx={{ color: 'rgba(255, 255, 255, 0.7)', textDecoration: 'none', '&:hover': { color: '#FF7900' } }}
            >
              Home
            </Link>
            <Typography sx={{ color: '#ffffff', fontWeight: 600 }}>Contact Us</Typography>
          </Breadcrumbs>

          <Typography
            variant="h3"
            fontWeight={900}
            letterSpacing="-0.03em"
            sx={{ fontSize: { xs: '2rem', md: '2.75rem' }, mb: 1.5 }}
          >
            Contact Customer Concierge
          </Typography>
          <Typography
            variant="body1"
            sx={{ color: '#94A3B8', maxWidth: 650, fontSize: { xs: '0.95rem', md: '1.05rem' }, lineHeight: 1.6 }}
          >
            Have a question about an order, shipment status, product warranty, or vendor partnership? We are here to assist you every day.
          </Typography>
        </Container>
      </Box>

      {/* Main Container */}
      <Container maxWidth="lg" sx={{ mt: { xs: -3, md: -4 } }}>
        {/* Quick Contact Cards */}
        <Grid container spacing={2.5} sx={{ mb: 5 }}>
          {/* Card 1: Email */}
          <Grid item xs={12} sm={6} md={4}>
            <Paper
              elevation={0}
              sx={{
                p: 2.5,
                borderRadius: '12px',
                border: '1px solid',
                borderColor: isLight ? '#e2e8f0' : 'rgba(255, 255, 255, 0.1)',
                bgcolor: isLight ? '#ffffff' : '#111827',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 2,
                boxShadow: '0 4px 14px rgba(0,0,0,0.04)',
                height: '100%',
              }}
            >
              <Box
                sx={{
                  p: 1.25,
                  borderRadius: '10px',
                  bgcolor: 'rgba(255, 121, 0, 0.1)',
                  color: '#FF7900',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <EmailIcon fontSize="medium" />
              </Box>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Email Support
                </Typography>
                <Link
                  href="mailto:eshopy650@gmail.com"
                  sx={{
                    color: 'text.primary',
                    textDecoration: 'none',
                    fontWeight: 800,
                    fontSize: '0.92rem',
                    display: 'block',
                    mt: 0.25,
                    wordBreak: 'break-all',
                    '&:hover': { color: '#FF7900' },
                    transition: 'color 0.15s ease',
                  }}
                >
                  eshopy650@gmail.com
                </Link>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.75 }}>
                  <AccessTimeIcon sx={{ fontSize: 13 }} /> Reply within 2-4 hours
                </Typography>
              </Box>
            </Paper>
          </Grid>

          {/* Card 2: Phone / Mobile */}
          <Grid item xs={12} sm={6} md={4}>
            <Paper
              elevation={0}
              sx={{
                p: 2.5,
                borderRadius: '12px',
                border: '1px solid',
                borderColor: isLight ? '#e2e8f0' : 'rgba(255, 255, 255, 0.1)',
                bgcolor: isLight ? '#ffffff' : '#111827',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 2,
                boxShadow: '0 4px 14px rgba(0,0,0,0.04)',
                height: '100%',
              }}
            >
              <Box
                sx={{
                  p: 1.25,
                  borderRadius: '10px',
                  bgcolor: 'rgba(255, 121, 0, 0.1)',
                  color: '#FF7900',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <PhoneIcon fontSize="medium" />
              </Box>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Mobile & Helpline
                </Typography>
                <Box sx={{ mt: 0.25, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
                  <Link
                    href="tel:+917676518566"
                    sx={{
                      color: 'text.primary',
                      textDecoration: 'none',
                      fontWeight: 800,
                      fontSize: '0.92rem',
                      '&:hover': { color: '#FF7900' },
                      transition: 'color 0.15s ease',
                    }}
                  >
                    +91 7676518566
                  </Link>
                </Box>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.75 }}>
                  <AccessTimeIcon sx={{ fontSize: 13 }} /> Mon - Sat, 9 AM - 7 PM
                </Typography>
              </Box>
            </Paper>
          </Grid>

          {/* Card 3: Registered Office */}
          <Grid item xs={12} sm={12} md={4}>
            <Paper
              elevation={0}
              sx={{
                p: 2.5,
                borderRadius: '12px',
                border: '1px solid',
                borderColor: isLight ? '#e2e8f0' : 'rgba(255, 255, 255, 0.1)',
                bgcolor: isLight ? '#ffffff' : '#111827',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 2,
                boxShadow: '0 4px 14px rgba(0,0,0,0.04)',
                height: '100%',
              }}
            >
              <Box
                sx={{
                  p: 1.25,
                  borderRadius: '10px',
                  bgcolor: 'rgba(255, 121, 0, 0.1)',
                  color: '#FF7900',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <CorporateFareIcon fontSize="medium" />
              </Box>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Registered Office
                </Typography>
                <Typography variant="body2" fontWeight={800} sx={{ color: 'text.primary', mt: 0.25, lineHeight: 1.35 }}>
                  L-29 Ground Floor, Block L Mohan Garden, Uttam Nagar
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, lineHeight: 1.3 }}>
                  West Delhi, New Delhi, India - 110059
                </Typography>
              </Box>
            </Paper>
          </Grid>
        </Grid>

        {/* Form and FAQ Section */}
        <Grid container spacing={4}>
          {/* Contact Form */}
          <Grid item xs={12} md={7}>
            <Paper
              elevation={0}
              sx={{
                p: { xs: 3, md: 5 },
                borderRadius: '16px',
                border: '1px solid',
                borderColor: isLight ? '#e2e8f0' : 'rgba(255, 255, 255, 0.1)',
                bgcolor: isLight ? '#ffffff' : '#111827',
                boxShadow: '0 8px 30px rgba(0,0,0,0.04)',
              }}
            >
              <Box sx={{ mb: 3 }}>
                <Typography variant="h5" fontWeight={800} sx={{ color: 'text.primary' }}>
                  Send Us a Direct Message
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                  Fill in the details below and our dedicated customer concierge team will get back to you promptly.
                </Typography>
              </Box>

              {successMessage && (
                <Alert
                  severity="success"
                  icon={<CheckCircleIcon fontSize="inherit" />}
                  sx={{ mb: 3, borderRadius: '8px' }}
                >
                  {successMessage}
                </Alert>
              )}

              {errorMessage && (
                <Alert severity="error" sx={{ mb: 3, borderRadius: '8px' }}>
                  {errorMessage}
                </Alert>
              )}

              <form onSubmit={handleSubmit} noValidate>
                <Stack spacing={2.5}>
                  <Grid container spacing={2}>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        label="Your Full Name"
                        required
                        fullWidth
                        value={form.name}
                        error={Boolean(fieldErrors.name)}
                        helperText={fieldErrors.name}
                        onChange={(e) => {
                          setFieldErrors((prev) => ({ ...prev, name: undefined }));
                          setForm({ ...form, name: e.target.value });
                        }}
                        placeholder="e.g. John Doe"
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        label="Email Address"
                        type="email"
                        required
                        fullWidth
                        value={form.email}
                        error={Boolean(fieldErrors.email)}
                        helperText={fieldErrors.email}
                        onChange={(e) => {
                          setFieldErrors((prev) => ({ ...prev, email: undefined }));
                          setForm({ ...form, email: e.target.value });
                        }}
                        placeholder="name@example.com"
                      />
                    </Grid>
                  </Grid>

                  <Grid container spacing={2}>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        label="Phone Number"
                        type="tel"
                        fullWidth
                        value={form.phone}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                          setForm({ ...form, phone: digits });
                        }}
                        placeholder="Enter 10-digit mobile number"
                        InputProps={{
                          startAdornment: (
                            <InputAdornment position="start">
                              <Typography variant="body2" sx={{ fontWeight: 700, color: 'text.secondary' }}>
                                +91
                              </Typography>
                            </InputAdornment>
                          ),
                        }}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        select
                        label="Inquiry Subject"
                        fullWidth
                        value={form.subject}
                        onChange={(e) => setForm({ ...form, subject: e.target.value })}
                      >
                        {SUBJECT_OPTIONS.map((opt) => (
                          <MenuItem key={opt} value={opt}>
                            {opt}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Grid>
                  </Grid>

                  <TextField
                    label="Your Message / Query"
                    required
                    fullWidth
                    multiline
                    rows={5}
                    value={form.message}
                    error={Boolean(fieldErrors.message)}
                    helperText={fieldErrors.message}
                    onChange={(e) => {
                      setFieldErrors((prev) => ({ ...prev, message: undefined }));
                      setForm({ ...form, message: e.target.value });
                    }}
                    placeholder="Please describe how we can assist you with your order, product specifications, or service..."
                  />

                  <Button
                    type="submit"
                    variant="contained"
                    size="large"
                    disabled={isLoading}
                    startIcon={isLoading ? <CircularProgress size={20} color="inherit" /> : <SendIcon />}
                    sx={{
                      py: 1.5,
                      borderRadius: '8px',
                      fontWeight: 800,
                      bgcolor: '#FF7900',
                      '&:hover': { bgcolor: '#e06b00' },
                      fontSize: '1rem',
                      textTransform: 'none',
                    }}
                  >
                    {isLoading ? 'Submitting Message...' : 'Submit Inquiry'}
                  </Button>
                </Stack>
              </form>
            </Paper>
          </Grid>

          {/* Right Side: Corporate Info, FAQ and Assurance Card */}
          <Grid item xs={12} md={5}>
            <Stack spacing={3}>
              <Paper
                elevation={0}
                sx={{
                  p: 3.5,
                  borderRadius: '16px',
                  border: '1px solid',
                  borderColor: isLight ? '#e2e8f0' : 'rgba(255, 255, 255, 0.1)',
                  bgcolor: isLight ? '#ffffff' : '#111827',
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2 }}>
                  <BusinessIcon sx={{ color: '#FF7900' }} />
                  <Typography variant="h6" fontWeight={800} sx={{ color: 'text.primary' }}>
                    Corporate Information
                  </Typography>
                </Box>
                <Divider sx={{ mb: 2.5 }} />

                <Stack spacing={2}>
                  <Box>
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 700, textTransform: 'uppercase' }}>
                      Company Legal Name
                    </Typography>
                    <Typography variant="subtitle2" fontWeight={800} color="text.primary">
                      BLUSKY MICRO SERVICES FOUNDATION
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Registration No: 407403 · ROC Delhi II · Inc: 25/11/2022
                    </Typography>
                  </Box>

                  <Box>
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 700, textTransform: 'uppercase' }}>
                      Corporate Identification Number (CIN)
                    </Typography>
                    <Typography variant="body2" fontWeight={800} sx={{ fontFamily: 'monospace', color: '#FF7900', letterSpacing: '0.04em' }}>
                      U65100DL2022NPL407403
                    </Typography>
                  </Box>

                  <Box>
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 700, textTransform: 'uppercase' }}>
                      Registered Office Address
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, lineHeight: 1.6 }}>
                      W/o VIKAS KUMAR JHA, L-29 Ground Floor, Block L Mohan Garden, Uttam Nagar, West Delhi, New Delhi, Delhi, India, 110059
                    </Typography>
                  </Box>

                  <Divider />

                  <Box>
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 700, textTransform: 'uppercase', display: 'block', mb: 0.5 }}>
                      Official Contact Desk
                    </Typography>
                    <Typography variant="body2" sx={{ color: 'text.secondary', mb: 0.5 }}>
                      <strong>Email:</strong>{' '}
                      <Link href="mailto:eshopy650@gmail.com" sx={{ color: '#FF7900', textDecoration: 'none', fontWeight: 700 }}>
                        eshopy650@gmail.com
                      </Link>
                    </Typography>
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                      <strong>Mobile:</strong>{' '}
                      <Link href="tel:+917676518566" sx={{ color: '#FF7900', textDecoration: 'none', fontWeight: 700 }}>
                        +91 7676518566
                      </Link>
                    </Typography>
                  </Box>
                </Stack>
              </Paper>

              <Paper
                elevation={0}
                sx={{
                  p: 4,
                  borderRadius: '16px',
                  border: '1px solid',
                  borderColor: isLight ? '#e2e8f0' : 'rgba(255, 255, 255, 0.1)',
                  bgcolor: isLight ? '#ffffff' : '#111827',
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2 }}>
                  <HelpIcon sx={{ color: '#FF7900' }} />
                  <Typography variant="h6" fontWeight={800} sx={{ color: 'text.primary' }}>
                    Frequently Asked
                  </Typography>
                </Box>
                <Divider sx={{ mb: 2.5 }} />

                <Stack spacing={2.5}>
                  <Box>
                    <Typography variant="subtitle2" fontWeight={800} color="text.primary">
                      Where can I track my active dispatch?
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                      You can monitor real-time fulfillment updates directly on your{' '}
                      <Link component={RouterLink} to="/orders" sx={{ color: '#FF7900', fontWeight: 700 }}>
                        Orders Page
                      </Link>{' '}
                      with live carrier tracking IDs.
                    </Typography>
                  </Box>

                  <Box>
                    <Typography variant="subtitle2" fontWeight={800} color="text.primary">
                      How does vendor referral work?
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                      Each customer account is mapped to their verified sponsor code. Successful registrations automatically increment levels and token allocations.
                    </Typography>
                  </Box>

                  <Box>
                    <Typography variant="subtitle2" fontWeight={800} color="text.primary">
                      Are invoices GST compliant?
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                      Yes, every completed order automatically generates an official GST tax invoice accessible from your account portal.
                    </Typography>
                  </Box>
                </Stack>
              </Paper>

              <Paper
                elevation={0}
                sx={{
                  p: 3,
                  borderRadius: '16px',
                  bgcolor: isLight ? '#f1f5f9' : '#1e293b',
                  border: '1px solid',
                  borderColor: isLight ? '#cbd5e1' : '#334155',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 2,
                }}
              >
                <SupportAgentIcon sx={{ fontSize: 36, color: '#FF7900' }} />
                <Box>
                  <Typography variant="subtitle2" fontWeight={800} color="text.primary">
                    Need Urgent Order Assistance?
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Call our helpline directly at{' '}
                    <Link href="tel:+917676518566" sx={{ color: '#FF7900', fontWeight: 700, textDecoration: 'none' }}>
                      +91 7676518566
                    </Link>{' '}
                    for priority escalations during working hours.
                  </Typography>
                </Box>
              </Paper>
            </Stack>
          </Grid>
        </Grid>
      </Container>
    </Box>
  );
}

