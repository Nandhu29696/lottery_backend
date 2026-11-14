import { env } from '../config/env.js';
import { getContext } from './context.js';
import { loggers } from './logger.js';
import { redact } from './redact.js';

/**
 * Business / audit events. One call per meaningful action, e.g.
 *
 *   logActivity({
 *     action: 'ticket.purchase.digits',
 *     actor: { type: 'customer', id: 13 },
 *     entity: { type: 'lotterygames', id: 1702 },
 *     details: { lines: 4, total: '970.00' },
 *   });
 *
 * Use dotted, past-tense-free action names grouped by area:
 *   auth.*      login, otp.request, otp.verify, logout, signup
 *   ticket.*    purchase.digits, purchase.kubera, purchase.state
 *   wallet.*    deposit.request, deposit.accept, deposit.reject,
 *               withdraw.request, withdraw.complete, withdraw.fail
 *   result.*    declare, update, delete, settle
 *   admin.*     price.update, agent.create, user.update ...
 *   job.*       draws.generate, earnings.reset
 */
export interface ActivityEvent {
  action: string;
  status?: 'success' | 'failure';
  actor?: { type: string; id?: string | number };
  entity?: { type: string; id?: string | number };
  message?: string;
  details?: Record<string, unknown>;
  error?: unknown;
}

export function logActivity(event: ActivityEvent): void {
  if (!env.LOG_ACTIVITY_ENABLED) return;

  const context = getContext();
  const status = event.status ?? 'success';
  const actor =
    event.actor ?? (context?.actorType ? { type: context.actorType, id: context.actorId } : { type: 'anonymous' });

  const record = {
    action: event.action,
    status,
    actor,
    entity: event.entity,
    ip: context?.ip,
    details: event.details ? redact(event.details) : undefined,
    err: event.error,
  };
  const message = event.message ?? `${event.action} ${status}`;

  if (status === 'failure') loggers.activity.warn(record, message);
  else loggers.activity.info(record, message);
}
