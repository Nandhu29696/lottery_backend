import { Router } from 'express';
import { z } from 'zod';
import { pageMeta, paginationQuery, toOffset } from '../../common/pagination.js';
import { sendCreated, sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { authenticate, principalOf, requireRole } from '../../middleware/auth.js';
import { adminArea, documentRoutes, idParam } from '../admin/admin-common.js';
import { addOwnerRecipient, channelStatus, customerOptIn, listOwnerRecipients, listSends, notificationGroups, notifyResult, RECIPIENT_KINDS, removeOwnerRecipient, retrySend, setCustomerOptIn, setNotificationGroups, } from './result-notifications.service.js';
/**
 * APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md §7 (N1): result messages by e-mail and WhatsApp —
 * channel status, who receives them, the send log with success or failure per message,
 * sending again, and the customer's WhatsApp opt-in.
 */
const groupsBody = z.object({ groups: z.array(z.enum(RECIPIENT_KINDS)) });
const recipientBody = z.discriminatedUnion('channel', [
    z.object({ channel: z.literal('email'), address: z.email(), name: z.string().trim().max(100).optional() }),
    z.object({
        channel: z.literal('whatsapp'),
        address: z.string().regex(/^\+?\d{10,15}$/, 'Mobile number with country code, digits only'),
        name: z.string().trim().max(100).optional(),
    }),
]);
const sendsQuery = paginationQuery.extend({
    drawKind: z.enum(['digits', 'kubera']).optional(),
    drawId: z.coerce.number().int().positive().optional(),
    status: z.enum(['queued', 'sent', 'failed', 'skipped']).optional(),
    channel: z.enum(['email', 'whatsapp']).optional(),
});
const sendBody = z.object({ drawKind: z.enum(['digits', 'kubera']), drawId: z.coerce.number().int().positive() });
const optInBody = z.object({ whatsappResults: z.boolean() });
documentRoutes('Admin: result notifications', [
    {
        method: 'get',
        path: '/api/v1/admin/notifications/status',
        summary: 'Whether e-mail and WhatsApp are configured (never the secrets) and which groups receive results',
    },
    {
        method: 'put',
        path: '/api/v1/admin/notifications/groups',
        summary: 'Which groups receive published results: owner, agent, shop, customer',
        body: groupsBody,
    },
    { method: 'get', path: '/api/v1/admin/notifications/recipients', summary: 'The owner list (e-mail and WhatsApp)' },
    {
        method: 'post',
        path: '/api/v1/admin/notifications/recipients',
        summary: 'Add to the owner list',
        body: recipientBody,
        created: true,
    },
    {
        method: 'delete',
        path: '/api/v1/admin/notifications/recipients/{id}',
        summary: 'Remove from the owner list',
        params: idParam,
    },
    {
        method: 'get',
        path: '/api/v1/admin/notifications/sends',
        summary: 'Messages sent for results, with status (sent, failed, skipped, queued), error and counts',
        query: sendsQuery,
    },
    {
        method: 'post',
        path: '/api/v1/admin/notifications/send',
        summary: 'Send a published result now (only to recipients who have not received it)',
        body: sendBody,
    },
    {
        method: 'post',
        path: '/api/v1/admin/notifications/sends/{id}/retry',
        summary: 'Send a failed or skipped message again',
        params: idParam,
    },
    { method: 'get', path: '/api/v1/me/notifications/whatsapp', summary: 'Whether I receive results on WhatsApp' },
    {
        method: 'put',
        path: '/api/v1/me/notifications/whatsapp',
        summary: 'Agree (or stop) to receive published results on WhatsApp at my mobile number',
        body: optInBody,
    },
]);
export const notificationsRouter = Router();
const customerOnly = [authenticate, requireRole('customer')];
notificationsRouter.get('/admin/notifications/status', ...adminArea, async (_req, res) => {
    sendOk(res, { ...channelStatus(), groups: await notificationGroups() });
});
notificationsRouter.put('/admin/notifications/groups', ...adminArea, async (req, res) => {
    const { groups } = validate(groupsBody, req.body);
    sendOk(res, { groups: await setNotificationGroups(principalOf(req), groups) });
});
notificationsRouter.get('/admin/notifications/recipients', ...adminArea, async (_req, res) => {
    sendOk(res, await listOwnerRecipients());
});
notificationsRouter.post('/admin/notifications/recipients', ...adminArea, async (req, res) => {
    sendCreated(res, await addOwnerRecipient(principalOf(req), validate(recipientBody, req.body)));
});
notificationsRouter.delete('/admin/notifications/recipients/:id', ...adminArea, async (req, res) => {
    await removeOwnerRecipient(principalOf(req), validate(idParam, req.params).id);
    res.status(204).end();
});
notificationsRouter.get('/admin/notifications/sends', ...adminArea, async (req, res) => {
    const q = validate(sendsQuery, req.query);
    const { offset, limit } = toOffset(q);
    const { rows, total, counts } = await listSends(q, offset, limit);
    sendOk(res, rows, { ...pageMeta(q, total), counts });
});
notificationsRouter.post('/admin/notifications/send', ...adminArea, async (req, res) => {
    const { drawKind, drawId } = validate(sendBody, req.body);
    sendOk(res, await notifyResult(drawKind, drawId));
});
notificationsRouter.post('/admin/notifications/sends/:id/retry', ...adminArea, async (req, res) => {
    sendOk(res, await retrySend(principalOf(req), validate(idParam, req.params).id));
});
notificationsRouter.get('/me/notifications/whatsapp', ...customerOnly, async (req, res) => {
    sendOk(res, await customerOptIn(principalOf(req).id));
});
notificationsRouter.put('/me/notifications/whatsapp', ...customerOnly, async (req, res) => {
    const { whatsappResults } = validate(optInBody, req.body);
    sendOk(res, await setCustomerOptIn(principalOf(req).id, whatsappResults));
});
//# sourceMappingURL=notifications.routes.js.map