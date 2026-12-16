import { useState, useEffect } from 'react';
import { useNavigate, Link as RouterLink } from 'react-router';
import {
  Box,
  Container,
  Typography,
  Grid,
  Paper,
  TextField,
  Button,
  Divider,
  Stack,
  Alert,
  CircularProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  IconButton,
  InputAdornment,
  Chip,
  Radio,
  FormControlLabel,
  Checkbox,
} from '@mui/material';
import {
  Lock as SecureIcon,
  Phone as PhoneIcon,
  Visibility,
  VisibilityOff,
  Close as CloseIcon,
  VerifiedUser,
  CreditCard,
  AccountBalance,
  AccountBalanceWallet,
  QrCode2,
  CheckCircle,
  Add as AddIcon,
  EditOutlined as EditIcon,
  DeleteOutline as DeleteIcon,
  LocationOn as LocationIcon,
  Home as HomeIcon,
  Work as WorkIcon,
  CheckCircleOutline,
} from '@mui/icons-material';
import { load } from '@cashfreepayments/cashfree-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Address } from '@ornate/types';
import { useCartStore, calcOrderTotals, formatPriceInr } from '../store/cart.store';
import { useAuthStore } from '../store/auth.store';
import api from '../api/client';
import PageBreadcrumbs from '../components/PageBreadcrumbs';

export type { PaymentGatewayType, PaymentGatewayConfig } from '../utils/payment-script';
export { loadScript } from '../utils/payment-script';
import { type PaymentGatewayType, type PaymentGatewayConfig, loadScript } from '../utils/payment-script';

