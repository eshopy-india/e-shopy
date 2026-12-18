import React, { Suspense, useEffect, useRef } from 'react';
import { Routes, Route, useLocation, useNavigate } from 'react-router';
import { App as CapApp } from '@capacitor/app';
import { CircularProgress, Box } from '@mui/material';
import StorefrontLayout from './layouts/StorefrontLayout.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import ScrollToTop from './components/ScrollToTop.tsx';
import GuestRoute from './components/GuestRoute.tsx';
import ProtectedRoute from './components/ProtectedRoute.tsx';
import AppUpdateBanner from './components/AppUpdateBanner.tsx';
import { notifyNativeStorefrontOtaReady } from './hooks/useWebAppUpdater.ts';
import AppPermissionsPrompt from './components/AppPermissionsPrompt.tsx';
import { lazyWithRetry } from './utils/lazyWithRetry.ts';
import { isNativeApp } from './utils/platform.ts';

// Lazy-loaded pages for code splitting
const HomePage = lazyWithRetry(() => import('./pages/HomePage.tsx'));
const SearchPage = lazyWithRetry(() => import('./pages/SearchPage.tsx'));
const CategoryPage = lazyWithRetry(() => import('./pages/CategoryPage.tsx'));
const ProductDetailPage = lazyWithRetry(() => import('./pages/ProductDetailPage.tsx'));
const CartPage = lazyWithRetry(() => import('./pages/CartPage.tsx'));
const CheckoutPage = lazyWithRetry(() => import('./pages/CheckoutPage.tsx'));
const PaymentReturnPage = lazyWithRetry(() => import('./pages/PaymentReturnPage.tsx'));
const OrdersPage = lazyWithRetry(() => import('./pages/OrdersPage.tsx'));
const OrderDetailPage = lazyWithRetry(() => import('./pages/OrderDetailPage.tsx'));
const WishlistPage = lazyWithRetry(() => import('./pages/WishlistPage.tsx'));
const WalletPage = lazyWithRetry(() => import('./pages/WalletPage.tsx'));
const AccountPage = lazyWithRetry(() => import('./pages/AccountPage.tsx'));
const LoginPage = lazyWithRetry(() => import('./pages/LoginPage.tsx'));
const RegisterPage = lazyWithRetry(() => import('./pages/RegisterPage.tsx'));
const PrivacyPolicyPage = lazyWithRetry(() => import('./pages/PrivacyPolicyPage.tsx'));
const TermsPage = lazyWithRetry(() => import('./pages/TermsPage.tsx'));
const ContactPage = lazyWithRetry(() => import('./pages/ContactPage.tsx'));
const DeliveryPartnerPage = lazyWithRetry(() => import('./pages/DeliveryPartnerPage.tsx'));
const BecomePartnerPage = lazyWithRetry(() => import('./pages/BecomePartnerPage.tsx'));
const CarrierPage = lazyWithRetry(() => import('./pages/CarrierPage.tsx'));
const CarrierTrackingPage = lazyWithRetry(() => import('./pages/CarrierTrackingPage.tsx'));
const DataDeletionInstructionsPage = lazyWithRetry(() => import('./pages/DataDeletionInstructionsPage.tsx'));
const WhatsAppTestPage = lazyWithRetry(() => import('./pages/WhatsAppTestPage.tsx'));
const NotFoundPage = lazyWithRetry(() => import('./pages/NotFoundPage.tsx'));

function PageLoader() {
  return (
    <Box display="flex" justifyContent="center" alignItems="center" minHeight="60vh">
      <CircularProgress />
    </Box>
  );
}

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const navigateRef = useRef(navigate);
  const pathnameRef = useRef(location.pathname);

  useEffect(() => {
    navigateRef.current = navigate;
    pathnameRef.current = location.pathname;
  }, [navigate, location.pathname]);

  useEffect(() => {
    void notifyNativeStorefrontOtaReady();
  }, []);

  useEffect(() => {
    if (!isNativeApp()) return;
    let active = true;
    const listenerPromise = CapApp.addListener('backButton', ({ canGoBack }) => {
      if (!active) return;
      const currentPath = pathnameRef.current;
      if (currentPath !== '/') {
        if (canGoBack || window.history.length > 1) {
          navigateRef.current(-1);
        } else {
          navigateRef.current('/', { replace: true });
        }
        return;
      }
      if (canGoBack) {
        navigateRef.current(-1);
      } else {
        void CapApp.exitApp();
      }
    });

    return () => {
      active = false;
      void listenerPromise.then((handle) => handle.remove());
    };
  }, []);

  return (
    <ErrorBoundary>
      <ScrollToTop />
      <AppUpdateBanner />
      <AppPermissionsPrompt />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route element={<StorefrontLayout />}>
            <Route index element={<HomePage />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="categories/:slug" element={<CategoryPage />} />
            <Route path="products/:slug" element={<ProductDetailPage />} />
            <Route path="cart" element={<CartPage />} />

            {/* Protected Customer Routes */}
            <Route element={<ProtectedRoute />}>
              <Route path="checkout" element={<CheckoutPage />} />
              <Route path="payment/return" element={<PaymentReturnPage />} />
              <Route path="orders" element={<OrdersPage />} />
              <Route path="orders/:id" element={<OrderDetailPage />} />
              <Route path="wishlist" element={<WishlistPage />} />
              <Route path="wallet" element={<WalletPage />} />
              <Route path="account" element={<AccountPage />} />
            </Route>

            {/* Guest-only routes: Logged-in users are redirected to home */}
            <Route element={<GuestRoute />}>
              <Route path="login" element={<LoginPage />} />
              <Route path="register" element={<RegisterPage />} />
            </Route>

            <Route path="privacy-policy" element={<PrivacyPolicyPage />} />
            <Route path="terms-and-conditions" element={<TermsPage />} />
            <Route path="contact" element={<ContactPage />} />
            <Route path="contact-us" element={<ContactPage />} />
            <Route path="delivery" element={<DeliveryPartnerPage />} />
            <Route path="delivery-partner" element={<DeliveryPartnerPage />} />
            <Route path="partners" element={<BecomePartnerPage />} />
            <Route path="become-a-partner" element={<BecomePartnerPage />} />
            <Route path="vaygo" element={<CarrierPage />} />
            <Route path="carrier" element={<CarrierPage />} />
            <Route element={<ProtectedRoute />}>
              <Route path="vaygo/:id" element={<CarrierTrackingPage />} />
              <Route path="carrier/:id" element={<CarrierTrackingPage />} />
            </Route>
            <Route path="data-deletion-requests" element={<DataDeletionInstructionsPage />} />
            <Route path="data-deletion-instructions" element={<DataDeletionInstructionsPage />} />
            <Route path="data-deletion" element={<DataDeletionInstructionsPage />} />
            <Route path="whatsapp-test" element={<WhatsAppTestPage />} />
            <Route path="test/whatsapp" element={<WhatsAppTestPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
