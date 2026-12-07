import { Router } from 'express';
import { z } from 'zod';
import { pageMeta, paginationQuery, toOffset } from '../../common/pagination.js';
import { sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { adminArea, documentRoutes } from '../admin/admin-common.js';
import { listApprovals } from './account-approval.service.js';
/**
 * APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md §2: shop approvals. Shops are activated on the
 * Shops screen and listed here with who activated them. Customers need no approval
 * (removed 2026-12-04); their old rows can still be listed with kind=customer.
 */
const listQuery = paginationQuery.extend({
    kind: z.enum(['customer', 'shop']).default('shop'),
    status: z.enum(['pending', 'approved', 'rejected']).optional(),
});
documentRoutes('Admin: account approvals', [
    {
        method: 'get',
        path: '/api/v1/admin/account-approvals',
        summary: 'Shop accounts with their approval state, who activated them and when (pending first)',
        query: listQuery,
    },
]);
export const accountsRouter = Router();
accountsRouter.get('/admin/account-approvals', ...adminArea, async (req, res) => {
    const q = validate(listQuery, req.query);
    const { offset, limit } = toOffset(q);
    const { rows, total } = await listApprovals(q, offset, limit);
    sendOk(res, rows, pageMeta(q, total));
});
//# sourceMappingURL=accounts.routes.js.map