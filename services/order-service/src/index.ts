// Trigger deployment - order-service (consolidated with cart-service)
import 'dotenv/config';
import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { connectDB, mongoose } from '@ornate/db';
import { createLogger } from '@ornate/logger';
import orderRoutes from './routes/order.routes.js';
import cartRoutes from './routes/cart.routes.js';
import deliveryRoutes from './routes/delivery.routes.js';
import carrierRoutes from './routes/carrier.routes.js';
import { triggerThrottledDispatchSweep } from './controllers/delivery.controller.js';
import { Coupon } from './models/coupon.model.js';
import {
  createCheckoutOrder,
  getMyOrders,
  getOrderById,
  cancelOrder,
  adminListOrders,
  adminUpdateOrderStatus,
  adminGetDashboardMetrics,
  confirmOrderPayment,
  adminTriggerOrderCommission,
  shadowfaxWebhook,
} from './controllers/order.controller.js';
import {
  adminListCommissionsOverview,
  adminGetCommissionOverviewTree,
} from './controllers/commission-overview.controller.js';
import {
  adminListCoupons,
  adminCreateCoupon,
  adminUpdateCoupon,
  adminDeleteCoupon,
} from './controllers/cart.controller.js';
import { attachUser, requireAuth, requireRole } from './middleware/auth.middleware.js';

const log = createLogger('order-service');
const app: Express = express();
const PORT = process.env.ORDER_SERVICE_PORT ?? 4006;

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

app.use((req: Request, res: Response, next) => {
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    const cleanOrigin = origin.trim().replace(/\/+$/, '');
    res.setHeader('Access-Control-Allow-Origin', cleanOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD');
    res.setHeader(
      'Access-Control-Allow-Headers',
      req.headers['access-control-request-headers'] ||
        'Content-Type, Authorization, X-Requested-With, Accept, Origin, Cookie, X-CSRF-Token, x-session-id, X-Client-Type, x-client-type, Cache-Control, Pragma, Expires, x-seller-id, X-Seller-Id, x-store-id, X-Store-Id',
    );
    res.setHeader('Access-Control-Expose-Headers', 'Set-Cookie');
    res.setHeader('Access-Control-Max-Age', '86400');
  }

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  next();
});

const orderCors = cors({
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

app.use(orderCors);
app.options('*', orderCors);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

const globalLimiter = rateLimit({
  windowMs: 60_000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(globalLimiter);

// Health check & Root
app.get('/', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    message: 'Order & Cart service running successfully',
    service: 'order-service',
    timestamp: new Date().toISOString(),
  });
});

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'order-service', timestamp: new Date().toISOString() });
});

// Ensure MongoDB connection is active before processing data routes
app.use(async (req: Request, _res: Response, next: NextFunction) => {
  if (req.path === '/health' || req.path === '/') return next();
  try {
    if (mongoose.connection.readyState !== 1) {
      await connectDB(
        process.env.MONGODB_URI || process.env.MONGODB_URI_PROD || '',
        process.env.ORDER_DB_NAME ?? 'ornate_orders',
        { exitOnError: false, maxRetries: 3, serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000 },
      );
    }
    next();
  } catch (err: any) {
    log.error({ err: err?.message, path: req.url }, 'Failed to establish MongoDB connection for request');
    next(err);
  }
});

// Public Shadowfax Webhook endpoints (for status callbacks from Shadowfax)
app.post('/webhooks/shadowfax', shadowfaxWebhook);
app.post('/orders/webhook/shadowfax', shadowfaxWebhook);
app.post('/api/v1/webhooks/shadowfax', shadowfaxWebhook);
app.post('/api/v1/orders/webhook/shadowfax', shadowfaxWebhook);

// Mounted paths
app.use('/api/v1', deliveryRoutes);
app.use(deliveryRoutes);
app.use('/api/v1', carrierRoutes);
app.use(carrierRoutes);
app.use('/api/v1', orderRoutes);
app.use('/api/v1/cart', cartRoutes);
app.use('/cart', cartRoutes);

// Direct mapping for gateway forwarded subpaths
app.use(attachUser);
app.post('/api/v1/checkout', createCheckoutOrder);

app.get('/api/v1/orders', requireAuth, getMyOrders);
app.get('/api/v1/orders/:id', getOrderById);
app.post('/api/v1/orders/:id/cancel', requireAuth, cancelOrder);
app.patch('/api/v1/orders/:id/payment-confirmation', confirmOrderPayment);

