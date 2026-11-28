import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { pageMeta, paginationQuery, toOffset } from '../../common/pagination.js';
import { sendCreated, sendOk } from '../../common/response.js';
import { currentTime, isWithinMinutesBefore, today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { notificationsRepository, supportRepository } from '../../db/repositories/engagement.repository.js';
import { historyRepository } from '../../db/repositories/history.repository.js';
import { digitResultsRepository, KUBERA_POSITIONS, kuberaResultsRepository, } from '../../db/repositories/results.repository.js';
import { digitDrawsRepository } from '../../db/repositories/schedule.repository.js';
import { digitLinesRepository } from '../../db/repositories/tickets.repository.js';
import { registry } from '../../docs/openapi.js';
import { logActivity } from '../../logging/activity.js';
import { authenticate, principalOf, requireRole } from '../../middleware/auth.js';
/**
 * /api/v1 history: my tickets (digits, Kubera), results, notifications, support.
 * Values come from the stored settlement (`winning_amount`), not recomputed —
 * unlike the PHP screens, which multiplied some totals by the count twice.
 */
const dateQuery = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD') });
const historyQuery = z.object({
    subCategoryId: z.coerce.number().int().positive(),
    limit: z.coerce.number().int().min(1).max(100).default(10),
});
const drawParam = z.object({ drawId: z.coerce.number().int().positive() });
const kuberaQuery = paginationQuery.extend({
    scope: z.enum(['all', 'today', 'winning']).default('all'),
});
const supportBody = z.object({ message: z.string().trim().min(1).max(1000) }).openapi('SupportRequest');
for (const [path, summary, secured, request] of [
    ['/api/v1/me/tickets/digits', 'My digit tickets, one entry per draw', true, { query: paginationQuery }],
    [
        '/api/v1/me/tickets/digits/{drawId}',
        'My lines and winnings, with ticket summary and prior result in the final 10 minutes before a draw',
        true,
        { params: drawParam },
    ],
    [
        '/api/v1/me/tickets/kubera',
        'My Kubera lines with status (scope: all, today, winning)',
        true,
        { query: kuberaQuery },
    ],
    ['/api/v1/results/digits', 'Digit results of a day (null number = not declared yet)', false, { query: dateQuery }],
    ['/api/v1/results/kubera', 'Kubera results of a day', false, { query: dateQuery }],
    ['/api/v1/results/digits/history', 'Latest declared results of a lottery', false, { query: historyQuery }],
    ['/api/v1/me/notifications', 'My unread notifications', true, {}],
    ['/api/v1/me/notifications/unread-count', 'Number of unread notifications', true, {}],
]) {
    registry.registerPath({
        method: 'get',
        path,
        tags: [path.includes('/results') ? 'Results' : 'Me'],
        summary,
        ...(secured ? { security: [{ bearerAuth: [] }] } : {}),
        request,
        responses: { 200: { description: 'OK' } },
    });
}
registry.registerPath({
    method: 'post',
    path: '/api/v1/me/notifications/read-all',
    tags: ['Me'],
    summary: 'Mark all my notifications as read',
    security: [{ bearerAuth: [] }],
    responses: { 200: { description: 'OK' } },
});
registry.registerPath({
    method: 'post',
    path: '/api/v1/me/support-requests',
    tags: ['Me'],
    summary: 'Send a message to support',
    security: [{ bearerAuth: [] }],
    request: { body: { content: { 'application/json': { schema: supportBody } } } },
    responses: { 201: { description: 'Created' } },
});
const money2 = (v) => legacyMoney(v).toFixed(2);
export const historyRouter = Router();
// ---------------------------------------------------------------------------
// Public results
// ---------------------------------------------------------------------------
historyRouter.get('/results/digits', async (req, res) => {
    const { date } = validate(dateQuery, req.query);
    const rows = await digitResultsRepository.listByDate(date);
    sendOk(res, rows.map((r) => ({ name: r.name?.trim() ?? null, drawDate: r.date, drawTime: r.time, winningNumber: r.number })));
});
historyRouter.get('/results/kubera', async (req, res) => {
    const { date } = validate(dateQuery, req.query);
    const rows = (await kuberaResultsRepository.listByDate(date));
    sendOk(res, rows.map((r) => ({
        drawId: Number(r.id),
        name: r.name?.trim() ?? null,
        drawDate: r.date,
        drawTime: r.time,
        numbers: r.winning_numbers_a === null
            ? null
            : Object.fromEntries(KUBERA_POSITIONS.map((p) => [p, r[`winning_numbers_${p.toLowerCase()}`]])),
    })));
});
historyRouter.get('/results/digits/history', async (req, res) => {
    const { subCategoryId, limit } = validate(historyQuery, req.query);
    const rows = await digitResultsRepository.listHistory(subCategoryId, limit);
    sendOk(res, rows.map((r) => ({
        drawId: r.draw_id,
        drawDate: r.draw_date,
        drawTime: r.draw_time,
        winningNumber: r.winning_numbers,
    })));
});
// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------
historyRouter.use('/me/tickets', authenticate, requireRole('customer'));
historyRouter.use('/me/notifications', authenticate, requireRole('customer'));
historyRouter.use('/me/support-requests', authenticate, requireRole('customer'));
historyRouter.get('/me/tickets/digits', async (req, res) => {
    const userId = principalOf(req).id;
    const page = validate(paginationQuery, req.query);
    const { offset, limit } = toOffset(page);
    const [rows, total] = await Promise.all([
        historyRepository.myDigitDrawSummaries(userId, offset, limit),
        historyRepository.countMyDigitDraws(userId),
    ]);
    sendOk(res, rows.map((r) => ({
        drawId: r.draw_id,
        subCategoryId: Number(r.sub_category),
        name: r.name?.trim() ?? null,
        drawDate: r.draw_date,
        drawTime: r.draw_time,
        lines: Number(r.line_count),
        tickets: Number(r.ticket_count),
        spent: money2(r.spent),
        winnings: money2(r.winnings),
        winningNumber: r.winning_numbers ?? null,
        status: r.winning_numbers === null ? 'pending' : legacyMoney(r.winnings).greaterThan(0) ? 'won' : 'lost',
    })), pageMeta(page, total));
});
historyRouter.get('/me/tickets/digits/:drawId', async (req, res) => {
    const userId = principalOf(req).id;
    const { drawId } = validate(drawParam, req.params);
    const lines = await digitLinesRepository.listByUserAndDraw(userId, drawId);
    if (!lines.length)
        throw notFound('No tickets for this draw');
    const [draw, result] = await Promise.all([
        digitDrawsRepository.findById(drawId),
        digitResultsRepository.findByDraw(drawId),
    ]);
    const winnings = lines.reduce((sum, l) => sum.plus(legacyMoney(l.winning_amount)), legacyMoney(0));
    const drawAt = draw ? `${draw.draw_date} ${draw.draw_time}` : null;
    const showPreDraw = drawAt !== null && isWithinMinutesBefore(drawAt, 10);
    const previousResult = showPreDraw && draw
        ? (await digitResultsRepository.listHistory(Number(draw.sub_category), 100)).find((candidate) => {
            const candidateTime = `${candidate.draw_date} ${candidate.draw_time}`;
            return candidateTime < `${draw.draw_date} ${draw.draw_time}`;
        })
        : undefined;
    const preDraw = showPreDraw
        ? {
            drawAt: drawAt,
            ticketLines: lines.length,
            tickets: lines.reduce((total, line) => total + Number(line.count), 0),
            spent: lines.reduce((total, line) => total.plus(legacyMoney(line.amount)), legacyMoney(0)).toFixed(2),
            referenceResult: previousResult
                ? {
                    drawDate: previousResult.draw_date,
                    drawTime: previousResult.draw_time,
                    winningNumber: previousResult.winning_numbers,
                }
                : null,
        }
        : null;
    sendOk(res, {
        drawId,
        drawDate: draw?.draw_date ?? null,
        drawTime: draw?.draw_time ?? null,
        drawNo: lines[0]?.draw_no ?? null,
        winningNumber: result?.winning_numbers ?? null,
        totalWinnings: winnings.toFixed(2),
        preDraw,
        lines: lines.map((l) => ({
            id: l.id,
            type: l.game_type,
            position: l.selected_position,
            number: l.number,
            count: l.count,
            unitPrice: money2(l.amount),
            priceId: l['3d_id'] ?? l['4d_id'] ?? null,
            winningAmount: money2(l.winning_amount),
            status: result ? (legacyMoney(l.winning_amount).greaterThan(0) ? 'won' : 'lost') : 'pending',
        })),
    });
});
historyRouter.get('/me/tickets/kubera', async (req, res) => {
    const userId = principalOf(req).id;
    const query = validate(kuberaQuery, req.query);
    const { offset, limit } = toOffset(query);
    const rows = await historyRepository.kuberaLines(userId, today(), currentTime(), { winningOnly: query.scope === 'winning', date: query.scope === 'today' ? today() : undefined }, offset, limit);
    sendOk(res, rows.map((r) => ({
        id: r.id,
        drawId: Number(r.game_id),
        drawDate: r.draw_date,
        drawTime: r.draw_time,
        position: r.selected_position,
        number: r.number,
        count: r.count,
        amount: money2(r.amount),
        winningAmount: money2(r.winning_amount),
        status: String(r.status).toLowerCase(),
        purchasedAt: r.created_at,
    })), { page: query.page, limit: query.limit });
});
historyRouter.get('/me/notifications', async (req, res) => {
    const rows = await notificationsRepository.listUnread(principalOf(req).id);
    sendOk(res, rows.map((n) => ({ id: n.id, title: n.title, message: n.message, sentAt: n.sent_date })));
});
historyRouter.get('/me/notifications/unread-count', async (req, res) => {
    sendOk(res, { count: await notificationsRepository.countUnread(principalOf(req).id) });
});
historyRouter.post('/me/notifications/read-all', async (req, res) => {
    sendOk(res, { updated: await notificationsRepository.markAllRead(principalOf(req).id) });
});
historyRouter.post('/me/support-requests', async (req, res) => {
    const userId = principalOf(req).id;
    const { message } = validate(supportBody, req.body);
    const id = await supportRepository.create(userId, message);
    logActivity({
        action: 'support.request',
        actor: { type: 'customer', id: userId },
        entity: { type: 'support_requests', id },
    });
    sendCreated(res, { id });
});
//# sourceMappingURL=history.routes.js.map