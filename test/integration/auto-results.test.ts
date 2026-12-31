import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { fixedClock, setClock } from '../../src/common/time.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';
import { autoDeclareDue } from '../../src/modules/results/auto-results.service.js';

/**
 * Owner 2026-12-14: automatic results after sales close, for server-drawn
 * lotteries only, and no result (automatic or by staff) before sales close.
 * Works on its own draws dated 2001-01-05 (no tickets) and removes them, their
 * results, settlements and the settings afterwards; the source of the test digit
 * lottery is switched for the run and restored.
 */

const app = createApp();
const database = await pingDatabase();
const DAY = '2001-01-05';
const t = { admin: '', manager: '' };
const ids = { closed: 0, salesOpen: 0, oddWindow: 0, kubera: 0 };
let digitSourceBefore: Record<string, unknown> | undefined;
let kuberaSourceBefore: Record<string, unknown> | undefined;
const SETTINGS = ['results.auto.digits.7', 'results.auto.kubera.2'];

const api = (method: 'get' | 'post' | 'put', url: string, token = t.admin) =>
  request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

async function cleanup() {
  const digit = (await db('lotterygames').where({ draw_date: DAY, sub_category: '7' }).pluck('id')) as number[];
  const kubera = (await db('kubera_lotterygames').where({ draw_date: DAY, sub_category: '2' }).pluck('id')) as number[];
  for (const [kind, list, results, table] of [
    ['digits', digit, 'draw_results', 'lotterygames'],
    ['kubera', kubera, 'kubera_draw_results', 'kubera_lotterygames'],
  ] as const) {
    if (!list.length) continue;
    await db('api_result_draws').where('draw_kind', kind).whereIn('draw_id', list).delete();
    await db(results).whereIn('game_name', list.map(String)).delete();
    const settlements = (await db('api_settlements')
      .where('draw_kind', kind)
      .whereIn('draw_id', list)
      .pluck('id')) as number[];
    if (settlements.length) {
      await db('api_settlement_credits').whereIn('settlement_id', settlements).delete();
      await db('api_settlements').whereIn('id', settlements).delete();
    }
    await db(table).whereIn('id', list).delete();
  }
}

