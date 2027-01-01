import type { Knex } from 'knex';
import { AppError } from '../../common/errors.js';
import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { CATEGORY } from '../../db/repositories/catalogue.repository.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import { audit, invalidField } from '../admin/admin-common.js';
import type { Principal } from '../auth/tokens.service.js';

/**
 * Blocked numbers (owner 2027-01-01). Staff list numbers of a digit lottery, per board:
 * - blocked: nobody can buy the number ("2027", or 12 and 34 on AB and BC);
 * - limited to n people: once n people bought it for a draw, nobody can buy it for that draw any
 *   more ("when 10 people entered 2000, nobody can enter it after that"). Counted per board and
 *   draw, all 3D / 4D types together; a customer counts once, each shop bill counts as one person.
 * A rule applies to every draw until staff remove it. Tickets already sold stay valid. Any purchase
 * or shop bill with such a number is refused whole (nothing is charged).
 */

export const RULE_POSITIONS = ['A', 'B', 'C', 'AB', 'BC', 'AC', 'ABC', 'ABCD'] as const;
export type RulePosition = (typeof RULE_POSITIONS)[number];
const gameOf = (position: string) => `${position.length}D`;

interface RuleRow {
  id: number;
  sub_category_id: number;
  position: string;
  number: string;
  max_buyers: number | null;
  updated_at: string;
}
interface Pair {
  position: string;
  number: string;
}
const keyOf = (p: Pair) => `${p.position}|${p.number}`;

/** Every rule, for the Blocked numbers screen. */
export async function listNumberRules() {
  const rows = (await db('api_number_rules as r')
    .leftJoin('ticket_category as c', 'c.id', 'r.sub_category_id')
    .orderBy(['r.sub_category_id', { column: db.raw('LENGTH(r.position)') as never }, 'r.position', 'r.number'])
    .select('r.*', 'c.sub_category as lottery')) as (RuleRow & { lottery: string | null })[];
  return rows.map((r) => ({
    id: Number(r.id),
    subCategoryId: Number(r.sub_category_id),
    lottery: String(r.lottery ?? '').trim(),
    game: gameOf(r.position),
    position: r.position,
    number: r.number,
    maxBuyers: r.max_buyers === null ? null : Number(r.max_buyers),
    updatedAt: r.updated_at,
  }));
}

/** Adds the numbers on every chosen board; a number already listed gets the new rule. */
export async function saveNumberRules(
  input: { subCategoryId: number; positions: RulePosition[]; numbers: string[]; maxBuyers: number | null },
  actor: Principal,
) {
  const positions = [...new Set(input.positions)];
  const numbers = [...new Set(input.numbers)];
  const digits = positions[0]!.length;
  if (positions.some((p) => p.length !== digits)) throw invalidField('positions', 'Choose boards of one game');
  const wrong = numbers.filter((n) => n.length !== digits);
  if (wrong.length)
    throw invalidField('numbers', `${digits}D numbers have ${digits} digit(s): check ${wrong.slice(0, 5).join(', ')}`);

  const saved = await withTransaction(async (trx) => {
    const lottery = await trx('ticket_category').where('id', input.subCategoryId).first();
    if (!lottery || String(lottery.category) !== CATEGORY.DIGITS)
      throw invalidField('subCategoryId', 'Unknown digit lottery');
    const values = {
      max_buyers: input.maxBuyers,
      updated_by_type: actor.type,
      updated_by_id: actor.id,
      updated_at: currentDateTime(),
    };
    const before = (await trx('api_number_rules')
      .where('sub_category_id', input.subCategoryId)
      .whereIn('position', positions)
      .whereIn('number', numbers)
      .select('position', 'number', 'max_buyers')) as RuleRow[];
    await trx('api_number_rules')
      .insert(
        positions.flatMap((position) =>
          numbers.map((number) => ({ sub_category_id: input.subCategoryId, position, number, ...values })),
        ),
      )
      .onConflict(['sub_category_id', 'position', 'number'])
      .merge(['max_buyers', 'updated_by_type', 'updated_by_id', 'updated_at']);
    const after = {
      subCategoryId: input.subCategoryId,
      lottery: String(lottery.sub_category).trim(),
      positions,
      numbers,
      maxBuyers: input.maxBuyers,
    };
    await audit(
      actor,
      'catalogue.number_rules.save',
      { type: 'ticket_category', id: input.subCategoryId },
      { before: before.map((b) => ({ position: b.position, number: b.number, maxBuyers: b.max_buyers })), after },
      trx,
    );
    return { ...after, saved: positions.length * numbers.length };
  });
  logActivity({
    action: 'catalogue.number_rules.save',
    entity: { type: 'ticket_category', id: input.subCategoryId },
    details: saved,
  });
  return saved;
}

