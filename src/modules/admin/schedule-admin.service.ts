import type { Knex } from 'knex';
import { notFound } from '../../common/errors.js';
import { pageMeta, toOffset, type Pagination } from '../../common/pagination.js';
import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { CATEGORY } from '../../db/repositories/catalogue.repository.js';
import type { KuberaLotterygamesRow, LotterydigitgamesRow, LotterygamesRow } from '../../db/schema.generated.js';
import type { Principal } from '../auth/tokens.service.js';
import { generateKuberaDraws } from '../schedule/draw-generator.js';
import { audit, catalogueChange, duplicate, inUse, invalidField } from './admin-common.js';
import { requireCategory } from './catalogue-admin.service.js';

/**
 * Draw schedule management (PHP Lottery_games: game_list / add_digit_newgame /
 * update_digit_game, new_game / add_newgame / updategame / deletegame,
 * kubera_new_game / add_kubera_newgame / delete_kubera_games).
 *
 * Node refuses to delete or move a draw once it has a result, and refuses to
 * delete a draw that has tickets (PHP deleted it and left the paid tickets behind).
 */

interface Times {
  startTime: string;
  endTime: string;
  drawTime: string;
}

/** Booking must close at or before the draw (start may be after end: windows can cross midnight). */
function checkTimes(t: Times) {
  if (t.endTime > t.drawTime) throw invalidField('endTime', 'Booking must close at or before the draw time');
}

// ---------------------------------------------------------------------------
// Digit draw templates (lotterydigitgames) — the daily generator copies these
// ---------------------------------------------------------------------------

export async function listDrawTemplates(subCategoryId?: number) {
  const query = db('lotterydigitgames as g')
    .leftJoin('ticket_category as c', 'c.id', 'g.sub_category')
    .select('g.*', 'c.sub_category as sub_category_name')
    .orderBy([{ column: 'g.sub_category' }, { column: 'g.draw_time' }]);
  if (subCategoryId) query.where('g.sub_category', String(subCategoryId));
  return ((await query) as (LotterydigitgamesRow & { sub_category_name: string | null })[]).map((g) => ({
    id: g.id,
    subCategoryId: Number(g.sub_category),
    subCategoryName: g.sub_category_name,
    startDate: g.start_date,
    startTime: g.start_time,
    endTime: g.end_time,
    drawTime: g.draw_time,
    createdAt: g.created_at,
  }));
}

export async function createDrawTemplate(
  input: Times & { subCategoryId: number; startDate: string },
  actor: Principal,
) {
  checkTimes(input);
  return catalogueChange(async (trx) => {
    await requireCategory(input.subCategoryId, 'digits', 'subCategoryId', trx);
    const row = {
      category: CATEGORY.DIGITS,
      sub_category: String(input.subCategoryId),
      start_time: input.startTime,
      end_time: input.endTime,
      draw_time: input.drawTime,
    };
    // PHP add_digit_newgame duplicate rule
    if (await trx('lotterydigitgames').where(row).forUpdate().first()) {
      throw duplicate('TEMPLATE_EXISTS', 'Game Alredy created.');
    }
    const [id] = await trx('lotterydigitgames').insert({
      ...row,
      start_date: input.startDate,
      created_at: currentDateTime(),
    });
    const after = { id: Number(id), ...input };
    await audit(actor, 'admin.draw_template.create', { type: 'lotterydigitgames', id: after.id }, { after }, trx);
    return after;
  });
}

export async function updateDrawTemplate(id: number, input: Partial<Times> & { startDate?: string }, actor: Principal) {
  return catalogueChange(async (trx) => {
    const before = await trx<LotterydigitgamesRow>('lotterydigitgames').where('id', id).forUpdate().first();
    if (!before) throw notFound('Draw template not found');
    const next = {
      start_date: input.startDate ?? before.start_date,
      start_time: input.startTime ?? before.start_time,
      end_time: input.endTime ?? before.end_time,
      draw_time: input.drawTime ?? before.draw_time,
    };
    checkTimes({ startTime: next.start_time, endTime: next.end_time, drawTime: next.draw_time });
    await trx('lotterydigitgames').where('id', id).update(next);
    await audit(actor, 'admin.draw_template.update', { type: 'lotterydigitgames', id }, { before, after: next }, trx);
    return {
      id,
      subCategoryId: Number(before.sub_category),
      startDate: next.start_date,
      startTime: next.start_time,
      endTime: next.end_time,
      drawTime: next.draw_time,
    };
  });
}

