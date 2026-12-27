import { Router } from 'express';
import { env } from '../../config/env.js';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { pageMeta, paginationQuery, toOffset } from '../../common/pagination.js';
import { sendCreated, sendOk } from '../../common/response.js';
import { addDays, today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { adminArea, dateInput, documentRoutes, drawTimeQuery, idParam, invalidField } from '../admin/admin-common.js';
import { listAgents } from '../admin/agents-admin.service.js';
import { toCsv } from '../reports/reports.service.js';
import { assignShopToAgent } from './agent-shop.service.js';
import { deleteShopPriceOverride, listShopPriceOverrides, listShopPriceTargets, saveShopPriceOverride, } from './shop-pricing.service.js';
import { SUMMARY_GROUPS, shopBills, shopSalesSummary, shopTicketLines } from './shop-reports.service.js';
import { deleteRegionOrArea, deleteShop, setShopArchived, openShopDevice, findArea, findRegion, listAreas, listRegions, listShops, registerShop, saveArea, saveRegion, SHOP_STATUS, updateShop, } from './shops.service.js';
/**
 * Plan P4 / S1 + S4: admin screens for shops — regions, areas, shop accounts
 * (activate / deactivate, device reset) and what every shop sold, won and owes.
 */
const name = z.string().trim().min(2).max(100);
const status = z.coerce.number().int().min(0).max(1);
const regionBody = z.object({ name, status: status.optional() });
const areaBody = z.object({ name, regionId: z.coerce.number().int().positive(), status: status.optional() });
const shopCreate = z.object({
    name: z.string().trim().min(2).max(50),
    mobile: z.string().regex(/^\d{10}$/, 'Mobile must be 10 digits'),
    deviceId: z.string().trim().min(4).max(64),
    regionId: z.coerce.number().int().positive(),
    areaId: z.coerce.number().int().positive(),
    uniqueName: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9]{3}$/, '3 letters or digits'),
    activate: z.boolean().default(false),
});
const shopPatch = z
    .object({
    shopName: z.string().trim().min(2).max(50).optional(),
    regionId: z.coerce.number().int().positive().optional(),
    areaId: z.coerce.number().int().positive().optional(),
    status: z.union([z.literal(0), z.literal(1)]).optional(),
    statusReason: z.string().trim().max(200).nullable().optional(),
    deviceId: z
        .string()
        .trim()
        .min(4)
        .max(64)
        .optional()
        .openapi({ description: 'New device id after a phone change' }),
})
    .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
