import type { RequestHandler } from 'express';
import type { Knex } from 'knex';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { cache } from '../../common/cache.js';
import { AppError } from '../../common/errors.js';
import { normalizeTime } from '../../common/time.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { withTransaction } from '../../db/transaction.js';
import { ErrorResponse, registry } from '../../docs/openapi.js';
import { logActivity } from '../../logging/activity.js';
import { authenticate, requireRole } from '../../middleware/auth.js';
import type { Principal } from '../auth/tokens.service.js';
import { assertDataVisible } from '../access/data-visibility.js';

/**
 * Shared pieces of the Phase 9 management API (admin / agent / catalogue CRUD).
 *
 * Access: every /api/v1/admin request passes `adminGuard` (src/routes.ts), which
 * checks the permission of the route (modules/access/policy.ts) for the caller's
 * roles. `adminArea` on each router only re-asserts that the guard ran.
 */
export { adminArea } from '../access/guard.js';
/** Agent area; refused with 423 while the super admin has hidden the data (data-visibility.ts). */
export const agentOnly: RequestHandler[] = [
  authenticate,
  requireRole('agent'),
  (_req, _res, next) => {
    assertDataVisible().then(() => next(), next);
  },
];

// ---------------------------------------------------------------------------
// Validation building blocks (values are stored the way PHP stores them: text)
// ---------------------------------------------------------------------------

/** Non-negative amount with at most 2 decimals; accepts 70, "70", "70.50" → "70" / "70.50". */
export const amountInput = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .pipe(z.string().regex(/^\d{1,8}(\.\d{1,2})?$/, 'Amount must be a non-negative number with at most 2 decimals'));

/** Strictly positive amount. */
export const positiveAmountInput = amountInput.refine((v) => Number(v) > 0, 'Amount must be greater than 0');

export const dateInput = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
  .refine((v) => DateTime.fromISO(v).isValid, 'Invalid date');

/** "9:05", "09:05" or "09:05:00" → "09:05:00". */
export const timeInput = z
  .string()
  .trim()
  .regex(/^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Time must be HH:MM or HH:MM:SS')
  .transform(normalizeTime);

export const idParam = z.object({ id: z.coerce.number().int().positive() });

/** Optional id filter in a query string; `0` is a real value (admin rows / customers without agent). */
export const optionalIdQuery = z.coerce.number().int().min(0).optional();
/** owner 2026-12-13: a draw time filter ("15:10" or "15:10:00"), kept as HH:MM:SS. */
export const drawTimeQuery = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Use HH:MM')
  .transform((v) => (v.length === 5 ? `${v}:00` : v))
  .optional()
  .openapi({ description: 'Draw time (HH:MM, India time): only the draws at this time' });

// ---------------------------------------------------------------------------
// Errors, audit, cache
// ---------------------------------------------------------------------------

export const inUse = (code: string, message: string, details?: unknown) => new AppError(409, code, message, details);
export const duplicate = (code: string, message: string, field?: string) =>
  new AppError(409, code, message, field ? [{ path: field, message }] : undefined);
export const invalidField = (path: string, message: string) =>
  new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', [{ path, message }]);

/**
 * Writes the audit row (inside `trx` when given, so it commits with the change)
 * and the activity log line. Every price-, money-, result- or account-affecting
 * change goes through here.
 */
export async function audit(
  actor: Principal,
  action: string,
  entity: { type: string; id?: number | string },
  change: { before?: unknown; after?: unknown },
  trx?: Knex.Transaction,
): Promise<void> {
  await auditRepository.record(
    {
      actorType: actor.type,
      actorId: actor.id,
      action,
      entityType: entity.type,
      entityId: entity.id,
      before: change.before,
      after: change.after,
    },
    trx,
  );
  logActivity({ action, entity, details: { after: change.after } });
}

/**
 * Catalogue/schedule responses are cached per process (PERF-09, short TTL).
 * Admin changes clear them at once on this instance; other cluster instances
 * pick the change up when their entries expire (CACHE_DEFAULT_TTL_SECONDS).
 */
export function invalidateCatalogue(): void {
  cache.invalidate('catalogue:');
}

/** Runs a catalogue/schedule change in one transaction and clears the caches after the commit. */
export async function catalogueChange<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
  const result = await withTransaction(work);
  invalidateCatalogue();
  return result;
}

// ---------------------------------------------------------------------------
// OpenAPI
// ---------------------------------------------------------------------------

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
interface RouteDoc {
  method: Method;
  path: string;
  summary: string;
  public?: boolean;
  params?: z.ZodObject;
  query?: z.ZodObject;
  body?: z.ZodType;
  multipart?: z.ZodType;
  created?: boolean;
  csv?: boolean;
}

const errorContent = { content: { 'application/json': { schema: ErrorResponse } } };

export function documentRoutes(tag: string, routes: RouteDoc[]): void {
  for (const route of routes) {
    const request: Record<string, unknown> = {};
    if (route.params) request.params = route.params;
    if (route.query) request.query = route.query;
    if (route.body) request.body = { content: { 'application/json': { schema: route.body } } };
    if (route.multipart) request.body = { content: { 'multipart/form-data': { schema: route.multipart } } };
    registry.registerPath({
      method: route.method,
      path: route.path,
      tags: [tag],
      summary: route.summary,
      security: route.public ? [] : [{ bearerAuth: [] }],
      request,
      responses: {
        [route.created ? 201 : 200]: route.csv
          ? { description: 'CSV file', content: { 'text/csv': { schema: z.string() } } }
          : { description: 'OK' },
        401: { description: 'Not signed in', ...errorContent },
        403: { description: 'Role not allowed', ...errorContent },
        404: { description: 'Not found', ...errorContent },
        409: { description: 'Conflict (duplicate, in use, insufficient balance …)', ...errorContent },
        422: { description: 'Validation failed', ...errorContent },
      },
    });
  }
}
