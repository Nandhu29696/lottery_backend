import { Router } from 'express';
import { z } from 'zod';
import { paginationQuery } from '../../common/pagination.js';
import { sendCreated, sendOk } from '../../common/response.js';
import { singleFile } from '../../common/uploads.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { dateInput, documentRoutes, idParam, adminArea } from './admin-common.js';
import { accessOfRequest } from '../access/guard.js';
import { forbidden } from '../../common/errors.js';
import { createBanner, createPaymentAccount, deleteBanner, deleteNotification, deletePaymentAccount, listBanners, listNotifications, listPaymentAccounts, listSupportRequests, markSupportRead, sendNotification, setPaymentAccountEnabled, UPI_TIME_SLOTS, updateBanner, updateNotification, updatePaymentAccount, } from './engagement-admin.service.js';
/** /api/v1/admin — banners, UPI payment accounts, notifications, support requests (super admin). */
const bannerFields = z.object({
    title: z.string().trim().min(1).max(255),
    description: z.string().trim().max(1000).default(''),
    startDate: dateInput,
    endDate: dateInput,
    status: z.enum(['active', 'inactive']).default('active'),
});
const bannerCreate = bannerFields
    .extend({ image: z.any().openapi({ type: 'string', format: 'binary' }) })
    .openapi('BannerCreate');
const bannerPatch = bannerFields.partial();
const bannerPatchDoc = bannerPatch
    .extend({ image: z.any().optional().openapi({ type: 'string', format: 'binary' }) })
    .openapi('BannerUpdate');
const upiFields = z.object({
    name: z.string().trim().min(1).max(100),
    upiId: z
        .string()
        .trim()
        .regex(/^[\w.-]{2,}@[a-zA-Z]{2,}$/, 'Invalid UPI id'),
    timeSlot: z.enum(UPI_TIME_SLOTS),
    /** approved deposits this account may take per calendar day (₹); default 1,00,000 */
    dailyLimit: z.coerce.number().min(1).max(99_999_999).multipleOf(0.01).optional(),
});
const upiCreateDoc = upiFields
    .extend({ qrCode: z.any().openapi({ type: 'string', format: 'binary' }) })
    .openapi('PaymentAccountCreate');
const upiPatch = upiFields.partial();
const upiPatchDoc = upiPatch
    .extend({ qrCode: z.any().optional().openapi({ type: 'string', format: 'binary' }) })
    .openapi('PaymentAccountUpdate');
const paymentAccountEnabled = z.object({ enabled: z.boolean() }).openapi('PaymentAccountEnabled');
const notificationBody = z
    .object({
    title: z.string().trim().min(1).max(255),
    message: z.string().trim().min(1).max(2000),
    userId: z.number().int().positive().optional(),
})
    .openapi('NotificationSend');
const notificationPatch = notificationBody.omit({ userId: true }).partial().openapi('NotificationUpdate');
const notificationDeleteQuery = z.object({ broadcast: z.enum(['true', 'false']).default('true') });
const supportQuery = paginationQuery.extend({
    unread: z.enum(['true', 'false']).optional(),
    sender: z.enum(['customer', 'shop', 'agent']).optional(),
});
const supportReadBody = z
    .object({ ids: z.array(z.number().int().positive()).max(500).optional() })
    .openapi('SupportMarkRead');
