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
 * - counted per position (1D A-5 and B-5 apart), customer and shop tickets together;
 * - owner 2026-12-13: each 3D / 4D tier has its own limit (123 in Diamond and 123 in Platinum are
 *   counted apart); a 3D / 4D row with type_id 0 (a lottery without tiers) is shared by all tiers;
 * - a purchase or shop bill that would take a number past its limit is refused whole, with how
 *   many tickets are left (nothing is cut down or charged);
 * - checked only when NUMBER_LIMIT_MODE=enforce (default off: switched on with the owner's approval).
 */

export const LIMIT_GAMES = ['1D', '2D', '3D', '4D'] as const;
export type LimitGame = (typeof LIMIT_GAMES)[number];

interface LimitRow {
  sub_category_id: number;
  game: string;
  type_id: number;
  max_tickets: number;
}

interface TierRow {
  id: number;
  category_id: number | string;
  game_type: number | string;
  type_name: string;
}
const gameOfTier = (t: Pick<TierRow, 'game_type'>): '3D' | '4D' => (Number(t.game_type) === 2 ? '3D' : '4D');

/** The limits of every digit lottery (1D / 2D, and each 3D / 4D tier), for the Ticket limits screen. */
export async function listNumberLimits() {
  const [lotteries, rows, tiers] = await Promise.all([
    db('ticket_category').where('category', CATEGORY.DIGITS).orderBy('id').select('id', 'sub_category') as Promise<
      { id: number; sub_category: string }[]
    >,
    db('api_number_limits').select('sub_category_id', 'game', 'type_id', 'max_tickets') as Promise<LimitRow[]>,
    db('3d_4d_types').select('id', 'category_id', 'game_type', 'type_name').orderBy('id') as Promise<TierRow[]>,
  ]);
  const limitOf = (lottery: number, game: string, typeId: number) => {
    const row = rows.find(
      (r) => Number(r.sub_category_id) === lottery && r.game === game && Number(r.type_id) === typeId,
    );
    return row ? Number(row.max_tickets) : null;
  };
  return {
    mode: env.NUMBER_LIMIT_MODE,
    lotteries: lotteries.map((l) => {
      const id = Number(l.id);
      return {
        subCategoryId: id,
        lottery: String(l.sub_category).trim(),
        // 3D / 4D here: the limit shared by all tiers (only used by a lottery without tiers)
        limits: Object.fromEntries(LIMIT_GAMES.map((g) => [g, limitOf(id, g, 0)])) as Record<LimitGame, number | null>,
        tiers: tiers
          .filter((t) => Number(t.category_id) === id)
          .map((t) => ({
            typeId: Number(t.id),
            game: gameOfTier(t),
            name: String(t.type_name).trim(),
            maxTickets: limitOf(id, gameOfTier(t), Number(t.id)),
          })),
      };
    }),
  };
}

/** Sets (or with null removes) the limit of one lottery and game (and 3D / 4D tier). */
export async function setNumberLimit(
  input: { subCategoryId: number; game: LimitGame; typeId?: number | null; maxTickets: number | null },
  actor: Principal,
) {
  const result = await withTransaction(async (trx) => {
    const lottery = await trx('ticket_category').where('id', input.subCategoryId).first();
    if (!lottery || String(lottery.category) !== CATEGORY.DIGITS)
      throw invalidField('subCategoryId', 'Unknown digit lottery');
    const typeId = input.typeId ?? null;
    let tierName: string | null = null;
    if (typeId !== null) {
      const tier = (await trx('3d_4d_types').where('id', typeId).first()) as TierRow | undefined;
      if (!tier || Number(tier.category_id) !== input.subCategoryId || gameOfTier(tier) !== input.game)
        throw invalidField('typeId', `Unknown ${input.game} type of this lottery`);
      tierName = String(tier.type_name).trim();
    } else if (input.game === '3D' || input.game === '4D') {
      const tiersOf = trx('3d_4d_types').where('category_id', input.subCategoryId);
      const hasTiers = await (
        input.game === '3D' ? tiersOf.where('game_type', 2) : tiersOf.whereNot('game_type', 2)
      ).first();
      if (hasTiers) throw invalidField('typeId', `Choose the ${input.game} type: each type has its own limit`);
    }
    const where = { sub_category_id: input.subCategoryId, game: input.game, type_id: typeId ?? 0 };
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
      typeId,
      typeName: tierName,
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
  /** 3D / 4D: the price row bought (3d_price_selections / 4d_price_selections), which gives the tier */
  priceId3d?: number | null;
  priceId4d?: number | null;
}

const tierSql = (prefix: string, numberColumn: string) =>
  `CASE WHEN LENGTH(${numberColumn}) = 3 THEN ${prefix}3.type_id WHEN LENGTH(${numberColumn}) = 4 THEN ${prefix}4.type_id ELSE 0 END`;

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
    .select('game', 'type_id', 'max_tickets')) as { game: string; type_id: number; max_tickets: number }[];
  if (!limits.length) return;
  const limitOf = new Map(limits.map((l) => [`${l.game}|${Number(l.type_id)}`, Number(l.max_tickets)]));

  // the tier of each 3D / 4D line, from the price row bought
  const ids3 = [...new Set(lines.map((l) => l.priceId3d).filter((v): v is number => Boolean(v)))];
  const ids4 = [...new Set(lines.map((l) => l.priceId4d).filter((v): v is number => Boolean(v)))];
  const [p3, p4] = await Promise.all([
    ids3.length ? trx('3d_price_selections').whereIn('id', ids3).select('id', 'type_id') : [],
    ids4.length ? trx('4d_price_selections').whereIn('id', ids4).select('id', 'type_id') : [],
  ]);
  const tier3 = new Map((p3 as { id: number; type_id: number }[]).map((r) => [Number(r.id), Number(r.type_id)]));
  const tier4 = new Map((p4 as { id: number; type_id: number }[]).map((r) => [Number(r.id), Number(r.type_id)]));

  // scope 0 = the limit covers every tier (1D / 2D, or a shared 3D / 4D limit)
  const wanted = new Map<
    string,
    { game: string; position: string; number: string; scope: number; limit: number; count: number }
  >();
  for (const l of lines) {
    const tier =
      l.game === '3D'
        ? (tier3.get(Number(l.priceId3d)) ?? 0)
        : l.game === '4D'
          ? (tier4.get(Number(l.priceId4d)) ?? 0)
          : 0;
    const own = tier ? limitOf.get(`${l.game}|${tier}`) : undefined;
    const limit = own ?? limitOf.get(`${l.game}|0`);
    if (limit === undefined) continue;
    const scope = own !== undefined ? tier : 0;
    const key = `${l.position}|${l.number}|${scope}`;
    const entry = wanted.get(key) ?? { game: l.game, position: l.position, number: l.number, scope, limit, count: 0 };
    entry.count += l.count;
    wanted.set(key, entry);
  }
  if (!wanted.size) return;

  await trx('lotterygames').where('id', draw.id).forUpdate().first();
  const pairs = [...wanted.values()];
  const match = (q: Knex.QueryBuilder, alias: string, positionColumn: string) =>
    q.where((w) => {
      for (const p of pairs) w.orWhere({ [`${alias}.${positionColumn}`]: p.position, [`${alias}.number`]: p.number });
    });
  const [customer, shop, names] = await Promise.all([
    match(
      trx('digits_prizeselection as d')
        .leftJoin('3d_price_selections as t3', 't3.id', 'd.3d_id')
        .leftJoin('4d_price_selections as t4', 't4.id', 'd.4d_id')
        .where('d.ticket_id', draw.id)
        .select('d.selected_position as position', 'd.number', trx.raw(`${tierSql('t', 'd.number')} AS tier`)),
      'd',
      'selected_position',
    )
      .sum({ n: 'd.count' })
      .groupBy('d.selected_position', 'd.number', 'tier'),
    match(
      trx('api_shop_digit_lines as l')
        .leftJoin('3d_price_selections as t3', 't3.id', 'l.price_id_3d')
        .leftJoin('4d_price_selections as t4', 't4.id', 'l.price_id_4d')
        .where('l.draw_id', draw.id)
        .select('l.position', 'l.number', trx.raw(`${tierSql('t', 'l.number')} AS tier`)),
      'l',
      'position',
    )
      .sum({ n: 'l.count' })
      .groupBy('l.position', 'l.number', 'tier'),
    pairs.some((p) => p.scope)
      ? trx('3d_4d_types')
          .whereIn(
            'id',
            pairs.filter((p) => p.scope).map((p) => p.scope),
          )
          .select('id', 'type_name')
      : [],
  ]);
  const tierName = new Map(
    (names as { id: number; type_name: string }[]).map((t) => [Number(t.id), String(t.type_name).trim()]),
  );
  const sold = new Map<string, number>(); // position|number|tier
  for (const r of [...customer, ...shop] as { position: string; number: string; tier: unknown; n: unknown }[]) {
    const key = `${r.position}|${r.number}|${Number(r.tier) || 0}`;
    sold.set(key, (sold.get(key) ?? 0) + Number(r.n));
  }
  const soldOf = (p: (typeof pairs)[number]) =>
    p.scope
      ? (sold.get(`${p.position}|${p.number}|${p.scope}`) ?? 0)
      : [...sold.entries()].filter(([k]) => k.startsWith(`${p.position}|${p.number}|`)).reduce((n, [, v]) => n + v, 0);

  const over = pairs
    .map((p) => ({ ...p, already: soldOf(p) }))
    .filter((p) => p.already + p.count > p.limit)
    .map((p) => {
      const left = Math.max(p.limit - p.already, 0);
      const name = p.scope ? (tierName.get(p.scope) ?? null) : null;
      // a tier name such as "3D Diamond" already says the game
      const what = name ? (name.toUpperCase().startsWith(p.game) ? name : `${p.game} ${name}`) : p.game;
      return {
        game: p.game,
        typeId: p.scope || null,
        typeName: name,
        position: p.position,
        number: p.number,
        limit: p.limit,
        sold: p.already,
        ticketsStillAvailable: left,
        // owner 2026-12-12: the refusal reads "Cannot be purchased"
        message: `Cannot be purchased: ${what} ${p.position} ${p.number} ${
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
