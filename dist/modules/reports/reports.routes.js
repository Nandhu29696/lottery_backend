import { Router } from 'express';
import { z } from 'zod';
import { sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { TREND_DAYS } from './dashboard.service.js';
import { ErrorResponse, registry } from '../../docs/openapi.js';
import { authenticate, principalOf, requireRole } from '../../middleware/auth.js';
import { accessOfRequest, adminArea } from '../access/guard.js';
import { adminDashboardFor, agentDashboardFor, digitBidding, kuberaBidding, setHold, toCsv, } from './reports.service.js';
/** /api/v1/admin reports and /api/v1/agent dashboard. */
const drawParam = z.object({ drawId: z.coerce.number().int().positive() });
const filterQuery = z.object({
    agentId: z.coerce.number().int().positive().optional(),
    userId: z.coerce.number().int().positive().optional(),
});
const holdBody = z
    .object({
    position: z.enum(['A', 'B', 'C', 'AB', 'BC', 'AC', 'ABC', 'ABCD']),
    typeId: z.number().int().positive().nullable().default(null),
    count: z.number().int().min(0),
})
    .openapi('HoldRequest');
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
        'Agent dashboard: own customers, commission balance, payouts and daily trend',
        { query: dashboardQuery },
    ],
    [
        'get',
        '/api/v1/admin/draws/{drawId}/bidding',
        'Tickets sold per number/position/tier, with holds',
        { params: drawParam, query: filterQuery },
    ],
    [
        'get',
        '/api/v1/admin/draws/{drawId}/bidding.csv',
        'Bidding report as CSV',
        { params: drawParam, query: filterQuery },
    ],
    [
        'put',
        '/api/v1/admin/draws/{drawId}/holds',
        'Hold tickets of a position/tier (0 removes; max = tickets sold)',
        { params: drawParam, body: { content: { 'application/json': { schema: holdBody } } } },
    ],
    [
        'get',
        '/api/v1/admin/kubera-draws/{drawId}/bidding',
        'Kubera tickets sold per position and number',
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
reportsRouter.get('/agent/dashboard', authenticate, requireRole('agent'), async (req, res) => {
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
reportsRouter.get('/admin/draws/:drawId/bidding.csv', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const report = await digitBidding(drawId, validate(filterQuery, req.query));
    const csv = toCsv(['number', 'position', 'type_id', 'type_name', 'count'], report.lines.map((l) => [l.number, l.position, l.typeId, l.typeName, l.count]));
    res
        .status(200)
        .type('text/csv; charset=utf-8')
        .setHeader('Content-Disposition', `attachment; filename="bidding_draw_${drawId}.csv"`)
        .send(csv);
});
reportsRouter.put('/admin/draws/:drawId/holds', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const body = validate(holdBody, req.body);
    sendOk(res, await setHold(drawId, body.position, body.typeId, body.count, principalOf(req)));
});
reportsRouter.get('/admin/kubera-draws/:drawId/bidding', ...admin, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    sendOk(res, await kuberaBidding(drawId, validate(filterQuery, req.query)));
});
//# sourceMappingURL=reports.routes.js.map