export async function deleteDrawTemplate(id: number, actor: Principal) {
  return catalogueChange(async (trx) => {
    const before = await trx<LotterydigitgamesRow>('lotterydigitgames').where('id', id).forUpdate().first();
    if (!before) throw notFound('Draw template not found');
    await trx('lotterydigitgames').where('id', id).delete();
    await audit(actor, 'admin.draw_template.delete', { type: 'lotterydigitgames', id }, { before }, trx);
    return { id, deleted: true };
  });
}

// ---------------------------------------------------------------------------
// Draws (lotterygames) and Kubera draws (kubera_lotterygames)
// ---------------------------------------------------------------------------

type DrawKind = 'digits' | 'kubera';
const TABLES = {
  digits: { draws: 'lotterygames', results: 'draw_results', tickets: 'digits_prizeselection', ticketDraw: 'ticket_id' },
  kubera: {
    draws: 'kubera_lotterygames',
    results: 'kubera_draw_results',
    tickets: 'kubera_prizeselection',
    ticketDraw: 'game_id',
  },
} as const;

export interface DrawFilter {
  from?: string;
  to?: string;
  subCategoryId?: number;
}

/** PHP get_digit_games / get_kubera_games (+ winner_announced), paginated, with ticket counts in one query each. */
export async function listDraws(kind: DrawKind, filter: DrawFilter, page: Pagination) {
  const t = TABLES[kind];
  const base = db(`${t.draws} as g`);
  if (filter.from) base.where('g.draw_date', '>=', filter.from);
  if (filter.to) base.where('g.draw_date', '<=', filter.to);
  if (filter.subCategoryId) base.where('g.sub_category', String(filter.subCategoryId));

  const { offset, limit } = toOffset(page);
  const [rows, total] = await Promise.all([
    base
      .clone()
      .leftJoin('ticket_category as c', 'c.id', 'g.sub_category')
      .select('g.*', 'c.sub_category as sub_category_name')
      .orderBy([
        { column: 'g.draw_date', order: 'desc' },
        { column: 'g.draw_time', order: 'desc' },
        { column: 'g.id', order: 'desc' },
      ])
      .offset(offset)
      .limit(limit),
    base.clone().count({ n: '*' }).first(),
  ]);
  const draws = rows as (LotterygamesRow & { sub_category_name: string | null })[];
  const ids = draws.map((d) => d.id);
  const [results, tickets] = ids.length
    ? await Promise.all([
        db(t.results).select('game_name').whereIn('game_name', ids.map(String)),
        db(t.tickets)
          .select(`${t.ticketDraw} as draw`)
          .sum({ n: 'count' })
          .whereIn(t.ticketDraw, kind === 'kubera' ? ids.map(String) : ids)
          .groupBy(t.ticketDraw),
      ])
    : [[], []];
  const declared = new Set((results as { game_name: string }[]).map((r) => Number(r.game_name)));
  const sold = new Map((tickets as { draw: string | number; n: string }[]).map((r) => [Number(r.draw), Number(r.n)]));

  return {
    draws: draws.map((d) => ({
      id: d.id,
      subCategoryId: Number(d.sub_category),
      subCategoryName: d.sub_category_name,
      drawDate: d.draw_date,
      startTime: d.start_time,
      endTime: d.end_time,
      drawTime: d.draw_time,
      resultDeclared: declared.has(d.id),
      ticketsSold: sold.get(d.id) ?? 0,
    })),
    meta: pageMeta(page, Number((total as { n?: number | string } | undefined)?.n ?? 0)),
  };
}

async function lockDraw(kind: DrawKind, id: number, trx: Knex.Transaction) {
  const t = TABLES[kind];
  const draw = (await trx(t.draws).where('id', id).forUpdate().first()) as
    LotterygamesRow | KuberaLotterygamesRow | undefined;
  if (!draw) throw notFound('Draw not found');
  const [result, tickets] = await Promise.all([
    trx(t.results).where('game_name', String(id)).first(),
    trx(t.tickets)
      .where(t.ticketDraw, kind === 'kubera' ? String(id) : id)
      .count({ n: '*' })
      .first(),
  ]);
  return {
    draw,
    hasResult: Boolean(result),
    tickets: Number((tickets as { n?: number | string } | undefined)?.n ?? 0),
  };
}

