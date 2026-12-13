import { joinDates } from './customer-joins.service.js';
import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { pageMeta, paginationQuery, toOffset } from '../../common/pagination.js';
import { sendCreated, sendOk } from '../../common/response.js';
import { notFound } from '../../common/errors.js';
import { addDays, today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { walletLimiter } from '../../middleware/rate-limit.js';
import { withIdempotency } from '../orders/idempotency.js';
import { createAgentWithdrawalRequest, getAgentBankAccount, getAgentWallet, listAgentWithdrawalRequests, updateAgentBankAccount, } from '../wallet/agent-wallet.service.js';
import { buyersReport, customerTickets, isCustomerOf } from '../reports/accounts-reports.service.js';
import { createSenderSupportRequest, listSenderSupportRequests } from '../content/support-senders.service.js';
import { toCsv } from '../reports/reports.service.js';
import { agentOnly, dateInput, documentRoutes, idParam, invalidField, positiveAmountInput } from './admin-common.js';
import { commissionReportQuery } from './agents-admin.routes.js';
import { commissionReport, getCommissions, listPayouts } from './agents-admin.service.js';
import { kuberaPricePatch, priceTableBody } from './catalogue-admin.routes.js';
import { getPriceTable, listKuberaPrices, listPriceTables, updateKuberaPrice, updatePriceTable, } from './catalogue-admin.service.js';
import { listAllTransactions, listUsers } from './customers-admin.service.js';
import { assignedShopReport, listAssignedShops } from '../shops/agent-shop.service.js';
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
// Plan P1 (CUSTOMER_AGENT_SHOP_PLAN.md §2): the tickets of my customers and who bought
const MAX_RANGE_DAYS = 366;
const periodShape = {
    from: dateInput.optional().openapi({ description: 'First draw date; default 29 days before `to`' }),
    to: dateInput.optional().openapi({ description: 'Last draw date; default today; at most 366 days after `from`' }),
    subCategoryId: z.coerce.number().int().positive().optional(),
    format: z.enum(['json', 'csv']).default('json'),
};
const ownTicketsQuery = paginationQuery.extend({
    ...periodShape,
    game: z.enum(['digits', 'kubera']).default('digits'),
    userId: z.coerce.number().int().positive().optional(),
    drawId: z.coerce.number().int().positive().optional(),
    status: z.enum(['won', 'lost', 'waiting']).optional(),
});
const buyersQuery = z.object({ ...periodShape, game: z.enum(['all', 'digits', 'kubera']).default('all') });
const ownShopReportQuery = z.object({
    from: dateInput.optional(),
    to: dateInput.optional(),
    shopId: z.coerce.number().int().positive().optional(),
    format: z.enum(['json', 'csv']).default('json'),
});
/** The period of an agent report: defaults to the last 30 days, at most 366 days. */
function period(query) {
    const to = query.to ?? today();
    const from = query.from ?? addDays(to, -29);
    if (to < from)
        throw invalidField('to', 'The end date is before the start date');
    if (DateTime.fromISO(to).diff(DateTime.fromISO(from), 'days').days > MAX_RANGE_DAYS) {
        throw invalidField('to', `At most ${MAX_RANGE_DAYS} days per report`);
    }
    return { from, to };
}
const sendCsv = (res, name, header, rows) => void res.status(200).type('text/csv; charset=utf-8').attachment(`${name}.csv`).send(toCsv(header, rows));
const agentSupportBody = z.object({ message: z.string().trim().min(1).max(1000) });
const agentBankAccountBody = z
    .object({
    accountHolderName: z.string().trim().min(2).max(100),
    accountNumber: z.string().regex(/^\d{9,17}$/, 'Account number has 9-17 digits'),
    ifsc: z
        .string()
        .trim()
        .transform((value) => value.toUpperCase())
        .pipe(z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid IFSC code')),
    upiId: z
        .string()
        .trim()
        .max(100)
        .regex(/^[\w.-]{2,}@[a-zA-Z]{2,}$/, 'Invalid UPI id'),
    email: z.email().max(254),
})
    .openapi('AgentBankAccount');
const agentWithdrawalBody = z.object({ amount: positiveAmountInput }).openapi('AgentWithdrawalRequest');
documentRoutes('Agent', [
    {
        method: 'get',
        path: '/api/v1/agent/tickets',
        summary: 'Tickets bought by my customers, one row per ticket line (format=csv for a file)',
        query: ownTicketsQuery,
    },
    {
        method: 'get',
        path: '/api/v1/agent/buyers',
        summary: 'Who bought: one row per customer of mine with tickets, sales, winnings, last purchase',
        query: buyersQuery,
    },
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
        path: '/api/v1/agent/wallet',
        summary: 'My earned commission, pending withdrawals and available payout balance (no deposits)',
    },
    { method: 'get', path: '/api/v1/agent/bank-account', summary: 'My payout bank account (account number masked)' },
    {
        method: 'put',
        path: '/api/v1/agent/bank-account',
        summary: 'Create or update my payout bank account',
        body: agentBankAccountBody,
    },
    {
        method: 'get',
        path: '/api/v1/agent/withdrawals',
        summary: 'My commission withdrawal requests',
        query: paginationQuery,
    },
    {
        method: 'post',
        path: '/api/v1/agent/withdrawals',
        summary: 'Request commission payout (Idempotency-Key required; admin approval required)',
        body: agentWithdrawalBody,
        created: true,
    },
    {
        method: 'get',
        path: '/api/v1/agent/transactions',
        summary: 'Wallet transactions of my customers (PHP Agent → User Management → Transactions)',
        query: ownTransactionQuery,
    },
    { method: 'get', path: '/api/v1/agent/shops', summary: 'Shops assigned to me, with region, area and activity' },
    {
        method: 'get',
        path: '/api/v1/agent/shop-reports/summary',
        summary: 'Sales, winnings and balance for my assigned shops or one selected shop',
        query: ownShopReportQuery,
    },
    {
        method: 'post',
        path: '/api/v1/agent/support-requests',
        summary: 'Send a message to support (shown on the admin Support screen)',
        body: agentSupportBody,
        created: true,
    },
    { method: 'get', path: '/api/v1/agent/support-requests', summary: 'My support messages and whether they were read' },
]);
export const agentSelfRouter = Router();
agentSelfRouter.use([
    '/agent/users',
    '/agent/price-tables',
    '/agent/kubera-prices',
    '/agent/commissions',
    '/agent/commission-report',
    '/agent/payouts',
    '/agent/wallet',
    '/agent/bank-account',
    '/agent/withdrawals',
    '/agent/transactions',
    '/agent/tickets',
    '/agent/buyers',
    '/agent/shops',
    '/agent/shop-reports',
    '/agent/support-requests',
], ...agentOnly);
agentSelfRouter.post('/agent/support-requests', async (req, res) => {
    const { message } = validate(agentSupportBody, req.body);
    sendCreated(res, await createSenderSupportRequest('agent', principalOf(req).id, message));
});
agentSelfRouter.get('/agent/support-requests', async (req, res) => {
    sendOk(res, await listSenderSupportRequests('agent', principalOf(req).id));
});
agentSelfRouter.get('/agent/users', async (req, res) => {
    const query = validate(userQuery, req.query);
    const { users, meta } = await listUsers({ agentId: principalOf(req).id, search: query.search }, query);
    // owner 2026-12-13: when each customer joined (recorded from the day join dates started)
    const joins = await joinDates(users.map((u) => u.id));
    sendOk(res, users.map((u) => ({ ...u, joinedAt: joins.get(u.id)?.agentLinkedAt ?? joins.get(u.id)?.signedUpAt ?? null })), meta);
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
agentSelfRouter.get('/agent/wallet', async (req, res) => {
    sendOk(res, await getAgentWallet(principalOf(req).id));
});
agentSelfRouter.get('/agent/bank-account', async (req, res) => {
    sendOk(res, await getAgentBankAccount(principalOf(req).id));
});
agentSelfRouter.put('/agent/bank-account', async (req, res) => {
    sendOk(res, await updateAgentBankAccount(principalOf(req).id, validate(agentBankAccountBody, req.body), principalOf(req)));
});
agentSelfRouter.get('/agent/withdrawals', async (req, res) => {
    const query = validate(paginationQuery, req.query);
    const { rows, total } = await listAgentWithdrawalRequests(principalOf(req).id, toOffset(query));
    sendOk(res, rows, pageMeta(query, total));
});
agentSelfRouter.post('/agent/withdrawals', walletLimiter, async (req, res) => {
    const body = validate(agentWithdrawalBody, req.body);
    const agentId = principalOf(req).id;
    const result = await withIdempotency({ subjectType: 'agent', subjectId: agentId, endpoint: 'agent.withdrawals' }, req.get('idempotency-key'), body, async () => ({
        status: 201,
        body: {
            success: true,
            data: await createAgentWithdrawalRequest(agentId, body.amount, principalOf(req)),
        },
    }));
    res.status(result.status).setHeader('Idempotent-Replayed', String(result.replayed)).json(result.body);
});
// Phase A2: PHP's sidebar links to Agent/agent_user_transaction, which was never implemented
agentSelfRouter.get('/agent/transactions', async (req, res) => {
    const query = validate(ownTransactionQuery, req.query);
    const { transactions, meta } = await listAllTransactions({ ...query, agentId: principalOf(req).id }, query);
    sendOk(res, transactions, meta);
});
agentSelfRouter.get('/agent/tickets', async (req, res) => {
    const query = validate(ownTicketsQuery, req.query);
    const agentId = principalOf(req).id;
    if (query.userId && !(await isCustomerOf(agentId, query.userId)))
        throw notFound('Customer not found');
    const filter = {
        ...period(query),
        agentId,
        userId: query.userId,
        subCategoryId: query.subCategoryId,
        drawId: query.drawId,
    };
    const csv = query.format === 'csv';
    const report = await customerTickets(query.game, filter, csv ? null : query, query.status);
    if (csv) {
        return sendCsv(res, `my-${query.game}-tickets-${filter.from}-${filter.to}`, [
            'Bought at',
            'Customer',
            'Mobile',
            'Draw',
            'Draw date',
            'Draw time',
            'Lottery',
            'Position',
            'Number',
            'Game',
            'Count',
            'Amount',
            'Winnings',
            'Status',
        ], report.rows.map((r) => [
            r.boughtAt,
            r.customerName,
            r.customerMobile,
            r.drawId,
            r.drawDate,
            r.drawTime,
            r.category,
            r.position,
            r.number,
            [r.gameType, 'tierName' in r ? r.tierName : null].filter(Boolean).join(' · ') || null,
            r.count,
            r.amount,
            r.winnings,
            r.status,
        ]));
    }
    sendOk(res, { rows: report.rows, totals: report.totals }, report.meta);
});
agentSelfRouter.get('/agent/buyers', async (req, res) => {
    const query = validate(buyersQuery, req.query);
    const filter = { ...period(query), agentId: principalOf(req).id, subCategoryId: query.subCategoryId };
    const report = await buyersReport(query.game, filter);
    if (query.format === 'csv') {
        return sendCsv(res, `my-buyers-${filter.from}-${filter.to}`, ['Customer', 'Mobile', 'Purchases', 'Tickets', 'Sales', 'Winnings', 'Balance', 'Last purchase'], report.rows.map((r) => [
            r.customerName,
            r.customerMobile,
            r.purchases,
            r.tickets,
            r.sales,
            r.winnings,
            r.balance,
            r.lastBoughtAt,
        ]));
    }
    sendOk(res, report);
});
agentSelfRouter.get('/agent/shops', async (req, res) => {
    sendOk(res, await listAssignedShops(principalOf(req).id));
});
agentSelfRouter.get('/agent/shop-reports/summary', async (req, res) => {
    const query = validate(ownShopReportQuery, req.query);
    const { from, to } = period(query);
    const report = await assignedShopReport(principalOf(req).id, { from, to, shopId: query.shopId });
    if (query.format === 'csv') {
        return sendCsv(res, `my-shop-report-${from}-${to}`, ['Shop id', 'Shop', 'Region', 'Area', 'Date', 'Game', 'Sales', 'Winnings', 'Balance', 'Tickets', 'Bills'], report.rows.map((r) => {
            const row = r;
            return [
                row.shopId ?? null,
                row.shopName ?? '',
                row.regionName ?? '',
                row.areaName ?? '',
                row.drawDate ?? '',
                row.game ?? 'all',
                row.sales ?? '0.00',
                row.winnings ?? '0.00',
                row.balance ?? '0.00',
                row.tickets ?? 0,
                row.bills ?? 0,
            ];
        }));
    }
    sendOk(res, { from, to, ...report });
});
//# sourceMappingURL=agent-self.routes.js.map