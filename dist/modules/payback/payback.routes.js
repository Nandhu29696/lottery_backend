import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { sendOk } from '../../common/response.js';
import { addDays, today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { adminArea, agentOnly, dateInput, documentRoutes, invalidField } from '../admin/admin-common.js';
import { principalOf } from '../../middleware/auth.js';
import { actualPayback, adminPrizeMap, ensurePaybackSetting, PAYBACK_OPTIONS, paybackSetting, paybackTargets, reviewTables, setPaybackSetting, } from './payback.service.js';
/**
 * Plan P2 (CUSTOMER_AGENT_SHOP_PLAN.md §5.2): payback targets for the price editors,
 * the review of every prize table, and the actual payback / profit of settled draws.
 */
const MAX_RANGE_DAYS = 366;
const settingBody = z.object({
    targetPercent: z
        .union([z.literal(PAYBACK_OPTIONS[0]), z.literal(PAYBACK_OPTIONS[1]), z.null()])
        .openapi({ description: '70 = 70/30, 60 = 60/40, null = back to PAYBACK_TARGET_PERCENT' }),
});
const actualQuery = z.object({
    from: dateInput.optional().openapi({ description: 'First draw date; default 29 days before `to`' }),
    to: dateInput.optional().openapi({ description: 'Last draw date; default today; at most 366 days after `from`' }),
    group: z.enum(['day', 'game', 'lottery', 'agent']).default('day'),
});
documentRoutes('Payback', [
    {
        method: 'get',
        path: '/api/v1/admin/payback/target',
        summary: 'Payback target per game (percent of sales) and the 70/30 or 60/40 setting',
    },
    {
        method: 'put',
        path: '/api/v1/admin/payback/target',
        summary: 'Choose the payback setting: 70 (70/30) or 60 (60/40) of sales paid back by the prize tables; null = the .env value. Results are never chosen from it',
        body: settingBody,
    },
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
paybackRouter.get('/admin/payback/target', ...adminArea, async (_req, res) => {
    await ensurePaybackSetting();
    sendOk(res, { targets: paybackTargets(), setting: await paybackSetting() });
});
paybackRouter.put('/admin/payback/target', ...adminArea, async (req, res) => {
    const { targetPercent } = validate(settingBody, req.body);
    const setting = await setPaybackSetting(principalOf(req), targetPercent);
    sendOk(res, { targets: paybackTargets(), setting });
});
paybackRouter.get('/agent/payback/target', ...agentOnly, async (_req, res) => {
    // an agent's customers are paid the ADMIN prizes for 1D, 2D and Kubera: the panel needs them to show payback
    await ensurePaybackSetting();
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