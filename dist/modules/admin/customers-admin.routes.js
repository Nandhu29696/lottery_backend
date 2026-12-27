import { Router } from 'express';
import { z } from 'zod';
import { paginationQuery } from '../../common/pagination.js';
import { sendOk } from '../../common/response.js';
import { today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { amountInput, dateInput, documentRoutes, idParam, invalidField, optionalIdQuery, adminArea, } from './admin-common.js';
import { requestWalletChange, runsDirectly } from '../access/approvals.service.js';
import { accessOfRequest, requirePermissionIn } from '../access/guard.js';
import { deleteUser, exportUsersCsv, getUser, listAllTransactions, listUsers, updateUser, } from './customers-admin.service.js';
import { INACTIVE_DAYS_DEFAULT, listInactiveCustomers } from './inactive-customers.service.js';
/** /api/v1/admin — customers and the transaction ledger (super admin). */
const userFilter = z.object({ agentId: optionalIdQuery, search: z.string().trim().min(1).max(50).optional() });
const userQuery = paginationQuery.extend(userFilter.shape);
const userPatch = z
    .object({
    name: z.string().trim().min(2).max(100).optional(),
    mobile: z
        .string()
        .trim()
        .regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number')
        .optional(),
    agentId: z.number().int().min(0).nullable().optional(),
    wallet: amountInput.optional(),
    reason: z.string().trim().min(3).max(200).optional(),
})
    .openapi('CustomerUpdate');
const inactiveQuery = paginationQuery.extend({
    days: z.coerce.number().int().min(1).max(365).default(INACTIVE_DAYS_DEFAULT),
});
const transactionQuery = paginationQuery.extend({
    userId: z.coerce.number().int().positive().optional(),
    type: z.string().trim().max(50).optional(),
    status: z.enum(['Completed', 'Pending', 'Failed']).optional(),
    from: dateInput.optional(),
    to: dateInput.optional(),
});
documentRoutes('Admin: customers', [
    {
        method: 'get',
        path: '/api/v1/admin/users',
        summary: 'Customers (filter by agent; agentId=0 = no agent)',
        query: userQuery,
    },
    { method: 'get', path: '/api/v1/admin/users.csv', summary: 'Customers as CSV', query: userFilter, csv: true },
    {
        method: 'get',
        path: '/api/v1/admin/users/{id}',
        summary: 'Customer with bank account and totals',
        params: idParam,
    },
    {
        method: 'patch',
        path: '/api/v1/admin/users/{id}',
        summary: 'Edit name, mobile, agent (customers.edit) or wallet (customers.wallet, needs a reason; without approvals.decide it waits for super admin approval — HTTP 202)',
        params: idParam,
        body: userPatch,
    },
    {
        method: 'delete',
        path: '/api/v1/admin/users/{id}',
        summary: 'Delete a customer without balance or pending requests',
        params: idParam,
    },
    { method: 'get', path: '/api/v1/admin/transactions', summary: 'All wallet transactions', query: transactionQuery },
    {
        method: 'get',
        path: '/api/v1/admin/inactive-customers',
        summary: 'Customers with no wallet transaction or app sign-in for more than `days` days (default 15), with the last activity and its date',
        query: inactiveQuery,
    },
]);
export const customersAdminRouter = Router();
customersAdminRouter.use(['/admin/users', '/admin/users.csv', '/admin/transactions', '/admin/inactive-customers'], ...adminArea);
customersAdminRouter.get('/admin/inactive-customers', async (req, res) => {
    const query = validate(inactiveQuery, req.query);
    const { customers, meta } = await listInactiveCustomers(query.days, query);
    sendOk(res, customers, { ...meta, days: query.days });
});
customersAdminRouter.get('/admin/users', async (req, res) => {
    const query = validate(userQuery, req.query);
    const { users, meta } = await listUsers(query, query);
    sendOk(res, users, meta);
});
customersAdminRouter.get('/admin/users.csv', async (req, res) => {
    const csv = await exportUsersCsv(validate(userFilter, req.query));
    res.status(200).type('text/csv; charset=utf-8').attachment(`customers_${today()}.csv`).send(csv);
});
customersAdminRouter.get('/admin/users/:id', async (req, res) => {
    sendOk(res, await getUser(validate(idParam, req.params).id));
});
customersAdminRouter.patch('/admin/users/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    const input = validate(userPatch, req.body);
    const access = accessOfRequest(req);
    const otherFields = input.name !== undefined || input.mobile !== undefined || input.agentId !== undefined;
    if (otherFields)
        requirePermissionIn(req, 'customers.edit', 'You may not edit customer details');
    if (input.wallet !== undefined) {
        requirePermissionIn(req, 'customers.wallet', 'You may not change customer wallets');
        if (!runsDirectly(access)) {
            // Phase A1: finance's wallet change waits for super admin approval (HTTP 202)
            if (otherFields) {
                throw invalidField('wallet', 'Send the wallet change on its own: it needs super admin approval');
            }
            if (!input.reason)
                throw invalidField('reason', 'A reason is required to change the wallet');
            const approval = await requestWalletChange(id, input.wallet, input.reason, principalOf(req));
            return sendOk(res, { approvalRequired: true, approval }, undefined, 202);
        }
    }
    sendOk(res, await updateUser(id, input, principalOf(req)));
});
customersAdminRouter.delete('/admin/users/:id', async (req, res) => {
    sendOk(res, await deleteUser(validate(idParam, req.params).id, principalOf(req)));
});
customersAdminRouter.get('/admin/transactions', async (req, res) => {
    const query = validate(transactionQuery, req.query);
    const { transactions, meta } = await listAllTransactions(query, query);
    sendOk(res, transactions, meta);
});
//# sourceMappingURL=customers-admin.routes.js.map