import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { sendOk } from '../../common/response.js';
import { addDays, today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { adminArea, agentOnly, dateInput, documentRoutes, invalidField } from '../admin/admin-common.js';
import { actualPayback, adminPrizeMap, paybackTargets, reviewTables } from './payback.service.js';
/**
 * Plan P2 (CUSTOMER_AGENT_SHOP_PLAN.md §5.2): payback targets for the price editors,
 * the review of every prize table, and the actual payback / profit of settled draws.
 */
const MAX_RANGE_DAYS = 366;
const actualQuery = z.object({
    from: dateInput.optional().openapi({ description: 'First draw date; default 29 days before `to`' }),
    to: dateInput.optional().openapi({ description: 'Last draw date; default today; at most 366 days after `from`' }),
    group: z.enum(['day', 'game', 'lottery', 'agent']).default('day'),
});
documentRoutes('Payback', [
    { method: 'get', path: '/api/v1/admin/payback/target', summary: 'Payback target per game (percent of sales)' },
    {
        method: 'get',
        path: '/api/v1/agent/payback/target',
        summary: 'Payback limit for my own prize tables, and the admin prizes my customers are paid for 1D, 2D and Kubera',
    },
    {
        method: 'get',
        path: '/api/v1/admin/payback/review',
        summary: 'Every prize table (admin and agents) with its payback, status and prizes for the target',
    },
    {
        method: 'get',
        path: '/api/v1/admin/payback/actual',
        summary: 'Actual payback of declared draws: sales, winnings, agent commission and profit by day, game, lottery or agent',
        query: actualQuery,
    },
]);
export const paybackRouter = Router();
paybackRouter.get('/admin/payback/target', ...adminArea, (_req, res) => {
    sendOk(res, { targets: paybackTargets() });
});
paybackRouter.get('/agent/payback/target', ...agentOnly, async (_req, res) => {
    // an agent's customers are paid the ADMIN prizes for 1D, 2D and Kubera: the panel needs them to show payback
    sendOk(res, { targets: paybackTargets(), adminPrizes: await adminPrizeMap() });
});
paybackRouter.get('/admin/payback/review', ...adminArea, async (_req, res) => {
    sendOk(res, await reviewTables());
});
paybackRouter.get('/admin/payback/actual', ...adminArea, async (req, res) => {
    const query = validate(actualQuery, req.query);
    const to = query.to ?? today();
    const from = query.from ?? addDays(to, -29);
    if (to < from)
        throw invalidField('to', 'The end date is before the start date');
    if (DateTime.fromISO(to).diff(DateTime.fromISO(from), 'days').days > MAX_RANGE_DAYS) {
        throw invalidField('to', `At most ${MAX_RANGE_DAYS} days per report`);
    }
    sendOk(res, await actualPayback({ from, to, group: query.group }));
});
//# sourceMappingURL=payback.routes.js.map