import { randomInt } from 'node:crypto';
import type { Knex } from 'knex';
import { AppError, notFound } from '../../common/errors.js';
import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { logActivity } from '../../logging/activity.js';
import { accessOf } from '../access/access.service.js';
import { isSuperAdmin } from '../access/data-visibility.js';
import type { Principal } from '../auth/tokens.service.js';
import { autoDeclareSettings, setAutoDeclare } from './auto-results.settings.js';

/**
 * Where each lottery's result comes from (CUSTOMER_AGENT_SHOP_PLAN.md plan P3 / R5,
 * decision D6), enforced inside every declaration and correction:
 *
 *  - official: lotteries named after state lotteries. The number is the official
 *    draw's; every declaration records the official reference (draw name / number /
 *    date) so it can be checked against the published result.
 *  - random: house games. The server draws the number once with a cryptographic
 *    generator and records it before anyone declares; only that number can be
 *    declared, and deleting a result does not allow a new draw.
 *
 * Results are never chosen from the tickets sold (plan §5.3).
 */

export type DrawKind = 'digits' | 'kubera';
export type ResultSource = 'official' | 'random';

const KUBERA_POSITIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] as const;
const DEFAULT_SOURCE: Record<DrawKind, ResultSource> = { digits: 'official', kubera: 'random' };
const RNG = 'node:crypto.randomInt';

interface SourceRow {
  draw_kind: DrawKind;
  sub_category_id: number;
  source: ResultSource;
  official_name: string | null;
  official_url: string | null;
  updated_at: string | null;
}
interface DrawRow {
  id: number;
  draw_kind: DrawKind;
  draw_id: number;
  sub_category_id: number;
  method: ResultSource;
  value: string;
  official_reference: string | null;
  rng: string | null;
  created_by_type: string;
  created_by_id: string;
  created_at: string;
  updated_at: string | null;
}

const exec = (trx?: Knex.Transaction) => trx ?? db;

/** The source of a lottery: its row, or the default of the game. */
export async function sourceOf(kind: DrawKind, subCategoryId: number, trx?: Knex.Transaction) {
  const row = (await exec(trx)('api_result_sources')
    .where({ draw_kind: kind, sub_category_id: subCategoryId })
    .first()) as SourceRow | undefined;
  return {
    kind,
    subCategoryId,
    source: row?.source ?? DEFAULT_SOURCE[kind],
    officialName: row?.official_name ?? null,
    officialUrl: row?.official_url ?? null,
    isDefault: !row,
  };
}

/** Every lottery with its result source (for the settings screen). */
export async function listSources() {
  const [categories, rows, auto] = await Promise.all([
    db('ticket_category').whereIn('category', ['1', '3']).select('id', 'category', 'sub_category').orderBy('id'),
    db('api_result_sources').select('*') as Promise<SourceRow[]>,
    autoDeclareSettings(),
  ]);
  const byKey = new Map(rows.map((r) => [`${r.draw_kind}:${r.sub_category_id}`, r]));
  return (categories as { id: number; category: string; sub_category: string }[]).map((c) => {
    const kind: DrawKind = c.category === '3' ? 'kubera' : 'digits';
    const row = byKey.get(`${kind}:${c.id}`);
    return {
      kind,
      subCategoryId: Number(c.id),
      lottery: c.sub_category.trim(),
      source: row?.source ?? DEFAULT_SOURCE[kind],
      officialName: row?.official_name ?? null,
      officialUrl: row?.official_url ?? null,
      isDefault: !row,
      updatedAt: row?.updated_at ?? null,
      // owner 2026-12-14: declared by the worker after sales close (server-drawn lotteries only)
      autoDeclare:
        (row?.source ?? DEFAULT_SOURCE[kind]) === 'random' && (auto.get(`${kind}:${c.id}`)?.enabled ?? false),
    };
  });
}

/** Sets a lottery's source (super admin). Audited. */
export async function setSource(
  kind: DrawKind,
  subCategoryId: number,
  input: { source: ResultSource; officialName?: string | null; officialUrl?: string | null; autoDeclare?: boolean },
  actor: Principal,
) {
  const category = await db('ticket_category').where('id', subCategoryId).first();
  if (!category || (category.category === '3') !== (kind === 'kubera')) throw notFound('Lottery not found');
  const before = await sourceOf(kind, subCategoryId);
  const row = {
    draw_kind: kind,
    sub_category_id: subCategoryId,
    source: input.source,
    official_name: input.source === 'official' ? (input.officialName ?? null) : null,
    official_url: input.source === 'official' ? (input.officialUrl ?? null) : null,
    updated_by_type: actor.type,
    updated_by_id: String(actor.id),
    updated_at: currentDateTime(),
  };
  await db('api_result_sources').insert(row).onConflict(['draw_kind', 'sub_category_id']).merge();
  const after = await sourceOf(kind, subCategoryId);
  await auditRepository.record({
    actorType: actor.type,
    actorId: actor.id,
    action: 'result.source.set',
    entityType: 'ticket_category',
    entityId: subCategoryId,
    before,
    after,
  });
  // automatic results only for server-drawn lotteries: switching to official turns them off
  const auto =
    input.source === 'official'
      ? await setAutoDeclare(kind, subCategoryId, false, actor)
      : input.autoDeclare !== undefined
        ? await setAutoDeclare(kind, subCategoryId, input.autoDeclare, actor)
        : (await autoDeclareSettings()).get(`${kind}:${subCategoryId}`);
  return { ...after, autoDeclare: input.source === 'random' && (auto?.enabled ?? false) };
}

