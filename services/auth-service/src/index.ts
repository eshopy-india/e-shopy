// Trigger deployment - auth-service
import 'dotenv/config';
import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { connectDB, mongoose } from '@ornate/db';
import { createLogger } from '@ornate/logger';
import authRoutes from './routes/auth.routes.js';
import userRoutes from './routes/user.routes.js';
import contactRoutes from './routes/contact.routes.js';
import walletRoutes from './routes/wallet.routes.js';
import sellerRoutes from './routes/seller.routes.js';
import storeRoutes from './routes/store.routes.js';
import deliveryPartnerRoutes from './routes/delivery-partner.routes.js';
import taxiPartnerRoutes from './routes/taxi-partner.routes.js';
import { ensureDefaultDeliveryAppRelease } from './models/app-release.model.js';
import privacyRoutes from './routes/privacy.routes.js';
import { requireAuth, requireRole } from './middleware/auth.middleware.js';
import {
  getProfile,
  updateProfile,
  getAddresses,
  createAddress,
  updateAddress,
  deleteAddress,
  setDefaultAddress,
  getWishlist,
  addToWishlist,
  removeFromWishlist,
  adminListCustomers,
} from './controllers/user.controller.js';
import {
  adminListMembersOverview,
  adminGetMemberOverviewTree,
} from './controllers/members-overview.controller.js';

const log = createLogger('auth-service');
const app: Express = express();
const PORT = process.env.AUTH_SERVICE_PORT ?? 4001;

// ---- Middleware ----
app.use(helmet());
const staticAllowed = [
  'http://localhost:4000',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
  'http://localhost:5176',
  'http://localhost:3000',
  'https://e-shopy-admin.vercel.app',
  'https://e-shopy-ui.vercel.app',
  'https://e-shophy-admin.vercel.app',
  'https://e-shophy-ui.vercel.app',
  'https://e-comm-three-eta.vercel.app',
  'https://e-comm-admin-gules.vercel.app',
  'https://admin.eshopy.biz',
  'https://seller.eshopy.biz',
  'https://store.eshopy.biz',
  'https://delivery.eshopy.biz',
  'https://vendor.eshopy.biz',
  'https://www.eshopy.biz',
  'https://eshopy.biz',
];
const envAllowed = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const ESHOPY_SUBDOMAIN_REGEX = /^https?:\/\/(?:[a-zA-Z0-9-]+\.)*eshopy\.biz(?::\d+)?$/i;
const VERCEL_SUBDOMAIN_REGEX = /^https?:\/\/(?:[a-zA-Z0-9-]+\.)*vercel\.app(?::\d+)?$/i;
const LOCALHOST_REGEX = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i;

const isOriginAllowed = (origin?: string): boolean => {
  if (!origin) return true;
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  if (staticAllowed.includes(cleanOrigin) || envAllowed.includes(cleanOrigin)) return true;
  if (ESHOPY_SUBDOMAIN_REGEX.test(cleanOrigin)) return true;
  if (VERCEL_SUBDOMAIN_REGEX.test(cleanOrigin)) return true;
  if (LOCALHOST_REGEX.test(cleanOrigin)) return true;
  try {
    const { hostname } = new URL(cleanOrigin);
    if (hostname.endsWith('.eshopy.biz') || hostname === 'eshopy.biz') return true;
    if (hostname.endsWith('.vercel.app')) return true;
    if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
  } catch {}
  return false;
};

app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    const cleanOrigin = origin.trim().replace(/\/+$/, '');
    res.setHeader('Access-Control-Allow-Origin', cleanOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD');
    res.setHeader(
      'Access-Control-Allow-Headers',
      req.headers['access-control-request-headers'] ||
        'Content-Type, Authorization, X-Requested-With, Accept, Origin, Cookie, X-CSRF-Token, x-session-id, X-Client-Type, x-client-type, Cache-Control, Pragma, Expires, x-store-id, X-Store-Id',
    );
    res.setHeader('Access-Control-Expose-Headers', 'Set-Cookie');
    res.setHeader('Access-Control-Max-Age', '86400');
  }

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  next();
});

const authCors = cors({
  origin: (requestOrigin, callback) => {
    if (!requestOrigin) return callback(null, true);
    const cleanOrigin = requestOrigin.trim().replace(/\/+$/, '');
    if (isOriginAllowed(cleanOrigin)) return callback(null, cleanOrigin);
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Accept',
    'Origin',
    'Cookie',
    'X-CSRF-Token',
    'x-session-id',
    'X-Client-Type',
    'x-client-type',
    'Cache-Control',
    'Pragma',
    'Expires',
    'x-seller-id',
    'X-Seller-Id',
    'x-store-id',
    'X-Store-Id',
  ],
  exposedHeaders: ['Set-Cookie'],
  optionsSuccessStatus: 200,
});

