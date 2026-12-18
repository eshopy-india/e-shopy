import React, { Suspense } from 'react';
import { Routes, Route, Navigate, useLocation, Outlet } from 'react-router';
import { Box, CircularProgress } from '@mui/material';
import AdminLayout from './layouts/AdminLayout.tsx';
import { useAdminAuthStore } from './store/auth.store.ts';
import { lazyWithRetry } from './utils/lazyWithRetry.ts';

const LoginPage = lazyWithRetry(() => import('./pages/LoginPage.tsx'));
const DashboardPage = lazyWithRetry(() => import('./pages/DashboardPage.tsx'));
const ProductsPage = lazyWithRetry(() => import('./pages/ProductsPage.tsx'));
const CategoriesPage = lazyWithRetry(() => import('./pages/CategoriesPage.tsx'));
const SellersPage = lazyWithRetry(() => import('./pages/SellersPage.tsx'));
const DeliveryPartnersPage = lazyWithRetry(() => import('./pages/DeliveryPartnersPage.tsx'));
const PartnerAccountsPage = lazyWithRetry(() => import('./pages/PartnerAccountsPage.tsx'));
const CarrierOrdersPage = lazyWithRetry(() => import('./pages/CarrierOrdersPage.tsx'));
const RiderWithdrawalsPage = lazyWithRetry(() => import('./pages/RiderWithdrawalsPage.tsx'));
const RiderSupportPage = lazyWithRetry(() => import('./pages/RiderSupportPage.tsx'));
const RiderApkPage = lazyWithRetry(() => import('./pages/RiderApkPage.tsx'));
const StoresPage = lazyWithRetry(() => import('./pages/StoresPage.tsx'));
const OrdersPage = lazyWithRetry(() => import('./pages/OrdersPage.tsx'));
const InventoryPage = lazyWithRetry(() => import('./pages/InventoryPage.tsx'));
const InvoicesPage = lazyWithRetry(() => import('./pages/InvoicesPage.tsx'));
const CustomersPage = lazyWithRetry(() => import('./pages/CustomersPage.tsx'));
const MembersOverviewPage = lazyWithRetry(() => import('./pages/MembersOverviewPage.tsx'));
const DataDeletionRequestsPage = lazyWithRetry(() => import('./pages/DataDeletionRequestsPage.tsx'));
const ContactMessagesPage = lazyWithRetry(() => import('./pages/ContactMessagesPage.tsx'));
const CouponsPage = lazyWithRetry(() => import('./pages/CouponsPage.tsx'));
const AuditLogsPage = lazyWithRetry(() => import('./pages/AuditLogsPage.tsx'));
const SystemHealthPage = lazyWithRetry(() => import('./pages/SystemHealthPage.tsx'));
const RiderTestPage = lazyWithRetry(() => import('./pages/RiderTestPage.tsx'));
const WhatsAppTestPage = lazyWithRetry(() => import('./pages/WhatsAppTestPage.tsx'));
const NotFoundPage = lazyWithRetry(() => import('./pages/NotFoundPage.tsx'));
import ErrorBoundary from './components/ErrorBoundary.tsx';

function PageLoader() {
  return (
    <Box display="flex" justifyContent="center" alignItems="center" minHeight="60vh">
      <CircularProgress />
    </Box>
  );
}

function RequireAdmin({ children }: { children: React.ReactElement }) {
  const { isAuthenticated, user, clearAuth } = useAdminAuthStore();
  const allowedRoles = ['super_admin', 'admin', 'catalog_manager', 'inventory_manager', 'order_manager', 'finance_manager', 'support'];
  if (!isAuthenticated || !user || !allowedRoles.includes(user.role)) {
    if (isAuthenticated) clearAuth();
    return <Navigate to="/login" replace />;
  }
  return children;
}

function GuestRoute({ children }: { children?: React.ReactElement }) {
  const { isAuthenticated, user } = useAdminAuthStore();
  const allowedRoles = ['super_admin', 'admin', 'catalog_manager', 'inventory_manager', 'order_manager', 'finance_manager', 'support'];
  const location = useLocation();

  if (isAuthenticated && user && allowedRoles.includes(user.role)) {
    const params = new URLSearchParams(location.search);
    const redirectTo = params.get('redirect') || '/';
    return <Navigate to={redirectTo} replace />;
  }

  return children ? children : <Outlet />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          {/* Guest-only Auth Route: Logged-in admins are redirected to dashboard */}
          <Route element={<GuestRoute />}>
            <Route path="/login" element={<LoginPage />} />
          </Route>

          {/* Hidden Developer Diagnostic Route - accessible without login */}
          <Route path="/system-health" element={<SystemHealthPage />} />
          <Route path="/dev/health" element={<SystemHealthPage />} />

          <Route
            element={
              <RequireAdmin>
                <AdminLayout />
              </RequireAdmin>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="products" element={<ProductsPage />} />
            <Route path="categories" element={<CategoriesPage />} />
            <Route path="sellers" element={<SellersPage />} />
            <Route path="delivery-partners" element={<DeliveryPartnersPage />} />
            <Route path="partner-accounts" element={<PartnerAccountsPage />} />
            <Route path="carrier-orders" element={<CarrierOrdersPage />} />
            <Route path="rider-withdrawals" element={<RiderWithdrawalsPage />} />
            <Route path="rider-support" element={<RiderSupportPage />} />
            <Route path="rider-apk" element={<RiderApkPage />} />
            <Route path="rider-test" element={<RiderTestPage />} />
            <Route path="whatsapp-test" element={<WhatsAppTestPage />} />
            <Route path="stores" element={<Navigate to="/sellers" replace />} />
            <Route path="orders" element={<OrdersPage />} />
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="invoices" element={<InvoicesPage />} />
            <Route path="customers" element={<CustomersPage />} />
            <Route path="members-overview" element={<MembersOverviewPage />} />
            <Route path="data-deletion-requests" element={<DataDeletionRequestsPage />} />
            <Route path="contact-messages" element={<ContactMessagesPage />} />
            <Route path="coupons" element={<CouponsPage />} />
            <Route path="audit-logs" element={<AuditLogsPage />} />
            {/* Also accessible inside admin shell if logged in */}
            <Route path="system-health" element={<SystemHealthPage />} />
            <Route path="dev/health" element={<SystemHealthPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>

          {/* Fallback route for all other unknown paths */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
