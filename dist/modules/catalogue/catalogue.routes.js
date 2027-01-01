import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../../common/errors.js';
import { sendOk } from '../../common/response.js';
import { currentDateTime } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { CATEGORY, categoriesRepository } from '../../db/repositories/catalogue.repository.js';
import { ErrorResponse, registry } from '../../docs/openapi.js';
import { authenticate, principalOf } from '../../middleware/auth.js';
import { unavailableNumbers } from '../limits/number-rules.service.js';
import { bookingWindow, listActiveDigitGames, listBookableDigitGames, listDigitDrawTimings, } from './digit-games.service.js';
import { findActiveKuberaGame, kuberaBookingWindow } from './kubera-games.service.js';
import { agentIdForPrincipal } from './pricing-scope.js';
import { getStateLotteryDraws, listStateLotteryGames } from './state-lottery.service.js';
/**
 * /api/v1 catalogue: categories, digit games, Kubera, state lottery.
 * Customer prices use their referring agent; agent catalogue results use the agent's own pricing scope.
 */
const tierSchema = z.object({
    priceId: z.number(),
    name: z.string(),
    ticketPrice: z.string(),
    winAmounts: z.record(z.string(), z.string()),
});
const bookingSchema = z.object({
    opensAt: z.string().openapi({ example: '2026-11-05 15:15:00' }),
    closesAt: z.string().openapi({ example: '2026-11-06 15:00:00' }),
    open: z.boolean(),
});
const digitGameSchema = z
    .object({
    drawId: z.number(),
    subCategoryId: z.number(),
    name: z.string().nullable(),
    drawDate: z.string(),
    drawTime: z.string(),
    booking: bookingSchema,
    prices: z.object({
        oneD: z.object({ ticketPrice: z.string(), winAmount: z.string() }),
        twoD: z.object({ ticketPrice: z.string(), winAmount: z.string() }),
        threeD: z.array(tierSchema),
        fourD: z.array(tierSchema),
    }),
})
    .openapi('DigitGame');
const drawSchema = z
    .object({ drawId: z.number(), drawDate: z.string(), drawTime: z.string(), booking: bookingSchema })
    .openapi('DigitDraw');
const kuberaGameSchema = z
    .object({
    drawId: z.number(),
    subCategoryId: z.number(),
    drawDate: z.string(),
    drawTime: z.string(),
    booking: bookingSchema,
    positions: z.array(z.string()),
    ticketPrice: z.string(),
    winAmount: z.string(),
})
    .openapi('KuberaGame');
