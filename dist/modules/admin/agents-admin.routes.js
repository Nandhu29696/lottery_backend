import { Router } from 'express';
import { z } from 'zod';
import { pageMeta, paginationQuery, toOffset } from '../../common/pagination.js';
import { sendCreated, sendOk } from '../../common/response.js';
import { today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { withIdempotency } from '../orders/idempotency.js';
import { amountInput, dateInput, documentRoutes, idParam, positiveAmountInput, adminArea } from './admin-common.js';
import { commissionReport, createAgent, deleteAgent, deleteDigitCommission, deleteKuberaCommission, getAgent, getCommissions, listAgents, listPayouts, payAgent, decideAgentWithdrawal, setDigitCommission, setKuberaCommission, updateAgent, } from './agents-admin.service.js';
import { listUsers } from './customers-admin.service.js';
import { listAdminAgentWithdrawalRequests } from '../wallet/agent-wallet.service.js';
/** /api/v1/admin — agents, commission rules, payouts and commission reports (super admin). */
const status = z.enum(['active', 'inactive']);
const agentCreate = z
    .object({
    name: z.string().trim().min(2).max(100),
    phone: z
        .string()
        .trim()
        .regex(/^\d{6,15}$/, 'Phone Number must contain only numbers.'),
    email: z.email().max(100),
    username: z.string().trim().min(3).max(100),
    password: z.string().min(6, 'Password must be at least 6 characters.').max(72),
    status: status.default('active'),
    referralCode: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9]{3,20}$/, 'Referral Code may contain letters and digits only')
        .optional(),
})
    .openapi('AgentCreate');
const agentPatch = z
    .object({
    name: z.string().trim().min(2).max(100),
    email: z.email().max(100),
    status,
    password: z.string().min(6, 'Password must be at least 6 characters.').max(72),
})
    .partial()
    .openapi('AgentUpdate');
const winCom = z.number().int().min(0).max(99_999_999).default(0);
export const digitCommissionBody = z
    .object({
    com1d: amountInput.default('0'),
    com2d: amountInput.default('0'),
    winCom1d: amountInput.default('0'),
    winCom2d: amountInput.default('0'),
    tiers3d: z
        .array(z.object({
        priceSelectionId: z.number().int().positive(),
        ticketCom: amountInput,
        winAbcCom: winCom,
        winBcCom: winCom,
        winCCom: winCom,
    }))
        .max(20)
        .default([]),
    tiers4d: z
        .array(z.object({
        priceSelectionId: z.number().int().positive(),
        ticketCom: amountInput,
        winAbcdCom: winCom,
        winBcdCom: winCom,
        winCdCom: winCom,
        winDCom: winCom,
    }))
        .max(20)
        .default([]),
})
    .openapi('DigitCommission');
const kuberaCommissionBody = z
    .object({ ticketCommission: amountInput, winCommission: amountInput })
    .openapi('KuberaCommission');
const commissionParams = z.object({
    id: z.coerce.number().int().positive(),
    subCategoryId: z.coerce.number().int().positive(),
});
const payoutBody = z.object({ amount: positiveAmountInput }).openapi('AgentPayout');
const payoutQuery = z.object({
    from: dateInput.optional(),
    to: dateInput.optional(),
    agentId: z.coerce.number().int().positive().optional(),
});
const agentWithdrawalQuery = paginationQuery.extend({ status: z.enum(['pending', 'paid', 'rejected']).optional() });
const agentWithdrawalDecision = z
    .object({
    decision: z.enum(['approve', 'reject']),
    note: z.string().trim().max(200).optional(),
})
    .openapi('AgentWithdrawalDecision');
