import { Router } from 'express';
import {
  getAvailableOrdersForDelivery,
  claimAvailableOrder,
  listMyAssignments,
  getMyAssignmentById,
  acceptAssignedDelivery,
  rejectAssignedDelivery,
  updateDeliveryProgress,
  updateAssignmentLocation,
  completeDeliveryWithPod,
  resendDeliveryOtp,
  getMyEarnings,
  listMyWithdrawals,
  createWithdrawalRequest,
  cancelMyWithdrawalRequest,
  adminListWithdrawalRequests,
  adminProcessWithdrawalRequest,
  adminAssignDeliveryPartner,
  adminGetDeliveryCandidates,
  adminAutoAssignOrders,
  adminGetDeliverySettings,
  adminUpdateDeliverySettings,
  adminPreviewRiderPayout,
  adminTrackOrderDelivery,
  adminCancelOrderDelivery,
  adminListDeliveryAssignments,
  getAdminRiderTestContext,
  adminCreateAndAssignTestOrder,
  getCustomerOrderDelivery,
  sweepDispatchQueue,
} from '../controllers/delivery.controller.js';
import { attachUser, requireAuth, requireRole } from '../middleware/auth.middleware.js';

const router: Router = Router();

router.use(attachUser);

// Delivery partner operations (role enforced inside controller to isolate from seller role)
router.get('/delivery/orders/available', requireAuth, getAvailableOrdersForDelivery);
router.post('/delivery/orders/:orderId/claim', requireAuth, claimAvailableOrder);
router.get('/delivery/assignments', requireAuth, listMyAssignments);
router.get('/delivery/assignments/:id', requireAuth, getMyAssignmentById);
router.post('/delivery/assignments/:id/accept', requireAuth, acceptAssignedDelivery);
router.post('/delivery/assignments/:id/reject', requireAuth, rejectAssignedDelivery);
router.patch('/delivery/assignments/:id/status', requireAuth, updateDeliveryProgress);
router.post('/delivery/assignments/:id/location', requireAuth, updateAssignmentLocation);
router.post('/delivery/assignments/:id/complete', requireAuth, completeDeliveryWithPod);
router.post('/delivery/assignments/:id/resend-otp', requireAuth, resendDeliveryOtp);
router.get('/delivery/earnings', requireAuth, getMyEarnings);
router.get('/delivery/earnings/withdrawals', requireAuth, listMyWithdrawals);
router.post('/delivery/earnings/withdraw', requireAuth, createWithdrawalRequest);
router.post('/delivery/earnings/withdrawals/:id/cancel', requireAuth, cancelMyWithdrawalRequest);
router.post('/delivery/dispatch/sweep', requireAuth, sweepDispatchQueue);

// Customer tracking
router.get('/orders/:id/delivery', requireAuth, getCustomerOrderDelivery);

// Admin dispatch & live delivery monitoring
const adminOrderRoles = requireRole('order_manager', 'admin', 'super_admin');
const adminWithdrawalRoles = requireRole('finance_manager', 'order_manager', 'admin', 'super_admin');
router.post('/admin/orders/delivery/auto-assign', requireAuth, adminOrderRoles, adminAutoAssignOrders);
router.get('/admin/orders/:id/delivery/candidates', requireAuth, adminOrderRoles, adminGetDeliveryCandidates);
router.post('/admin/orders/:id/delivery/assign', requireAuth, adminOrderRoles, adminAssignDeliveryPartner);
router.get('/admin/orders/:id/delivery/track', requireAuth, adminOrderRoles, adminTrackOrderDelivery);
router.post('/admin/orders/:id/delivery/cancel', requireAuth, adminOrderRoles, adminCancelOrderDelivery);
router.get('/admin/delivery/settings', requireAuth, adminOrderRoles, adminGetDeliverySettings);
router.patch('/admin/delivery/settings', requireAuth, adminOrderRoles, adminUpdateDeliverySettings);
router.post('/admin/delivery/settings/preview-payout', requireAuth, adminOrderRoles, adminPreviewRiderPayout);
router.get('/admin/delivery/assignments', requireAuth, adminOrderRoles, adminListDeliveryAssignments);
router.get('/admin/delivery/withdrawals', requireAuth, adminWithdrawalRoles, adminListWithdrawalRequests);
router.patch('/admin/delivery/withdrawals/:id', requireAuth, adminWithdrawalRoles, adminProcessWithdrawalRequest);
router.get('/admin/delivery/rider-test/context', requireAuth, adminOrderRoles, getAdminRiderTestContext);
router.post('/admin/delivery/rider-test/assign', requireAuth, adminOrderRoles, adminCreateAndAssignTestOrder);

export default router;
