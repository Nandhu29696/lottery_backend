import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { cache } from '../../src/common/cache.js';
import { fixedClock, setClock } from '../../src/common/time.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import type { PublicGameResults } from '../../src/modules/public-results/public-results.service.js';

/** Public results API against the imported dump (read only). */
const app = createApp();
const database = await pingDatabase();
const get = (path: string) => request(app).get(`/api/v1/public${path}`);
const at = (time: string) => {
  setClock(fixedClock(time));
  cache.clear();
};

afterEach(() => setClock(null));
afterAll(() => db.destroy());

describe('public results: dates', () => {
  it('refuses future, too old and malformed dates', async () => {
    at('2026-10-30 12:00:00');
    for (const date of ['2026-10-31', '2011-10-29', '2026-02-30', 'bad'])
      expect((await get(`/results?date=${date}`)).status, date).toBe(422);
  });
});

describe.skipIf(!database.ok)('public results: data', () => {
  it('lists games without sign-in, for any website', async () => {
    const res = await get('/games').set('Origin', 'https://results.example');
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(res.body.data).toEqual(
      expect.arrayContaining([
        { id: 2, name: 'Kubera Win Win', type: 'kubera' },
        { id: 8, name: 'shurabi lottery', type: 'digits' },
      ]),
    );
  });

  it('returns every digit game of a day with only public fields', async () => {
    at('2026-10-30 12:00:00');
    const res = await get('/results?date=2026-07-31');
    expect(res.body.meta).toEqual({
      date: '2026-07-31',
      today: '2026-10-30',
      minDate: '2011-10-30',
      now: '2026-10-30T12:00:00.000+05:30',
    });
    const digits = (res.body.data as PublicGameResults[]).filter((g) => g.type === 'digits');
    expect(digits.map((g) => [g.id, g.draws.length])).toEqual([
      [6, 1],
      [7, 3],
      [8, 5],
    ]);
    for (const draw of digits.flatMap((g) => g.draws)) {
      expect(Object.keys(draw).sort()).toEqual(['drawTime', 'number', 'positions']);
      expect(draw.number).toMatch(/^\d{4}$/);
    }
  });

  it('gives null for a draw that is not declared, and filters by game', async () => {
    at('2026-10-30 12:00:00');
    const res = await get('/results?date=2026-10-22&gameId=7');
    expect(res.body.data).toHaveLength(1);
    const numbers = (res.body.data[0] as PublicGameResults).draws.map((d) => d.number);
    expect(numbers.filter((n) => n === null)).toHaveLength(2);
  });

  it('returns Kubera results by position', async () => {
    at('2026-10-30 12:00:00');
    const res = await get('/results?date=2025-10-25&gameId=2');
    const draw = (res.body.data[0] as PublicGameResults).draws.find((d) => d.drawTime === '13:17:00');
    expect(draw?.number).toBeNull();
    expect(draw?.positions).toMatchObject({ A: '6', B: '1' });
    expect(Object.keys(draw?.positions ?? {})).toHaveLength(10);
  });

  it('returns a week or month of one game by day', async () => {
    at('2026-10-30 12:00:00');
    const month = await get('/chart?gameId=8&period=month&date=2026-07-31');
    expect(month.body.meta).toMatchObject({ from: '2026-07-01', to: '2026-07-31' });
    const last = month.body.data.at(-1);
    expect(last.date).toBe('2026-07-31');
    expect(last.draws.map((d: { number: string }) => d.number)).toEqual(['6611', '9753', '8935', '5418', '0283']);

    const week = await get('/chart?gameId=2&period=week&date=2025-10-25');
    expect(week.body.meta).toMatchObject({ from: '2025-10-20', to: '2025-10-26' });
    const day = week.body.data.find((d: { date: string }) => d.date === '2025-10-25');
    expect(day.draws).toHaveLength(21);
    expect(day.draws.find((d: { drawTime: string }) => d.drawTime === '13:17:00').positions).toMatchObject({ A: '6' });
  });

  it('keeps the running month up to today and never lets it be stored', async () => {
    at('2026-10-29 12:00:00');
    const res = await get('/chart?gameId=8&period=month');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data.at(-1).date <= '2026-10-29').toBe(true);
    expect((await get('/chart?gameId=999999&period=month')).body.data).toEqual([]);
    expect((await get('/chart?gameId=8&period=year')).status).toBe(422);
    expect((await get('/chart?gameId=8&period=week&date=2026-10-30')).status).toBe(422);
  });

  it('answers the oldest allowed date, and today by default', async () => {
    at('2026-10-30 12:00:00');
    expect((await get('/results?date=2011-10-30')).body.data).toEqual([]);
    expect((await get('/results')).body.meta.date).toBe('2026-10-30');
  });
});