/** Unblocks: the numbers can be sold again at once. */
export async function removeNumberRules(ids: number[], actor: Principal) {
  const removed = await withTransaction(async (trx) => {
    const rows = (await trx('api_number_rules').whereIn('id', ids).forUpdate()) as RuleRow[];
    if (!rows.length) return [];
    await trx('api_number_rules')
      .whereIn(
        'id',
        rows.map((r) => r.id),
      )
      .delete();
    const before = rows.map((r) => ({
      subCategoryId: Number(r.sub_category_id),
      position: r.position,
      number: r.number,
      maxBuyers: r.max_buyers,
    }));
    await audit(
      actor,
      'catalogue.number_rules.remove',
      { type: 'ticket_category', id: before[0]!.subCategoryId },
      { before, after: null },
      trx,
    );
    return before;
  });
  if (removed.length)
    logActivity({
      action: 'catalogue.number_rules.remove',
      entity: { type: 'ticket_category', id: removed[0]!.subCategoryId },
      details: { removed },
    });
  return { removed: removed.length };
}

/** How many people bought each number for a draw: customers once each, every shop bill as one. */
async function buyersOf(exec: Knex, drawId: number, pairs: Pair[]) {
  const buyers = new Map<string, number>();
  if (!pairs.length) return buyers;
  const only = (q: Knex.QueryBuilder, position: string) =>
    q.where((w) => {
      for (const p of pairs) w.orWhere({ [position]: p.position, number: p.number });
    });
  const rows = [
    ...(await only(exec('digits_prizeselection').where('ticket_id', drawId), 'selected_position')
      .groupBy('selected_position', 'number')
      .select('selected_position as position', 'number')
      .countDistinct({ n: 'user_id' })),
    ...(await only(exec('api_shop_digit_lines').where('draw_id', drawId), 'position')
      .groupBy('position', 'number')
      .select('position', 'number')
      .countDistinct({ n: 'bill_id' })),
  ] as (Pair & { n: unknown })[];
  for (const r of rows) buyers.set(keyOf(r), (buyers.get(keyOf(r)) ?? 0) + Number(r.n));
  return buyers;
}

/**
 * The numbers an app must not accept while the buyer types: `blocked` for every draw, and `full`
 * for the given draw (its number of people is reached).
 */
export async function unavailableNumbers(subCategoryId: number, drawId?: number) {
  const rules = (await db('api_number_rules')
    .where('sub_category_id', subCategoryId)
    .orderBy(['position', 'number'])) as RuleRow[];
  const view = (r: RuleRow) => ({ type: gameOf(r.position), position: r.position, number: r.number });
  const limited = rules.filter((r) => r.max_buyers !== null);
  const buyers = drawId ? await buyersOf(db, drawId, limited) : new Map<string, number>();
  return {
    blocked: rules.filter((r) => r.max_buyers === null).map(view),
    full: limited.filter((r) => (buyers.get(keyOf(r)) ?? 0) >= Number(r.max_buyers)).map(view),
  };
}

/**
 * Purchase check, inside the purchase / shop bill transaction and before its other checks. The
 * rules are read with a lock and the draw row is locked before counting, so the count sees every
 * purchase already made and two purchases cannot both be the last person.
 */
export async function assertNumbersAllowed(
  trx: Knex.Transaction,
  draw: { id: number; sub_category: string | number },
  lines: Pair[],
) {
  // the old app's route takes position and number as sent
  const wanted = new Map<string, Pair>();
  for (const l of lines) {
    const position = l.position.trim().toUpperCase();
    const pair = { position, number: l.number.trim().padStart(position.length, '0') };
    wanted.set(keyOf(pair), pair);
  }
  if (!wanted.size) return;
  const all = [...wanted.values()];
  const rules = (
    (await trx('api_number_rules')
      .where('sub_category_id', Number(draw.sub_category))
      .whereIn('number', [...new Set(all.map((p) => p.number))])
      .forShare()) as RuleRow[]
  ).filter((r) => wanted.has(keyOf(r)));
  if (!rules.length) return;

  const limited = rules.filter((r) => r.max_buyers !== null);
  let buyers = new Map<string, number>();
  if (limited.length) {
    await trx('lotterygames').where('id', draw.id).forUpdate().first();
    buyers = await buyersOf(trx, draw.id, limited);
  }
  const refused = rules
    .filter((r) => r.max_buyers === null || (buyers.get(keyOf(r)) ?? 0) >= Number(r.max_buyers))
    .map((r) => {
      const what = `${gameOf(r.position)} ${r.position} ${r.number}`;
      return {
        game: gameOf(r.position),
        position: r.position,
        number: r.number,
        message:
          r.max_buyers === null
            ? `Cannot be purchased: ${what} is blocked`
            : `Cannot be purchased: ${what} is closed for this draw`,
      };
    });
  if (refused.length)
    throw new AppError(
      409,
      'NUMBER_BLOCKED',
      refused.length === 1
        ? refused[0]!.message
        : `Cannot be purchased: ${refused.map((r) => `${r.position} ${r.number}`).join(', ')} are not available`,
      refused,
    );
}