documentRoutes('Admin: engagement', [
    { method: 'get', path: '/api/v1/admin/banners', summary: 'All banners' },
    {
        method: 'post',
        path: '/api/v1/admin/banners',
        summary: 'Create a banner (multipart, image required)',
        multipart: bannerCreate,
        created: true,
    },
    {
        method: 'patch',
        path: '/api/v1/admin/banners/{id}',
        summary: 'Update a banner (multipart, image optional)',
        params: idParam,
        multipart: bannerPatchDoc,
    },
    { method: 'delete', path: '/api/v1/admin/banners/{id}', summary: 'Delete a banner', params: idParam },
    { method: 'get', path: '/api/v1/admin/payment-accounts', summary: 'UPI accounts used for deposits' },
    {
        method: 'patch',
        path: '/api/v1/admin/payment-accounts/{id}/enabled',
        summary: 'Enable or disable a deposit account (super admin only)',
        params: idParam,
        body: paymentAccountEnabled,
    },
    {
        method: 'post',
        path: '/api/v1/admin/payment-accounts',
        summary: 'Add a UPI account (multipart, QR code required)',
        multipart: upiCreateDoc,
        created: true,
    },
    {
        method: 'patch',
        path: '/api/v1/admin/payment-accounts/{id}',
        summary: 'Update a UPI account (multipart, QR code optional)',
        params: idParam,
        multipart: upiPatchDoc,
    },
    { method: 'delete', path: '/api/v1/admin/payment-accounts/{id}', summary: 'Delete a UPI account', params: idParam },
    {
        method: 'get',
        path: '/api/v1/admin/notifications',
        summary: 'Sent notifications (one entry per broadcast)',
        query: paginationQuery,
    },
    {
        method: 'post',
        path: '/api/v1/admin/notifications',
        summary: 'Send to every customer, or to one customer with userId',
        body: notificationBody,
        created: true,
    },
    {
        method: 'patch',
        path: '/api/v1/admin/notifications/{id}',
        summary: 'Edit a notification (all copies of its broadcast)',
        params: idParam,
        body: notificationPatch,
    },
    {
        method: 'delete',
        path: '/api/v1/admin/notifications/{id}',
        summary: 'Delete a broadcast (broadcast=false: only this copy)',
        params: idParam,
        query: notificationDeleteQuery,
    },
    {
        method: 'get',
        path: '/api/v1/admin/support-requests',
        summary: 'Support requests from customers, shops and agents (`sender` says who sent each)',
        query: supportQuery,
    },
    {
        method: 'post',
        path: '/api/v1/admin/support-requests/mark-read',
        summary: 'Mark support requests read (all, or the given ids)',
        body: supportReadBody,
    },
]);
export const engagementAdminRouter = Router();
engagementAdminRouter.use(['/admin/banners', '/admin/payment-accounts', '/admin/notifications', '/admin/support-requests'], ...adminArea);
engagementAdminRouter.get('/admin/banners', async (_req, res) => {
    sendOk(res, await listBanners());
});
engagementAdminRouter.post('/admin/banners', singleFile('image'), async (req, res) => {
    sendCreated(res, await createBanner(validate(bannerFields, req.body ?? {}), req.file, principalOf(req)));
});
engagementAdminRouter.patch('/admin/banners/:id', singleFile('image'), async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await updateBanner(id, validate(bannerPatch, req.body ?? {}), req.file, principalOf(req)));
});
engagementAdminRouter.delete('/admin/banners/:id', async (req, res) => {
    sendOk(res, await deleteBanner(validate(idParam, req.params).id, principalOf(req)));
});
engagementAdminRouter.get('/admin/payment-accounts', async (_req, res) => {
    sendOk(res, await listPaymentAccounts());
});
engagementAdminRouter.patch('/admin/payment-accounts/:id/enabled', async (req, res) => {
    if (!accessOfRequest(req).roles.some((role) => role.key === 'super_admin')) {
        throw forbidden('Only a super admin can enable or disable payment accounts.');
    }
    const { id } = validate(idParam, req.params);
    const { enabled } = validate(paymentAccountEnabled, req.body);
    sendOk(res, await setPaymentAccountEnabled(id, enabled, principalOf(req)));
});
engagementAdminRouter.post('/admin/payment-accounts', singleFile('qrCode'), async (req, res) => {
    sendCreated(res, await createPaymentAccount(validate(upiFields, req.body ?? {}), req.file, principalOf(req)));
});
engagementAdminRouter.patch('/admin/payment-accounts/:id', singleFile('qrCode'), async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await updatePaymentAccount(id, validate(upiPatch, req.body ?? {}), req.file, principalOf(req)));
});
engagementAdminRouter.delete('/admin/payment-accounts/:id', async (req, res) => {
    sendOk(res, await deletePaymentAccount(validate(idParam, req.params).id, principalOf(req)));
});
engagementAdminRouter.get('/admin/notifications', async (req, res) => {
    const { notifications, meta } = await listNotifications(validate(paginationQuery, req.query));
    sendOk(res, notifications, meta);
});
engagementAdminRouter.post('/admin/notifications', async (req, res) => {
    sendCreated(res, await sendNotification(validate(notificationBody, req.body), principalOf(req)));
});
engagementAdminRouter.patch('/admin/notifications/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await updateNotification(id, validate(notificationPatch, req.body), principalOf(req)));
});
engagementAdminRouter.delete('/admin/notifications/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    const { broadcast } = validate(notificationDeleteQuery, req.query);
    sendOk(res, await deleteNotification(id, broadcast === 'true', principalOf(req)));
});
engagementAdminRouter.get('/admin/support-requests', async (req, res) => {
    const query = validate(supportQuery, req.query);
    const { requests, meta } = await listSupportRequests({ unread: query.unread === 'true', sender: query.sender }, query);
    sendOk(res, requests, meta);
});
engagementAdminRouter.post('/admin/support-requests/mark-read', async (req, res) => {
    sendOk(res, await markSupportRead(validate(supportReadBody, req.body ?? {}).ids));
});
//# sourceMappingURL=engagement-admin.routes.js.map