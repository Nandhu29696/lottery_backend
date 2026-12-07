import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { legacyMoney } from '../../common/money.js';
import { sendCreated, sendOk } from '../../common/response.js';
import { addDays, normalizeTime, today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { authenticate, principalOf, requireRole } from '../../middleware/auth.js';
import { loginLimiter, purchaseLimiter } from '../../middleware/rate-limit.js';
import { dateInput, documentRoutes, invalidField } from '../admin/admin-common.js';
import { issueTokens } from '../auth/tokens.service.js';
import { findShopKuberaDraw, listShopDigitDraws, shopDigitGameDetails } from './shop-catalogue.service.js';
import { shopAccountReport, todayDigitTickets, todayKuberaTicketsV1 } from './shop-reports.service.js';
import { reserveBillNumber, sellDigitBill, sellKuberaBill } from './shop-sales.service.js';
import { createSenderSupportRequest, listSenderSupportRequests } from '../content/support-senders.service.js';
import { registerShop, requireActiveShop, shopLogin, shopProfile } from './shops.service.js';
/**
 * Plan P4: the token-secured shop API (/api/v1) for a new shop app version and other
 * clients — the same services as the compatibility routes, but the shop id always comes
 * from the access token (D4: sign-in with mobile + device id).
 */
const loginBody = z.object({
    mobile: z.string().regex(/^\d{10}$/, 'Mobile must be 10 digits'),
    deviceId: z.string().trim().min(4).max(64),
});
const registerBody = z.object({
    name: z.string().trim().min(1).max(50).openapi({ description: 'Shop name (at most 50 characters)' }),
    mobile: z.string().regex(/^\d{10}$/, 'Mobile must be 10 digits'),
    deviceId: z.string().trim().min(4).max(64).openapi({ description: 'Device id the shop will sign in with' }),
    regionId: z.coerce.number().int().positive().openapi({ description: 'From GET /api/v1/admin/shop-regions (public)' }),
    areaId: z.coerce
        .number()
        .int()
        .positive()
        .openapi({ description: 'From GET /api/v1/admin/shop-areas?regionId= (public)' }),
    uniqueName: z.string().trim().openapi({ description: '3 letters or digits, unique; printed on bill numbers' }),
});
const supportBody = z.object({ message: z.string().trim().min(1).max(1000) });
const billBody = z.object({ game: z.enum(['digits', 'kubera']) });
const price = z
    .union([z.string(), z.number()])
    .optional()
    .openapi({ description: 'Price per ticket the app shows; refused if it differs from the server price' });
const digitSale = z.object({
    drawId: z.coerce.number().int().positive(),
    billNo: z.string().trim().min(5).max(32),
    lines: z
        .array(z.object({
        game: z.enum(['1D', '2D', '3D', '4D']),
        position: z.string().trim().max(4),
        number: z.string().trim().max(4),
        count: z.coerce.number().int().min(1).max(9999),
        priceId: z.coerce.number().int().positive().optional(),
        unitPrice: price,
    }))
        .min(1)
        .max(1000),
});
const kuberaSale = z.object({
    drawId: z.coerce.number().int().positive(),
    billNo: z.string().trim().min(5).max(32),
    lines: z
        .array(z.object({
        position: z.string().trim().length(1),
        number: z.string().trim().length(1),
        count: z.coerce.number().int().min(1).max(9999),
        unitPrice: price,
    }))
        .min(1)
        .max(1000),
});
const drawParam = z.object({ drawId: z.coerce.number().int().positive() });
const todayQuery = z.object({
    game: z.enum(['digits', 'kubera']).default('digits'),
    subCategory: z.coerce.number().int().positive().optional(),
});
const reportQuery = z.object({ from: dateInput.optional(), to: dateInput.optional() });
documentRoutes('Shop app', [
    {
        method: 'post',
        path: '/api/v1/auth/shop/login',
        summary: 'Shop sign-in with mobile and device id (tokens)',
        body: loginBody,
    },
    {
        method: 'post',
        path: '/api/v1/shop/register',
        summary: 'Register a shop (public, like the old register_shop): waits for the admin to activate it before it can sign in',
        body: registerBody,
        public: true,
        created: true,
    },
    { method: 'get', path: '/api/v1/shop/me', summary: 'My shop: name, code, region, area, status' },
    {
        method: 'post',
        path: '/api/v1/shop/support-requests',
        summary: 'Send a message to support (shown on the admin Support screen)',
        body: supportBody,
        created: true,
    },
    { method: 'get', path: '/api/v1/shop/support-requests', summary: 'My support messages and whether they were read' },
    { method: 'get', path: '/api/v1/shop/games', summary: 'Digit draws and the Kubera draw on sale now' },
    {
        method: 'get',
        path: '/api/v1/shop/games/digits/{drawId}',
        summary: 'Prices and prizes of a digit draw',
        params: drawParam,
    },
    {
        method: 'post',
        path: '/api/v1/shop/bills',
        summary: 'Take the next bill number (digits or Kubera)',
        body: billBody,
    },
    {
        method: 'post',
        path: '/api/v1/shop/sales/digits',
        summary: 'Sell a digit bill (server prices, unique bill)',
        body: digitSale,
    },
    { method: 'post', path: '/api/v1/shop/sales/kubera', summary: 'Sell a Kubera bill', body: kuberaSale },
    { method: 'get', path: '/api/v1/shop/tickets/today', summary: "Today's tickets of my shop", query: todayQuery },
    {
        method: 'get',
        path: '/api/v1/shop/account-report',
        summary: 'Sales, winnings and balance per day and draw (digits and Kubera)',
        query: reportQuery,
    },
]);
export const shopSelfRouter = Router();
const shopOnly = [authenticate, requireRole('shop')];
shopSelfRouter.post('/auth/shop/login', loginLimiter, async (req, res) => {
    const body = validate(loginBody, req.body);
    const shop = await shopLogin(body.mobile, body.deviceId);
    const tokens = await issueTokens({ type: 'shop', id: shop.id, role: 'shop' }, body.deviceId);
    sendOk(res, { ...tokens, shop: profileOf(shop) });
});
function profileOf(shop) {
    return {
        id: shop.id,
        shopName: shop.shop_name,
        mobile: shop.mobile,
        uniqueName: shop.unique_name,
        regionId: shop.region_id,
        regionName: shop.region_name,
        areaId: shop.area_id,
        areaName: shop.area_name,
        active: shop.status === 1,
    };
}
// Same rules and messages as the old register_shop; the shop waits for activation (no tokens yet).
shopSelfRouter.post('/shop/register', loginLimiter, async (req, res) => {
    const body = validate(registerBody, req.body);
    const shop = await registerShop(body);
    sendCreated(res, {
        ...shop,
        active: false,
        message: 'Registered. The shop can sign in after the admin activates it.',
    });
});
shopSelfRouter.post('/shop/support-requests', ...shopOnly, async (req, res) => {
    const { message } = validate(supportBody, req.body);
    sendCreated(res, await createSenderSupportRequest('shop', principalOf(req).id, message));
});
shopSelfRouter.get('/shop/support-requests', ...shopOnly, async (req, res) => {
    sendOk(res, await listSenderSupportRequests('shop', principalOf(req).id));
});
shopSelfRouter.get('/shop/me', ...shopOnly, async (req, res) => {
    const shop = await shopProfile(principalOf(req).id);
    if (!shop)
        throw invalidField('shop', 'Shop not found');
    sendOk(res, profileOf(shop));
});
shopSelfRouter.get('/shop/games', ...shopOnly, async (req, res) => {
    const shopId = principalOf(req).id;
    await requireActiveShop(shopId);
    const [digits, kubera] = await Promise.all([listShopDigitDraws(), findShopKuberaDraw(shopId)]);
    sendOk(res, {
        digits: digits.map(({ draw, lottery, closesAt }) => ({
            drawId: draw.id,
            subCategoryId: Number(draw.sub_category),
            lottery,
            drawDate: draw.draw_date,
            startTime: draw.start_time,
            endTime: draw.end_time,
            drawTime: draw.draw_time,
            closesAt,
        })),
        kubera: kubera
            ? {
                drawId: kubera.draw.id,
                drawDate: kubera.draw.draw_date,
                drawTime: kubera.draw.draw_time,
                endTime: kubera.draw.end_time,
                price: legacyMoney(kubera.priceAmount).toFixed(2),
                prize: legacyMoney(kubera.winAmount).toFixed(2),
            }
            : null,
    });
});
shopSelfRouter.get('/shop/games/digits/:drawId', ...shopOnly, async (req, res) => {
    const shopId = principalOf(req).id;
    await requireActiveShop(shopId);
    const { drawId } = validate(drawParam, req.params);
    const g = await shopDigitGameDetails(drawId, shopId);
    sendOk(res, { drawId: g.draw.id, lottery: g.lottery, oneD: g.oneD, twoD: g.twoD, threeD: g.threeD, fourD: g.fourD });
});
shopSelfRouter.post('/shop/bills', ...shopOnly, async (req, res) => {
    const { game } = validate(billBody, req.body);
    sendOk(res, { game, billNo: await reserveBillNumber(principalOf(req).id, game) }, undefined, 201);
});
shopSelfRouter.post('/shop/sales/digits', ...shopOnly, purchaseLimiter, async (req, res) => {
    const body = validate(digitSale, req.body);
    const receipt = await sellDigitBill({
        shopId: principalOf(req).id,
        drawId: body.drawId,
        billNo: body.billNo,
        lines: body.lines.map((l) => ({ ...l, unitPrice: l.unitPrice === undefined ? null : legacyMoney(l.unitPrice) })),
    });
    // a retry of a bill already sold answers 200 with the first receipt (replayed: true)
    sendOk(res, receipt, undefined, receipt.replayed ? 200 : 201);
});
shopSelfRouter.post('/shop/sales/kubera', ...shopOnly, purchaseLimiter, async (req, res) => {
    const body = validate(kuberaSale, req.body);
    const receipt = await sellKuberaBill({
        shopId: principalOf(req).id,
        drawId: body.drawId,
        billNo: body.billNo,
        lines: body.lines.map((l) => ({ ...l, unitPrice: l.unitPrice === undefined ? null : legacyMoney(l.unitPrice) })),
    });
    sendOk(res, receipt, undefined, receipt.replayed ? 200 : 201);
});
shopSelfRouter.get('/shop/tickets/today', ...shopOnly, async (req, res) => {
    const q = validate(todayQuery, req.query);
    const shopId = principalOf(req).id;
    await requireActiveShop(shopId);
    if (q.game === 'kubera')
        return sendOk(res, await todayKuberaTicketsV1(shopId));
    if (!q.subCategory)
        throw invalidField('subCategory', 'Choose a lottery');
    const { rows } = await todayDigitTickets(shopId, q.subCategory);
    sendOk(res, rows.map((r) => ({
        drawId: Number(r.game_id),
        drawDate: today(),
        // API contract: HH:mm:ss (the shop app's legacy route keeps "hh:mm AM")
        startTime: normalizeTime(String(r.start_time)),
        drawTime: normalizeTime(String(r.draw_time)),
        game: r.game_type,
        position: r.position,
        number: r.number,
        tickets: Number(r.total_count),
        amount: legacyMoney(r.total_amount).toFixed(2),
        winnings: legacyMoney(r.total_winning).toFixed(2),
    })));
});
shopSelfRouter.get('/shop/account-report', ...shopOnly, async (req, res) => {
    const q = validate(reportQuery, req.query);
    const to = q.to ?? today();
    const from = q.from ?? addDays(to, -6);
    if (from > to)
        throw invalidField('from', '`from` must not be after `to`');
    if (DateTime.fromISO(to).diff(DateTime.fromISO(from), 'days').days > 366) {
        throw invalidField('to', 'The period can be at most 366 days');
    }
    sendOk(res, { from, to, ...(await shopAccountReport(principalOf(req).id, from, to)) });
});
//# sourceMappingURL=shop-self.routes.js.map