import { Router } from 'express';
import {
  registerDeliveryPartner,
  loginDeliveryPartner,
  logoutDeliveryPartner,
  refreshDeliveryPartner,
  getDeliveryPartnerMe,
  updateDeliveryPartnerMe,
  uploadDeliveryPartnerDocument,
  resubmitDeliveryPartnerKyc,
  uploadDeliveryPodPhoto,
  updateDeliveryAvailability,
  updateDeliveryLocation,
  heartbeatDeliveryPartner,
  adminListDeliveryPartners,
  adminCreateDeliveryPartner,
  adminUpdateDeliveryPartnerDetails,
  adminUpdateDeliveryPartnerStatus,
  adminUpdateDeliveryPartnerKyc,
  adminResetDeliveryPartnerPassword,
  adminResetDeliveryPartnerSession,
  adminSettleDeliveryPartnerCod,
  adminDeleteDeliveryPartner,
  getDeliveryAppRelease,
  downloadDeliveryAppApk,
  adminUpdateDeliveryAppRelease,
  adminGetDeliveryAppReleaseHistory,
  adminRollbackDeliveryAppRelease,
} from '../controllers/delivery-partner.controller.js';
import {
  listMyRiderSupportTickets,
  createRiderSupportTicket,
  getMyRiderSupportTicket,
  replyToMyRiderSupportTicket,
  closeMyRiderSupportTicket,
  adminListRiderSupportTickets,
  adminGetRiderSupportTicket,
  adminReplyRiderSupportTicket,
  adminUpdateRiderSupportTicket,
} from '../controllers/rider-support.controller.js';
import { attachUser, requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { uploadAvatarMiddleware } from '../utils/imagekit.js';

const router: Router = Router();

// Public auth & APK release endpoints
router.post('/delivery/register', registerDeliveryPartner);
router.post('/delivery/login', loginDeliveryPartner);
router.post('/delivery/refresh', refreshDeliveryPartner);
router.get('/delivery/app-release', getDeliveryAppRelease);
router.get('/delivery/app-download', downloadDeliveryAppApk);

// Authenticated delivery partner endpoints
router.post('/delivery/logout', attachUser, logoutDeliveryPartner);
router.get('/delivery/me', attachUser, requireAuth, getDeliveryPartnerMe);
router.patch('/delivery/me', attachUser, requireAuth, updateDeliveryPartnerMe);
router.post(
  '/delivery/me/documents',
  attachUser,
  requireAuth,
  uploadAvatarMiddleware.any(),
  uploadDeliveryPartnerDocument,
);
router.post('/delivery/me/resubmit-kyc', attachUser, requireAuth, resubmitDeliveryPartnerKyc);
router.post(
  '/delivery/upload-pod',
  attachUser,
  requireAuth,
  uploadAvatarMiddleware.any(),
  uploadDeliveryPodPhoto,
);
router.patch('/delivery/me/availability', attachUser, requireAuth, updateDeliveryAvailability);
router.post('/delivery/me/location', attachUser, requireAuth, updateDeliveryLocation);
router.post('/delivery/me/heartbeat', attachUser, requireAuth, heartbeatDeliveryPartner);

// Rider Support / Query endpoints (authenticated delivery partner)
router.get('/delivery/support', attachUser, requireAuth, listMyRiderSupportTickets);
router.post(
  '/delivery/support',
  attachUser,
  requireAuth,
  uploadAvatarMiddleware.any(),
  createRiderSupportTicket,
);
router.get('/delivery/support/:id', attachUser, requireAuth, getMyRiderSupportTicket);
router.post(
  '/delivery/support/:id/messages',
  attachUser,
  requireAuth,
  uploadAvatarMiddleware.any(),
  replyToMyRiderSupportTicket,
);
router.patch('/delivery/support/:id/close', attachUser, requireAuth, closeMyRiderSupportTicket);

// Admin delivery partner management endpoints
const adminRoles = requireRole('order_manager', 'admin', 'super_admin');
const supportRoles = requireRole('support', 'order_manager', 'admin', 'super_admin');
router.get('/admin/delivery-partners', attachUser, requireAuth, adminRoles, adminListDeliveryPartners);
router.post('/admin/delivery-partners', attachUser, requireAuth, adminRoles, adminCreateDeliveryPartner);
router.patch(
  '/admin/delivery-partners/:id',
  attachUser,
  requireAuth,
  adminRoles,
  adminUpdateDeliveryPartnerDetails,
);
router.patch(
  '/admin/delivery-partners/:id/status',
  attachUser,
  requireAuth,
  adminRoles,
  adminUpdateDeliveryPartnerStatus,
);
router.patch(
  '/admin/delivery-partners/:id/kyc',
  attachUser,
  requireAuth,
  adminRoles,
  adminUpdateDeliveryPartnerKyc,
);
router.get('/admin/delivery-app-release', attachUser, requireAuth, adminRoles, getDeliveryAppRelease);
router.put('/admin/delivery-app-release', attachUser, requireAuth, adminRoles, adminUpdateDeliveryAppRelease);
router.get('/admin/delivery-app-release/history', attachUser, requireAuth, adminRoles, adminGetDeliveryAppReleaseHistory);
router.post('/admin/delivery-app-release/rollback', attachUser, requireAuth, adminRoles, adminRollbackDeliveryAppRelease);
router.patch(
  '/admin/delivery-partners/:id/password',
  attachUser,
  requireAuth,
  adminRoles,
  adminResetDeliveryPartnerPassword,
);
router.post(
  '/admin/delivery-partners/:id/reset-session',
  attachUser,
  requireAuth,
  adminRoles,
  adminResetDeliveryPartnerSession,
);
router.post(
  '/admin/delivery-partners/:id/settle-cod',
  attachUser,
  requireAuth,
  adminRoles,
  adminSettleDeliveryPartnerCod,
);
router.delete(
  '/admin/delivery-partners/:id',
  attachUser,
  requireAuth,
  adminRoles,
  adminDeleteDeliveryPartner,
);

// Admin Rider Support Desk endpoints (accessible by support, order_manager, admin, super_admin)
router.get('/admin/delivery-support', attachUser, requireAuth, supportRoles, adminListRiderSupportTickets);
router.get('/admin/delivery-support/:id', attachUser, requireAuth, supportRoles, adminGetRiderSupportTicket);
router.post(
  '/admin/delivery-support/:id/messages',
  attachUser,
  requireAuth,
  supportRoles,
  uploadAvatarMiddleware.any(),
  adminReplyRiderSupportTicket,
);
router.patch(
  '/admin/delivery-support/:id',
  attachUser,
  requireAuth,
  supportRoles,
  adminUpdateRiderSupportTicket,
);

export default router;