app.get('/api/v1/admin/orders/commissions-overview', requireAuth, requireRole('support', 'order_manager', 'finance_manager', 'admin', 'super_admin'), adminListCommissionsOverview);
app.get('/api/v1/admin/orders/commissions-overview/:id/tree', requireAuth, requireRole('support', 'order_manager', 'finance_manager', 'admin', 'super_admin'), adminGetCommissionOverviewTree);
app.get('/api/v1/admin/commissions-overview', requireAuth, requireRole('support', 'order_manager', 'finance_manager', 'admin', 'super_admin'), adminListCommissionsOverview);
app.get('/api/v1/admin/commissions-overview/:id/tree', requireAuth, requireRole('support', 'order_manager', 'finance_manager', 'admin', 'super_admin'), adminGetCommissionOverviewTree);
app.get('/api/v1/admin/orders', requireAuth, requireRole('order_manager', 'admin', 'super_admin'), adminListOrders);
app.get('/api/v1/admin/orders/:id', requireAuth, requireRole('order_manager', 'admin', 'super_admin'), getOrderById);
app.patch('/api/v1/admin/orders/:id/status', requireAuth, requireRole('order_manager', 'admin', 'super_admin'), adminUpdateOrderStatus);
app.post('/api/v1/admin/orders/:id/distribute-commission', requireAuth, requireRole('order_manager', 'admin', 'super_admin'), adminTriggerOrderCommission);
app.get('/api/v1/admin/dashboard', requireAuth, requireRole('order_manager', 'finance_manager', 'admin', 'super_admin'), adminGetDashboardMetrics);

// Admin coupons direct routes
app.get('/api/v1/admin/coupons', requireAuth, requireRole('catalog_manager', 'admin', 'super_admin'), adminListCoupons);
app.post('/api/v1/admin/coupons', requireAuth, requireRole('catalog_manager', 'admin', 'super_admin'), adminCreateCoupon);
app.put('/api/v1/admin/coupons/:id', requireAuth, requireRole('catalog_manager', 'admin', 'super_admin'), adminUpdateCoupon);
app.delete('/api/v1/admin/coupons/:id', requireAuth, requireRole('admin', 'super_admin'), adminDeleteCoupon);

// Error handler
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  log.error({ err, path: req.url }, 'Unhandled error in order service');
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: process.env.NODE_ENV === 'production' ? 'An unexpected error occurred.' : err.message,
    },
  });
});

async function seedCoupons(): Promise<void> {
  try {
    const count = await Coupon.countDocuments();
    if (count === 0) {
      await Coupon.create([
        {
          code: 'WELCOME10',
          type: 'percentage',
          value: 10,
          maxDiscountAmount: 50000, // ₹500 cap
          minOrderValue: 50000,     // min ₹500
          validFrom: new Date(),
          validTo: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          isActive: true,
        },
        {
          code: 'FLAT500',
          type: 'fixed',
          value: 50000,             // ₹500 off
          minOrderValue: 200000,    // min ₹2000
          validFrom: new Date(),
          validTo: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          isActive: true,
        },
        {
          code: 'SUPER20',
          type: 'percentage',
          value: 20,
          maxDiscountAmount: 100000, // ₹1000 cap
          minOrderValue: 100000,     // min ₹1000
          validFrom: new Date(),
          validTo: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          isActive: true,
        },
      ]);
      log.info('Seeded default coupons: WELCOME10, FLAT500, SUPER20');
    }
  } catch (err) {
    log.error({ err }, 'Failed to seed default coupons');
  }
}

async function start(): Promise<void> {
  try {
    await connectDB(
      process.env.MONGODB_URI || '',
      process.env.ORDER_DB_NAME ?? 'ornate_orders',
      { exitOnError: false, maxRetries: 2, serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000 },
    );
    if (process.env.VERCEL !== '1') {
      await seedCoupons();
    }
  } catch (err) {
    log.error({ err }, 'MongoDB connection warning - will retry on demand');
  }

  if (process.env.VERCEL !== '1') {
    app.listen(PORT, () => {
      log.info({ port: PORT }, 'Order service listening');
    });
    // Background dispatch sweeper: expires unaccepted offers (>60s) and assigns waiting orders
    const sweepInterval = setInterval(() => {
      void triggerThrottledDispatchSweep();
    }, 20_000);
    sweepInterval.unref();
  }
}

start();

export default app;