describe.skipIf(!database.ok)('automatic results after sales close', () => {
  beforeAll(async () => {
    await cleanup();
    await db('api_settings').whereIn('key', SETTINGS).delete();
    t.admin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    t.manager = (await issueTokens({ type: 'admin', id: 2, role: 'admin' })).accessToken;
    digitSourceBefore = await db('api_result_sources').where({ draw_kind: 'digits', sub_category_id: 7 }).first();
    kuberaSourceBefore = await db('api_result_sources').where({ draw_kind: 'kubera', sub_category_id: 2 }).first();
    const draw = (times: { start_time: string; end_time: string; draw_time: string }) =>
      db('lotterygames')
        .insert({ category: '1', sub_category: '7', draw_date: DAY, created_at: '2001-01-01 00:00:00', ...times })
        .then(([id]) => Number(id));
    ids.closed = await draw({ start_time: '08:00:00', end_time: '12:55:00', draw_time: '13:05:00' });
    ids.salesOpen = await draw({ start_time: '08:00:00', end_time: '18:55:00', draw_time: '19:05:00' });
    // a malformed window (draw time before sales close): still nothing before sales close
    ids.oddWindow = await draw({ start_time: '08:00:00', end_time: '13:30:00', draw_time: '13:05:00' });
    ids.kubera = Number(
      (
        await db('kubera_lotterygames').insert({
          category: '3',
          sub_category: '2',
          draw_date: DAY,
          start_time: '10:00:00',
          end_time: '10:17:00',
          draw_time: '10:20:00',
          created_at: '2001-01-01 00:00:00',
        })
      )[0],
    );
  });

  afterEach(() => setClock(null));

  afterAll(async () => {
    setClock(null);
    await cleanup();
    await db('api_settings').whereIn('key', SETTINGS).delete();
    await db('api_result_sources').where({ draw_kind: 'digits', sub_category_id: 7 }).delete();
    if (digitSourceBefore) await db('api_result_sources').insert(digitSourceBefore);
    await db('api_result_sources').where({ draw_kind: 'kubera', sub_category_id: 2 }).delete();
    if (kuberaSourceBefore) await db('api_result_sources').insert(kuberaSourceBefore);
  });

  it('is only for server-drawn lotteries and only the super admin switches it', async () => {
    const official = await api('put', '/admin/result-sources/digits/7').send({ source: 'official', autoDeclare: true });
    expect(official.status).toBe(422);
    expect(
      (await api('put', '/admin/result-sources/digits/7', t.manager).send({ source: 'random', autoDeclare: true }))
        .status,
    ).toBe(403);
    const on = await api('put', '/admin/result-sources/digits/7').send({ source: 'random', autoDeclare: true });
    expect(on.status).toBe(200);
    expect(on.body.data).toMatchObject({ source: 'random', autoDeclare: true });
    expect(
      (await api('put', '/admin/result-sources/kubera/2').send({ source: 'random', autoDeclare: true })).status,
    ).toBe(200);
    const listed = (await api('get', '/admin/result-sources')).body.data as {
      kind: string;
      subCategoryId: number;
      autoDeclare: boolean;
    }[];
    expect(listed.find((r) => r.kind === 'digits' && r.subCategoryId === 7)?.autoDeclare).toBe(true);
    expect(await db('api_audit_log').where({ action: 'result.auto_declare.on', entity_id: '7' }).first()).toBeTruthy();
  });

  it('never declares or draws before sales close', async () => {
    setClock(fixedClock(`${DAY} 13:10:00`)); // after the odd draw's draw time, before its sales close
    const declare = await api('post', `/admin/draws/${ids.oddWindow}/result`).send({ winningNumber: '1234' });
    expect(declare.status).toBe(409);
    expect(declare.body.error.code).toBe('SALES_OPEN');
    const drawn = await api('post', `/admin/draws/${ids.oddWindow}/result/random-draw`);
    expect(drawn.status).toBe(409);
    expect(drawn.body.error.code).toBe('SALES_OPEN');

    setClock(fixedClock(`${DAY} 10:05:00`)); // everything still on sale (Kubera closes at 10:17)
    expect(await autoDeclareDue()).toEqual([]);
    expect(await db('api_result_draws').whereIn('draw_id', [ids.closed, ids.salesOpen, ids.oddWindow])).toHaveLength(0);
  });

  it('declares the server-drawn number once sales closed and the draw time passed, and audits it', async () => {
    setClock(fixedClock(`${DAY} 14:00:00`));
    const reports = await autoDeclareDue();
    const declared = reports.filter((r) => r.status === 'declared').map((r) => `${r.kind}:${r.drawId}`);
    expect(declared.sort()).toEqual([`digits:${ids.closed}`, `digits:${ids.oddWindow}`, `kubera:${ids.kubera}`].sort());
    expect(reports.filter((r) => r.status === 'failed')).toEqual([]);

    const result = await db('draw_results').where('game_name', String(ids.closed)).first();
    const recorded = await db('api_result_draws').where({ draw_kind: 'digits', draw_id: ids.closed }).first();
    expect(result.winning_numbers).toBe(recorded.value);
    expect(recorded.method).toBe('random');
    expect(await db('draw_results').where('game_name', String(ids.salesOpen)).first()).toBeUndefined();
    const audit = await db('api_audit_log')
      .where({ action: 'result.auto_declare', entity_type: 'lotterygames', entity_id: String(ids.closed) })
      .first();
    expect(audit).toMatchObject({ actor_type: 'system', actor_id: 'worker' });
    const after = typeof audit.after_json === 'string' ? JSON.parse(audit.after_json) : audit.after_json;
    expect(after).toMatchObject({
      value: recorded.value,
      salesClosedAt: `${DAY} 12:55:00`,
      drawAt: `${DAY} 13:05:00`,
    });

    // a second pass declares nothing new
    expect(await autoDeclareDue()).toEqual([]);
  });

  it('stops when switched off or when the lottery goes back to official results', async () => {
    setClock(fixedClock(`${DAY} 20:00:00`)); // the last draw is now due
    expect((await api('put', '/admin/result-sources/digits/7').send({ source: 'official' })).body.data).toMatchObject({
      autoDeclare: false,
    });
    expect(await autoDeclareDue()).toEqual([]);
    expect(await db('draw_results').where('game_name', String(ids.salesOpen)).first()).toBeUndefined();
  });
});
