import { Router } from 'express';
import { z } from 'zod';
import { paginationQuery } from '../../common/pagination.js';
import { sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { adminArea, documentRoutes, idParam } from '../admin/admin-common.js';
import { approveRequest, cancelRequest, getRequest, listRequests, rejectRequest } from './approvals.service.js';
import { accessOfRequest } from './guard.js';
/** /api/v1/admin/approvals — requests waiting for super admin approval (phase A1). */
const listQuery = paginationQuery.extend({
    status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
    type: z.enum(['result.declare.digits', 'result.declare.kubera', 'customer.wallet_adjust']).optional(),
});
const approveBody = z.object({ note: z.string().trim().max(255).optional() }).openapi('ApprovalApprove');
const rejectBody = z
    .object({ note: z.string().trim().min(3, 'Say why the request is rejected').max(255) })
    .openapi('ApprovalReject');
documentRoutes('Admin: approvals', [
    {
        method: 'get',
        path: '/api/v1/admin/approvals',
        summary: 'Approval requests (approvers: all; others: their own)',
        query: listQuery,
    },
    { method: 'get', path: '/api/v1/admin/approvals/{id}', summary: 'One approval request', params: idParam },
    {
        method: 'post',
        path: '/api/v1/admin/approvals/{id}/approve',
        summary: 'Approve and run the request (declares the result / changes the wallet)',
        params: idParam,
        body: approveBody,
    },
    {
        method: 'post',
        path: '/api/v1/admin/approvals/{id}/reject',
        summary: 'Reject the request with a reason',
        params: idParam,
        body: rejectBody,
    },
    {
        method: 'post',
        path: '/api/v1/admin/approvals/{id}/cancel',
        summary: 'Withdraw my own pending request',
        params: idParam,
    },
]);
export const approvalsRouter = Router();
approvalsRouter.use('/admin/approvals', ...adminArea);
approvalsRouter.get('/admin/approvals', async (req, res) => {
    const query = validate(listQuery, req.query);
    const { requests, meta } = await listRequests({ status: query.status, type: query.type }, query, principalOf(req), accessOfRequest(req));
    sendOk(res, requests, meta);
});
approvalsRouter.get('/admin/approvals/:id', async (req, res) => {
    sendOk(res, await getRequest(validate(idParam, req.params).id, principalOf(req), accessOfRequest(req)));
});
approvalsRouter.post('/admin/approvals/:id/approve', async (req, res) => {
    const { id } = validate(idParam, req.params);
    const { note } = validate(approveBody, req.body ?? {});
    sendOk(res, await approveRequest(id, principalOf(req), note ?? null));
});
approvalsRouter.post('/admin/approvals/:id/reject', async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await rejectRequest(id, principalOf(req), validate(rejectBody, req.body).note));
});
approvalsRouter.post('/admin/approvals/:id/cancel', async (req, res) => {
    sendOk(res, await cancelRequest(validate(idParam, req.params).id, principalOf(req)));
});
//# sourceMappingURL=approvals.routes.js.map