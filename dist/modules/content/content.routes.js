import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../common/errors.js';
import { sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { ErrorResponse, registry } from '../../docs/openapi.js';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { CONTENT_PAGES, contentPage, listActiveBanners, pickUpiAccount } from './content.service.js';
/** /api/v1 banners, policy pages and the deposit (UPI) account. */
const json = (schema) => ({ content: { 'application/json': { schema } } });
const envelope = (data) => z.object({ success: z.literal(true), data });
const pageParam = z.object({ page: z.enum(CONTENT_PAGES) });
const upiSchema = z
    .object({
    accountId: z.number(),
    name: z.string(),
    upiId: z.string(),
    qrCodeUrl: z.string(),
    slot: z.string().openapi({ example: '06:00 PM - 08:00 PM' }),
    dailyLimit: z.string(),
    acceptedToday: z.string(),
    remainingToday: z
        .string()
        .openapi({ description: 'What new deposits may still add today (limit less approved and waiting deposits)' }),
})
    .openapi('PaymentAccount');
registry.registerPath({
    method: 'get',
    path: '/api/v1/banners',
    tags: ['Content'],
    summary: 'Banners active today',
    responses: {
        200: {
            description: 'Banners',
            ...json(envelope(z.array(z.object({ id: z.number(), title: z.string(), imageUrl: z.string(), description: z.string() })))),
        },
    },
});
registry.registerPath({
    method: 'get',
    path: '/api/v1/content/{page}',
    tags: ['Content'],
    summary: 'Policy page as HTML (terms, privacy, legal)',
    request: { params: pageParam },
    responses: { 200: { description: 'HTML page', content: { 'text/html': { schema: z.string() } } } },
});
registry.registerPath({
    method: 'get',
    path: '/api/v1/payment-accounts/current',
    tags: ['Wallet'],
    summary: 'Enabled UPI account below its daily cap, preferring the current time slot',
    security: [{ bearerAuth: [] }],
    responses: {
        200: { description: 'Account', ...json(envelope(upiSchema)) },
        404: { description: 'No account configured', ...json(ErrorResponse) },
    },
});
export const contentRouter = Router();
contentRouter.get('/banners', async (_req, res) => {
    const banners = await listActiveBanners();
    sendOk(res, banners.map((b) => ({ id: b.id, title: b.title, imageUrl: b.image, description: b.description })));
});
contentRouter.get('/content/:page', (req, res) => {
    const { page } = validate(pageParam, req.params);
    res.status(200).type('text/html; charset=utf-8').send(contentPage(page));
});
contentRouter.get('/payment-accounts/current', authenticate, requireRole('customer'), async (_req, res) => {
    const account = await pickUpiAccount();
    if (!account)
        throw new AppError(404, 'NO_PAYMENT_ACCOUNT', 'No payment account is configured');
    sendOk(res, {
        accountId: account.id,
        name: account.name,
        upiId: account.upi_id,
        qrCodeUrl: account.qrCodeUrl,
        slot: account.slot,
        dailyLimit: account.dailyLimit,
        acceptedToday: account.acceptedToday,
        remainingToday: account.availableForNew,
    });
});
//# sourceMappingURL=content.routes.js.map