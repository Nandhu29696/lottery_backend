import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { forbidden, unauthorized } from '../common/errors.js';
import { setActor } from '../logging/context.js';
import { verifyAccessToken, type Principal, type Role } from '../modules/auth/tokens.service.js';

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by `authenticate` — the caller's identity from the access token. Never trust ids in the body. */
    principal?: Principal;
  }
}

function bearerToken(req: Request): string | undefined {
  const header = req.get('authorization');
  if (!header) return undefined;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : undefined;
}

/** Requires a valid access token; attaches `req.principal` and tags all logs with the caller. */
export const authenticate: RequestHandler = async (req: Request, _res: Response, next: NextFunction) => {
  const token = bearerToken(req);
  if (!token) return next(unauthorized());
  try {
    req.principal = await verifyAccessToken(token);
    setActor(req.principal.type, req.principal.id);
    next();
  } catch (error) {
    next(error);
  }
};

/** Allows the request only for the given roles (use after `authenticate`). */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.principal) return next(unauthorized());
    if (!roles.includes(req.principal.role)) return next(forbidden('You do not have access to this resource'));
    next();
  };
}

/** Returns the authenticated principal or throws (for use inside handlers). */
export function principalOf(req: Request): Principal {
  if (!req.principal) throw unauthorized();
  return req.principal;
}
