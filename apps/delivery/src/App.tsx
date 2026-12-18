import React, { useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './api/queryClient';
import { deliveryTheme } from './styles/theme';
import { useDeliveryAuthStore } from './store/auth.store';
import { useDeliveryAppReleaseStore } from './store/appRelease.store';
import { notifyNativeOtaBundleReady } from './hooks/useAppReleaseUpdater';
import { warmupDeliveryDeviceIdentity } from './utils/deviceIdentity';
import { DELIVERY_FEATURE_FLAGS } from './config/featureFlags';
import ErrorBoundary from './components/ErrorBoundary';

import DeliveryLayout from './layouts/DeliveryLayout';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import OrdersFeedPage from './pages/OrdersFeedPage';
import ActiveDeliveryPage from './pages/ActiveDeliveryPage';
import IncomingOrderPage from './pages/IncomingOrderPage';
import EarningsPage from './pages/EarningsPage';
import ProfilePage from './pages/ProfilePage';
import SupportPage from './pages/SupportPage';
import SupportTicketDetailPage from './pages/SupportTicketDetailPage';
import WebRiderPortalPage from './pages/WebRiderPortalPage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useDeliveryAuthStore();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

function GuestRoute({ children }: { children?: React.ReactNode }) {
  const { isAuthenticated } = useDeliveryAuthStore();
  const location = useLocation();
  if (isAuthenticated) {
    const params = new URLSearchParams(location.search);
    return <Navigate to={params.get('redirect') || '/'} replace />;
  }
  return children ? <>{children}</> : <Outlet />;
}

function DeliveryBackButtonHandler() {
  const navigate = useNavigate();
  const location = useLocation();
  const navigateRef = useRef(navigate);
  const pathnameRef = useRef(location.pathname);

  useEffect(() => {
    navigateRef.current = navigate;
    pathnameRef.current = location.pathname;
  }, [navigate, location.pathname]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    const listenerPromise = CapApp.addListener('backButton', ({ canGoBack }) => {
      if (!active) return;
      const currentPath = pathnameRef.current;
      if (currentPath !== '/' && currentPath !== '/login') {
        if (canGoBack || window.history.length > 1) {
          navigateRef.current(-1);
        } else {
          navigateRef.current('/', { replace: true });
        }
        return;
      }
      if (canGoBack && currentPath !== '/') {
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

  return null;
}

export default function App() {
  const fetchReleaseOnce = useDeliveryAppReleaseStore((s) => s.fetchReleaseOnce);

  const isNativeApp =
    Capacitor.isNativePlatform() || import.meta.env.VITE_FORCE_DELIVERY_APP === 'true';

  useEffect(() => {
    // Confirm the active JS/OTA bundle mounted cleanly (cancels native rollback watchdog).
    void notifyNativeOtaBundleReady();
    void warmupDeliveryDeviceIdentity();
    void fetchReleaseOnce();
  }, [fetchReleaseOnce]);

  if (!isNativeApp) {
    return (
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider theme={deliveryTheme}>
            <CssBaseline />
            <BrowserRouter>
              <Routes>
                <Route path="/login" element={<WebRiderPortalPage initialMode="login" />} />
                <Route path="/register" element={<WebRiderPortalPage initialMode="register" />} />
                <Route path="*" element={<WebRiderPortalPage initialMode="register" />} />
              </Routes>
            </BrowserRouter>
          </ThemeProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={deliveryTheme}>
        <CssBaseline />
        <BrowserRouter>
          <DeliveryBackButtonHandler />
          <Routes>
            <Route element={<GuestRoute />}>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
            </Route>

            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <DeliveryLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<OrdersFeedPage />} />
              <Route path="incoming-order/:id" element={<IncomingOrderPage />} />
              <Route path="active" element={<ActiveDeliveryPage />} />
              <Route path="deliveries/:id" element={<ActiveDeliveryPage />} />
              <Route
                path="earnings"
                element={DELIVERY_FEATURE_FLAGS.earnings ? <EarningsPage /> : <Navigate to="/" replace />}
              />
              <Route path="profile" element={<ProfilePage />} />
              <Route
                path="support"
                element={DELIVERY_FEATURE_FLAGS.support ? <SupportPage /> : <Navigate to="/" replace />}
              />
              <Route
                path="support/:id"
                element={DELIVERY_FEATURE_FLAGS.support ? <SupportTicketDetailPage /> : <Navigate to="/" replace />}
              />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
    </ErrorBoundary>
  );
}