app.use(authCors);
app.options('*', authCors);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

const globalLimiter = rateLimit({
  windowMs: 60_000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(globalLimiter);

// ---- Routes ----
app.get('/', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    message: 'Auth service running successfully',
    service: 'auth-service',
    timestamp: new Date().toISOString(),
  });
});

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'auth-service', timestamp: new Date().toISOString() });
});

// Ensure MongoDB connection is active before processing data routes
app.use(async (req: Request, _res: Response, next: NextFunction) => {
  if (req.path === '/health' || req.path === '/') return next();
  try {
    if (mongoose.connection.readyState !== 1) {
      await connectDB(
        process.env.MONGODB_URI || process.env.MONGODB_URI_PROD || '',
        process.env.AUTH_DB_NAME ?? 'ornate_auth',
        { exitOnError: false, maxRetries: 3, serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000 },
      );
    }
    next();
  } catch (err: any) {
    log.error({ err: err?.message, path: req.url }, 'Failed to establish MongoDB connection for request');
    next(err);
  }
});

app.use('/api/v1/auth', authRoutes);

// User Profile, Addresses, Wishlist & Customer routes (merged from user-service)
app.use('/api/v1/users', userRoutes);
app.use('/api/v1', userRoutes);
app.get('/api/v1/users/me', requireAuth, getProfile);
app.get('/api/v1/users/profile', requireAuth, getProfile);
app.put('/api/v1/users/profile', requireAuth, updateProfile);

app.get('/api/v1/addresses', requireAuth, getAddresses);
app.post('/api/v1/addresses', requireAuth, createAddress);
app.put('/api/v1/addresses/:id', requireAuth, updateAddress);
app.delete('/api/v1/addresses/:id', requireAuth, deleteAddress);
app.patch('/api/v1/addresses/:id/default', requireAuth, setDefaultAddress);

app.get('/api/v1/wishlist', requireAuth, getWishlist);
app.post('/api/v1/wishlist', requireAuth, addToWishlist);
app.delete('/api/v1/wishlist/:productId', requireAuth, removeFromWishlist);

app.get('/api/v1/admin/customers', requireAuth, requireRole('support', 'admin', 'super_admin'), adminListCustomers);
app.get('/api/v1/admin/customers/members-overview', requireAuth, requireRole('support', 'admin', 'super_admin'), adminListMembersOverview);
app.get('/api/v1/admin/customers/members-overview/:id/tree', requireAuth, requireRole('support', 'admin', 'super_admin'), adminGetMemberOverviewTree);
app.get('/api/v1/admin/members-overview', requireAuth, requireRole('support', 'admin', 'super_admin'), adminListMembersOverview);
app.get('/api/v1/admin/members-overview/:id/tree', requireAuth, requireRole('support', 'admin', 'super_admin'), adminGetMemberOverviewTree);

// Contact Us Inquiries (public submission & admin management)
app.use(contactRoutes);

// Customer Wallet routes
app.use('/api/v1/wallet', walletRoutes);

// Store routes (registration, login, profile, admin stores)
app.use(storeRoutes);

// Delivery partner routes (registration, login, KYC, availability, admin fleet)
app.use('/api/v1', deliveryPartnerRoutes);
app.use(deliveryPartnerRoutes);

// ODOO Taxi partner routes (registration, KYC, admin management)
app.use('/api/v1', taxiPartnerRoutes);
app.use(taxiPartnerRoutes);

// DPDP Privacy & Data Deletion routes
app.use('/api/v1', privacyRoutes);
app.use(privacyRoutes);

// Admin routes (forwarded by gateway preserving path)
app.use('/api/v1/admin', authRoutes);

// ---- Error handler ----
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  log.error({ err, path: req.url }, 'Unhandled error');
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message:
        process.env.NODE_ENV === 'production'
          ? 'An unexpected error occurred.'
          : err.message,
    },
  });
});

// ---- Start ----
async function start(): Promise<void> {
  try {
    await connectDB(
      process.env.MONGODB_URI || '',
      process.env.AUTH_DB_NAME ?? 'ornate_auth',
      { exitOnError: false, maxRetries: 2, serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000 },
    );
    await ensureDefaultDeliveryAppRelease().catch((err) => {
      log.warn({ err }, 'Default delivery APK release seed skipped');
    });
  } catch (err) {
    log.error({ err }, 'MongoDB connection warning - will retry on demand');
  }

  if (process.env.VERCEL !== '1') {
    app.listen(PORT, () => {
      log.info({ port: PORT }, 'Auth service listening');
    });
  }
}

start();

export default app;