export default function CheckoutPage() {
  const navigate = useNavigate();
  const { items, clearCart, appliedCoupon } = useCartStore();
  const { user, isAuthenticated, setAuth } = useAuthStore();
  const queryClient = useQueryClient();

  // Query user's saved addresses
  const { data: addresses = [], isLoading: isLoadingAddresses } = useQuery<Address[]>({
    queryKey: ['my-addresses'],
    queryFn: async () => {
      try {
        const { data } = await api.get('/addresses');
        return data.data || [];
      } catch {
        return [];
      }
    },
    enabled: isAuthenticated,
  });

  // Query user's wallet balance
  const { data: walletData } = useQuery({
    queryKey: ['my-wallet-balance'],
    queryFn: async () => {
      try {
        const { data } = await api.get('/wallet/balance');
        return data.data as { balance: number; balanceRupees: number };
      } catch {
        return null;
      }
    },
    enabled: isAuthenticated,
  });

  // Query active payment gateway configuration
  const { data: gatewayConfig } = useQuery<PaymentGatewayConfig>({
    queryKey: ['payment-gateway-config'],
    queryFn: async () => {
      try {
        const { data } = await api.get('/payments/config');
        return data.data;
      } catch {
        const envGateway = (import.meta.env.VITE_PAYMENT_GATEWAY || 'razorpay') as PaymentGatewayType;
        return {
          activeGateway: envGateway,
          razorpay: {
            keyId: import.meta.env.VITE_RAZORPAY_KEY_ID || 'rzp_live_U20h2abCkEGZBi',
          },
        };
      }
    },
    staleTime: 5 * 60 * 1000,
  });

  const activeGateway: PaymentGatewayType =
    gatewayConfig?.activeGateway ||
    ((import.meta.env.VITE_PAYMENT_GATEWAY as PaymentGatewayType) || 'razorpay');

  const gatewayDisplayName =
    activeGateway === 'razorpay' ? 'Razorpay' : activeGateway === 'paytm' ? 'Paytm' : 'Cashfree';

  const availableWalletPaise = walletData?.balance ?? (user?.walletBalance ?? 0);
  const availableWalletRupees = availableWalletPaise / 100;
  const [useWallet, setUseWallet] = useState(false);
  const [walletAmountInput, setWalletAmountInput] = useState<string>('');

  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [saveAddressForFuture, setSaveAddressForFuture] = useState(true);

  // Address Dialog State (Add / Edit)
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addressForm, setAddressForm] = useState({
    label: 'Home',
    name: '',
    phone: '',
    line1: '',
    line2: '',
    city: '',
    state: '',
    pincode: '',
    isDefault: false,
  });
  const [addressFormError, setAddressFormError] = useState<string | null>(null);
  const [addressFieldErrors, setAddressFieldErrors] = useState<Record<string, string>>({});
  const [isSavingAddress, setIsSavingAddress] = useState(false);

  const duplicateModalLabelError = (() => {
    const clean = addressForm.label.trim().toLowerCase();
    if (!clean || !addresses?.length) return '';
    const conflict = addresses.find((a) => {
      const id = a.id || (a as any)._id;
      if (editingAddressId && String(id) === String(editingAddressId)) return false;
      return (a.label || '').trim().toLowerCase() === clean;
    });
    return conflict ? `An address named "${conflict.label}" already exists. Use a different name.` : '';
  })();

  // Auto-populate with customer's registration profile data
  const [shippingAddress, setShippingAddress] = useState({
    name: user?.fullName || user?.name || '',
    phone: user?.mobileNumber || user?.phone || '',
    line1: '',
    line2: '',
    city: user?.city || '',
    state: user?.state || '',
    pincode: user?.pincode || '',
    country: user?.country || 'India',
  });

  // Keep shippingAddress synced whenever user profile loads/changes (if no saved address exists)
  useEffect(() => {
    if (user && addresses.length === 0) {
      setShippingAddress((prev) => ({
        ...prev,
        name: prev.name || user.fullName || user.name || '',
        phone: prev.phone || user.mobileNumber || user.phone || '',
        country: prev.country || user.country || 'India',
        state: prev.state || user.state || '',
        city: prev.city || user.city || '',
        pincode: prev.pincode || user.pincode || '',
      }));
    }
  }, [user, addresses.length]);

  // Select default or first address when saved addresses are loaded
  useEffect(() => {
    if (addresses && addresses.length > 0) {
      const defaultAddr = addresses.find((a) => a.isDefault) || addresses[0];
      const currentSelected = addresses.find((a) => (a.id || (a as any)._id) === selectedAddressId) || defaultAddr;
      if (currentSelected) {
        const id = currentSelected.id || (currentSelected as any)._id;
        setSelectedAddressId(id);
        setShippingAddress({
          name: currentSelected.name,
          phone: currentSelected.phone,
          line1: currentSelected.line1,
          line2: currentSelected.line2 || '',
          city: currentSelected.city,
          state: currentSelected.state,
          pincode: currentSelected.pincode,
          country: currentSelected.country || 'India',
        });
      }
    }
  }, [addresses]);

  const handleSelectAddress = (addr: Address) => {
    const id = addr.id || (addr as any)._id;
    setSelectedAddressId(id);
    setShippingAddress({
      name: addr.name,
      phone: addr.phone,
      line1: addr.line1,
      line2: addr.line2 || '',
      city: addr.city,
      state: addr.state,
      pincode: addr.pincode,
      country: addr.country || 'India',
    });
  };

  const handleOpenAddAddress = () => {
    setEditingAddressId(null);
    const usedLabels = new Set(addresses.map((a) => (a.label || '').trim().toLowerCase()));
    const suggestedLabel = ['Home', 'Work', 'Other'].find((t) => !usedLabels.has(t.toLowerCase())) || '';
    setAddressForm({
      label: suggestedLabel,
      name: user?.fullName || user?.name || '',
      phone: user?.mobileNumber || user?.phone || '',
      line1: '',
      line2: '',
      city: user?.city || '',
      state: user?.state || '',
      pincode: user?.pincode || '',
      isDefault: addresses.length === 0,
    });
    setAddressFormError(null);
    setAddressFieldErrors({});
    setAddressModalOpen(true);
  };

  const handleOpenEditAddress = (addr: Address, e: React.MouseEvent) => {
    e.stopPropagation();
    const id = addr.id || (addr as any)._id;
    setEditingAddressId(id);
    setAddressForm({
      label: addr.label || 'Home',
      name: addr.name,
      phone: addr.phone,
      line1: addr.line1,
      line2: addr.line2 || '',
      city: addr.city,
      state: addr.state,
      pincode: addr.pincode,
      isDefault: Boolean(addr.isDefault),
    });
    setAddressFormError(null);
    setAddressFieldErrors({});
    setAddressModalOpen(true);
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddressFormError(null);

    const label = addressForm.label.trim();
    const name = addressForm.name.trim();
    const phone = addressForm.phone.trim().replace(/\D/g, '');
    const line1 = addressForm.line1.trim();
    const city = addressForm.city.trim();
    const state = addressForm.state.trim();
    const pincode = addressForm.pincode.trim();

    const fieldErrors: Record<string, string> = {};
    if (!label) {
      fieldErrors.label = 'Address name is required.';
    } else if (duplicateModalLabelError) {
      fieldErrors.label = duplicateModalLabelError;
    }
    if (!name) fieldErrors.name = 'Full name is required.';
    if (!/^\d{10}$/.test(phone)) fieldErrors.phone = 'Enter a valid 10-digit mobile number.';
    if (!line1) fieldErrors.line1 = 'Flat, house no., or street is required.';
    if (!city) fieldErrors.city = 'City is required.';
    if (!state) fieldErrors.state = 'State is required.';
    if (!/^\d{6}$/.test(pincode)) fieldErrors.pincode = 'Enter a valid 6-digit PIN code.';

    setAddressFieldErrors(fieldErrors);
    if (Object.keys(fieldErrors).length > 0) {
      return;
    }

    setIsSavingAddress(true);
    try {
      const payload = {
        ...addressForm,
        label,
        name,
        phone,
        line1,
        city,
        state,
        pincode,
      };

      if (editingAddressId) {
        const res = await api.put(`/addresses/${editingAddressId}`, payload);
        const updated = res.data?.data;
        await queryClient.invalidateQueries({ queryKey: ['my-addresses'] });
        if (updated) {
          handleSelectAddress(updated);
        }
      } else {
        const res = await api.post('/addresses', payload);
        const created = res.data?.data;
        await queryClient.invalidateQueries({ queryKey: ['my-addresses'] });
        if (created) {
          handleSelectAddress(created);
        }
      }
      setAddressModalOpen(false);
    } catch (err: any) {
      const apiErr = err.response?.data?.error;
      const msg = apiErr?.message || 'Failed to save address. Please try again.';
      if (apiErr?.field === 'label' || apiErr?.code === 'DUPLICATE_ADDRESS_LABEL') {
        setAddressFieldErrors((prev) => ({ ...prev, label: msg }));
      } else {
        setAddressFormError(msg);
      }
    } finally {
      setIsSavingAddress(false);
    }
  };

  const handleDeleteAddress = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this address?')) return;
    try {
      await api.delete(`/addresses/${id}`);
      await queryClient.invalidateQueries({ queryKey: ['my-addresses'] });
    } catch (err: any) {
      setError(err.response?.data?.error?.message || 'Failed to delete address.');
    }
  };

  // Auth Dialog gatekeeper if user directly reaches /checkout
  const [loginDialogOpen, setLoginDialogOpen] = useState(!isAuthenticated);
  const [loginMobile, setLoginMobile] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) {
      setLoginDialogOpen(true);
    } else {
      setLoginDialogOpen(false);
    }
  }, [isAuthenticated]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Directly calculate subtotal and order totals (with coupon if applied)
  const subtotal = items.reduce(
    (sum, item) => sum + (item.lineTotal || item.quantity * (item.unitApplicablePrice || 0)),
    0
  );

  const { shippingCharge, couponDiscount, tax, grandTotal } = calcOrderTotals(subtotal, appliedCoupon);

  // Wallet deduction calculation (supports 100% or split payment)
  const maxDeductiblePaise = Math.min(availableWalletPaise, grandTotal);
  const maxDeductibleRupees = maxDeductiblePaise / 100;

  const enteredWalletRupees = walletAmountInput !== '' ? Number(walletAmountInput) : maxDeductibleRupees;
  const effectiveWalletRupees = useWallet
    ? Math.max(0, Math.min(isNaN(enteredWalletRupees) ? 0 : enteredWalletRupees, maxDeductibleRupees))
    : 0;
  const effectiveWalletPaise = Math.round(effectiveWalletRupees * 100);
  const payableViaGatewayPaise = Math.max(0, grandTotal - effectiveWalletPaise);
  const isFullyCoveredByWallet = useWallet && payableViaGatewayPaise === 0;

  const handleDialogLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);

    if (!/^\d{10}$/.test(loginMobile)) {
      setLoginError('Please enter a valid 10-digit mobile number.');
      return;
    }

    if (!loginPassword) {
      setLoginError('Please enter your password.');
      return;
    }

    setIsLoggingIn(true);

    try {
      const { data } = await api.post('/auth/login', {
        mobileNumber: loginMobile,
        username: loginMobile,
        password: loginPassword,
      });

      setAuth(data.data.accessToken, data.data.user, data.data.refreshToken);
      setLoginDialogOpen(false);
    } catch (err: any) {
      setLoginError(err.response?.data?.error?.message || 'Login failed. Please check credentials.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shippingAddress.name || !shippingAddress.phone || !shippingAddress.line1 || !shippingAddress.pincode) {
      setError('Please select or fill in all required shipping address fields.');
      return;
    }

    if (items.length === 0) {
      setError('Your cart is empty.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    // If user had no saved addresses, automatically save the entered address if opted in
    if (addresses.length === 0 && saveAddressForFuture && isAuthenticated) {
      api.post('/addresses', {
        ...shippingAddress,
        label: 'Home',
        isDefault: true,
      }).then(() => {
        queryClient.invalidateQueries({ queryKey: ['my-addresses'] });
      }).catch(() => {});
    }

    try {
      // 1. Create order via /checkout (with wallet deduction if chosen)
      const effectivePaymentMethod = isFullyCoveredByWallet
        ? 'Wallet'
        : effectiveWalletPaise > 0
        ? `${gatewayDisplayName} + Wallet`
        : gatewayDisplayName;

      const orderRes = await api.post('/checkout', {
        shippingAddress,
        billingAddress: shippingAddress,
        customerName: shippingAddress.name,
        customerEmail: user?.email || `${shippingAddress.phone}@customer.eshopy.biz`,
        items: items.map((it) => ({
          productId: it.productId,
          variantId: it.variantId || null,
          name: it.productName,
          sku: it.sku,
          image: it.productImage,
          quantity: it.quantity,
          unitMrp: it.unitMrp,
          unitSellingPrice: it.unitApplicablePrice,
          unitApplicablePrice: it.unitApplicablePrice,
          discount: 0,
          taxRate: 18,
          taxAmount: Math.round(((it.lineTotal || it.quantity * it.unitApplicablePrice) * 0.18) / 1.18),
          lineTotal: it.lineTotal || it.quantity * it.unitApplicablePrice,
        })),
        pricing: {
          subtotal,
          couponDiscount,
          shippingCharge,
          tax,
          grandTotal,
        },
        walletAmountToUse: effectiveWalletPaise,
        couponCode: appliedCoupon || null,
        paymentMethod: effectivePaymentMethod,
      });

      const order = orderRes.data.data;
      const orderId = order._id || order.id || order.orderNumber;

      // Invalidate queries so wallet balance and orders update everywhere
      queryClient.invalidateQueries({ queryKey: ['my-wallet-balance'] });
      queryClient.invalidateQueries({ queryKey: ['wallet-info'] });
      queryClient.invalidateQueries({ queryKey: ['my-orders'] });

      // If fully paid with Wallet balance, bypass payment gateway and redirect to order success
      if (isFullyCoveredByWallet || order.paymentStatus === 'paid') {
        clearCart();
        navigate(`/payment/return?order_id=${orderId}&payment_status=SUCCESS&paid_by=wallet`);
        return;
      }

      // 2. Initiate Payment Session via unified endpoint for remaining gateway balance
      const paymentRes = await api.post('/payments/create-order', {
        orderId,
        orderNumber: order.orderNumber,
        amount: payableViaGatewayPaise, // remaining amount in paise
        customerName: shippingAddress.name,
        customerEmail: user?.email || `${shippingAddress.phone}@customer.eshopy.biz`,
        customerPhone: shippingAddress.phone,
        returnUrl: `${window.location.origin}/payment/return?order_id=${orderId}&gateway=${activeGateway}&cf_order_id={order_id}`,
        gateway: activeGateway,
      });

      const paymentData = paymentRes.data?.data;
      if (!paymentData) {
        throw new Error('Could not initialize payment session.');
      }

      // 3. Launch active gateway checkout flow
      if (activeGateway === 'razorpay') {
        const scriptLoaded = await loadScript('https://checkout.razorpay.com/v1/checkout.js');
        if (!scriptLoaded) {
          throw new Error('Failed to load Razorpay checkout script. Please check your network connection.');
        }

        const razorpayKeyId =
          paymentData.keyId ||
          gatewayConfig?.razorpay?.keyId ||
          import.meta.env.VITE_RAZORPAY_KEY_ID ||
          'rzp_live_U20h2abCkEGZBi';

        const rzp = new (window as any).Razorpay({
          key: razorpayKeyId,
          amount: paymentData.amount,
          currency: paymentData.currency || 'INR',
          name: 'E-Shopy Store',
          description: `Order #${order.orderNumber || orderId}`,
          order_id: paymentData.orderId || paymentData.razorpayOrderId,
          config: {
            display: {
              blocks: {
                upi: {
                  name: 'Pay via UPI',
                  instruments: [{ method: 'upi' }],
                },
              },
              sequence: ['block.upi'],
              preferences: {
                show_default_blocks: true,
              },
            },
          },
          prefill: {
            name: shippingAddress.name,
            email: user?.email || `${shippingAddress.phone}@customer.eshopy.biz`,
            contact: shippingAddress.phone,
          },
          theme: { color: '#FF7900' },
          handler: async (response: {
            razorpay_payment_id: string;
            razorpay_order_id: string;
            razorpay_signature: string;
          }) => {
            try {
              await api.post('/payments/verify', {
                gateway: 'razorpay',
                orderId,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              });
              clearCart();
              navigate(
                `/payment/return?order_id=${orderId}&payment_status=SUCCESS&gateway=razorpay&payment_id=${response.razorpay_payment_id}`
              );
            } catch (err: any) {
              const errMsg =
                err.response?.data?.error?.message || err.message || 'Payment verification failed.';
              navigate(
                `/payment/return?order_id=${orderId}&payment_status=FAILED&gateway=razorpay&error=${encodeURIComponent(
                  errMsg
                )}`
              );
            }
          },
          modal: {
            ondismiss: () => {
              setIsSubmitting(false);
              setError('Payment window closed. You can retry checkout anytime.');
            },
          },
        });
        rzp.open();
      } else if (activeGateway === 'cashfree') {
        const paymentSessionId = paymentData.payment_session_id;
        if (!paymentSessionId) {
          throw new Error('Could not initialize Cashfree payment session.');
        }
        const backendEnv = paymentData.environment;
        const preferredMode = (import.meta.env.VITE_CASHFREE_MODE || 'sandbox').toLowerCase();
        const cfMode = (backendEnv || preferredMode) === 'production' ? 'production' : 'sandbox';

        const cashfree = await load({ mode: cfMode });
        await cashfree.checkout({
          paymentSessionId,
          redirectTarget: '_self',
        });
      } else if (activeGateway === 'paytm') {
        const isStage = paymentData.environment === 'stage';
        const mid = paymentData.mid || gatewayConfig?.paytm?.mid || 'YOUR_PAYTM_MID';
        const scriptUrl = isStage
          ? `https://securegw-stage.paytm.in/merchantpgpui/checkoutjs/merchants/${mid}.js`
          : `https://securegw.paytm.in/merchantpgpui/checkoutjs/merchants/${mid}.js`;

        const scriptLoaded = await loadScript(scriptUrl);
        if (scriptLoaded && (window as any).Paytm?.CheckoutJS) {
          const config = {
            root: '',
            flow: 'DEFAULT',
            data: {
              orderId: paymentData.orderId || paymentData.paytmOrderId,
              token: paymentData.txnToken,
              tokenType: 'TXN_TOKEN',
              amount: (paymentData.amount / 100).toFixed(2),
            },
            handler: {
              notifyMerchant: function (eventName: string) {
                if (eventName === 'APP_CLOSED') {
                  setIsSubmitting(false);
                  setError('Paytm payment window was closed.');
                }
              },
              transactionStatus: function (statusRes: any) {
                if (statusRes?.STATUS === 'TXN_SUCCESS') {
                  clearCart();
                  navigate(
                    `/payment/return?order_id=${orderId}&payment_status=SUCCESS&gateway=paytm&payment_id=${
                      statusRes.TXNID || paymentData.orderId
                    }`
                  );
                } else {
                  navigate(
                    `/payment/return?order_id=${orderId}&payment_status=FAILED&gateway=paytm&error=${encodeURIComponent(
                      statusRes?.RESPMSG || 'Transaction failed'
                    )}`
                  );
                }
              },
            },
          };
          await (window as any).Paytm.CheckoutJS.init(config);
          (window as any).Paytm.CheckoutJS.invoke();
        } else {
          // If in test sandbox with mock/placeholder credentials
          if (mid === 'YOUR_PAYTM_MID' || process.env.NODE_ENV !== 'production') {
            clearCart();
            navigate(
              `/payment/return?order_id=${orderId}&payment_status=SUCCESS&gateway=paytm&payment_id=mock_ptm_${Date.now()}`
            );
          } else {
            throw new Error('Failed to load Paytm Checkout SDK.');
          }
        }
      }
    } catch (err: any) {
      setError(err.response?.data?.error?.message || err.message || 'Failed to initiate payment. Please try again.');
      setIsSubmitting(false);
    }
  };

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 3, md: 6 } }}>
      <PageBreadcrumbs
        items={[
          { label: 'Home', to: '/' },
          { label: 'Shopping Bag', to: '/cart' },
          { label: 'Checkout' },
        ]}
      />
      <Typography variant="h4" fontWeight={800} letterSpacing="-0.02em" sx={{ mb: { xs: 2.5, md: 4 }, fontSize: { xs: '1.65rem', md: '2.125rem' } }}>
        Checkout & Payment
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 4 }}>
          {error}
        </Alert>
      )}

      <form onSubmit={handlePlaceOrder}>
        <Grid container spacing={{ xs: 2.5, md: 4 }}>
          {/* Left Column: Address & Payment */}
          <Grid item xs={12} md={7}>
            {/* Step 1: Shipping Address */}
            <Paper
              elevation={0}
              sx={{
                p: { xs: 2.5, sm: 3.5 },
                borderRadius: '12px',
                border: '1px solid',
                borderColor: 'divider',
                mb: 4,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1.5, mb: 3 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <LocationIcon sx={{ color: '#FF7900' }} />
                  <Typography variant="h6" fontWeight={800} sx={{ fontSize: '1.1rem', letterSpacing: '-0.01em' }}>
                    1. Shipping Address
                  </Typography>
                </Box>
                {addresses.length > 0 && (
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<AddIcon />}
                    onClick={handleOpenAddAddress}
                    sx={{
                      borderRadius: 2,
                      fontWeight: 700,
                      borderColor: '#FF7900',
                      color: '#FF7900',
                      textTransform: 'none',
                      '&:hover': { borderColor: '#E85D04', bgcolor: 'rgba(255, 121, 0, 0.04)' },
                    }}
                  >
                    Add New Address
                  </Button>
                )}
              </Box>

              {/* Loading State */}
              {isLoadingAddresses && (
                <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
                  <CircularProgress size={32} sx={{ color: '#FF7900' }} />
                </Box>
              )}

              {/* Saved Addresses List (Cards) */}
              {!isLoadingAddresses && addresses.length > 0 && (
                <Grid container spacing={2}>
                  {addresses.map((addr) => {
                    const id = addr.id || (addr as any)._id;
                    const isSelected = selectedAddressId === id;
                    return (
                      <Grid item xs={12} sm={6} key={id}>
                        <Paper
                          variant="outlined"
                          onClick={() => handleSelectAddress(addr)}
                          sx={{
                            p: 2.5,
                            borderRadius: '10px',
                            cursor: 'pointer',
                            position: 'relative',
                            transition: 'all 0.2s ease',
                            borderWidth: isSelected ? '2px' : '1px',
                            borderColor: isSelected ? '#FF7900' : 'divider',
                            bgcolor: isSelected
                              ? (theme) => (theme.palette.mode === 'dark' ? 'rgba(255, 121, 0, 0.08)' : 'rgba(255, 121, 0, 0.03)')
                              : 'background.paper',
                            boxShadow: isSelected ? '0 4px 14px rgba(255, 121, 0, 0.12)' : 'none',
                            '&:hover': {
                              borderColor: isSelected ? '#FF7900' : 'text.secondary',
                            },
                          }}
                        >
                          {/* Card Header: Radio, Label, Default Chip, Actions */}
                          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <Radio
                                checked={isSelected}
                                onChange={() => handleSelectAddress(addr)}
                                value={id}
                                size="small"
                                sx={{ p: 0, color: '#FF7900', '&.Mui-checked': { color: '#FF7900' } }}
                              />
                              <Chip
                                label={(addr.label || 'HOME').toUpperCase()}
                                size="small"
                                sx={{
                                  height: 22,
                                  fontSize: 10,
                                  fontWeight: 800,
                                  bgcolor: addr.label?.toLowerCase() === 'work' ? 'rgba(59, 130, 246, 0.1)' : 'rgba(255, 121, 0, 0.1)',
                                  color: addr.label?.toLowerCase() === 'work' ? '#2563eb' : '#FF7900',
                                }}
                              />
                              {addr.isDefault && (
                                <Chip
                                  label="DEFAULT"
                                  size="small"
                                  sx={{
                                    height: 20,
                                    fontSize: 9,
                                    fontWeight: 800,
                                    bgcolor: 'success.light',
                                    color: 'success.dark',
                                  }}
                                />
                              )}
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                              <IconButton
                                size="small"
                                onClick={(e) => handleOpenEditAddress(addr, e)}
                                sx={{ color: 'text.secondary', '&:hover': { color: 'primary.main' } }}
                                title="Edit address"
                              >
                                <EditIcon sx={{ fontSize: 18 }} />
                              </IconButton>
                              <IconButton
                                size="small"
                                onClick={(e) => handleDeleteAddress(id, e)}
                                sx={{ color: 'text.secondary', '&:hover': { color: 'error.main' } }}
                                title="Delete address"
                              >
                                <DeleteIcon sx={{ fontSize: 18 }} />
                              </IconButton>
                            </Box>
                          </Box>

                          {/* Recipient info */}
                          <Typography variant="subtitle2" fontWeight={800} sx={{ fontSize: '0.95rem', mb: 0.5 }}>
                            {addr.name}
                          </Typography>
                          <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5, lineHeight: 1.5 }}>
                            {addr.line1}
                            {addr.line2 ? `, ${addr.line2}` : ''}
                          </Typography>
                          <Typography variant="body2" color="text.secondary" sx={{ mb: 1, fontWeight: 500 }}>
                            {addr.city}, {addr.state} - {addr.pincode}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                            Phone: {addr.phone}
                          </Typography>

                          {/* Delivery Badge when Selected */}
                          {isSelected && (
                            <Box sx={{ mt: 1.5, pt: 1.5, borderTop: '1px dashed', borderColor: 'rgba(255, 121, 0, 0.3)' }}>
                              <Typography variant="caption" fontWeight={700} sx={{ color: '#FF7900', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                <CheckCircle sx={{ fontSize: 16 }} /> Delivering to this address
                              </Typography>
                            </Box>
                          )}
                        </Paper>
                      </Grid>
                    );
                  })}
                </Grid>
              )}

              {/* When no saved addresses exist yet */}
              {!isLoadingAddresses && addresses.length === 0 && (
                <Box>
                  <Alert severity="info" sx={{ mb: 3, borderRadius: 2 }}>
                    You don&apos;t have any saved addresses yet. Enter your delivery address below to save it for this and future orders.
                  </Alert>
                  <Grid container spacing={2}>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        label="Full Name"
                        required
                        fullWidth
                        size="small"
                        value={shippingAddress.name}
                        onChange={(e) => setShippingAddress({ ...shippingAddress, name: e.target.value })}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        label="Phone Number"
                        required
                        fullWidth
                        size="small"
                        value={shippingAddress.phone}
                        onChange={(e) => setShippingAddress({ ...shippingAddress, phone: e.target.value })}
                        placeholder="10-digit mobile number"
                      />
                    </Grid>
                    <Grid item xs={12}>
                      <TextField
                        label="Address Line 1 (House/Flat, Street)"
                        required
                        fullWidth
                        size="small"
                        value={shippingAddress.line1}
                        onChange={(e) => setShippingAddress({ ...shippingAddress, line1: e.target.value })}
                        placeholder="e.g. Flat 402, Sunshine Heights"
                      />
                    </Grid>
                    <Grid item xs={12}>
                      <TextField
                        label="Address Line 2 (Optional)"
                        fullWidth
                        size="small"
                        value={shippingAddress.line2}
                        onChange={(e) => setShippingAddress({ ...shippingAddress, line2: e.target.value })}
                        placeholder="e.g. 12th Main Road, Landmark"
                      />
                    </Grid>
                    <Grid item xs={12} sm={4}>
                      <TextField
                        label="City"
                        required
                        fullWidth
                        size="small"
                        value={shippingAddress.city}
                        onChange={(e) => setShippingAddress({ ...shippingAddress, city: e.target.value })}
                      />
                    </Grid>
                    <Grid item xs={12} sm={4}>
                      <TextField
                        label="State"
                        required
                        fullWidth
                        size="small"
                        value={shippingAddress.state}
                        onChange={(e) => setShippingAddress({ ...shippingAddress, state: e.target.value })}
                      />
                    </Grid>
                    <Grid item xs={12} sm={4}>
                      <TextField
                        label="PIN Code"
                        required
                        fullWidth
                        size="small"
                        value={shippingAddress.pincode}
                        onChange={(e) => setShippingAddress({ ...shippingAddress, pincode: e.target.value })}
                      />
                    </Grid>
                    <Grid item xs={12}>
                      <FormControlLabel
                        control={
                          <Checkbox
                            checked={saveAddressForFuture}
                            onChange={(e) => setSaveAddressForFuture(e.target.checked)}
                            sx={{ color: '#FF7900', '&.Mui-checked': { color: '#FF7900' } }}
                          />
                        }
                        label="Save this address to my account for faster checkout next time"
                      />
                    </Grid>
                  </Grid>
                </Box>
              )}
            </Paper>

            {/* Step 2: Payment Method */}
            <Paper
              elevation={0}
              sx={{
                p: { xs: 2.5, sm: 3.5 },
                borderRadius: '12px',
                border: '1px solid',
                borderColor: 'divider',
                bgcolor: 'background.paper',
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2.5 }}>
                <Typography variant="h6" fontWeight={800} sx={{ fontSize: '1.1rem', letterSpacing: '-0.01em' }}>
                  2. Payment Method
                </Typography>
                <Box
                  sx={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 0.75,
                    px: 1.5,
                    py: 0.5,
                    borderRadius: '20px',
                    bgcolor: 'rgba(22, 163, 74, 0.08)',
                    color: '#16a34a',
                  }}
                >
                  <VerifiedUser sx={{ fontSize: '0.95rem' }} />
                  <Typography variant="caption" fontWeight={700}>
                    Bank-Grade Security
                  </Typography>
                </Box>
              </Box>

              {/* E-Shopy Wallet Balance Payment Option */}
              {isAuthenticated && availableWalletRupees > 0 && (
                <Box
                  sx={{
                    mb: 3,
                    p: 2.5,
                    borderRadius: '12px',
                    border: '1.5px solid',
                    borderColor: useWallet ? '#FF7900' : 'divider',
                    bgcolor: useWallet
                      ? (theme) => theme.palette.mode === 'dark' ? 'rgba(255, 121, 0, 0.08)' : 'rgba(255, 121, 0, 0.04)'
                      : 'background.paper',
                    transition: 'all 0.2s',
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                      <Checkbox
                        checked={useWallet}
                        onChange={(e) => {
                          setUseWallet(e.target.checked);
                          if (e.target.checked && walletAmountInput === '') {
                            setWalletAmountInput(String(maxDeductibleRupees));
                          }
                        }}
                        sx={{
                          p: 0,
                          color: '#FF7900',
                          '&.Mui-checked': { color: '#FF7900' },
                        }}
                      />
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <AccountBalanceWallet sx={{ color: '#FF7900', fontSize: '1.4rem' }} />
                        <Box>
                          <Typography variant="subtitle2" fontWeight={800}>
                            Use E-Shopy Wallet Balance
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            Available Balance: <strong>₹{availableWalletRupees.toFixed(2)}</strong>
                          </Typography>
                        </Box>
                      </Box>
                    </Box>

                    <Chip
                      label={
                        isFullyCoveredByWallet
                          ? '100% Covers Order'
                          : `Deducts ₹${effectiveWalletRupees.toFixed(2)}`
                      }
                      size="small"
                      sx={{
                        fontWeight: 800,
                        fontSize: '0.725rem',
                        bgcolor: useWallet ? 'rgba(22, 163, 74, 0.15)' : 'action.hover',
                        color: useWallet ? '#16a34a' : 'text.secondary',
                      }}
                    />
                  </Box>

                  {/* Partial / Custom wallet amount input if user enables wallet */}
                  {useWallet && (
                    <Box sx={{ mt: 2, pt: 2, borderTop: '1px dashed', borderColor: 'divider' }}>
                      <Grid container spacing={2} alignItems="center">
                        <Grid item xs={12} sm={7}>
                          <Typography variant="body2" color="text.secondary">
                            {isFullyCoveredByWallet ? (
                              <span style={{ color: '#16a34a', fontWeight: 600 }}>
                                Your wallet will cover this entire order! No external payment needed.
                              </span>
                            ) : (
                              <span>
                                Pay ₹{effectiveWalletRupees.toFixed(2)} from wallet. Remaining{' '}
                                <strong>₹{(payableViaGatewayPaise / 100).toFixed(2)}</strong> will be paid via {gatewayDisplayName}.
                              </span>
                            )}
                          </Typography>
                        </Grid>
                        <Grid item xs={12} sm={5}>
                          <TextField
                            size="small"
                            fullWidth
                            label="Amount to use from Wallet"
                            type="number"
                            value={walletAmountInput !== '' ? walletAmountInput : maxDeductibleRupees}
                            onChange={(e) => setWalletAmountInput(e.target.value)}
                            InputProps={{
                              startAdornment: <InputAdornment position="start">₹</InputAdornment>,
                            }}
                            helperText={`Max deductible: ₹${maxDeductibleRupees.toFixed(2)}`}
                          />
                        </Grid>
                      </Grid>
                    </Box>
                  )}
                </Box>
              )}

              {/* Main Payment Selection Card */}
              <Box
                sx={{
                  border: '1.5px solid #FF7900',
                  borderRadius: '10px',
                  bgcolor: (theme) => theme.palette.mode === 'dark' ? 'rgba(255, 121, 0, 0.06)' : 'rgba(255, 121, 0, 0.02)',
                  overflow: 'hidden',
                  boxShadow: '0 4px 16px -2px rgba(255, 121, 0, 0.1)',
                }}
              >
                {/* Header Row with Selected Radio & Title */}
                <Box
                  sx={{
                    p: 2.5,
                    display: 'flex',
                    alignItems: { xs: 'flex-start', sm: 'center' },
                    justifyContent: 'space-between',
                    gap: 2,
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.75 }}>
                    <Box
                      sx={{
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        border: '2px solid #FF7900',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        mt: 0.3,
                        flexShrink: 0,
                      }}
                    >
                      <Box
                        sx={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          bgcolor: '#FF7900',
                        }}
                      />
                    </Box>
                    <Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.25 }}>
                        <Typography variant="subtitle1" fontWeight={800} sx={{ color: 'text.primary', fontSize: '1rem' }}>
                          Online Payment (UPI, Cards, Net Banking)
                        </Typography>
                        <Chip
                          label="RECOMMENDED"
                          size="small"
                          sx={{
                            fontSize: '0.65rem',
                            fontWeight: 800,
                            height: 20,
                            bgcolor: '#FF7900',
                            color: '#ffffff',
                            letterSpacing: '0.04em',
                          }}
                        />
                      </Box>
                      <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                        Secured & processed via 256-bit SSL encrypted checkout
                      </Typography>
                    </Box>
                  </Box>
                </Box>

                <Divider sx={{ borderColor: 'rgba(255, 121, 0, 0.15)' }} />

                {/* Available Payment Methods Grid */}
                <Box sx={{ p: 2.5, bgcolor: (theme) => theme.palette.mode === 'dark' ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.7)' }}>
                  <Typography variant="caption" fontWeight={700} color="text.secondary" sx={{ display: 'block', mb: 1.5, letterSpacing: '0.03em', textTransform: 'uppercase' }}>
                    Available Payment Options
                  </Typography>

                  <Grid container spacing={1.5} sx={{ mb: 2 }}>
                    {/* UPI Option */}
                    <Grid item xs={12} sm={6}>
                      <Box
                        sx={{
                          p: 1.5,
                          borderRadius: '8px',
                          border: '1px solid',
                          borderColor: 'divider',
                          bgcolor: 'background.paper',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1.5,
                        }}
                      >
                        <Box sx={{ width: 36, height: 36, borderRadius: '8px', bgcolor: 'rgba(255, 121, 0, 0.08)', color: '#FF7900', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <QrCode2 fontSize="small" />
                        </Box>
                        <Box>
                          <Typography variant="body2" fontWeight={700}>UPI / QR Code</Typography>
                          <Typography variant="caption" color="text.secondary">Google Pay, PhonePe, Paytm, BHIM</Typography>
                        </Box>
                      </Box>
                    </Grid>

                    {/* Cards Option */}
                    <Grid item xs={12} sm={6}>
                      <Box
                        sx={{
                          p: 1.5,
                          borderRadius: '8px',
                          border: '1px solid',
                          borderColor: 'divider',
                          bgcolor: 'background.paper',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1.5,
                        }}
                      >
                        <Box sx={{ width: 36, height: 36, borderRadius: '8px', bgcolor: 'rgba(37, 99, 235, 0.08)', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <CreditCard fontSize="small" />
                        </Box>
                        <Box>
                          <Typography variant="body2" fontWeight={700}>Credit & Debit Cards</Typography>
                          <Typography variant="caption" color="text.secondary">Visa, Mastercard, RuPay, Maestro</Typography>
                        </Box>
                      </Box>
                    </Grid>

                    {/* NetBanking Option */}
                    <Grid item xs={12} sm={6}>
                      <Box
                        sx={{
                          p: 1.5,
                          borderRadius: '8px',
                          border: '1px solid',
                          borderColor: 'divider',
                          bgcolor: 'background.paper',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1.5,
                        }}
                      >
                        <Box sx={{ width: 36, height: 36, borderRadius: '8px', bgcolor: 'rgba(16, 185, 129, 0.08)', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <AccountBalance fontSize="small" />
                        </Box>
                        <Box>
                          <Typography variant="body2" fontWeight={700}>Net Banking</Typography>
                          <Typography variant="caption" color="text.secondary">All Indian Banks (HDFC, SBI, ICICI +50)</Typography>
                        </Box>
                      </Box>
                    </Grid>

                    {/* Wallets Option */}
                    <Grid item xs={12} sm={6}>
                      <Box
                        sx={{
                          p: 1.5,
                          borderRadius: '8px',
                          border: '1px solid',
                          borderColor: 'divider',
                          bgcolor: 'background.paper',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1.5,
                        }}
                      >
                        <Box sx={{ width: 36, height: 36, borderRadius: '8px', bgcolor: 'rgba(124, 58, 237, 0.08)', color: '#7c3aed', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <AccountBalanceWallet fontSize="small" />
                        </Box>
                        <Box>
                          <Typography variant="body2" fontWeight={700}>Wallets & More</Typography>
                          <Typography variant="caption" color="text.secondary">Amazon Pay, Mobikwik & others</Typography>
                        </Box>
                      </Box>
                    </Grid>
                  </Grid>

                  {/* Trust Footer Features */}
                  <Box
                    sx={{
                      pt: 1.5,
                      borderTop: '1px dashed',
                      borderColor: 'divider',
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: { xs: 1.5, sm: 3 },
                      alignItems: 'center',
                    }}
                  >
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                      <CheckCircle sx={{ fontSize: '0.95rem', color: '#16a34a' }} />
                      <Typography variant="caption" color="text.secondary" fontWeight={600}>
                        Zero Convenience Fee
                      </Typography>
                    </Box>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                      <CheckCircle sx={{ fontSize: '0.95rem', color: '#16a34a' }} />
                      <Typography variant="caption" color="text.secondary" fontWeight={600}>
                        Instant Refund on Cancellation
                      </Typography>
                    </Box>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                      <CheckCircle sx={{ fontSize: '0.95rem', color: '#16a34a' }} />
                      <Typography variant="caption" color="text.secondary" fontWeight={600}>
                        256-Bit SSL Encrypted
                      </Typography>
                    </Box>
                  </Box>
                </Box>
              </Box>
            </Paper>
          </Grid>

          {/* Right Column: Order Review & Total */}
          <Grid item xs={12} md={5}>
            <Paper elevation={0} sx={{ p: 4, borderRadius: '8px', border: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}>
              <Typography variant="h6" fontWeight={800} sx={{ mb: 2.5 }}>
                Items in Order ({items.length})
              </Typography>

              <Stack spacing={2} sx={{ mb: 3, maxHeight: 280, overflowY: 'auto' }}>
                {items.map((it) => (
                  <Box key={`${it.productId}_${it.variantId || 'base'}`} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Box sx={{ maxWidth: '70%' }}>
                      <Typography variant="body2" fontWeight={700} noWrap>
                        {it.productName}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Qty: {it.quantity}
                      </Typography>
                    </Box>
                    <Typography variant="body2" fontWeight={800}>
                      ₹{formatPriceInr(it.lineTotal || it.quantity * it.unitApplicablePrice)}
                    </Typography>
                  </Box>
                ))}
              </Stack>

              <Divider sx={{ mb: 2.5 }} />

              <Stack spacing={1.5} sx={{ mb: 3 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Subtotal (Incl. GST)</Typography>
                  <Typography variant="body2" fontWeight={600}>₹{formatPriceInr(subtotal)}</Typography>
                </Box>
                {couponDiscount > 0 && (
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', color: 'success.main' }}>
                    <Typography variant="body2" fontWeight={600}>
                      Coupon Discount ({appliedCoupon})
                    </Typography>
                    <Typography variant="body2" fontWeight={700}>
                      -₹{formatPriceInr(couponDiscount)}
                    </Typography>
                  </Box>
                )}
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Shipping Charge</Typography>
                  <Typography variant="body2" fontWeight={600}>
                    {shippingCharge === 0 ? 'FREE' : `₹${formatPriceInr(shippingCharge)}`}
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography variant="body2" color="text.secondary">Taxes (GST)</Typography>
                  <Chip
                    label="Included in price"
                    size="small"
                    sx={{ height: 20, fontSize: '0.7rem', fontWeight: 700, bgcolor: 'rgba(22, 163, 74, 0.1)', color: '#16a34a' }}
                  />
                </Box>
                <Divider sx={{ my: 1 }} />
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <Box>
                    <Typography variant="subtitle1" fontWeight={800}>Order Total</Typography>
                    <Typography variant="caption" color="text.secondary">
                      Inclusive of all taxes (GST)
                    </Typography>
                  </Box>
                  <Typography variant="h5" fontWeight={900} sx={{ color: effectiveWalletPaise > 0 ? 'text.secondary' : '#FF7900' }}>
                    ₹{formatPriceInr(grandTotal)}
                  </Typography>
                </Box>
                {effectiveWalletPaise > 0 && (
                  <>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', color: '#16a34a' }}>
                      <Typography variant="body2" fontWeight={600}>
                        Wallet Balance Applied
                      </Typography>
                      <Typography variant="body2" fontWeight={800}>
                        -₹{effectiveWalletRupees.toFixed(2)}
                      </Typography>
                    </Box>
                    <Divider sx={{ my: 0.5 }} />
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                      <Typography variant="subtitle2" fontWeight={800} color={isFullyCoveredByWallet ? '#16a34a' : 'text.primary'}>
                        {isFullyCoveredByWallet ? 'Net Payable via Gateway' : 'Remaining to Pay via Gateway'}
                      </Typography>
                      <Typography variant="h6" fontWeight={900} sx={{ color: isFullyCoveredByWallet ? '#16a34a' : '#FF7900' }}>
                        {isFullyCoveredByWallet ? '₹0.00' : `₹${(payableViaGatewayPaise / 100).toFixed(2)}`}
                      </Typography>
                    </Box>
                  </>
                )}
              </Stack>

              <Button
                type="submit"
                variant="contained"
                fullWidth
                size="large"
                disabled={isSubmitting || items.length === 0}
                startIcon={!isSubmitting && <SecureIcon />}
                sx={{
                  py: 1.5,
                  borderRadius: '6px',
                  fontWeight: 800,
                  fontSize: '1rem',
                  bgcolor: '#FF7900',
                  color: '#FFFFFF',
                  '&:hover': { bgcolor: '#E85D04' },
                }}
              >
                {isSubmitting ? (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <CircularProgress size={20} color="inherit" />
                    {isFullyCoveredByWallet ? 'Processing Wallet Payment…' : 'Redirecting to Payment…'}
                  </Box>
                ) : isFullyCoveredByWallet ? (
                  `Pay ₹${formatPriceInr(grandTotal)} with Wallet`
                ) : effectiveWalletPaise > 0 ? (
                  `Proceed to Payment — ₹${formatPriceInr(payableViaGatewayPaise)} (₹${formatPriceInr(effectiveWalletPaise)} from Wallet)`
                ) : (
                  `Proceed to Payment — ₹${formatPriceInr(payableViaGatewayPaise)}`
                )}
              </Button>
            </Paper>
          </Grid>
        </Grid>
      </form>

      {/* ---- Login Dialog if unauthenticated ---- */}
      <Dialog
        open={loginDialogOpen}
        onClose={() => navigate('/cart')}
        maxWidth="xs"
        fullWidth
        PaperProps={{
          sx: {
            borderRadius: '14px',
            p: 1.5,
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
          },
        }}
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <SecureIcon sx={{ color: '#FF7900' }} />
            <Typography variant="h6" fontWeight={800}>
              Sign in to Checkout
            </Typography>
          </Box>
          <IconButton size="small" onClick={() => navigate('/cart')}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>

        <DialogContent sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
            Please login with your registered 10-digit mobile number to complete checkout.
          </Typography>

          {loginError && (
            <Alert severity="error" sx={{ mb: 2, borderRadius: '8px', fontSize: '0.85rem' }}>
              {loginError}
            </Alert>
          )}

          <form onSubmit={handleDialogLogin}>
            <Stack spacing={2}>
              <TextField
                label="Mobile Number"
                type="tel"
                required
                fullWidth
                size="small"
                value={loginMobile}
                onChange={(e) => {
                  const cleanDigits = e.target.value.replace(/\D/g, '').slice(0, 10);
                  setLoginMobile(cleanDigits);
                  if (loginError) setLoginError(null);
                }}
                placeholder="Enter 10-digit mobile number"
                inputProps={{
                  maxLength: 10,
                  inputMode: 'numeric',
                  pattern: '[0-9]*',
                }}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <PhoneIcon sx={{ fontSize: 16, color: '#64748b' }} />
                        <Typography variant="body2" sx={{ fontWeight: 700, color: '#334155' }}>
                          +91
                        </Typography>
                      </Box>
                    </InputAdornment>
                  ),
                }}
                helperText={
                  loginMobile.length > 0 && loginMobile.length < 10
                    ? `${loginMobile.length}/10 digits entered`
                    : 'Enter 10-digit registered mobile number'
                }
                error={loginMobile.length > 0 && loginMobile.length < 10}
              />

              <TextField
                label="Password"
                size="small"
                type={showPassword ? 'text' : 'password'}
                required
                fullWidth
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                InputProps={{
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        aria-label="toggle password visibility"
                        onClick={() => setShowPassword((prev) => !prev)}
                        edge="end"
                        size="small"
                      >
                        {showPassword ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                      </IconButton>
                    </InputAdornment>
                  ),
                }}
              />

              <Button
                type="submit"
                variant="contained"
                fullWidth
                size="large"
                disabled={isLoggingIn || loginMobile.length !== 10 || !loginPassword}
                sx={{
                  py: 1.2,
                  mt: 1,
                  borderRadius: '8px',
                  fontWeight: 800,
                  bgcolor: '#FF7900',
                  '&:hover': { bgcolor: '#e66d00' },
                }}
              >
                {isLoggingIn ? (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <CircularProgress size={18} color="inherit" />
                    Signing in…
                  </Box>
                ) : (
                  'Sign In & Continue'
                )}
              </Button>
            </Stack>
          </form>

          <Box sx={{ textAlign: 'center', mt: 2.5 }}>
            <Typography variant="body2" color="text.secondary">
              Don't have an account?{' '}
              <Button
                component={RouterLink}
                to="/register"
                sx={{ textTransform: 'none', fontWeight: 700, p: 0 }}
              >
                Create Account
              </Button>
            </Typography>
          </Box>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Address Dialog */}
      <Dialog
        open={addressModalOpen}
        onClose={() => !isSavingAddress && setAddressModalOpen(false)}
        maxWidth="sm"
        fullWidth
        PaperProps={{ sx: { borderRadius: 3, p: 1 } }}
      >
        <DialogTitle sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1 }}>
          <Typography variant="h6" fontWeight={800}>
            {editingAddressId ? 'Edit Address' : 'Add New Delivery Address'}
          </Typography>
          <IconButton onClick={() => setAddressModalOpen(false)} disabled={isSavingAddress} size="small">
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <form onSubmit={handleSaveAddress}>
          <DialogContent sx={{ pt: 1 }}>
            {addressFormError && (
              <Alert severity="error" sx={{ mb: 2.5, borderRadius: 2 }}>
                {addressFormError}
              </Alert>
            )}

            <Stack spacing={2.5}>
              {/* Address Type / Label Selection */}
              <Box>
                <Typography variant="caption" fontWeight={700} color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                  ADDRESS NAME
                </Typography>
                <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
                  {['Home', 'Work', 'Other'].map((type) => (
                    <Chip
                      key={type}
                      label={type}
                      clickable
                      onClick={() => {
                        setAddressForm((f) => ({ ...f, label: type }));
                        setAddressFieldErrors((prev) => ({ ...prev, label: '' }));
                      }}
                      sx={{
                        fontWeight: 700,
                        bgcolor: addressForm.label.trim().toLowerCase() === type.toLowerCase() ? '#FF7900' : 'action.hover',
                        color: addressForm.label.trim().toLowerCase() === type.toLowerCase() ? '#fff' : 'text.primary',
                        '&:hover': {
                          bgcolor: addressForm.label.trim().toLowerCase() === type.toLowerCase() ? '#E85D04' : 'action.selected',
                        },
                      }}
                    />
                  ))}
                </Stack>
                <TextField
                  label="Address Name (must be unique)"
                  required
                  fullWidth
                  size="small"
                  value={addressForm.label}
                  onChange={(e) => {
                    setAddressForm({ ...addressForm, label: e.target.value });
                    setAddressFieldErrors((prev) => ({ ...prev, label: '' }));
                  }}
                  placeholder="e.g. Home, Office, Parents House"
                  error={Boolean(addressFieldErrors.label || duplicateModalLabelError)}
                  helperText={addressFieldErrors.label || duplicateModalLabelError || 'Each saved address needs a unique name'}
                />
              </Box>

              <Grid container spacing={2}>
                <Grid item xs={12} sm={6}>
                  <TextField
                    label="Full Name"
                    required
                    fullWidth
                    size="small"
                    value={addressForm.name}
                    onChange={(e) => {
                      setAddressForm({ ...addressForm, name: e.target.value });
                      setAddressFieldErrors((prev) => ({ ...prev, name: '' }));
                    }}
                    error={Boolean(addressFieldErrors.name)}
                    helperText={addressFieldErrors.name}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    label="10-Digit Mobile Number"
                    required
                    fullWidth
                    size="small"
                    value={addressForm.phone}
                    onChange={(e) => {
                      setAddressForm({ ...addressForm, phone: e.target.value.replace(/\D/g, '').slice(0, 10) });
                      setAddressFieldErrors((prev) => ({ ...prev, phone: '' }));
                    }}
                    placeholder="10-digit mobile number"
                    error={Boolean(addressFieldErrors.phone)}
                    helperText={addressFieldErrors.phone}
                  />
                </Grid>
                <Grid item xs={12}>
                  <TextField
                    label="Flat, House no., Building, Company, Apartment"
                    required
                    fullWidth
                    size="small"
                    value={addressForm.line1}
                    onChange={(e) => {
                      setAddressForm({ ...addressForm, line1: e.target.value });
                      setAddressFieldErrors((prev) => ({ ...prev, line1: '' }));
                    }}
                    placeholder="e.g. Flat 301, Tower B"
                    error={Boolean(addressFieldErrors.line1)}
                    helperText={addressFieldErrors.line1}
                  />
                </Grid>
                <Grid item xs={12}>
                  <TextField
                    label="Area, Street, Sector, Village (Optional)"
                    fullWidth
                    size="small"
                    value={addressForm.line2}
                    onChange={(e) => setAddressForm({ ...addressForm, line2: e.target.value })}
                    placeholder="e.g. Near City Mall"
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    label="City"
                    required
                    fullWidth
                    size="small"
                    value={addressForm.city}
                    onChange={(e) => {
                      setAddressForm({ ...addressForm, city: e.target.value });
                      setAddressFieldErrors((prev) => ({ ...prev, city: '' }));
                    }}
                    error={Boolean(addressFieldErrors.city)}
                    helperText={addressFieldErrors.city}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    label="State"
                    required
                    fullWidth
                    size="small"
                    value={addressForm.state}
                    onChange={(e) => {
                      setAddressForm({ ...addressForm, state: e.target.value });
                      setAddressFieldErrors((prev) => ({ ...prev, state: '' }));
                    }}
                    error={Boolean(addressFieldErrors.state)}
                    helperText={addressFieldErrors.state}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    label="6-Digit PIN Code"
                    required
                    fullWidth
                    size="small"
                    value={addressForm.pincode}
                    onChange={(e) => {
                      setAddressForm({ ...addressForm, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) });
                      setAddressFieldErrors((prev) => ({ ...prev, pincode: '' }));
                    }}
                    error={Boolean(addressFieldErrors.pincode)}
                    helperText={addressFieldErrors.pincode}
                  />
                </Grid>
              </Grid>

              <FormControlLabel
                control={
                  <Checkbox
                    checked={addressForm.isDefault}
                    onChange={(e) => setAddressForm({ ...addressForm, isDefault: e.target.checked })}
                    sx={{ color: '#FF7900', '&.Mui-checked': { color: '#FF7900' } }}
                  />
                }
                label="Make this my default shipping address"
              />
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2.5 }}>
            <Button onClick={() => setAddressModalOpen(false)} disabled={isSavingAddress} sx={{ fontWeight: 600 }}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="contained"
              disabled={isSavingAddress}
              sx={{
                borderRadius: 2,
                fontWeight: 700,
                px: 3,
                bgcolor: '#FF7900',
                color: '#fff',
                '&:hover': { bgcolor: '#E85D04' },
              }}
            >
              {isSavingAddress ? <CircularProgress size={20} color="inherit" /> : editingAddressId ? 'Update Address' : 'Save & Deliver Here'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </Container>
  );
}