const categoryQuery = z.object({ category: z.enum(['digits', 'state', 'kubera']).default('digits') });
const subCategoryParam = z.object({ subCategoryId: z.coerce.number().int().positive() });
const envelope = (data) => z.object({ success: z.literal(true), data });
const json = (schema) => ({ content: { 'application/json': { schema } } });
const authErrors = { 401: { description: 'Not authenticated', ...json(ErrorResponse) } };
registry.registerPath({
    method: 'get',
    path: '/api/v1/categories',
    tags: ['Catalogue'],
    summary: 'Game sub-categories (e.g. Kerala / Dear / Shurabi lottery)',
    request: { query: categoryQuery },
    responses: {
        200: {
            description: 'Sub-categories',
            ...json(envelope(z.array(z.object({ id: z.number(), name: z.string() })))),
        },
    },
});
registry.registerPath({
    method: 'get',
    path: '/api/v1/digit-games',
    tags: ['Catalogue'],
    summary: 'Customer active draws or agent booking-open draws, with caller prices',
    security: [{ bearerAuth: [] }],
    responses: {
        200: { description: 'Role-appropriate digit games', ...json(envelope(z.array(digitGameSchema))) },
        ...authErrors,
    },
});
registry.registerPath({
    method: 'get',
    path: '/api/v1/digit-games/{subCategoryId}/draws',
    tags: ['Catalogue'],
    summary: 'Draw timings offered for booking in a sub-category',
    security: [{ bearerAuth: [] }],
    request: { params: subCategoryParam },
    responses: { 200: { description: 'Draws', ...json(envelope(z.array(drawSchema))) }, ...authErrors },
});
const blockedNumbersQuery = z.object({ drawId: z.coerce.number().int().positive().optional() });
registry.registerPath({
    method: 'get',
    path: '/api/v1/digit-games/{subCategoryId}/blocked-numbers',
    tags: ['Catalogue'],
    summary: 'Numbers the app must not accept while typing: blocked, and (with drawId) full for that draw',
    security: [{ bearerAuth: [] }],
    request: { params: subCategoryParam, query: blockedNumbersQuery },
    responses: { 200: { description: 'blocked and full: lists of { type, position, number }' }, ...authErrors },
});
registry.registerPath({
    method: 'get',
    path: '/api/v1/kubera-games/active',
    tags: ['Catalogue'],
    summary: 'Next Kubera draw open for booking (null when none)',
    security: [{ bearerAuth: [] }],
    responses: { 200: { description: 'Active draw', ...json(envelope(kuberaGameSchema.nullable())) }, ...authErrors },
});
registry.registerPath({
    method: 'get',
    path: '/api/v1/state-lotteries',
    tags: ['Catalogue'],
    summary: 'State lotteries with upcoming draws (product currently dormant)',
    security: [{ bearerAuth: [] }],
    responses: { 200: { description: 'State lotteries' }, ...authErrors },
});
registry.registerPath({
    method: 'get',
    path: '/api/v1/state-lotteries/{subCategoryId}/draws',
    tags: ['Catalogue'],
    summary: 'Upcoming state lottery draws of a sub-category',
    security: [{ bearerAuth: [] }],
    request: { params: subCategoryParam },
    responses: {
        200: { description: 'Draws' },
        404: { description: 'Unknown sub-category', ...json(ErrorResponse) },
        ...authErrors,
    },
});
const withState = (window) => {
    const now = currentDateTime();
    return { ...window, open: now >= window.opensAt && now <= window.closesAt };
};
const withBooking = (draw) => withState(bookingWindow(draw));
export const catalogueRouter = Router();
catalogueRouter.get('/categories', async (req, res) => {
    const { category } = validate(categoryQuery, req.query);
    const code = { digits: CATEGORY.DIGITS, state: CATEGORY.STATE, kubera: CATEGORY.KUBERA }[category];
    const rows = await categoriesRepository.listByCategory(code);
    sendOk(res, rows.map((r) => ({ id: r.id, name: r.sub_category.trim() })));
});
catalogueRouter.get('/digit-games', authenticate, async (req, res) => {
    const principal = principalOf(req);
    const agentId = await agentIdForPrincipal(principal);
    const games = principal.type === 'agent' ? await listBookableDigitGames(agentId) : await listActiveDigitGames(agentId);
    sendOk(res, games.map((g) => ({
        drawId: g.drawId,
        subCategoryId: Number(g.subCategoryId),
        name: g.name?.trim() ?? null,
        drawDate: g.drawDate,
        drawTime: g.drawTime,
        booking: withBooking(g),
        prices: { oneD: g.oneD, twoD: g.twoD, threeD: g.threeD, fourD: g.fourD },
    })));
});
catalogueRouter.get('/digit-games/:subCategoryId/draws', authenticate, async (req, res) => {
    const { subCategoryId } = validate(subCategoryParam, req.params);
    const draws = await listDigitDrawTimings(subCategoryId);
    sendOk(res, draws.map((d) => ({ drawId: d.drawId, drawDate: d.drawDate, drawTime: d.drawTime, booking: withBooking(d) })));
});
catalogueRouter.get('/digit-games/:subCategoryId/blocked-numbers', authenticate, async (req, res) => {
    const { subCategoryId } = validate(subCategoryParam, req.params);
    sendOk(res, await unavailableNumbers(subCategoryId, validate(blockedNumbersQuery, req.query).drawId));
});
catalogueRouter.get('/kubera-games/active', authenticate, async (req, res) => {
    const game = await findActiveKuberaGame(await agentIdForPrincipal(principalOf(req)));
    if (!game) {
        sendOk(res, null);
        return;
    }
    const d = game.draw;
    sendOk(res, {
        drawId: d.id,
        subCategoryId: Number(d.sub_category),
        drawDate: d.draw_date,
        drawTime: d.draw_time,
        booking: withState(kuberaBookingWindow({ drawDate: d.draw_date, endTime: d.end_time })),
        positions: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'],
        ticketPrice: game.priceAmount,
        winAmount: game.winAmount,
    });
});
catalogueRouter.get('/state-lotteries', authenticate, async (_req, res) => {
    const rows = await listStateLotteryGames();
    sendOk(res, rows.map((g) => ({
        id: g.id,
        subCategoryId: Number(g.category),
        name: g.sub_category,
        minimumStake: g.min_bit_amount,
        maximumStake: { oneD: g.max_bit_1d, twoD: g.max_bit_2d, threeD: g.max_bit_3d, fourD: g.max_bit_4d },
    })));
});
catalogueRouter.get('/state-lotteries/:subCategoryId/draws', authenticate, async (req, res) => {
    const { subCategoryId } = validate(subCategoryParam, req.params);
    const result = await getStateLotteryDraws(subCategoryId);
    if (!result)
        throw notFound('Unknown state lottery');
    sendOk(res, result.upcoming.map((d) => ({ drawId: d.id, drawDate: d.draw_date, drawTime: d.draw_time })));
});
//# sourceMappingURL=catalogue.routes.js.map