export const commissionReportQuery = z.object({
    kind: z.enum(['digits', 'kubera']).default('digits'),
    agentId: z.coerce.number().int().positive().optional(),
    subCategoryId: z.coerce.number().int().positive().optional(),
    drawId: z.coerce.number().int().positive().optional(),
    from: dateInput.optional(),
    to: dateInput.optional(),
});
documentRoutes('Admin: agents', [
    { method: 'get', path: '/api/v1/admin/agents', summary: 'Agents with customers and commission totals' },
    {
        method: 'post',
        path: '/api/v1/admin/agents',
        summary: 'Create an agent (copies the admin price tables)',
        body: agentCreate,
        created: true,
    },
    { method: 'get', path: '/api/v1/admin/agents/{id}', summary: 'One agent', params: idParam },
    {
        method: 'patch',
        path: '/api/v1/admin/agents/{id}',
        summary: 'Edit name, email, status or password',
        params: idParam,
        body: agentPatch,
    },
    {
        method: 'delete',
        path: '/api/v1/admin/agents/{id}',
        summary: 'Delete an agent without unpaid commission (customers move to no agent)',
        params: idParam,
    },
    {
        method: 'get',
        path: '/api/v1/admin/agents/{id}/users',
        summary: "The agent's customers",
        params: idParam,
        query: paginationQuery,
    },
    {
        method: 'get',
        path: '/api/v1/admin/agents/{id}/commissions',
        summary: 'Digit and Kubera commission rules',
        params: idParam,
    },
    {
        method: 'put',
        path: '/api/v1/admin/agents/{id}/commissions/digits/{subCategoryId}',
        summary: 'Replace the digit commission rules of a sub-category',
        params: commissionParams,
        body: digitCommissionBody,
    },
    {
        method: 'delete',
        path: '/api/v1/admin/agents/{id}/commissions/digits/{subCategoryId}',
        summary: 'Remove the digit commission rules of a sub-category',
        params: commissionParams,
    },
    {
        method: 'put',
        path: '/api/v1/admin/agents/{id}/commissions/kubera/{subCategoryId}',
        summary: 'Set the Kubera commission of a sub-category',
        params: commissionParams,
        body: kuberaCommissionBody,
    },
    {
        method: 'delete',
        path: '/api/v1/admin/agents/{id}/commissions/kubera/{subCategoryId}',
        summary: 'Remove the Kubera commission of a sub-category',
        params: commissionParams,
    },
    {
        method: 'post',
        path: '/api/v1/admin/agents/{id}/payouts',
        summary: 'Pay out commission (needs Idempotency-Key; amount ≤ balance)',
        params: idParam,
        body: payoutBody,
        created: true,
    },
    { method: 'get', path: '/api/v1/admin/agent-payouts', summary: 'Payout history', query: payoutQuery },
    {
        method: 'get',
        path: '/api/v1/admin/agent-withdrawals',
        summary: 'List agent commission withdrawal requests and payout bank details',
        query: agentWithdrawalQuery,
    },
    {
        method: 'put',
        path: '/api/v1/admin/agent-withdrawals/{id}',
        summary: 'Record payout after bank transfer, or reject an agent withdrawal request',
        params: idParam,
        body: agentWithdrawalDecision,
    },
    {
        method: 'get',
        path: '/api/v1/admin/agent-commission-report',
        summary: 'Commission earned per draw/position/tier for a date range',
        query: commissionReportQuery,
    },
]);
export const agentsAdminRouter = Router();
agentsAdminRouter.use(['/admin/agents', '/admin/agent-payouts', '/admin/agent-withdrawals', '/admin/agent-commission-report'], ...adminArea);
agentsAdminRouter.get('/admin/agents', async (_req, res) => {
    sendOk(res, await listAgents());
});
agentsAdminRouter.post('/admin/agents', async (req, res) => {
    sendCreated(res, await createAgent(validate(agentCreate, req.body), principalOf(req)));
});
agentsAdminRouter.get('/admin/agents/:id', async (req, res) => {
    sendOk(res, await getAgent(validate(idParam, req.params).id));
});
agentsAdminRouter.patch('/admin/agents/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await updateAgent(id, validate(agentPatch, req.body), principalOf(req)));
});
agentsAdminRouter.delete('/admin/agents/:id', async (req, res) => {
    sendOk(res, await deleteAgent(validate(idParam, req.params).id, principalOf(req)));
});
agentsAdminRouter.get('/admin/agents/:id/users', async (req, res) => {
    const { id } = validate(idParam, req.params);
    await getAgent(id);
    const page = validate(paginationQuery, req.query);
    const { users, meta } = await listUsers({ agentId: id }, page);
    sendOk(res, users, meta);
});
agentsAdminRouter.get('/admin/agents/:id/commissions', async (req, res) => {
    sendOk(res, await getCommissions(validate(idParam, req.params).id));
});
agentsAdminRouter.put('/admin/agents/:id/commissions/digits/:subCategoryId', async (req, res) => {
    const { id, subCategoryId } = validate(commissionParams, req.params);
    sendOk(res, await setDigitCommission(id, subCategoryId, validate(digitCommissionBody, req.body), principalOf(req)));
});
agentsAdminRouter.delete('/admin/agents/:id/commissions/digits/:subCategoryId', async (req, res) => {
    const { id, subCategoryId } = validate(commissionParams, req.params);
    sendOk(res, await deleteDigitCommission(id, subCategoryId, principalOf(req)));
});
agentsAdminRouter.put('/admin/agents/:id/commissions/kubera/:subCategoryId', async (req, res) => {
    const { id, subCategoryId } = validate(commissionParams, req.params);
    sendOk(res, await setKuberaCommission(id, subCategoryId, validate(kuberaCommissionBody, req.body), principalOf(req)));
});
agentsAdminRouter.delete('/admin/agents/:id/commissions/kubera/:subCategoryId', async (req, res) => {
    const { id, subCategoryId } = validate(commissionParams, req.params);
    sendOk(res, await deleteKuberaCommission(id, subCategoryId, principalOf(req)));
});
agentsAdminRouter.post('/admin/agents/:id/payouts', async (req, res) => {
    const { id } = validate(idParam, req.params);
    const body = validate(payoutBody, req.body);
    const actor = principalOf(req);
    const result = await withIdempotency({ subjectType: actor.type, subjectId: actor.id, endpoint: `admin.agents.${id}.payouts` }, req.get('idempotency-key'), body, async () => ({ status: 201, body: { success: true, data: await payAgent(id, body.amount, actor) } }));
    res.status(result.status).setHeader('Idempotent-Replayed', String(result.replayed)).json(result.body);
});
agentsAdminRouter.get('/admin/agent-payouts', async (req, res) => {
    sendOk(res, await listPayouts(validate(payoutQuery, req.query)));
});
agentsAdminRouter.get('/admin/agent-withdrawals', async (req, res) => {
    const query = validate(agentWithdrawalQuery, req.query);
    const { rows, total } = await listAdminAgentWithdrawalRequests({ ...toOffset(query), status: query.status });
    sendOk(res, rows, pageMeta(query, total));
});
agentsAdminRouter.put('/admin/agent-withdrawals/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    const body = validate(agentWithdrawalDecision, req.body);
    sendOk(res, await decideAgentWithdrawal(id, body.decision, principalOf(req), body.note));
});
agentsAdminRouter.get('/admin/agent-commission-report', async (req, res) => {
    const query = validate(commissionReportQuery, req.query);
    // PHP defaults both dates to today
    sendOk(res, await commissionReport({ ...query, from: query.from ?? today(), to: query.to ?? today() }));
});
//# sourceMappingURL=agents-admin.routes.js.map