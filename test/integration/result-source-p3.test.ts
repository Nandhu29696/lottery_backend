import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Plan P3 / R5 (CUSTOMER_AGENT_SHOP_PLAN.md §5.2, decision D6): where results come
 * from. Works on its own draws (dated 2001-01-02 and 2099-01-02, no tickets) and
 * removes them, their results and recorded draws afterwards; the source of the test
 * digit lottery is switched for one test and restored.
 */

const app = createApp();
const database = await pingDatabase();
const PAST = '2001-01-02';
const FUTURE = '2099-01-02';
const t = { admin: '', manager: '' };
const ids = { digits: 0, kubera: 0, future: 0 };
let digitSourceBefore: Record<string, unknown> | undefined;

const api = (method: 'get' | 'post' | 'put' | 'delete', url: string, token = t.admin) =>
  request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

async function cleanup() {
  const digit = (await db('lotterygames')
    .whereIn('draw_date', [PAST, FUTURE])
    .where('sub_category', '7')
    .pluck('id')) as number[];
  const kubera = (await db('kubera_lotterygames')
    .where({ draw_date: PAST, sub_category: '2' })
    .pluck('id')) as number[];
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

describe.skipIf(!database.ok)('Plan P3: result sources', () => {
  beforeAll(async () => {
    await cleanup();
    t.admin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    t.manager = (await issueTokens({ type: 'admin', id: 2, role: 'admin' })).accessToken; // manager + finance
    digitSourceBefore = await db('api_result_sources').where({ draw_kind: 'digits', sub_category_id: 7 }).first();
    const digit = {
      category: '1',
      sub_category: '7',
      start_time: '08:00:00',
      end_time: '12:55:00',
      draw_time: '13:05:00',
    };
    ids.digits = Number(
      (await db('lotterygames').insert({ ...digit, draw_date: PAST, created_at: '2001-01-01 00:00:00' }))[0],
    );
    ids.future = Number(
      (await db('lotterygames').insert({ ...digit, draw_date: FUTURE, created_at: '2001-01-01 00:00:00' }))[0],
    );
    ids.kubera = Number(
      (
        await db('kubera_lotterygames').insert({
          category: '3',
          sub_category: '2',
          draw_date: PAST,
          draw_time: '10:20:00',
          start_time: '10:00:00',
          end_time: '10:17:00',
          created_at: '2001-01-01 00:00:00',
        })
      )[0],
    );
  });

  afterAll(async () => {
    await cleanup();
    await db('api_result_sources').where({ draw_kind: 'digits', sub_category_id: 7 }).delete();
    if (digitSourceBefore) await db('api_result_sources').insert(digitSourceBefore);
  });

  it('lists every lottery with its source: digit lotteries official, Kubera random by default', async () => {
    const res = await api('get', '/admin/result-sources');
    expect(res.status).toBe(200);
    const rows = res.body.data as { kind: string; subCategoryId: number; source: string }[];
    expect(rows.find((r) => r.kind === 'digits' && r.subCategoryId === 7)?.source).toBe('official');
    expect(rows.find((r) => r.kind === 'kubera' && r.subCategoryId === 2)?.source).toBe('random');
    expect((await api('get', `/admin/kubera-draws/${ids.kubera}/result/source`)).body.data).toMatchObject({
      source: 'random',
      recorded: null,
    });
  });

  it('only the super admin sets a source; official sources may name where results are published', async () => {
    const body = {
      source: 'official',
      officialName: 'Dear lottery (Nagaland)',
      officialUrl: 'https://example.org/results',
    };
    expect((await api('put', '/admin/result-sources/digits/7', t.manager).send(body)).status).toBe(403);
    expect((await api('put', '/admin/result-sources/kubera/7', t.admin).send(body)).status).toBe(404); // not a Kubera lottery
    const set = await api('put', '/admin/result-sources/digits/7').send(body);
    expect(set.status).toBe(200);
    expect(set.body.data).toMatchObject({
      source: 'official',
      officialName: 'Dear lottery (Nagaland)',
      isDefault: false,
    });
    const audit = await db('api_audit_log')
      .where({ action: 'result.source.set', entity_id: '7' })
      .orderBy('id', 'desc')
      .first();
    expect(audit).toBeTruthy();
  });

  it('random draw: refused for official lotteries and before the draw time; drawn once, recorded', async () => {
    const official = await api('post', `/admin/draws/${ids.digits}/result/random-draw`, t.manager);
    expect(official.body.error.code).toBe('RESULT_SOURCE_OFFICIAL');

    const first = await api('post', `/admin/kubera-draws/${ids.kubera}/result/random-draw`, t.manager);
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({ method: 'random', rng: 'node:crypto.randomInt', alreadyDrawn: false });
    expect(first.body.data.value).toMatch(/^A=\d,B=\d,C=\d,D=\d,E=\d,F=\d,G=\d,H=\d,I=\d,J=\d$/);
    // parallel and repeated calls never draw again
    const again = await Promise.all(
      Array.from({ length: 4 }, () => api('post', `/admin/kubera-draws/${ids.kubera}/result/random-draw`)),
    );
    expect(again.every((r) => r.status === 200 && r.body.data.value === first.body.data.value)).toBe(true);
    expect(
      await db('api_result_draws').where({ draw_kind: 'kubera', draw_id: ids.kubera }).count({ n: '*' }).first(),
    ).toSatisfy((row: { n: number | string }) => Number(row.n) === 1);
    expect(
      await db('api_audit_log')
        .where({ action: 'result.random_draw', entity_id: String(ids.kubera) })
        .count({ n: '*' })
        .first(),
    ).toSatisfy((row: { n: number | string }) => Number(row.n) === 1);

    // switch the digit test lottery to random: drawing before sales close (and the draw time) is refused
    await api('put', '/admin/result-sources/digits/7').send({ source: 'random' });
    expect((await api('post', `/admin/draws/${ids.future}/result/random-draw`)).body.error.code).toBe('SALES_OPEN');
    const digitDraw = await api('post', `/admin/draws/${ids.digits}/result/random-draw`);
    expect(digitDraw.body.data.value).toMatch(/^\d{4}$/);
    await api('put', '/admin/result-sources/digits/7').send({ source: 'official' });
  });

  it('random lotteries: only the drawn number is declared; deleting the result does not allow a new number', async () => {
    const value = (await api('get', `/admin/kubera-draws/${ids.kubera}/result/source`)).body.data.recorded
      .value as string;
    const numbers = Object.fromEntries(value.split(',').map((pair) => pair.split('=') as [string, string]));
    const other = { ...numbers, J: numbers.J === '0' ? '1' : '0' };
    expect(
      (await api('post', `/admin/kubera-draws/${ids.kubera}/result`).send({ numbers: other })).body.error.code,
    ).toBe('RESULT_NOT_FROM_DRAW');
    expect((await api('post', `/admin/kubera-draws/${ids.kubera}/result`).send({ numbers })).status).toBe(201);
    // owner 2026-12-31: after it is declared, the super admin may correct it by hand, with a reason
    const put = (body: object, token = t.admin) =>
      api('put', `/admin/kubera-draws/${ids.kubera}/result`, token).send(body);
    const recorded = async () =>
      (await api('get', `/admin/kubera-draws/${ids.kubera}/result/source`)).body.data.recorded;
    const noReason = await put({ numbers: other });
    expect(noReason.status).toBe(422);
    expect(noReason.body.error.details[0].path).toBe('officialReference');
    expect((await put({ numbers: other, officialReference: 'typing mistake' }, t.manager)).status).toBe(403);
    expect((await put({ numbers: other, officialReference: 'typing mistake' })).status).toBe(200);
    // the number the server drew stays on record, with the reason; the change is audited
    expect(await recorded()).toMatchObject({ method: 'random', value, officialReference: 'typing mistake' });
    const audit = await db('api_audit_log')
      .where({ action: 'result.correct', entity_type: 'kubera_lotterygames', entity_id: String(ids.kubera) })
      .orderBy('id', 'desc')
      .first();
    expect(JSON.stringify(audit)).toContain('typing mistake');
    // back to the drawn number: no reason needed, and the old one is cleared
    expect((await put({ numbers })).status).toBe(200);
    expect(await recorded()).toMatchObject({ method: 'random', value, officialReference: null });
    // deleting the result keeps the drawn number: the next declaration must use it again
    expect((await api('delete', `/admin/kubera-draws/${ids.kubera}/result`)).status).toBe(200);
    expect((await api('post', `/admin/kubera-draws/${ids.kubera}/result/random-draw`)).body.data.value).toBe(value);
    expect((await api('post', `/admin/kubera-draws/${ids.kubera}/result`).send({ numbers: other })).status).toBe(409);
    expect((await api('post', `/admin/kubera-draws/${ids.kubera}/result`).send({ numbers })).status).toBe(201);
  });

  it('official lotteries: the reference is required and recorded; a correction records its new reference', async () => {
    // the digit test draw has a recorded random number from the previous test; official declarations replace it
    const missing = await api('post', `/admin/draws/${ids.digits}/result`).send({ winningNumber: '5678' });
    expect(missing.status).toBe(422);
    expect(missing.body.error.details[0].path).toBe('officialReference');
    const declared = await api('post', `/admin/draws/${ids.digits}/result`).send({
      winningNumber: '5678',
      officialReference: 'Dear 1 PM draw, 02-01-2001',
    });
    expect(declared.status).toBe(201);
    expect(await db('api_result_draws').where({ draw_kind: 'digits', draw_id: ids.digits }).first()).toMatchObject({
      method: 'official',
      value: '5678',
      official_reference: 'Dear 1 PM draw, 02-01-2001',
    });
    const corrected = await api('put', `/admin/draws/${ids.digits}/result`).send({
      winningNumber: '5679',
      officialReference: 'Dear 1 PM draw, 02-01-2001 (corrected: misread last digit)',
    });
    expect(corrected.status).toBe(200);
    const source = (await api('get', `/admin/draws/${ids.digits}/result/source`)).body.data;
    expect(source.recorded).toMatchObject({ method: 'official', value: '5679' });
    expect(source.recorded.officialReference).toContain('corrected');
  });
});
