import cors from 'cors';
import { Router } from 'express';
import { z } from 'zod';
import { sendOk } from '../../common/response.js';
import { now, today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { registry } from '../../docs/openapi.js';
import { chartOf, chartRange, earliestPublicDate, listPublicGames, PUBLIC_RESULTS_YEARS, publicResultsMaxAge, resultsOfDate, } from './public-results.service.js';
/**
 * /api/v1/public — results only, for the public results websites (Sri Lakshmi, Poorna).
 * No sign-in; nothing but game names, draw times and declared numbers leaves the server.
 */
const resultsQuery = z.object({
    date: z.iso
        .date('Use YYYY-MM-DD')
        .optional()
        .openapi({ description: 'India date; default today', example: '2026-10-22' }),
    gameId: z.coerce.number().int().positive().optional().openapi({ description: 'Only this game' }),
});
const chartQuery = z.object({
    gameId: z.coerce.number().int().positive().openapi({ example: 8 }),
    period: z.enum(['week', 'month']).openapi({ description: 'Week = Monday to Sunday' }),
    date: z.iso
        .date('Use YYYY-MM-DD')
        .optional()
        .openapi({ description: 'Any India date in the week or month; default today', example: '2026-07-31' }),
});
registry.registerPath({
    method: 'get',
    path: '/api/v1/public/games',
    tags: ['Public results'],
    summary: 'Games that have results (digit and Kubera lotteries)',
    responses: { 200: { description: 'OK' } },
});
registry.registerPath({
    method: 'get',
    path: '/api/v1/public/results',
    tags: ['Public results'],
    summary: `Results of every game on a day, up to ${PUBLIC_RESULTS_YEARS} years back (null = not declared)`,
    request: { query: resultsQuery },
    responses: { 200: { description: 'OK' }, 422: { description: 'Date in the future or too old' } },
});
registry.registerPath({
    method: 'get',
    path: '/api/v1/public/chart',
    tags: ['Public results'],
    summary: 'Results of one game for a week or month, by day (null = not declared)',
    request: { query: chartQuery },
    responses: { 200: { description: 'OK' }, 422: { description: 'Date in the future or too old' } },
});
export const publicResultsRouter = Router();
// Public data, read without cookies or tokens: any website may read it (no CORS_ORIGINS entry needed).
publicResultsRouter.use('/public', cors({ origin: '*', methods: ['GET'] }));
/** The date asked for (default today), refused when in the future or too old. */
function checkedDate(date = today()) {
    const [minDate, maxDate] = [earliestPublicDate(), today()];
    return validate(z.object({
        date: z.string().refine((d) => d >= minDate && d <= maxDate, `Use a date from ${minDate} to ${maxDate}`),
    }), { date }).date;
}
/** `now` lets the websites count down to a draw whatever the visitor's own clock says. */
const clockMeta = () => ({ today: today(), minDate: earliestPublicDate(), now: now().toISO() });
/** Never stored while today is included: a stored answer would carry an old `now` and miss a new result. */
const cacheControl = (lastDate) => lastDate >= today() ? 'no-store' : `public, max-age=${publicResultsMaxAge(lastDate)}`;
publicResultsRouter.get('/public/games', async (_req, res) => {
    const games = await listPublicGames();
    res.set('Cache-Control', 'public, max-age=300');
    sendOk(res, games);
});
publicResultsRouter.get('/public/results', async (req, res) => {
    const { gameId, ...query } = validate(resultsQuery, req.query);
    const date = checkedDate(query.date);
    const games = await resultsOfDate(date);
    res.set('Cache-Control', cacheControl(date));
    sendOk(res, gameId ? games.filter((g) => g.id === gameId) : games, { date, ...clockMeta() });
});
publicResultsRouter.get('/public/chart', async (req, res) => {
    const { gameId, period, ...query } = validate(chartQuery, req.query);
    const { from, to } = chartRange(period, checkedDate(query.date));
    const days = await chartOf(gameId, from, to);
    res.set('Cache-Control', cacheControl(to));
    sendOk(res, days, { from, to, ...clockMeta() });
});
//# sourceMappingURL=public-results.routes.js.map