import type { Knex } from 'knex';
import { AppError } from '../../common/errors.js';
import { currentDateTime } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { CATEGORY } from '../../db/repositories/catalogue.repository.js';
import { logActivity } from '../../logging/activity.js';
import { audit, invalidField } from '../admin/admin-common.js';
import type { Principal } from '../auth/tokens.service.js';
import { withTransaction } from '../../db/transaction.js';

/**
 * Ticket limit per number (owner 2026-12-11, client voice note: "for 1D, 2D, 3D, 4D, any number,
 * we can take only 1000; from the 1001st, don't accept it"). PHP had no such limit.
 *
 * - the limit is the most tickets one number may sell in one draw, set per lottery and game
 *   (api_number_limits; every digit lottery starts at 1000; no row = no limit);
 * - counted per position (1D A-5 and B-5 apart), the 3D / 4D tiers together (123 in Diamond,
 *   Platinum and Silver share one limit), customer and shop tickets together;
 * - a purchase or shop bill that would take a number past its limit is refused whole, with how
 *   many tickets are left (nothing is cut down or charged);
 * - checked only when NUMBER_LIMIT_MODE=enforce (default off: switched on with the owner's approval).
 */

export const LIMIT_GAMES = ['1D', '2D', '3D', '4D'] as const;
export type LimitGame = (typeof LIMIT_GAMES)[number];

interface LimitRow {
  sub_category_id: number;
  game: string;
  max_tickets: number;
}

/** The limits of every digit lottery, for the Ticket limits screen. */
export async function listNumberLimits() {
  const [lotteries, rows] = await Promise.all([
    db('ticket_category').where('category', CATEGORY.DIGITS).orderBy('id').select('id', 'sub_category') as Promise<
      { id: number; sub_category: string }[]
    >,
    db('api_number_limits').select('sub_category_id', 'game', 'max_tickets') as Promise<LimitRow[]>,
  ]);
  return {
    mode: env.NUMBER_LIMIT_MODE,
    lotteries: lotteries.map((l) => ({
      subCategoryId: Number(l.id),
      lottery: String(l.sub_category).trim(),
      limits: Object.fromEntries(
        LIMIT_GAMES.map((g) => {
          const row = rows.find((r) => Number(r.sub_category_id) === Number(l.id) && r.game === g);
          return [g, row ? Number(row.max_tickets) : null];
        }),
      ) as Record<LimitGame, number | null>,
    })),
  };
}

/** Sets (or with null removes) the limit of one lottery and game. */
export async function setNumberLimit(
  input: { subCategoryId: number; game: LimitGame; maxTickets: number | null },
  actor: Principal,
) {
  const result = await withTransaction(async (trx) => {
    const lottery = await trx('ticket_category').where('id', input.subCategoryId).first();
    if (!lottery || String(lottery.category) !== CATEGORY.DIGITS)
      throw invalidField('subCategoryId', 'Unknown digit lottery');
    const where = { sub_category_id: input.subCategoryId, game: input.game };
    const existing = (await trx('api_number_limits').where(where).forUpdate().first()) as
      (LimitRow & { id: number }) | undefined;
    const before = existing ? Number(existing.max_tickets) : null;
    if (input.maxTickets === null) {
      if (existing) await trx('api_number_limits').where('id', existing.id).delete();
    } else {
      const values = {
        max_tickets: input.maxTickets,
        updated_by_type: actor.type,
        updated_by_id: actor.id,
        updated_at: currentDateTime(),
      };
      if (existing) await trx('api_number_limits').where('id', existing.id).update(values);
      else await trx('api_number_limits').insert({ ...where, ...values });
    }
    const after = {
      subCategoryId: input.subCategoryId,
      lottery: String(lottery.sub_category).trim(),
      game: input.game,
      maxTickets: input.maxTickets,
    };
    await audit(
      actor,
      'catalogue.number_limit',
      { type: 'ticket_category', id: input.subCategoryId },
      { before: { maxTickets: before }, after },
      trx,
    );
    return { ...after, before };
  });
  logActivity({
    action: 'catalogue.number_limit',
    entity: { type: 'ticket_category', id: input.subCategoryId },
    details: result,
  });
  return result;
}

export interface LimitLine {
  game: string;
  position: string;
  number: string;
  count: number;
}

/**
 * Purchase check (NUMBER_LIMIT_MODE=enforce), inside the purchase / shop bill transaction: locks
 * the draw row so sales of one draw are checked one after another (as the exposure check does),
 * then refuses the whole order when any number would go past its limit.
 */
export async function assertWithinNumberLimit(
  trx: Knex.Transaction,
  draw: { id: number; sub_category: string | number },
  lines: LimitLine[],
) {
  if (env.NUMBER_LIMIT_MODE !== 'enforce' || !lines.length) return;
  const limits = (await trx('api_number_limits')
    .where('sub_category_id', Number(draw.sub_category))
    .select('game', 'max_tickets')) as { game: string; max_tickets: number }[];
  const limitOf = new Map(limits.map((l) => [l.game, Number(l.max_tickets)]));
  const wanted = new Map<string, { game: string; position: string; number: string; count: number }>();
  for (const l of lines) {
    if (!limitOf.has(l.game)) continue;
    const key = `${l.position}|${l.number}`;
    const entry = wanted.get(key) ?? { game: l.game, position: l.position, number: l.number, count: 0 };
    entry.count += l.count;
    wanted.set(key, entry);
  }
  if (!wanted.size) return;

  await trx('lotterygames').where('id', draw.id).forUpdate().first();
  const pairs = [...wanted.values()];
  const match = (q: Knex.QueryBuilder, positionColumn: string) =>
    q.where((w) => {
      for (const p of pairs) w.orWhere({ [positionColumn]: p.position, number: p.number });
    });
  const [customer, shop] = await Promise.all([
    match(
      trx('digits_prizeselection').where('ticket_id', draw.id).select('selected_position as position', 'number'),
      'selected_position',
    )
      .sum({ n: 'count' })
      .groupBy('selected_position', 'number'),
    match(trx('api_shop_digit_lines').where('draw_id', draw.id).select('position', 'number'), 'position')
      .sum({ n: 'count' })
      .groupBy('position', 'number'),
  ]);
  const sold = new Map<string, number>();
  for (const r of [...customer, ...shop] as { position: string; number: string; n: string | number }[]) {
    const key = `${r.position}|${r.number}`;
    sold.set(key, (sold.get(key) ?? 0) + Number(r.n));
  }

  const over = pairs
    .map((p) => {
      const limit = limitOf.get(p.game)!;
      const already = sold.get(`${p.position}|${p.number}`) ?? 0;
      return { ...p, limit, already };
    })
    .filter((p) => p.already + p.count > p.limit)
    .map((p) => {
      const left = Math.max(p.limit - p.already, 0);
      return {
        game: p.game,
        position: p.position,
        number: p.number,
        limit: p.limit,
        sold: p.already,
        ticketsStillAvailable: left,
        // owner 2026-12-12: the refusal reads "Cannot be purchased"
        message: `Cannot be purchased: ${p.game} ${p.position} ${p.number} ${
          left ? `has only ${left} ticket${left === 1 ? '' : 's'} left for this draw` : 'is sold out for this draw'
        } (limit ${p.limit})`,
      };
    });
  if (over.length) {
    throw new AppError(
      409,
      'NUMBER_LIMIT_REACHED',
      over.length === 1
        ? over[0]!.message
        : `Cannot be purchased: ${over.length} numbers have reached their limit for this draw`,
      over,
    );
  }
}
