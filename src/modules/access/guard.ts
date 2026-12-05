import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError, forbidden, unauthorized } from '../../common/errors.js';
import { authenticate } from '../../middleware/auth.js';
import { accessOf, can, type Access } from './access.service.js';
import { ALL_PERMISSIONS, type Permission } from './permissions.js';
import { findPolicy } from './policy.js';
import { dataHiddenError, getDataVisibility } from './data-visibility.js';

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by `adminGuard` for /api/v1/admin requests: roles and permissions of the caller. */
    access?: Access;
  }
}

const noAccess = () => forbidden('You do not have access to this resource');

/**
 * Mounted once in front of every /api/v1/admin router (src/routes.ts):
 * signed-in admin or staff only, account still active, and a permission the
 * route's policy accepts. Unknown admin routes are refused unless the caller
 * has every permission (super admin) — then they fall through to 404.
 */
export const adminGuard: RequestHandler[] = [
  authenticate,
  async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const principal = req.principal;
      if (!principal) return next(unauthorized());
      if (principal.type !== 'admin' && principal.type !== 'staff') return next(noAccess());

      const access = await accessOf(principal);
      if (!access) return next(new AppError(401, 'ACCOUNT_INACTIVE', 'Account is not active'));
      req.access = access;

      // super admin "Sign-off": data hidden from everyone, the super admin too (the switch route stays open)
      if (req.path !== '/data-visibility' && (await getDataVisibility()).hidden) {
        return next(dataHiddenError());
      }

      const policy = findPolicy(req.method, `/admin${req.path}`);
      if (!policy) {
        return ALL_PERMISSIONS.every((p) => can(access, p)) ? next() : next(noAccess());
      }
      if (policy.allow === 'any' || policy.allow.some((p) => can(access, p))) return next();
      next(noAccess());
    } catch (error) {
      next(error);
    }
  },
];

/**
 * Kept on each admin router as a second line of defence: refuses the request
 * when it did not pass `adminGuard` (for example a router mounted elsewhere).
 */
export const adminArea: RequestHandler[] = [
  (req, _res, next) => {
    next(req.access ? undefined : noAccess());
  },
];

/** Access of the current request (after adminGuard). */
export function accessOfRequest(req: Request): Access {
  if (!req.access) throw noAccess();
  return req.access;
}

/** Throws 403 unless the caller has the permission (finer checks inside handlers). */
export function requirePermissionIn(req: Request, permission: Permission, message?: string): void {
  if (!can(req.access, permission)) throw forbidden(message ?? 'You do not have access to this resource');
}
