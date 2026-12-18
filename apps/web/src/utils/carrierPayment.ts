import api from '../api/client';

export interface CarrierGatewayConfig {
  activeGateway?: string;
  razorpay?: { keyId?: string };
}

export function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as unknown as { Razorpay?: unknown }).Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export interface LaunchCarrierRazorpayParams {
  booking: {
    id?: string;
    _id?: string;
    bookingCode: string;
    vehicleLabel: string;
    pickupLocation: { name: string; phone: string };
    pricing: { gatewayAmountPaise: number };
  };
  gatewayConfig?: CarrierGatewayConfig;
  userEmail?: string | null;
  onSuccess: () => void | Promise<void>;
  onError: (message: string) => void;
  onDismiss: () => void;
}

/**
 * Shared Razorpay checkout launcher for both initial Carrier bookings and resuming payment_pending drafts.
 */
export async function launchCarrierRazorpayCheckout(
  params: LaunchCarrierRazorpayParams,
): Promise<void> {
  const { booking, gatewayConfig, userEmail, onSuccess, onError, onDismiss } = params;
  const bookingId = booking.id || booking._id || booking.bookingCode;
  const customerEmail = userEmail || `${booking.pickupLocation.phone}@customer.eshopy.biz`;

  const paymentRes = await api.post('/payments/create-order', {
    orderId: bookingId,
    orderNumber: booking.bookingCode,
    amount: booking.pricing.gatewayAmountPaise,
    customerName: booking.pickupLocation.name,
    customerEmail,
    customerPhone: booking.pickupLocation.phone,
    gateway: 'razorpay',
  });

  const paymentData = paymentRes.data?.data;
  if (!paymentData) {
    throw new Error('Could not initialize Razorpay checkout.');
  }

  const loaded = await loadRazorpayScript();
  if (!loaded) {
    throw new Error('Unable to load Razorpay script. Check your internet connection.');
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
    name: 'E-Shopy Carrier',
    description: `Carrier #${booking.bookingCode} (${booking.vehicleLabel})`,
    order_id: paymentData.orderId || paymentData.razorpayOrderId,
    prefill: {
      name: booking.pickupLocation.name,
      email: customerEmail,
      contact: booking.pickupLocation.phone,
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
          orderId: bookingId,
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
        });
        await onSuccess();
      } catch (err: any) {
        onError(
          err?.response?.data?.error?.message ||
            'Payment verification failed. Please retry completing payment.',
        );
      }
    },
    modal: {
      ondismiss: () => {
        onDismiss();
      },
    },
  });

  rzp.open();
}