const shopAgentBody = z.object({ agentId: z.number().int().positive().nullable() });
const shopPriceBody = z.object({
    scopeType: z.enum(['shop', 'area', 'region']),
    scopeId: z.number().int().positive(),
    subCategoryId: z.number().int().positive(),
    gameType: z.enum(['1D', '2D', '3D', '4D', 'KUBERA']),
    priceId: z.number().int().nonnegative().default(0),
    ticketPrice: z
        .string()
        .regex(/^\d{1,8}(\.\d{1,2})?$/, 'Enter a non-negative price with at most 2 decimals')
        .refine((v) => Number(v) > 0, 'Price must be greater than zero'),
});
const priceTargetsQuery = z.object({ subCategoryId: z.coerce.number().int().positive() });
const listQuery = paginationQuery.extend({
    q: z.string().trim().max(50).optional(),
    regionId: z.coerce.number().int().positive().optional(),
    areaId: z.coerce.number().int().positive().optional(),
    status: status.optional(),
    archived: z
        .enum(['hide', 'only', 'all'])
        .default('hide')
        .openapi({ description: 'Archived shops: hide (default), only, or all' }),
});
const archiveBody = z.object({ reason: z.string().trim().max(200).nullable().optional() });
const areaQuery = z.object({ regionId: z.coerce.number().int().positive().optional() });
const MAX_RANGE_DAYS = 366;
const reportBase = z.object({
    from: dateInput.optional().openapi({ description: 'First draw date; default 6 days before `to`' }),
    to: dateInput.optional().openapi({ description: 'Last draw date; default today' }),
    shopId: z.coerce.number().int().positive().optional(),
    regionId: z.coerce.number().int().positive().optional(),
    areaId: z.coerce.number().int().positive().optional(),
    subCategoryId: z.coerce.number().int().positive().optional().openapi({ description: 'Lottery (sub-category id)' }),
    format: z.enum(['json', 'csv']).default('json'),
});
const summaryQuery = reportBase.extend({
    game: z.enum(['all', 'digits', 'kubera']).default('all'),
    group: z.enum(SUMMARY_GROUPS).default('shop').openapi({
        description: 'Rows per shop, area, region (PHP Shop Payments / Accounts view type), draw, day, or game type and 3D / 4D tier (PHP Shop Accounts split, Game Report)',
    }),
    agentId: z.coerce.number().int().positive().optional(),
    drawId: z.coerce
        .number()
        .int()
        .positive()
        .optional()
        .openapi({ description: 'One draw of this system; needs game digits or kubera' }),
    historyDrawId: z.coerce
        .number()
        .int()
        .positive()
        .optional()
        .openapi({ description: "One draw of the old shop system's history (historyDrawId of a draw row)" }),
});
const ticketsQuery = reportBase.merge(paginationQuery).extend({
    game: z.enum(['digits', 'kubera']).default('digits'),
    billNo: z.string().trim().max(32).optional(),
    drawId: z.coerce.number().int().positive().optional(),
    drawTime: drawTimeQuery,
    status: z.enum(['won', 'lost', 'waiting']).optional(),
});
const billsQuery = reportBase
    .omit({ subCategoryId: true })
    .merge(paginationQuery)
    .extend({
    game: z.enum(['digits', 'kubera']).optional(),
    status: z.enum(['reserved', 'sold']).optional(),
});
function period(q) {
    const to = q.to ?? today();
    const from = q.from ?? addDays(to, -6);
    if (from > to)
        throw invalidField('from', '`from` must not be after `to`');
    if (DateTime.fromISO(to).diff(DateTime.fromISO(from), 'days').days > MAX_RANGE_DAYS) {
        throw invalidField('to', `The period can be at most ${MAX_RANGE_DAYS} days`);
    }
    return { from, to };
}
const sendCsv = (res, file, header, rows) => void res
    .status(200)
    .type('text/csv; charset=utf-8')
    .attachment(`${file}.csv`)
    .send(toCsv(header, rows));