const drawView = (row: DrawRow | undefined) =>
  row
    ? {
        method: row.method,
        value: row.value,
        officialReference: row.official_reference,
        rng: row.rng,
        recordedBy: { type: row.created_by_type, id: Number(row.created_by_id) },
        recordedAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;

export async function recordedDraw(kind: DrawKind, drawId: number, trx?: Knex.Transaction) {
  return (await exec(trx)('api_result_draws').where({ draw_kind: kind, draw_id: drawId }).first()) as
    DrawRow | undefined;
}

/** Source and recorded draw of one draw (for the results screen). */
export async function drawSource(kind: DrawKind, drawId: number) {
  const draw = await db(kind === 'digits' ? 'lotterygames' : 'kubera_lotterygames')
    .where('id', drawId)
    .first();
  if (!draw) throw notFound('Draw not found');
  const source = await sourceOf(kind, Number(draw.sub_category));
  const date = String(draw.draw_date).slice(0, 10);
  return {
    ...source,
    // owner 2026-12-14: when sales close and when the result may be declared; automatic or by staff
    salesCloseAt: `${date} ${draw.end_time}`,
    drawAt: `${date} ${draw.draw_time}`,
    autoDeclare:
      source.source === 'random' &&
      ((await autoDeclareSettings()).get(`${kind}:${draw.sub_category}`)?.enabled ?? false),
    recorded: drawView(await recordedDraw(kind, drawId)),
  };
}

/** "1234" for digits; "A=1,B=2,…" for Kubera — the stored form of a result. */
export const valueOf = (kind: DrawKind, value: string | Record<string, string>) =>
  kind === 'digits'
    ? String(value)
    : KUBERA_POSITIONS.map((p) => `${p}=${(value as Record<string, string>)[p]}`).join(',');

/**
 * Draws the result of a random-source draw once (after its draw time, before a
 * result exists) and records it. Calling it again returns the recorded number.
 */
export async function drawRandomResult(kind: DrawKind, drawId: number, actor: Principal) {
  const table = kind === 'digits' ? 'lotterygames' : 'kubera_lotterygames';
  const draw = await db(table).where('id', drawId).first();
  if (!draw) throw notFound('Draw not found');
  const source = await sourceOf(kind, Number(draw.sub_category));
  if (source.source !== 'random') {
    throw new AppError(409, 'RESULT_SOURCE_OFFICIAL', 'This lottery takes its result from the official draw');
  }
  const date = String(draw.draw_date).slice(0, 10);
  // never before sales close (owner 2026-12-14), and only after the draw time
  if (currentDateTime() < `${date} ${draw.end_time}`) {
    throw new AppError(409, 'SALES_OPEN', 'The number can only be drawn after sales close', {
      salesCloseAt: `${date} ${draw.end_time}`,
    });
  }
  if (currentDateTime() < `${date} ${draw.draw_time}`) {
    throw new AppError(409, 'DRAW_NOT_FINISHED', 'The number can only be drawn after the draw time', {
      drawAt: `${date} ${draw.draw_time}`,
    });
  }
  const existing = await recordedDraw(kind, drawId);
  if (existing) return { ...drawView(existing)!, alreadyDrawn: true };

  const value =
    kind === 'digits'
      ? String(randomInt(0, 10_000)).padStart(4, '0')
      : KUBERA_POSITIONS.map((p) => `${p}=${randomInt(0, 10)}`).join(',');
  try {
    await db('api_result_draws').insert({
      draw_kind: kind,
      draw_id: drawId,
      sub_category_id: Number(draw.sub_category),
      method: 'random',
      value,
      rng: RNG,
      created_by_type: actor.type,
      created_by_id: String(actor.id),
      created_at: currentDateTime(),
    });
  } catch (error) {
    // a parallel request drew first: its number stands
    const raced = await recordedDraw(kind, drawId);
    if (raced) return { ...drawView(raced)!, alreadyDrawn: true };
    throw error;
  }
  const row = (await recordedDraw(kind, drawId))!;
  await auditRepository.record({
    actorType: actor.type,
    actorId: actor.id,
    action: 'result.random_draw',
    entityType: table,
    entityId: drawId,
    after: { value, rng: RNG },
  });
  logActivity({ action: 'result.random_draw', entity: { type: table, id: drawId }, details: { value } });
  return { ...drawView(row)!, alreadyDrawn: false };
}

/**
 * Owner 2026-12-31: a declared result of a server-drawn lottery can be corrected by hand.
 * Only the super admin (who could already do it by switching the source), and only with a
 * reason. The number the server drew stays on record; the reason is kept next to it.
 */
async function assertHandCorrection(reason: string | undefined, actor: Principal): Promise<string> {
  // by panel role: a staff account can be super admin too
  if (!isSuperAdmin(await accessOf(actor))) {
    throw new AppError(403, 'FORBIDDEN', 'Only the super admin can change a number drawn by the server');
  }
  const text = reason?.trim();
  if (!text || text.length < 3) {
    throw new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', [
      { path: 'officialReference', message: 'Give the reason for changing the number by hand' },
    ]);
  }
  return text.slice(0, 200);
}

