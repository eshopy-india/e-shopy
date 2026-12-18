import { Router } from 'express';
import {
  registerTaxiPartner,
  uploadTaxiPartnerDocument,
  adminListTaxiPartners,
  adminCreateTaxiPartner,
  adminUpdateTaxiPartnerStatus,
  adminUpdateTaxiPartnerKyc,
  adminUpdateTaxiPartnerDetails,
  adminResetTaxiPartnerPassword,
  adminDeleteTaxiPartner,
} from '../controllers/taxi-partner.controller.js';
import { attachUser, requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { uploadAvatarMiddleware } from '../utils/imagekit.js';

const router: Router = Router();

router.post('/taxi-partners/register', registerTaxiPartner);
router.post(
  '/taxi-partners/me/documents',
  attachUser,
  requireAuth,
  uploadAvatarMiddleware.any(),
  uploadTaxiPartnerDocument,
);

const adminRoles = requireRole('order_manager', 'admin', 'super_admin');
router.get('/admin/taxi-partners', attachUser, requireAuth, adminRoles, adminListTaxiPartners);
router.post('/admin/taxi-partners', attachUser, requireAuth, adminRoles, adminCreateTaxiPartner);
router.patch('/admin/taxi-partners/:id', attachUser, requireAuth, adminRoles, adminUpdateTaxiPartnerDetails);
router.patch('/admin/taxi-partners/:id/status', attachUser, requireAuth, adminRoles, adminUpdateTaxiPartnerStatus);
router.patch('/admin/taxi-partners/:id/kyc', attachUser, requireAuth, adminRoles, adminUpdateTaxiPartnerKyc);
router.patch('/admin/taxi-partners/:id/password', attachUser, requireAuth, adminRoles, adminResetTaxiPartnerPassword);
router.delete('/admin/taxi-partners/:id', attachUser, requireAuth, adminRoles, adminDeleteTaxiPartner);

export default router;
