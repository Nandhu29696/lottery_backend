import { Router } from 'express';
import { z } from 'zod';
import { paginationQuery } from '../../common/pagination.js';
import { sendOk } from '../../common/response.js';
import { today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { agentOnly, dateInput, documentRoutes, idParam } from './admin-common.js';
import { commissionReportQuery } from './agents-admin.routes.js';
import { commissionReport, getCommissions, listPayouts } from './agents-admin.service.js';
import { kuberaPricePatch, priceTableBody } from './catalogue-admin.routes.js';
import { getPriceTable, listKuberaPrices, listPriceTables, updateKuberaPrice, updatePriceTable, } from './catalogue-admin.service.js';
import { listAllTransactions, listUsers } from './customers-admin.service.js';
/**
 * /api/v1/agent — agent self-service (PHP Agent controller): own customers, own
 * price tables (edit only), own commission rules, earned history and payouts.
 * Unlike PHP, the agent id always comes from the token: an agent cannot read or
 * change another agent's data, nor move a price table to another owner.
 */
const userQuery = paginationQuery.extend({ search: z.string().trim().min(1).max(50).optional() });
const ownReportQuery = commissionReportQuery.omit({ agentId: true });
const payoutQuery = z.object({ from: dateInput.optional(), to: dateInput.optional() });
const ownTransactionQuery = paginationQuery.extend({
    userId: z.coerce.number().int().positive().optional(),
    type: z.string().trim().max(50).optional(),
    status: z.enum(['Completed', 'Pending', 'Failed']).optional(),
    from: dateInput.optional(),
    to: dateInput.optional(),
});
documentRoutes('Agent', [
    { method: 'get', path: '/api/v1/agent/users', summary: 'My customers', query: userQuery },
    { method: 'get', path: '/api/v1/agent/price-tables', summary: 'My digit price tables' },
    { method: 'get', path: '/api/v1/agent/price-tables/{id}', summary: 'One of my digit price tables', params: idParam },
    {
        method: 'put',
        path: '/api/v1/agent/price-tables/{id}',
        summary: 'Edit my prices and tiers',
        params: idParam,
        body: priceTableBody,
    },
    { method: 'get', path: '/api/v1/agent/kubera-prices', summary: 'My Kubera prices' },
    {
        method: 'patch',
        path: '/api/v1/agent/kubera-prices/{id}',
        summary: 'Edit my Kubera price',
        params: idParam,
        body: kuberaPricePatch,
    },
    { method: 'get', path: '/api/v1/agent/commissions', summary: 'My commission rules (set by the admin)' },
    {
        method: 'get',
        path: '/api/v1/agent/commission-report',
        summary: 'My commission per draw/position/tier',
        query: ownReportQuery,
    },
    { method: 'get', path: '/api/v1/agent/payouts', summary: 'My payouts', query: payoutQuery },
    {
        method: 'get',
        path: '/api/v1/agent/transactions',
        summary: 'Wallet transactions of my customers (PHP Agent → User Management → Transactions)',
        query: ownTransactionQuery,
    },
]);
export const agentSelfRouter = Router();
agentSelfRouter.use([
    '/agent/users',
    '/agent/price-tables',
    '/agent/kubera-prices',
    '/agent/commissions',
    '/agent/commission-report',
    '/agent/payouts',
    '/agent/transactions',
], ...agentOnly);
agentSelfRouter.get('/agent/users', async (req, res) => {
    const query = validate(userQuery, req.query);
    const { users, meta } = await listUsers({ agentId: principalOf(req).id, search: query.search }, query);
    sendOk(res, users, meta);
});
agentSelfRouter.get('/agent/price-tables', async (req, res) => {
    sendOk(res, await listPriceTables(principalOf(req).id));
});
agentSelfRouter.get('/agent/price-tables/:id', async (req, res) => {
    sendOk(res, await getPriceTable(validate(idParam, req.params).id, principalOf(req).id));
});
agentSelfRouter.put('/agent/price-tables/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    const actor = principalOf(req);
    sendOk(res, await updatePriceTable(id, validate(priceTableBody, req.body), actor, actor.id));
});
agentSelfRouter.get('/agent/kubera-prices', async (req, res) => {
    sendOk(res, await listKuberaPrices(principalOf(req).id));
});
agentSelfRouter.patch('/agent/kubera-prices/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    const actor = principalOf(req);
    sendOk(res, await updateKuberaPrice(id, validate(kuberaPricePatch, req.body), actor, actor.id));
});
agentSelfRouter.get('/agent/commissions', async (req, res) => {
    sendOk(res, await getCommissions(principalOf(req).id));
});
agentSelfRouter.get('/agent/commission-report', async (req, res) => {
    const query = validate(ownReportQuery, req.query);
    sendOk(res, await commissionReport({
        ...query,
        agentId: principalOf(req).id,
        from: query.from ?? today(),
        to: query.to ?? today(),
    }));
});
agentSelfRouter.get('/agent/payouts', async (req, res) => {
    sendOk(res, await listPayouts({ ...validate(payoutQuery, req.query), agentId: principalOf(req).id }));
});
// Phase A2: PHP's sidebar links to Agent/agent_user_transaction, which was never implemented
agentSelfRouter.get('/agent/transactions', async (req, res) => {
    const query = validate(ownTransactionQuery, req.query);
    const { transactions, meta } = await listAllTransactions({ ...query, agentId: principalOf(req).id }, query);
    sendOk(res, transactions, meta);
});
//# sourceMappingURL=agent-self.routes.js.map