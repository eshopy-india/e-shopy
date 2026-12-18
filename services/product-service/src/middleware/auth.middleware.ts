// Copied from auth-service — each service is self-contained
// In production, extract to a shared middleware package
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import type { JwtPayload, UserRole } from '@ornate/types';

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET ?? 'ornate_super_secret_jwt_access_key_2026_xyz123';

export function attachUser(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7);
    try {
      const decoded = jwt.verify(token, ACCESS_SECRET) as JwtPayload;
      if (decoded) {
        decoded.sellerId = decoded.sellerId || decoded.storeId;
        decoded.storeId = decoded.sellerId;
      }
      req.user = decoded;
    } catch {
      // ignore invalid token
    }
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
    return;
  }
  next();
}

const ROLE_HIERARCHY: Record<UserRole, number> = {
  customer: 0,
  seller: 1,
  store: 1,
  delivery_partner: 1,
  taxi_partner: 1,
  support: 2,
  catalog_manager: 3,
  inventory_manager: 4,
  order_manager: 5,
  finance_manager: 6,
  admin: 7,
  super_admin: 8,
};

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
      return;
    }
    const userLevel = ROLE_HIERARCHY[req.user.role] ?? -1;
    const hasPermission = roles.some((role) => userLevel >= ROLE_HIERARCHY[role]);
    if (!hasPermission) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Insufficient permissions.' } });
      return;
    }
    next();
  };
}