documentRoutes('Shops', [
    {
        method: 'get',
        path: '/api/v1/admin/shop-regions',
        summary: 'Shop regions with their number of areas and shops (public)',
        public: true,
    },
    {
        method: 'get',
        path: '/api/v1/admin/shop-regions/{id}',
        summary: 'Shop region with area and shop counts (public)',
        params: idParam,
        public: true,
    },
    { method: 'post', path: '/api/v1/admin/shop-regions', summary: 'Add a region', body: regionBody },
    {
        method: 'put',
        path: '/api/v1/admin/shop-regions/{id}',
        summary: 'Rename or (de)activate a region',
        params: idParam,
        body: regionBody,
    },
    { method: 'delete', path: '/api/v1/admin/shop-regions/{id}', summary: 'Delete an unused region', params: idParam },
    {
        method: 'get',
        path: '/api/v1/admin/shop-areas',
        summary: 'Areas (of one region; public)',
        query: areaQuery,
        public: true,
    },
    {
        method: 'get',
        path: '/api/v1/admin/shop-areas/{id}',
        summary: 'Shop area details (public)',
        params: idParam,
        public: true,
    },
    { method: 'post', path: '/api/v1/admin/shop-areas', summary: 'Add an area', body: areaBody },
    { method: 'put', path: '/api/v1/admin/shop-areas/{id}', summary: 'Edit an area', params: idParam, body: areaBody },
    { method: 'delete', path: '/api/v1/admin/shop-areas/{id}', summary: 'Delete an unused area', params: idParam },
    { method: 'get', path: '/api/v1/admin/shops', summary: 'Shops with region, area and status', query: listQuery },
    { method: 'get', path: '/api/v1/admin/shop-agents', summary: 'Agents available for shop assignment' },
    {
        method: 'post',
        path: '/api/v1/admin/shops',
        summary: 'Register a shop (optionally active at once)',
        body: shopCreate,
    },
    {
        method: 'patch',
        path: '/api/v1/admin/shops/{id}',
        summary: 'Edit a shop: name, region and area, activate / deactivate, new device id',
        params: idParam,
        body: shopPatch,
    },
    {
        method: 'delete',
        path: '/api/v1/admin/shops/{id}',
        summary: 'Delete a shop that never sold (a wrong or test registration); a shop with sales is refused (409 SHOP_HAS_SALES, the message names what blocks it) and can be archived or deactivated instead',
        params: idParam,
    },
    {
        method: 'post',
        path: '/api/v1/admin/shops/{id}/archive',
        summary: 'Archive a shop: hidden from shop lists and dropdowns, deactivated and signed out; its sales stay in the reports',
        params: idParam,
        body: archiveBody,
    },
    {
        method: 'post',
        path: '/api/v1/admin/shops/{id}/reset-device',
        summary: 'Reset the shop device: the shop is signed out and its next sign-in sets the device',
        params: idParam,
    },
    {
        method: 'post',
        path: '/api/v1/admin/shops/{id}/restore',
        summary: 'Restore an archived shop to the lists (it stays not active until activated)',
        params: idParam,
    },
    {
        method: 'patch',
        path: '/api/v1/admin/shops/{id}/agent',
        summary: 'Assign one shop to an agent, or unassign it',
        params: idParam,
        body: shopAgentBody,
    },
    {
        method: 'get',
        path: '/api/v1/admin/shop-price-overrides',
        summary: 'Shop, area and region ticket price overrides',
    },
    {
        method: 'get',
        path: '/api/v1/admin/shop-price-targets',
        summary: 'What a location price can be set for in one lottery: 1D, 2D or Kubera and each 3D / 4D tier, with the default price',
        query: priceTargetsQuery,
    },
    {
        method: 'put',
        path: '/api/v1/admin/shop-price-overrides',
        summary: 'Create or update a location-specific shop ticket price',
        body: shopPriceBody,
    },
    {
        method: 'delete',
        path: '/api/v1/admin/shop-price-overrides/{id}',
        summary: 'Delete a location-specific shop ticket price',
        params: idParam,
    },
    {
        method: 'get',
        path: '/api/v1/admin/shop-reports/summary',
        summary: 'What shops sold: bills, tickets, sales, winnings and balance owed, per shop, area, region, draw, day or game type / tier (CSV)',
        query: summaryQuery,
    },
    {
        method: 'get',
        path: '/api/v1/admin/shop-reports/tickets',
        summary: 'Shop ticket lines with bill, draw, number, count, amount and result (CSV)',
        query: ticketsQuery,
    },
    {
        method: 'get',
        path: '/api/v1/admin/shop-reports/bills',
        summary: 'Bill numbers handed out and sold, with totals (CSV)',
        query: billsQuery,
    },
]);
export const shopAdminRouter = Router();
export const shopLocationPublicRouter = Router();
// Read-only location lists are also used before a shop/admin session is available.
shopLocationPublicRouter.get('/admin/shop-regions', async (_req, res) => sendOk(res, await listRegions()));
shopLocationPublicRouter.get('/admin/shop-regions/:id', async (req, res) => sendOk(res, await findRegion(validate(idParam, req.params).id)));
shopLocationPublicRouter.get('/admin/shop-areas', async (req, res) => sendOk(res, await listAreas(validate(areaQuery, req.query).regionId)));
shopLocationPublicRouter.get('/admin/shop-areas/:id', async (req, res) => sendOk(res, await findArea(validate(idParam, req.params).id)));
shopAdminRouter.post('/admin/shop-regions', ...adminArea, async (req, res) => sendCreated(res, await saveRegion(principalOf(req), validate(regionBody, req.body))));
shopAdminRouter.put('/admin/shop-regions/:id', ...adminArea, async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await saveRegion(principalOf(req), validate(regionBody, req.body), id));
});
shopAdminRouter.delete('/admin/shop-regions/:id', ...adminArea, async (req, res) => {
    await deleteRegionOrArea(principalOf(req), 'region', validate(idParam, req.params).id);
    res.status(204).end();
});
shopAdminRouter.post('/admin/shop-areas', ...adminArea, async (req, res) => sendCreated(res, await saveArea(principalOf(req), validate(areaBody, req.body))));
shopAdminRouter.put('/admin/shop-areas/:id', ...adminArea, async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await saveArea(principalOf(req), validate(areaBody, req.body), id));
});
shopAdminRouter.delete('/admin/shop-areas/:id', ...adminArea, async (req, res) => {
    await deleteRegionOrArea(principalOf(req), 'area', validate(idParam, req.params).id);
    res.status(204).end();
});
// Shops
shopAdminRouter.get('/admin/shops', ...adminArea, async (req, res) => {
    const q = validate(listQuery, req.query);
    const { offset, limit } = toOffset(q);
    const { rows, total } = await listShops(q, offset, limit);
    // owner 2026-12-09: the panel says whether every sign-in currently saves the phone
    sendOk(res, rows, { ...pageMeta(q, total), deviceCheck: env.SHOP_DEVICE_CHECK });
});
shopAdminRouter.get('/admin/shop-agents', ...adminArea, async (_req, res) => {
    sendOk(res, await listAgents());
});
shopAdminRouter.post('/admin/shops', ...adminArea, async (req, res) => {
    const body = validate(shopCreate, req.body);
    const actor = principalOf(req);
    const shop = await registerShop(body, actor);
    if (body.activate)
        await updateShop(actor, shop.id, { status: SHOP_STATUS.ACTIVE });
    sendCreated(res, { ...shop, status: body.activate ? SHOP_STATUS.ACTIVE : SHOP_STATUS.INACTIVE });
});
shopAdminRouter.patch('/admin/shops/:id', ...adminArea, async (req, res) => {
    const { id } = validate(idParam, req.params);
    const { deviceId, ...rest } = validate(shopPatch, req.body);
    sendOk(res, await updateShop(principalOf(req), id, { ...rest, ...(deviceId ? { resetDevice: deviceId } : {}) }));
});
shopAdminRouter.delete('/admin/shops/:id', ...adminArea, async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await deleteShop(principalOf(req), id));
});
shopAdminRouter.post('/admin/shops/:id/archive', ...adminArea, async (req, res) => {
    const { id } = validate(idParam, req.params);
    const { reason } = validate(archiveBody, req.body ?? {});
    sendOk(res, await setShopArchived(principalOf(req), id, true, reason));
});
shopAdminRouter.post('/admin/shops/:id/reset-device', ...adminArea, async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await openShopDevice(principalOf(req), id));
});
shopAdminRouter.post('/admin/shops/:id/restore', ...adminArea, async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await setShopArchived(principalOf(req), id, false));
});
shopAdminRouter.patch('/admin/shops/:id/agent', ...adminArea, async (req, res) => {
    const { id } = validate(idParam, req.params);
    const { agentId } = validate(shopAgentBody, req.body);
    sendOk(res, await assignShopToAgent(id, agentId, principalOf(req)));
});
shopAdminRouter.get('/admin/shop-price-overrides', ...adminArea, async (_req, res) => {
    sendOk(res, await listShopPriceOverrides());
});
shopAdminRouter.get('/admin/shop-price-targets', ...adminArea, async (req, res) => {
    sendOk(res, await listShopPriceTargets(validate(priceTargetsQuery, req.query).subCategoryId));
});
shopAdminRouter.put('/admin/shop-price-overrides', ...adminArea, async (req, res) => {
    sendOk(res, await saveShopPriceOverride(validate(shopPriceBody, req.body), principalOf(req)));
});
shopAdminRouter.delete('/admin/shop-price-overrides/:id', ...adminArea, async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await deleteShopPriceOverride(id, principalOf(req)));
});
// Reports
shopAdminRouter.get('/admin/shop-reports/summary', ...adminArea, async (req, res) => {
    const q = validate(summaryQuery, req.query);
    const range = period(q);
    if (q.drawId !== undefined && q.game === 'all') {
        throw invalidField('game', 'A drawId belongs to one game: give game digits or kubera');
    }
    const data = await shopSalesSummary({ ...q, ...range }, q.group);
    if (q.format === 'csv') {
        const first = {
            shop: ['Shop', 'Code', 'Region', 'Area'],
            area: ['Area', 'Region'],
            region: ['Region'],
            draw: ['Game', 'Draw', 'Date', 'Time', 'Lottery'],
            day: ['Date'],
            game: ['Game', 'Tier'],
        }[q.group];
        const tier = (r) => (r.oldSystem ? 'Old system (tier not recorded)' : (r.typeName ?? ''));
        return sendCsv(res, `shop-sales-${q.group}-${range.from}-${range.to}`, [...first, 'Bills', 'Tickets', 'Sales', 'Winnings', 'Balance'], data.rows.map((r) => [
            ...{
                shop: () => [r.shopName, r.uniqueName, r.regionName, r.areaName],
                area: () => [r.areaName ?? 'No area', r.regionName],
                region: () => [r.regionName ?? 'No region'],
                draw: () => [r.game, r.drawId, r.drawDate, r.drawTime, r.lottery],
                day: () => [r.drawDate],
                game: () => [r.gameType, tier(r)],
            }[q.group](),
            r.bills,
            r.tickets,
            r.sales,
            r.winnings,
            r.balance,
        ]));
    }
    sendOk(res, { ...range, game: q.game, group: q.group, ...data });
});
shopAdminRouter.get('/admin/shop-reports/tickets', ...adminArea, async (req, res) => {
    const q = validate(ticketsQuery, req.query);
    const range = period(q);
    const csv = q.format === 'csv';
    const { offset, limit } = csv ? { offset: 0, limit: 50000 } : toOffset(q);
    const { rows, total } = await shopTicketLines({ ...q, ...range }, offset, limit);
    if (csv) {
        return sendCsv(res, `shop-tickets-${q.game}-${range.from}-${range.to}`, [
            'Bill',
            'Shop',
            'Draw',
            'Date',
            'Time',
            'Lottery',
            'Game',
            'Position',
            'Number',
            'Count',
            'Amount',
            'Winnings',
            'Result',
            'Sold at',
        ], rows.map((r) => [
            r.billNo,
            r.shopName,
            r.drawId,
            r.drawDate,
            r.drawTime,
            r.lottery,
            r.gameType,
            r.position,
            r.number,
            r.count,
            r.amount,
            r.winnings,
            r.result,
            r.soldAt,
        ]));
    }
    sendOk(res, rows, { ...pageMeta(q, total), ...range });
});
shopAdminRouter.get('/admin/shop-reports/bills', ...adminArea, async (req, res) => {
    const q = validate(billsQuery, req.query);
    const range = period(q);
    const csv = q.format === 'csv';
    const { offset, limit } = csv ? { offset: 0, limit: 50000 } : toOffset(q);
    const { rows, total } = await shopBills({ ...q, ...range }, offset, limit);
    if (csv) {
        return sendCsv(res, `shop-bills-${range.from}-${range.to}`, ['Bill', 'Game', 'Status', 'Shop', 'Draw', 'Total', 'Lines', 'Tickets', 'Reserved at', 'Sold at'], rows.map((r) => [
            r.billNo,
            r.game,
            r.status,
            r.shopName,
            r.drawId,
            r.total,
            r.lines,
            r.tickets,
            r.reservedAt,
            r.soldAt,
        ]));
    }
    sendOk(res, rows, { ...pageMeta(q, total), ...range });
});
//# sourceMappingURL=shop-admin.routes.js.map