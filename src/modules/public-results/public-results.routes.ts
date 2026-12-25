import cors from 'cors';
import { Router } from 'express';
import { z } from 'zod';
import { sendOk } from '../../common/response.js';
import { today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { registry } from '../../docs/openapi.js';
import {
  earliestPublicDate,
  listPublicGames,
  PUBLIC_RESULTS_YEARS,
  publicResultsMaxAge,
  resultsOfDate,
} from './public-results.service.js';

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

export const publicResultsRouter = Router();

// Public data, read without cookies or tokens: any website may read it (no CORS_ORIGINS entry needed).
publicResultsRouter.use('/public', cors({ origin: '*', methods: ['GET'] }));

publicResultsRouter.get('/public/games', async (_req, res) => {
  const games = await listPublicGames();
  res.set('Cache-Control', 'public, max-age=300');
  sendOk(res, games);
});

publicResultsRouter.get('/public/results', async (req, res) => {
  const [minDate, maxDate] = [earliestPublicDate(), today()];
  const { date = maxDate, gameId } = validate(
    resultsQuery.refine((q) => !q.date || (q.date >= minDate && q.date <= maxDate), {
      path: ['date'],
      message: `Use a date from ${minDate} to ${maxDate}`,
    }),
    req.query,
  );
  const games = await resultsOfDate(date);
  res.set('Cache-Control', `public, max-age=${publicResultsMaxAge(date)}`);
  sendOk(res, gameId ? games.filter((g) => g.id === gameId) : games, { date, today: maxDate, minDate });
});
