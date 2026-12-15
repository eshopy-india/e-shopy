import { Router } from 'express';
import { attachUser, requireAuth, requireRole } from '../middleware/auth.middleware.js';
import {
  adminAssignCarrierRider,
  adminAutoAssignCarrierOrders,
  adminGetCarrierCandidates,
  adminGetCarrierSettings,
  adminListCarrierOrders,
  adminUpdateCarrierSettings,
  adminUpdateCarrierStatus,
  cancelCarrierBooking,
  createCarrierBooking,
  getCarrierBookingById,
  getCarrierQuote,
  listMyCarrierBookings,
  verifyCarrierPickupOtp,
} from '../controllers/carrier.controller.js';

const router: Router = Router();
router.use(attachUser);

const adminOrderRoles = requireRole('order_manager', 'admin', 'super_admin', 'support');

// Public/Customer Carrier Routes
router.post('/carrier/quote', getCarrierQuote);
router.post('/carrier/orders', requireAuth, createCarrierBooking);
router.get('/carrier/orders', requireAuth, listMyCarrierBookings);
router.get('/carrier/orders/:id', requireAuth, getCarrierBookingById);
router.post('/carrier/orders/:id/verify-pickup-otp', requireAuth, verifyCarrierPickupOtp);
router.post('/carrier/orders/:id/cancel', requireAuth, cancelCarrierBooking);

// Admin Carrier Routes
router.get('/admin/carrier/orders', requireAuth, adminOrderRoles, adminListCarrierOrders);
router.post('/admin/carrier/orders/auto-assign', requireAuth, adminOrderRoles, adminAutoAssignCarrierOrders);
router.get('/admin/carrier/orders/:id/candidates', requireAuth, adminOrderRoles, adminGetCarrierCandidates);
router.post('/admin/carrier/orders/:id/assign', requireAuth, adminOrderRoles, adminAssignCarrierRider);
router.patch('/admin/carrier/orders/:id/status', requireAuth, adminOrderRoles, adminUpdateCarrierStatus);
router.get('/admin/carrier/settings', requireAuth, adminOrderRoles, adminGetCarrierSettings);
router.patch('/admin/carrier/settings', requireAuth, adminOrderRoles, adminUpdateCarrierSettings);

export default router;
