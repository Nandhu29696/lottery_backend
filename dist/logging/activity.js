import { env } from '../config/env.js';
import { getContext } from './context.js';
import { loggers } from './logger.js';
import { redact } from './redact.js';
export function logActivity(event) {
    if (!env.LOG_ACTIVITY_ENABLED)
        return;
    const context = getContext();
    const status = event.status ?? 'success';
    const actor = event.actor ?? (context?.actorType ? { type: context.actorType, id: context.actorId } : { type: 'anonymous' });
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
    if (status === 'failure')
        loggers.activity.warn(record, message);
    else
        loggers.activity.info(record, message);
}
//# sourceMappingURL=activity.js.map