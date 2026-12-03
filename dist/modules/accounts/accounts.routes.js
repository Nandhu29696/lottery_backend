import { Router } from 'express';
import { z } from 'zod';
import { pageMeta, paginationQuery, toOffset } from '../../common/pagination.js';
import { sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { adminArea, documentRoutes, idParam } from '../admin/admin-common.js';
import { decideCustomer, listApprovals } from './account-approval.service.js';
/**
 * APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md §2: account approvals. Customers are approved
 * or rejected here; shops are activated on the Shops screen and appear in the same list.
 */
const listQuery = paginationQuery.extend({
    kind: z.enum(['customer', 'shop']).optional(),
    status: z.enum(['pending', 'approved', 'rejected']).optional(),
});
const decisionBody = z.object({
    reason: z.string().trim().max(200).optional().openapi({ description: 'Shown to staff; required to reject' }),
});
const rejectBody = z.object({ reason: z.string().trim().min(3).max(200) });
documentRoutes('Admin: account approvals', [
    {
        method: 'get',
        path: '/api/v1/admin/account-approvals',
        summary: 'Customer and shop accounts with their approval state, who decided and when (pending first)',
        query: listQuery,
    },
    {
        method: 'post',
        path: '/api/v1/admin/customers/{id}/approve',
        summary: 'Approve a customer account (it can sign in, buy, deposit and withdraw)',
        params: idParam,
        body: decisionBody,
    },
    {
        method: 'post',
        path: '/api/v1/admin/customers/{id}/reject',
        summary: 'Reject a customer account (signed out everywhere; sign-in refused)',
        params: idParam,
        body: rejectBody,
    },
]);
export const accountsRouter = Router();
accountsRouter.get('/admin/account-approvals', ...adminArea, async (req, res) => {
    const q = validate(listQuery, req.query);
    const { offset, limit } = toOffset(q);
    const { rows, total } = await listApprovals(q, offset, limit);
    sendOk(res, rows, pageMeta(q, total));
});
accountsRouter.post('/admin/customers/:id/approve', ...adminArea, async (req, res) => {
    const { id } = validate(idParam, req.params);
    const { reason } = validate(decisionBody, req.body ?? {});
    sendOk(res, await decideCustomer(principalOf(req), id, 'approve', reason || null));
});
accountsRouter.post('/admin/customers/:id/reject', ...adminArea, async (req, res) => {
    const { id } = validate(idParam, req.params);
    const { reason } = validate(rejectBody, req.body ?? {});
    sendOk(res, await decideCustomer(principalOf(req), id, 'reject', reason));
});
//# sourceMappingURL=accounts.routes.js.map