/** PHP add_newgame: one extra digit draw (duplicate = same sub-category, date and times). */
export async function createDigitDraw(input: Times & { subCategoryId: number; drawDate: string }, actor: Principal) {
  checkTimes(input);
  return catalogueChange(async (trx) => {
    await requireCategory(input.subCategoryId, 'digits', 'subCategoryId', trx);
    const row = {
      category: CATEGORY.DIGITS,
      sub_category: String(input.subCategoryId),
      draw_date: input.drawDate,
      start_time: input.startTime,
      end_time: input.endTime,
      draw_time: input.drawTime,
    };
    if (await trx('lotterygames').where(row).forUpdate().first())
      throw duplicate('DRAW_EXISTS', 'Game Alredy created.');
    const [id] = await trx('lotterygames').insert({ ...row, created_at: currentDateTime() });
    const after = { id: Number(id), ...input };
    await audit(actor, 'admin.draw.create', { type: 'lotterygames', id: after.id }, { after }, trx);
    return after;
  });
}

/** PHP updategame / Kubera edit: date and times. Not allowed once the result is declared. */
export async function updateDraw(
  kind: DrawKind,
  id: number,
  input: Partial<Times> & { drawDate?: string },
  actor: Principal,
) {
  return catalogueChange(async (trx) => {
    const { draw, hasResult } = await lockDraw(kind, id, trx);
    if (hasResult) throw inUse('RESULT_EXISTS', 'The result of this draw is declared; delete the result first');
    const next = {
      draw_date: input.drawDate ?? draw.draw_date,
      start_time: input.startTime ?? draw.start_time,
      end_time: input.endTime ?? draw.end_time,
      draw_time: input.drawTime ?? draw.draw_time,
    };
    checkTimes({ startTime: next.start_time, endTime: next.end_time, drawTime: next.draw_time });
    await trx(TABLES[kind].draws).where('id', id).update(next);
    await audit(
      actor,
      `admin.${kind === 'digits' ? 'draw' : 'kubera_draw'}.update`,
      { type: TABLES[kind].draws, id },
      { before: draw, after: next },
      trx,
    );
    return {
      id,
      subCategoryId: Number(draw.sub_category),
      drawDate: next.draw_date,
      startTime: next.start_time,
      endTime: next.end_time,
      drawTime: next.draw_time,
    };
  });
}

/** PHP deletegame / delete_kubera_games — refused when the draw has tickets or a result. */
export async function deleteDraw(kind: DrawKind, id: number, actor: Principal) {
  return catalogueChange(async (trx) => {
    const { draw, hasResult, tickets } = await lockDraw(kind, id, trx);
    if (hasResult || tickets > 0) {
      throw inUse('DRAW_IN_USE', 'The draw has tickets or a result and cannot be deleted', { tickets, hasResult });
    }
    if (kind === 'digits') await trx('hold_bids').where('ticket_id', id).delete();
    await trx(TABLES[kind].draws).where('id', id).delete();
    await audit(
      actor,
      `admin.${kind === 'digits' ? 'draw' : 'kubera_draw'}.delete`,
      { type: TABLES[kind].draws, id },
      { before: draw },
      trx,
    );
    return { id, deleted: true };
  });
}

/** PHP add_kubera_newgame (admin button): the 21 Kubera draws of a date. */
export async function createKuberaDay(date: string, subCategoryId: number | undefined, actor: Principal) {
  return catalogueChange(async (trx) => {
    if (subCategoryId) await requireCategory(subCategoryId, 'kubera', 'subCategoryId', trx);
    const results = await generateKuberaDraws(date, subCategoryId ? [subCategoryId] : 'all', trx);
    if (results.length && results.every((r) => r.skipped)) {
      throw duplicate('DRAWS_EXIST', 'Games Alredy created for the date.');
    }
    await audit(
      actor,
      'admin.kubera_draw.generate',
      { type: 'kubera_lotterygames' },
      { after: { date, results } },
      trx,
    );
    return { date, results };
  });
}
