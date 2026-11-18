import { Router } from 'express';
import { z } from 'zod';
import { pageMeta, paginationQuery, toOffset } from '../../common/pagination.js';
import { sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { db } from '../../db/knex.js';
import { adminArea, dateInput, documentRoutes } from '../admin/admin-common.js';
import { can } from './access.service.js';
import { accessOfRequest } from './guard.js';
/**
 * /api/v1/admin/audit-log — who changed what (api_audit_log), phase A2.
 * Permission audit.view; callers who cannot manage staff (finance) see money
 * actions only, and only staff managers see IP addresses.
 */
/** Action prefixes that move or decide money. */
export const MONEY_AUDIT_ACTIONS = [
    'admin.user.wallet_adjust',
    'wallet.deposit.',
    'wallet.withdraw.',
    'admin.agent.payout',
    'admin.payment_account.',
    'approval.',
    'result.',
];
const auditQuery = paginationQuery.extend({
    actorType: z.enum(['admin', 'staff', 'agent', 'customer', 'system']).optional(),
    actorId: z.string().trim().max(20).optional(),
    action: z
        .string()
        .trim()
        .max(100)
        .optional()
        .openapi({ description: 'Exact action, or a prefix ending with "." (e.g. "wallet.")' }),
    entityType: z.string().trim().max(50).optional(),
    entityId: z.string().trim().max(50).optional(),
    from: dateInput.optional(),
    to: dateInput.optional(),
});
documentRoutes('Admin: staff and roles', [
    {
        method: 'get',
        path: '/api/v1/admin/audit-log',
        summary: 'Audit log of admin changes (finance: money actions only)',
        query: auditQuery,
    },
]);
const parse = (value) => (typeof value === 'string' ? JSON.parse(value) : (value ?? null));
export const auditRouter = Router();
auditRouter.use('/admin/audit-log', ...adminArea);
auditRouter.get('/admin/audit-log', async (req, res) => {
    const query = validate(auditQuery, req.query);
    const access = accessOfRequest(req);
    const everything = can(access, 'staff.manage');
    const base = db('api_audit_log');
    if (query.actorType)
        base.where('actor_type', query.actorType);
    if (query.actorId)
        base.where('actor_id', query.actorId);
    if (query.action) {
        if (query.action.endsWith('.'))
            base.where('action', 'like', `${query.action.replace(/[%_\\]/g, '\\$&')}%`);
        else
            base.where('action', query.action);
    }
    if (query.entityType)
        base.where('entity_type', query.entityType);
    if (query.entityId)
        base.where('entity_id', query.entityId);
    if (query.from)
        base.where('created_at', '>=', `${query.from} 00:00:00`);
    if (query.to)
        base.where('created_at', '<=', `${query.to} 23:59:59`);
    if (!everything) {
        base.where((q) => {
            for (const prefix of MONEY_AUDIT_ACTIONS) {
                if (prefix.endsWith('.'))
                    q.orWhere('action', 'like', `${prefix}%`);
                else
                    q.orWhere('action', prefix);
            }
        });
    }
    const { offset, limit } = toOffset(query);
    const [rows, total] = await Promise.all([
        base.clone().orderBy('id', 'desc').offset(offset).limit(limit),
        base.clone().count({ n: '*' }).first(),
    ]);
    sendOk(res, rows.map((r) => ({
        id: Number(r.id),
        actor: { type: r.actor_type, id: r.actor_id },
        action: r.action,
        entity: r.entity_type ? { type: r.entity_type, id: r.entity_id } : null,
        before: parse(r.before_json),
        after: parse(r.after_json),
        requestId: r.request_id ?? null,
        ...(everything ? { ip: r.ip ?? null } : {}),
        createdAt: r.created_at,
    })), pageMeta(query, Number(total?.n ?? 0)));
});
//# sourceMappingURL=audit.routes.js.map