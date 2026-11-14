import { Router } from 'express';
import { z } from 'zod';
import { paginationQuery } from '../../common/pagination.js';
import { sendOk } from '../../common/response.js';
import { today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { amountInput, dateInput, documentRoutes, idParam, optionalIdQuery, superAdminOnly } from './admin-common.js';
import {
  deleteUser,
  exportUsersCsv,
  getUser,
  listAllTransactions,
  listUsers,
  updateUser,
} from './customers-admin.service.js';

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
    summary: 'Edit name, mobile, agent or wallet (wallet needs a reason; audited)',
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
]);

export const customersAdminRouter = Router();
customersAdminRouter.use(['/admin/users', '/admin/users.csv', '/admin/transactions'], ...superAdminOnly);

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
  sendOk(res, await updateUser(id, validate(userPatch, req.body), principalOf(req)));
});
customersAdminRouter.delete('/admin/users/:id', async (req, res) => {
  sendOk(res, await deleteUser(validate(idParam, req.params).id, principalOf(req)));
});
customersAdminRouter.get('/admin/transactions', async (req, res) => {
  const query = validate(transactionQuery, req.query);
  const { transactions, meta } = await listAllTransactions(query, query);
  sendOk(res, transactions, meta);
});
