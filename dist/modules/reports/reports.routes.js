import { Router } from 'express';
import { z } from 'zod';
import { sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { TREND_DAYS } from './dashboard.service.js';
import { ErrorResponse, registry } from '../../docs/openapi.js';
import { principalOf } from '../../middleware/auth.js';
import { agentOnly } from '../admin/admin-common.js';
import { accessOfRequest, adminArea } from '../access/guard.js';
import { adminDashboardFor, agentDashboardFor, kuberaBidding } from './reports.service.js';
import { digitBiddingCsv, kuberaBiddingCsv, lotteryName } from './report-csv.js';
import { checkWinning, digitBidding, extraTickets, extraTicketsFile, HOLD_POSITIONS, holdTicketsCsv, holdTicketsView, setAllHolds, HOLD_GROUPS, setHold, setNumberHold, } from './holds.service.js';
/** /api/v1/admin reports and /api/v1/agent dashboard. */
const drawParam = z.object({ drawId: z.coerce.number().int().positive() });
const filterQuery = z.object({
    agentId: z.coerce.number().int().positive().optional(),
    userId: z.coerce.number().int().positive().optional(),
});
const holdBody = z
    .object({
    position: z.enum(HOLD_POSITIONS),
    typeId: z.number().int().positive().nullable().default(null),
    count: z.number().int().min(0),
})
    .openapi('HoldRequest');
/** Owner 2026-12-13: the same hold on every position and tier of the draw (0 removes them all). */
const allHoldsBody = z
    .object({
    count: z.number().int().min(0),
    /** owner 2026-12-14: the game group the hold is for; other groups are never touched */
    game: z.enum(HOLD_GROUPS, { error: 'Choose the game: 1D, 2D or 3D4D' }),
})
    .openapi('AllHoldsRequest');
/** Owner 2026-12-11: one number's own hold (replaces the position hold); null removes it. */
const numberHoldBody = z
    .object({
    position: z.enum(HOLD_POSITIONS),
    typeId: z.number().int().positive().nullable().default(null),
    number: z.string().regex(/^\d{1,4}$/, 'Enter the number (1 to 4 digits)'),
    count: z.number().int().min(0).nullable(),
})
    .openapi('NumberHoldRequest');
const checkWinningQuery = z.object({
    number: z.string().regex(/^\d{4}$/, 'Enter the 4-digit winning number'),
});
const holdTicketsQuery = z.object({
    subCategoryId: z.coerce.number().int().positive().optional(),
    drawId: z.coerce.number().int().positive().optional(),
});
/** Phase A4: days of the daily trend on the dashboards (7–90, default 14). */
const dashboardQuery = z.object({
    days: z.coerce.number().int().min(TREND_DAYS.min).max(TREND_DAYS.max).default(TREND_DAYS.default),
});
const secured = { security: [{ bearerAuth: [] }] };
const errors = { 403: { description: 'Not allowed', content: { 'application/json': { schema: ErrorResponse } } } };
for (const [method, path, summary, request] of [
    [
        'get',
        '/api/v1/admin/dashboard',
        'Dashboard of my role: operations / finance / approvals sections by permission, today’s draws and the daily trend (super admin also gets the original flat fields)',
        { query: dashboardQuery },
    ],
    [
        'get',
        '/api/v1/agent/dashboard',
        'Agent dashboard: own customers (and new this week / month), commission balance, payouts, commission per draw and daily trend',
        { query: dashboardQuery },
    ],
    [
        'get',
        '/api/v1/admin/draws/{drawId}/bidding',
        'Tickets sold per number/position/tier (customer + shop tickets), with the hold, held and extra per number (holds only on Kerala and Dear; no hold on a position = no extra)',
        { params: drawParam, query: filterQuery },
    ],
    [
        'get',
        '/api/v1/admin/draws/{drawId}/bidding.csv',
        'Bidding as the PHP CSV (bidding_<lottery>_<date>_<time>.csv): one board per position and 3D / 4D type',
        { params: drawParam, query: filterQuery },
    ],
    [
        'put',
        '/api/v1/admin/draws/{drawId}/holds',
        'Set this draw’s hold per number for a position/tier (0 removes it; no limit, can be set before sales)',
        { params: drawParam, body: { content: { 'application/json': { schema: holdBody } } } },
    ],
    [
        'put',
        '/api/v1/admin/draws/{drawId}/holds/all',
        'Set the same hold on every position of ONE game of this draw: 1D A/B/C, 2D AB/BC/AC, or 3D4D (every 3D / 4D tier); 0 removes that game’s holds; other games and number holds are kept',
        { params: drawParam, body: { content: { 'application/json': { schema: allHoldsBody } } } },
    ],
    [
        'put',
        '/api/v1/admin/draws/{drawId}/number-holds',
        'Set one number’s own hold for this draw and position/tier: replaces the position hold for that number; 0 keeps nothing (all extra); null removes it',
        { params: drawParam, body: { content: { 'application/json': { schema: numberHoldBody } } } },
    ],
    [
        'get',
        '/api/v1/admin/draws/{drawId}/extra-tickets',
        'Tickets sold beyond the hold, per number, position and tier (PHP Extra Tickets)',
        { params: drawParam },
    ],
    [
        'get',
        '/api/v1/admin/draws/{drawId}/extra-tickets.csv',
        'Extra tickets as the PHP CSV (extra_tickets_<date>_<time>.csv)',
        { params: drawParam },
    ],
    [
        'get',
        '/api/v1/admin/draws/{drawId}/check-winning',
        'What the draw would pay if this 4-digit number won, per game/tier, split into held and extra (PHP Check Winning)',
        { params: drawParam, query: checkWinningQuery },
    ],
    [
        'get',
        '/api/v1/admin/hold-tickets',
        'Hold Tickets screen: lotteries that use holds, recent draws, and per draw the held tickets per number, position and tier (no date needed: opens on the current draw)',
        { query: holdTicketsQuery },
    ],
    [
        'get',
        '/api/v1/admin/draws/{drawId}/hold-tickets.csv',
        'Held tickets as the PHP CSV (hold_tickets_<date>_<time>.csv)',
        { params: drawParam },
    ],
    [
        'get',
        '/api/v1/admin/kubera-draws/{drawId}/bidding',
        'Kubera tickets sold per position and number',
        { params: drawParam, query: filterQuery },
    ],
    [
        'get',
        '/api/v1/admin/kubera-draws/{drawId}/bidding.csv',
        'Kubera bidding as the PHP CSV (bidding_<lottery>_<date>_<time>.csv)',
        { params: drawParam, query: filterQuery },
    ],
]) {
    registry.registerPath({
        method,
        path,
        tags: ['Admin: reports'],
        summary,
        ...secured,
        request,
        responses: { 200: { description: 'OK' }, ...errors },
    });
}
export const reportsRouter = Router();
reportsRouter.get('/agent/dashboard', ...agentOnly, async (req, res) => {
    const { days } = validate(dashboardQuery, req.query);
    sendOk(res, await agentDashboardFor(principalOf(req).id, days));
});
const admin = adminArea;
reportsRouter.get('/admin/dashboard', ...admin, async (req, res) => {
    const { days } = validate(dashboardQuery, req.query);
    sendOk(res, await adminDashboardFor(accessOfRequest(req), days));
});
reportsRouter.get('/admin/draws/:drawId/bidding', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    sendOk(res, await digitBidding(drawId, validate(filterQuery, req.query)));
});
/** Owner 2026-12-14: the bidding files follow the PHP layout (report-csv.ts). */
function sendCsvFile(res, file) {
    res.status(200).type('text/csv; charset=utf-8').attachment(file.fileName).send(file.csv);
}
reportsRouter.get('/admin/draws/:drawId/bidding.csv', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const report = await digitBidding(drawId, validate(filterQuery, req.query));
    const draw = { drawDate: String(report.draw.drawDate), drawTime: String(report.draw.drawTime) };
    sendCsvFile(res, digitBiddingCsv(await lotteryName(report.draw.subCategoryId), draw, report.lines));
});
reportsRouter.get('/admin/kubera-draws/:drawId/bidding.csv', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const report = await kuberaBidding(drawId, validate(filterQuery, req.query));
    const draw = { drawDate: String(report.draw.drawDate), drawTime: String(report.draw.drawTime) };
    sendCsvFile(res, kuberaBiddingCsv(await lotteryName(report.draw.subCategoryId), draw, report.lines));
});
reportsRouter.put('/admin/draws/:drawId/holds', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const body = validate(holdBody, req.body);
    sendOk(res, await setHold(drawId, body.position, body.typeId, body.count, principalOf(req)));
});
reportsRouter.put('/admin/draws/:drawId/holds/all', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const body = validate(allHoldsBody, req.body);
    sendOk(res, await setAllHolds(drawId, body.count, body.game, principalOf(req)));
});
reportsRouter.put('/admin/draws/:drawId/number-holds', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    sendOk(res, await setNumberHold(drawId, validate(numberHoldBody, req.body), principalOf(req)));
});
reportsRouter.get('/admin/draws/:drawId/extra-tickets', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    sendOk(res, await extraTickets(drawId));
});
reportsRouter.get('/admin/draws/:drawId/extra-tickets.csv', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const file = await extraTicketsFile(drawId);
    res
        .status(200)
        .type('text/csv; charset=utf-8')
        .setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`)
        .send(file.csv);
});
reportsRouter.get('/admin/draws/:drawId/check-winning', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const { number } = validate(checkWinningQuery, req.query);
    sendOk(res, await checkWinning(drawId, number));
});
reportsRouter.get('/admin/hold-tickets', ...admin, async (req, res) => {
    sendOk(res, await holdTicketsView(validate(holdTicketsQuery, req.query)));
});
reportsRouter.get('/admin/draws/:drawId/hold-tickets.csv', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const { fileName, csv } = await holdTicketsCsv(drawId);
    res
        .status(200)
        .type('text/csv; charset=utf-8')
        .setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
        .send(csv);
});
reportsRouter.get('/admin/kubera-draws/:drawId/bidding', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    sendOk(res, await kuberaBidding(drawId, validate(filterQuery, req.query)));
});
//# sourceMappingURL=reports.routes.js.map