/**
 * Checks a declaration or correction against the lottery's source, inside its
 * transaction, and records the official reference. Throws when:
 *  - random: no number was drawn yet, or the value differs from the drawn number (a
 *    correction may differ: see assertHandCorrection);
 *  - official: no official reference is given.
 */
export async function enforceResultSource(
  trx: Knex.Transaction,
  kind: DrawKind,
  draw: { id: number; sub_category: string | number },
  value: string,
  officialReference: string | undefined,
  actor: Principal,
  action: 'declare' | 'correct' = 'declare',
) {
  const source = await sourceOf(kind, Number(draw.sub_category), trx);
  const recorded = (await trx('api_result_draws').where({ draw_kind: kind, draw_id: draw.id }).forUpdate().first()) as
    DrawRow | undefined;

  const drawn = recorded?.method === 'random' ? recorded : undefined;
  if (source.source === 'random' && action === 'correct' && drawn?.value !== value) {
    const reason = await assertHandCorrection(officialReference, actor);
    if (drawn) {
      await trx('api_result_draws')
        .where('id', drawn.id)
        .update({ official_reference: reason, updated_at: currentDateTime() });
      return;
    }
    // declared by hand before the lottery became server-drawn: recorded like an official result, below
  } else if (source.source === 'random') {
    if (!recorded || recorded.method !== 'random') {
      throw new AppError(
        409,
        'RESULT_NOT_DRAWN',
        'Draw the random number for this draw first; only it can be declared',
      );
    }
    if (recorded.value !== value) {
      throw new AppError(
        409,
        'RESULT_NOT_FROM_DRAW',
        'Only the number drawn by the server can be declared for this draw',
        {
          drawn: recorded.value,
        },
      );
    }
    // the drawn number stands (again): an earlier reason for changing it no longer applies
    if (recorded.official_reference) {
      await trx('api_result_draws')
        .where('id', recorded.id)
        .update({ official_reference: null, updated_at: currentDateTime() });
    }
    return;
  }

  const reference = officialReference?.trim();
  if (!reference || reference.length < 3) {
    throw new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', [
      {
        path: 'officialReference',
        message: `Give the official draw this result comes from (${source.officialName ?? 'name, number and date of the official draw'})`,
      },
    ]);
  }
  const now = currentDateTime();
  if (recorded) {
    await trx('api_result_draws')
      .where('id', recorded.id)
      .update({ method: 'official', value, official_reference: reference.slice(0, 200), rng: null, updated_at: now });
  } else {
    await trx('api_result_draws').insert({
      draw_kind: kind,
      draw_id: draw.id,
      sub_category_id: Number(draw.sub_category),
      method: 'official',
      value,
      official_reference: reference.slice(0, 200),
      created_by_type: actor.type,
      created_by_id: String(actor.id),
      created_at: now,
    });
  }
}

/**
 * The same rule as `enforceResultSource`, without writing: used when a manager's
 * declaration is queued for approval, so a request that could never be declared
 * is refused at once. The approval runs the full check again.
 */
export async function precheckResultSource(
  kind: DrawKind,
  drawId: number,
  value: string,
  officialReference: string | undefined,
  correctedBy?: Principal,
) {
  const draw = await db(kind === 'digits' ? 'lotterygames' : 'kubera_lotterygames')
    .where('id', drawId)
    .first();
  if (!draw) throw notFound('Draw not found');
  const source = await sourceOf(kind, Number(draw.sub_category));
  if (source.source === 'random') {
    const recorded = await recordedDraw(kind, drawId);
    if (correctedBy && (recorded?.method !== 'random' || recorded.value !== value)) {
      await assertHandCorrection(officialReference, correctedBy);
      return;
    }
    if (!recorded || recorded.method !== 'random') {
      throw new AppError(
        409,
        'RESULT_NOT_DRAWN',
        'Draw the random number for this draw first; only it can be declared',
      );
    }
    if (recorded.value !== value) {
      throw new AppError(
        409,
        'RESULT_NOT_FROM_DRAW',
        'Only the number drawn by the server can be declared for this draw',
        {
          drawn: recorded.value,
        },
      );
    }
    return;
  }
  if (!officialReference || officialReference.trim().length < 3) {
    throw new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', [
      { path: 'officialReference', message: 'Give the official draw this result comes from' },
    ]);
  }
}
