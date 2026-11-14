import type { NextFunction, Request, Response } from 'express';
import { sendLegacy } from '../common/response.js';
import { toAppError } from '../middleware/error-handler.js';

/**
 * Legacy endpoints answer failures with HTTP 200 and a PHP-style body, because
 * the installed apps parse `status` instead of HTTP codes. Each route declares
 * its failure shape with `legacyFailureShape()`; the default is
 * `{ "status": "0", "message": ... }` (string status, as in login/signup).
 * Server-side problems (5xx, e.g. 503 SERVICE_BUSY) keep their HTTP status.
 */

type FailureShape = (message: string) => Record<string, unknown>;

const DEFAULT_FAILURE: FailureShape = (message) => ({ status: '0', message });

export function legacyFailureShape(shape: FailureShape) {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.locals.legacyFailure = shape;
    next();
  };
}

export function legacyErrorHandler(error: unknown, _req: Request, res: Response, next: NextFunction): void {
  const appError = toAppError(error);
  if (appError.statusCode >= 500 || res.headersSent) {
    next(error);
    return;
  }
  const shape = (res.locals.legacyFailure as FailureShape | undefined) ?? DEFAULT_FAILURE;
  sendLegacy(res, shape(appError.message));
}
