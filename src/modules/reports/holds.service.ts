import type { Knex } from 'knex';
import { AppError, notFound } from '../../common/errors.js';
import { money, ZERO, type Money } from '../../common/money.js';
import { addDays, currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import type { HoldBidsRow, LotterygamesRow } from '../../db/schema.generated.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import type { Principal } from '../auth/tokens.service.js';
import { previewDigitLineWinnings } from '../results/results.service.js';
import { planShopLines } from '../shops/shop-settlement.js';

/**
 * Digit draw bidding and holds (PHP submit_lottery_subcategory, hold_number, lottery_bidding,
 * download_extra_tickets_csv, getWinningAmount), with the owner's answers of HOLD_PLAN.md §4:
 *
 * - every ticket of the draw counts: customer tickets and shop tickets (H3);
 * - the hold is per number: for each number of a position (and 3D / 4D tier) the company keeps
 *   up to the hold, the rest is extra — 100 sold, hold 10 → 90 extra (H1). The first tickets
 *   sold are the held ones (H5, queue);
 * - a hold may be set before any sale, with no "max = sold" limit (H2);
 * - holds are used only on the lotteries in api_hold_lotteries (Kerala and Dear, H4);
 * - there is no default hold (owner, 2026-12-04): the admin enters each hold. A position
 *   without a hold has nothing held and no extra, like PHP ("Nil"; owner 2026-12-11).
 * - a single number may have its own hold (owner, 2026-12-11; api_hold_numbers): it replaces
 *   the position hold for that number only; 0 keeps nothing (all of it is extra). Removing it
 *   goes back to the position hold.
 */

export type DigitGame = '1D' | '2D' | '3D' | '4D';
export const HOLD_POSITIONS = ['A', 'B', 'C', 'AB', 'BC', 'AC', 'ABC', 'ABCD'] as const;
export type HoldPosition = (typeof HOLD_POSITIONS)[number];
const GAME_OF: Record<HoldPosition, DigitGame> = {
  A: '1D',
  B: '1D',
  C: '1D',
  AB: '2D',
  BC: '2D',
  AC: '2D',
  ABC: '3D',
  ABCD: '4D',
};
export const POSITIONS_OF: Record<DigitGame, HoldPosition[]> = {
  '1D': ['A', 'B', 'C'],
  '2D': ['AB', 'BC', 'AC'],
  '3D': ['ABC'],
  '4D': ['ABCD'],
};
const gameOfNumber = (number: string): DigitGame => (['1D', '2D', '3D', '4D'] as const)[number.length - 1] ?? '1D';

export interface BiddingFilter {
  agentId?: number;
  userId?: number;
}

async function findDraw(drawId: number): Promise<LotterygamesRow> {
  const draw = await db<LotterygamesRow>('lotterygames').where('id', drawId).first();
  if (!draw) throw notFound('Draw not found');
  return draw;
}

// ---------------------------------------------------------------------------
// Ticket lines of a draw (customer + shop), in order of sale
// ---------------------------------------------------------------------------

interface SaleLine {
  source: 'customer' | 'shop';
  id: number;
  number: string;
  position: string;
  typeId: number | null;
  count: number;
  at: string;
}

const tierSql = (prefix: string, length: string) =>
  `CASE WHEN ${length} = 3 THEN ${prefix}3.type_id WHEN ${length} = 4 THEN ${prefix}4.type_id ELSE NULL END`;

async function customerLines(drawId: number, filter: BiddingFilter = {}): Promise<SaleLine[]> {
  const query = db('digits_prizeselection as d')
    .leftJoin('3d_price_selections as t3', 't3.id', 'd.3d_id')
    .leftJoin('4d_price_selections as t4', 't4.id', 'd.4d_id')
    .leftJoin('users as s', 's.id', 'd.user_id')
    .where('d.ticket_id', drawId)
    .select(
      'd.id',
      'd.number',
      'd.selected_position as position',
      'd.count',
      'd.created_at as at',
      db.raw(`${tierSql('t', 'LENGTH(d.number)')} AS type_id`),
    );
  if (filter.userId) query.where('d.user_id', filter.userId);
  if (filter.agentId) query.where('s.agent_id', filter.agentId);
  const rows = (await query) as {
    id: number;
    number: string;
    position: string;
    count: number;
    at: string | Date | null;
    type_id: number | null;
  }[];
  return rows.map((r) => ({
    source: 'customer',
    id: Number(r.id),
    number: r.number,
    position: r.position,
    typeId: r.type_id ? Number(r.type_id) : null,
    count: Number(r.count),
    at: stamp(r.at),
  }));
}

async function shopLines(drawId: number): Promise<SaleLine[]> {
  const rows = (await db('api_shop_digit_lines as l')
    .leftJoin('3d_price_selections as t3', 't3.id', 'l.price_id_3d')
    .leftJoin('4d_price_selections as t4', 't4.id', 'l.price_id_4d')
    .where('l.draw_id', drawId)
    .select(
      'l.id',
      'l.number',
      'l.position',
      'l.count',
      'l.created_at as at',
      db.raw(`${tierSql('t', 'LENGTH(l.number)')} AS type_id`),
    )) as {
    id: number;
    number: string;
    position: string;
    count: number;
    at: string | Date | null;
    type_id: number | null;
  }[];
  return rows.map((r) => ({
    source: 'shop',
    id: Number(r.id),
    number: r.number,
    position: r.position,
    typeId: r.type_id ? Number(r.type_id) : null,
    count: Number(r.count),
    at: stamp(r.at),
  }));
}

function stamp(value: string | Date | null): string {
  if (!value) return '';
  if (value instanceof Date) {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${p(value.getMonth() + 1)}-${p(value.getDate())} ${p(value.getHours())}:${p(value.getMinutes())}:${p(value.getSeconds())}`;
  }
  return String(value);
}

/** All tickets of the draw in order of sale (H5: the first ones sold are held). */
async function drawSales(drawId: number): Promise<SaleLine[]> {
  const [customer, shop] = await Promise.all([customerLines(drawId), shopLines(drawId)]);
  return [...customer, ...shop].sort(
    (a, b) => a.at.localeCompare(b.at) || (a.source === b.source ? 0 : a.source === 'customer' ? -1 : 1) || a.id - b.id,
  );
}

const keyOf = (l: { number: string; position: string; typeId: number | null }) =>
  `${l.number}|${l.position}|${l.typeId ?? ''}`;

// ---------------------------------------------------------------------------
// Holds in force on a draw
// ---------------------------------------------------------------------------

export interface HoldRule {
  id: number | null;
  position: string;
  /** 3D / 4D tier; null = no tier (counts only for tickets without a tier, like PHP) */
  typeId: number | null;
  typeName: string | null;
  count: number;
}

/** Owner 2026-12-11: a hold for one number (replaces the position hold for that number). */
export interface NumberHold {
  position: string;
  typeId: number | null;
  typeName: string | null;
  number: string;
  count: number;
}

interface DrawHolds {
  enabled: boolean;
  rules: HoldRule[];
  numberHolds: NumberHold[];
  /**
   * Tickets kept per number for this position / tier; null = no hold (everything kept, nothing
   * extra). With `number`, that number's own hold wins over the position hold.
   */
  holdFor(position: string, typeId: number | null, number?: string): number | null;
  /** The number's own hold, if it has one. */
  ownHold(position: string, typeId: number | null, number: string): number | null;
}

const numberKey = (position: string, typeId: number | null, number: string) => `${position}|${typeId ?? 0}|${number}`;

/** Whether the lottery uses holds (H4: Kerala and Dear). */
async function usesHolds(subCategoryId: number) {
  return Boolean(await db('api_hold_lotteries').where('sub_category_id', subCategoryId).first());
}

/** The lotteries that use holds, with their names. */
export async function holdLotteries() {
  const rows = (await db('api_hold_lotteries as h')
    .join('ticket_category as c', 'c.id', 'h.sub_category_id')
    .select('h.sub_category_id', 'c.sub_category')
    .orderBy('h.sub_category_id')) as { sub_category_id: number; sub_category: string }[];
  return rows.map((r) => ({ subCategoryId: Number(r.sub_category_id), lottery: r.sub_category.trim() }));
}

async function drawHolds(draw: LotterygamesRow): Promise<DrawHolds> {
  if (!(await usesHolds(Number(draw.sub_category))))
    return { enabled: false, rules: [], numberHolds: [], holdFor: () => null, ownHold: () => null };

  const [rows, numberRows] = await Promise.all([
    db<HoldBidsRow>('hold_bids').where('ticket_id', draw.id).orderBy('id'),
    db('api_hold_numbers')
      .where('draw_id', draw.id)
      .select('position', 'type_id', 'number', 'hold_count')
      .orderBy(['position', 'type_id', 'number']) as Promise<
      { position: string; type_id: number; number: string; hold_count: number }[]
    >,
  ]);
  const perNumber = new Map(
    numberRows.map((r) => [numberKey(r.position, Number(r.type_id) || null, r.number), Number(r.hold_count)] as const),
  );
  // the same position / tier entered twice adds up, like PHP lottery_bidding (SUM(count))
  const own = new Map<string, { id: number; count: number }>();
  for (const r of rows) {
    const tier = r.type_id ? Number(r.type_id) : null;
    const key = `${r.position}|${tier ?? ''}`;
    const prev = own.get(key);
    own.set(key, { id: prev?.id ?? r.id, count: (prev?.count ?? 0) + Number(r.count) });
  }
  const typeIds = [
    ...new Set([
      ...[...own.keys()].map((k) => k.split('|')[1]).filter(Boolean),
      ...numberRows.filter((r) => Number(r.type_id)).map((r) => String(r.type_id)),
    ]),
  ].map(Number);
  const types = typeIds.length ? await db('3d_4d_types').select('id', 'type_name').whereIn('id', typeIds) : [];
  const typeNames = new Map(types.map((t: { id: number; type_name: string }) => [Number(t.id), t.type_name]));

  const rules: HoldRule[] = [...own.entries()].map(([key, v]) => {
    const [position, tier] = key.split('|') as [string, string];
    return {
      id: v.id,
      position,
      typeId: tier ? Number(tier) : null,
      typeName: tier ? (typeNames.get(Number(tier)) ?? null) : null,
      count: v.count,
    };
  });
  rules.sort(
    (a, b) => HOLD_POSITIONS.indexOf(a.position as HoldPosition) - HOLD_POSITIONS.indexOf(b.position as HoldPosition),
  );

  const numberHolds: NumberHold[] = numberRows.map((r) => {
    const typeId = Number(r.type_id) || null;
    return {
      position: r.position,
      typeId,
      typeName: typeId ? (typeNames.get(typeId) ?? null) : null,
      number: r.number,
      count: Number(r.hold_count),
    };
  });
  numberHolds.sort(
    (a, b) =>
      HOLD_POSITIONS.indexOf(a.position as HoldPosition) - HOLD_POSITIONS.indexOf(b.position as HoldPosition) ||
      (a.typeId ?? 0) - (b.typeId ?? 0) ||
      a.number.localeCompare(b.number),
  );

  return {
    enabled: true,
    rules,
    numberHolds,
    ownHold(position, typeId, number) {
      return perNumber.get(numberKey(position, typeId, number)) ?? null;
    },
    holdFor(position, typeId, number) {
      const game = GAME_OF[position as HoldPosition];
      if (!game) return null;
      if (number !== undefined) {
        const own = perNumber.get(numberKey(position, typeId, number));
        if (own !== undefined) return own;
      }
      // a 3D / 4D hold counts only for its own tier: an old hold saved without a tier is not used
      // for tickets of a tier, like PHP (owner 2026-12-11)
      if (typeId !== null) return own.get(`${position}|${typeId}`)?.count ?? null;
      return own.get(`${position}|`)?.count ?? null;
    },
  };
}

/** Held / extra of every ticket line, first sold first held (H5). */
function allocate(lines: SaleLine[], holds: DrawHolds) {
  const left = new Map<string, number>();
  return lines.map((line) => {
    const hold = holds.holdFor(line.position, line.typeId, line.number);
    if (hold === null) return { line, held: line.count, extra: 0 };
    const key = keyOf(line);
    const remaining = left.get(key) ?? hold;
    const held = Math.min(remaining, line.count);
    left.set(key, remaining - held);
    return { line, held, extra: line.count - held };
  });
}

async function typeNamesOf(typeIds: (number | null)[]) {
  const ids = [...new Set(typeIds.filter((id): id is number => id !== null))];
  const types = ids.length ? await db('3d_4d_types').select('id', 'type_name').whereIn('id', ids) : [];
  return new Map(types.map((t: { id: number; type_name: string }) => [Number(t.id), t.type_name]));
}

/** MySQL text order of the numbers, as the PHP page showed them ('2224' before '224'). */
const byNumber = (a: { number: string; position: string; typeId: number | null }, b: typeof a) =>
  (a.number < b.number ? -1 : a.number > b.number ? 1 : 0) ||
  HOLD_POSITIONS.indexOf(a.position as HoldPosition) - HOLD_POSITIONS.indexOf(b.position as HoldPosition) ||
  (a.typeId ?? 0) - (b.typeId ?? 0);

// ---------------------------------------------------------------------------
// Bidding (sold, held and extra per number)
// ---------------------------------------------------------------------------

/**
 * Tickets sold per number, position and 3D / 4D tier, with the hold and the extra.
 * With a customer or agent filter only that customer's tickets count and held / extra are not
 * worked out (holds apply to the whole draw).
 */
export async function digitBidding(drawId: number, filter: BiddingFilter) {
  const draw = await findDraw(drawId);
  const filtered = Boolean(filter.userId || filter.agentId);
  const [lines, holds] = await Promise.all([
    filtered ? customerLines(drawId, filter) : drawSales(drawId),
    drawHolds(draw),
  ]);

  const groups = new Map<
    string,
    {
      number: string;
      position: string;
      typeId: number | null;
      count: number;
      customerCount: number;
      shopCount: number;
      held: number;
      extra: number;
    }
  >();
  for (const { line, held, extra } of allocate(lines, holds)) {
    const key = keyOf(line);
    const g = groups.get(key) ?? {
      number: line.number,
      position: line.position,
      typeId: line.typeId,
      count: 0,
      customerCount: 0,
      shopCount: 0,
      held: 0,
      extra: 0,
    };
    g.count += line.count;
    if (line.source === 'customer') g.customerCount += line.count;
    else g.shopCount += line.count;
    g.held += held;
    g.extra += extra;
    groups.set(key, g);
  }
  const typeNames = await typeNamesOf([...groups.values()].map((g) => g.typeId));
  const withHolds = holds.enabled && !filtered;

  const rows = [...groups.values()].sort(byNumber).map((g) => {
    const hold = withHolds ? holds.holdFor(g.position, g.typeId, g.number) : null;
    return {
      number: g.number,
      position: g.position,
      typeId: g.typeId,
      typeName: g.typeId ? (typeNames.get(g.typeId) ?? null) : null,
      count: g.count,
      customerCount: g.customerCount,
      shopCount: g.shopCount,
      // no hold on this position: nothing held, nothing extra ("Nil")
      hold,
      /** owner 2026-12-11: true when this number has its own hold */
      ownHold: withHolds && holds.ownHold(g.position, g.typeId, g.number) !== null,
      held: hold === null ? null : g.held,
      extra: hold === null ? null : g.extra,
    };
  });

  return {
    draw: { id: draw.id, subCategoryId: Number(draw.sub_category), drawDate: draw.draw_date, drawTime: draw.draw_time },
    holdsEnabled: holds.enabled,
    lines: rows,
    holds: holds.rules,
    numberHolds: holds.numberHolds,
    totalTickets: rows.reduce((n, r) => n + r.count, 0),
    totalExtra: withHolds ? rows.reduce((n, r) => n + (r.extra ?? 0), 0) : null,
  };
}

// ---------------------------------------------------------------------------
// Extra tickets (PHP download_extra_tickets_csv)
// ---------------------------------------------------------------------------

export interface ExtraSection {
  game: DigitGame;
  typeId: number | null;
  typeName: string | null;
  positions: HoldPosition[];
  /** per number: extra tickets per position; null where nothing is extra ("Nil") */
  rows: { number: string; extra: Record<string, number | null> }[];
}

/** Numbers sold beyond the hold, per game and 3D / 4D tier (only numbers with an extra). */
export async function extraTickets(drawId: number) {
  return (await extraReport(drawId)).report;
}

/** The extra tickets, and every number sold per game / 3D / 4D tier (for the file). */
async function extraReport(drawId: number) {
  const report = await digitBidding(drawId, {});
  const sold = new Map<
    string,
    { game: DigitGame; typeId: number | null; typeName: string | null; numbers: string[] }
  >();
  for (const line of report.lines) {
    const game = gameOfNumber(line.number);
    const tier = game === '3D' || game === '4D' ? line.typeId : null;
    const key = `${game}|${tier ?? ''}`;
    const entry = sold.get(key) ?? { game, typeId: tier, typeName: tier ? line.typeName : null, numbers: [] };
    if (!entry.numbers.includes(line.number)) entry.numbers.push(line.number);
    sold.set(key, entry);
  }
  const lottery = await db('ticket_category').select('sub_category').where('id', report.draw.subCategoryId).first();
  const sections = new Map<string, ExtraSection>();
  for (const line of report.lines) {
    if (!line.extra) continue;
    const game = gameOfNumber(line.number);
    const tier = game === '3D' || game === '4D' ? line.typeId : null;
    const key = `${game}|${tier ?? ''}`;
    const section = sections.get(key) ?? {
      game,
      typeId: tier,
      typeName: tier ? line.typeName : null,
      positions: POSITIONS_OF[game],
      rows: [],
    };
    let row = section.rows.find((r) => r.number === line.number);
    if (!row) {
      row = { number: line.number, extra: Object.fromEntries(section.positions.map((p) => [p, null])) };
      section.rows.push(row);
    }
    row.extra[line.position] = (row.extra[line.position] ?? 0) + line.extra;
    sections.set(key, section);
  }
  const order: DigitGame[] = ['1D', '2D', '3D', '4D'];
  const byGame = <T extends { game: DigitGame; typeId: number | null }>(a: T, b: T) =>
    order.indexOf(a.game) - order.indexOf(b.game) || (a.typeId ?? 0) - (b.typeId ?? 0);
  return {
    report: {
      draw: { ...report.draw, lottery: lottery?.sub_category?.trim() ?? null },
      holdsEnabled: report.holdsEnabled,
      sections: [...sections.values()].sort(byGame),
      totalExtra: report.totalExtra ?? 0,
    },
    sold: [...sold.values()].sort(byGame),
  };
}

/** The Extra Tickets file for a draw: { fileName, csv }. */
export async function extraTicketsFile(drawId: number) {
  const { report, sold } = await extraReport(drawId);
  return { fileName: extraTicketsFileName(report), csv: extraTicketsCsv(report, sold) };
}

/**
 * The extra tickets as the PHP CSV laid them out (opens in Excel; numbers kept as text).
 * Owner 2026-12-11: on a lottery with holds, 1D lists every number 0-9 and 2D every number
 * 00-99 (from 0, sold or not), 3D / 4D every number sold; nothing extra = "Nil".
 */
function extraTicketsCsv(
  report: Awaited<ReturnType<typeof extraTickets>>,
  sold: Awaited<ReturnType<typeof extraReport>>['sold'],
) {
  const text = (v: string | number) => `\t${v}`;
  const time = (() => {
    const [h = '0', m = '00'] = String(report.draw.drawTime).split(':');
    const hour = Number(h);
    return `${String(hour % 12 || 12).padStart(2, '0')}:${m} ${hour < 12 ? 'AM' : 'PM'}`;
  })();
  const out: (string | number)[][] = [
    ['Subcategory', report.draw.lottery ?? ''],
    ['Draw Date', text(report.draw.drawDate)],
    ['Draw Time', text(time)],
    [],
  ];
  const all = (width: number) => Array.from({ length: 10 ** width }, (_, i) => String(i).padStart(width, '0'));
  const lists = report.holdsEnabled
    ? [
        { game: '1D' as DigitGame, typeId: null, typeName: null, numbers: all(1) },
        { game: '2D' as DigitGame, typeId: null, typeName: null, numbers: all(2) },
        ...sold.filter((l) => l.game === '3D' || l.game === '4D'),
      ]
    : [];
  for (const l of lists) {
    const section = report.sections.find((x) => x.game === l.game && x.typeId === l.typeId);
    const positions = POSITIONS_OF[l.game];
    const byNum = new Map((section?.rows ?? []).map((r) => [r.number, r]));
    out.push([`${l.game} - Extra Ticket Numbers${l.typeName ? ` (${l.typeName})` : ''}`]);
    out.push(['Number', ...positions.map((p) => `${p}-Count`)]);
    for (const n of l.numbers) out.push([text(n), ...positions.map((p) => text(byNum.get(n)?.extra[p] || 'Nil'))]);
    out.push([]);
  }
  const cell = (v: string | number) => {
    const t = String(v);
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return out.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

function extraTicketsFileName(report: { draw: { drawDate: string; drawTime: string } }) {
  return `extra_tickets_${report.draw.drawDate}_${String(report.draw.drawTime).replace(/:/g, '-')}.csv`;
}

// ---------------------------------------------------------------------------
// Check Winning (PHP getWinningAmount), split into held and extra
// ---------------------------------------------------------------------------

/** What the draw would pay if this 4-digit number won: per game / tier, held and extra. */
export async function checkWinning(drawId: number, winningNumber: string) {
  const draw = await findDraw(drawId);
  const [lines, holds, customerPlan, shopPlan] = await Promise.all([
    drawSales(drawId),
    drawHolds(draw),
    previewDigitLineWinnings(drawId, winningNumber),
    planShopLines(db, 'digits', drawId, winningNumber),
  ]);
  // shop line ids are BIGINT and come back as text: key both maps by number
  const byId = (plan: Map<number | string, Money>) => new Map([...plan].map(([id, win]) => [Number(id), win]));
  const customerWins = byId(customerPlan);
  const shopWins = byId(shopPlan);
  const games = new Map<
    string,
    { game: DigitGame; typeId: number | null; total: Money; held: Money; extra: Money; tickets: number }
  >();
  let customer = ZERO;
  let shop = ZERO;
  for (const { line, held } of allocate(lines, holds)) {
    const win = (line.source === 'customer' ? customerWins : shopWins).get(line.id);
    if (!win || win.lte(0)) continue;
    const heldWin = money(win.times(held).dividedBy(line.count).toFixed(2));
    const game = gameOfNumber(line.number);
    const tier = game === '3D' || game === '4D' ? line.typeId : null;
    const key = `${game}|${tier ?? ''}`;
    const g = games.get(key) ?? { game, typeId: tier, total: ZERO, held: ZERO, extra: ZERO, tickets: 0 };
    g.total = g.total.plus(win);
    g.held = g.held.plus(heldWin);
    g.extra = g.extra.plus(win.minus(heldWin));
    g.tickets += line.count;
    games.set(key, g);
    if (line.source === 'customer') customer = customer.plus(win);
    else shop = shop.plus(win);
  }
  const typeNames = await typeNamesOf([...games.values()].map((g) => g.typeId));
  const order: DigitGame[] = ['1D', '2D', '3D', '4D'];
  const rows = [...games.values()].sort(
    (a, b) => order.indexOf(a.game) - order.indexOf(b.game) || (a.typeId ?? 0) - (b.typeId ?? 0),
  );
  const total = rows.reduce((t, g) => t.plus(g.total), ZERO);
  const held = rows.reduce((t, g) => t.plus(g.held), ZERO);
  return {
    drawId,
    number: winningNumber,
    holdsEnabled: holds.enabled,
    total: total.toFixed(2),
    held: held.toFixed(2),
    extra: total.minus(held).toFixed(2),
    customers: customer.toFixed(2),
    shops: shop.toFixed(2),
    games: rows.map((g) => ({
      game: g.game,
      typeId: g.typeId,
      typeName: g.typeId ? (typeNames.get(g.typeId) ?? null) : null,
      winningTickets: g.tickets,
      total: g.total.toFixed(2),
      held: g.held.toFixed(2),
      extra: g.extra.toFixed(2),
    })),
  };
}

// ---------------------------------------------------------------------------
// Setting holds
// ---------------------------------------------------------------------------

const notEnabled = () => new AppError(422, 'HOLDS_NOT_ENABLED', 'Holds are not used for this lottery');

/** Writes one position / tier hold of a draw inside a transaction (0 removes it). */
async function writeHold(
  trx: Knex.Transaction,
  draw: LotterygamesRow,
  position: string,
  typeId: number | null,
  holdCount: number,
): Promise<{ action: 'created' | 'updated' | 'removed' | 'none'; count: number }> {
  const drawId = draw.id;
  const drawDatetime = `${draw.draw_date} ${draw.draw_time}`;
  const match = trx<HoldBidsRow>('hold_bids').where({ position, ticket_id: drawId });
  if (typeId !== null) match.where('type_id', String(typeId));
  else match.where((q) => q.whereNull('type_id').orWhere('type_id', ''));
  const existing = await match.forUpdate().orderBy('id');

  if (holdCount === 0) {
    if (existing.length)
      await trx('hold_bids')
        .whereIn(
          'id',
          existing.map((h) => h.id),
        )
        .delete();
    return { action: existing.length ? 'removed' : 'none', count: 0 };
  }
  if (existing.length) {
    const [first, ...rest] = existing;
    await trx('hold_bids').where('id', first!.id).update({ count: holdCount });
    if (rest.length)
      await trx('hold_bids')
        .whereIn(
          'id',
          rest.map((h) => h.id),
        )
        .delete();
    return { action: 'updated', count: holdCount };
  }
  await trx('hold_bids').insert({
    position,
    count: holdCount,
    subcategory_id: Number(draw.sub_category),
    draw_datetime: drawDatetime,
    ticket_id: drawId,
    // NOT NULL column: 1D/2D holds store '' like the existing rows
    type_id: typeId === null ? '' : String(typeId),
  });
  return { action: 'created', count: holdCount };
}

/** Owner 2026-12-14: holds are set per game group, never across groups. */
export const HOLD_GROUPS = ['1D', '2D', '3D4D'] as const;
export type HoldGroup = (typeof HOLD_GROUPS)[number];

/**
 * Sets the same hold on every position of ONE game group of the draw: 1D (A, B, C), 2D (AB, BC,
 * AC) or 3D/4D (every 3D and 4D tier); 0 removes that group's holds. The other groups and number
 * holds (own holds) are not touched. (Owner 2026-12-13 asked for one hold on every place; owner
 * 2026-12-14: an action on one game type must not hold or release another, so it is per group.)
 */
export async function setAllHolds(drawId: number, holdCount: number, group: HoldGroup, actor: Principal) {
  const draw = await findDraw(drawId);
  if (!(await usesHolds(Number(draw.sub_category)))) throw notEnabled();
  const tiers = (await db('3d_4d_types')
    .select('id', 'game_type')
    .where('category_id', Number(draw.sub_category))
    .orderBy('id')) as { id: number; game_type: number }[];
  const targets: { position: string; typeId: number | null }[] =
    group === '3D4D'
      ? // 3d_4d_types.game_type: 2 = 3D, otherwise 4D (as the board reads it)
        tiers.map((t) => ({ position: Number(t.game_type) === 2 ? 'ABC' : 'ABCD', typeId: Number(t.id) }))
      : POSITIONS_OF[group].map((position) => ({ position, typeId: null }));
  const positions = await withTransaction(async (trx) => {
    const done = [];
    for (const t of targets) done.push({ ...t, ...(await writeHold(trx, draw, t.position, t.typeId, holdCount)) });
    return done;
  });
  const details = { count: holdCount, group, positions: positions.length };
  await auditRepository.record({
    actorType: actor.type,
    actorId: actor.id,
    action: 'risk.hold_all',
    entityType: 'lotterygames',
    entityId: drawId,
    after: { ...details, changed: positions.filter((p) => p.action !== 'none') },
  });
  logActivity({ action: 'risk.hold_all', entity: { type: 'lotterygames', id: drawId }, details });
  return { count: holdCount, group, positions };
}

/**
 * Sets this draw's hold for a position (and 3D / 4D tier); 0 removes it (no extra on that
 * position any more). No "max = sold" limit (H2): a hold may be set before sales.
 */
export async function setHold(
  drawId: number,
  position: string,
  typeId: number | null,
  holdCount: number,
  actor: Principal,
) {
  const draw = await findDraw(drawId);
  if (!(await usesHolds(Number(draw.sub_category)))) throw notEnabled();
  if (typeId !== null) {
    const type = await db('3d_4d_types').select('id').where('id', typeId).first();
    if (!type)
      throw new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', [
        { path: 'typeId', message: 'Unknown 3D/4D type' },
      ]);
  }
  const result = await withTransaction((trx) => writeHold(trx, draw, position, typeId, holdCount));

  await auditRepository.record({
    actorType: actor.type,
    actorId: actor.id,
    action: 'risk.hold',
    entityType: 'lotterygames',
    entityId: drawId,
    after: { position, typeId, ...result },
  });
  logActivity({
    action: 'risk.hold',
    entity: { type: 'lotterygames', id: drawId },
    details: { position, typeId, ...result },
  });
  const sold = (await drawSales(drawId))
    .filter((l) => l.position === position && (typeId === null || l.typeId === typeId))
    .reduce((n, l) => n + l.count, 0);
  return { ...result, sold };
}

/**
 * Owner 2026-12-11: sets one number's own hold for this draw, position (and 3D / 4D tier).
 * It replaces the position hold for that number; 0 keeps nothing (all of it is extra);
 * null removes it (the number goes back to the position hold). No "max = sold" limit (H2).
 */
export async function setNumberHold(
  drawId: number,
  input: { position: HoldPosition; typeId: number | null; number: string; count: number | null },
  actor: Principal,
) {
  const draw = await findDraw(drawId);
  if (!(await usesHolds(Number(draw.sub_category)))) throw notEnabled();
  const game = GAME_OF[input.position];
  const invalid = (path: string, message: string) =>
    new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', [{ path, message }]);
  if (gameOfNumber(input.number) !== game || input.number.length !== Number(game[0]))
    throw invalid(
      'number',
      `A ${game} number has ${game[0]} digit${game === '1D' ? '' : 's'} for position ${input.position}`,
    );
  let typeId: number | null = null;
  if (game === '3D' || game === '4D') {
    if (input.typeId === null) throw invalid('typeId', `Choose the ${game} type`);
    // 3d_4d_types.game_type: 2 = 3D, otherwise 4D (as the board reads it)
    const tiers = db('3d_4d_types')
      .select('id')
      .where({ id: input.typeId, category_id: Number(draw.sub_category) });
    const type = await (game === '3D' ? tiers.where('game_type', 2) : tiers.whereNot('game_type', 2)).first();
    if (!type) throw invalid('typeId', `Unknown ${game} type for this lottery`);
    typeId = input.typeId;
  } else if (input.typeId !== null) {
    throw invalid('typeId', `${game} has no types`);
  }

  const where = { draw_id: drawId, position: input.position, type_id: typeId ?? 0, number: input.number };
  const result = await withTransaction(async (trx) => {
    const existing = await trx('api_hold_numbers').where(where).forUpdate().first();
    if (input.count === null) {
      if (existing) await trx('api_hold_numbers').where('id', existing.id).delete();
      return {
        action: existing ? 'removed' : 'none',
        before: existing ? Number(existing.hold_count) : null,
        count: null,
      };
    }
    const values = {
      hold_count: input.count,
      updated_by_type: actor.type,
      updated_by_id: actor.id,
      updated_at: currentDateTime(),
    };
    if (existing) await trx('api_hold_numbers').where('id', existing.id).update(values);
    else await trx('api_hold_numbers').insert({ ...where, ...values });
    return {
      action: existing ? 'updated' : 'created',
      before: existing ? Number(existing.hold_count) : null,
      count: input.count,
    };
  });

  const details = { position: input.position, typeId, number: input.number, ...result };
  await auditRepository.record({
    actorType: actor.type,
    actorId: actor.id,
    action: 'risk.hold_number',
    entityType: 'lotterygames',
    entityId: drawId,
    before: { count: result.before },
    after: details,
  });
  logActivity({ action: 'risk.hold_number', entity: { type: 'lotterygames', id: drawId }, details });
  const sold = (await drawSales(drawId))
    .filter(
      (l) => l.position === input.position && l.number === input.number && (typeId === null || l.typeId === typeId),
    )
    .reduce((n, l) => n + l.count, 0);
  return { ...details, sold };
}

// ---------------------------------------------------------------------------
// Hold Tickets screen (PHP lottery_bidding + download_holded_csv)
// ---------------------------------------------------------------------------

export interface HoldSection {
  game: DigitGame;
  typeId: number | null;
  typeName: string | null;
  positions: HoldPosition[];
  /** the hold entered for each position (null = none) */
  holds: Record<string, number | null>;
  /** per number: tickets kept (held), sold and extra per position; null where nothing was sold */
  rows: {
    number: string;
    held: Record<string, number | null>;
    sold: Record<string, number | null>;
    extra: Record<string, number | null>;
    /** owner 2026-12-11: the number's own hold per position (null = it uses the position hold) */
    own: Record<string, number | null>;
  }[];
}

/**
 * The Hold Tickets screen: no date to pick — a lottery (Kerala / Dear) opens on its current
 * draw (the next one to be drawn today, else the latest); recent draws can be chosen.
 */
export async function holdTicketsView(filter: { subCategoryId?: number; drawId?: number }) {
  const lotteries = await holdLotteries();
  let draw: LotterygamesRow | undefined;
  if (filter.drawId) {
    draw = await findDraw(filter.drawId);
    if (!lotteries.some((l) => l.subCategoryId === Number(draw!.sub_category))) throw notEnabled();
  }
  const subCategoryId = draw ? Number(draw.sub_category) : (filter.subCategoryId ?? lotteries[0]?.subCategoryId);
  if (!subCategoryId)
    return { lotteries, draws: [], draw: null, sections: [] as HoldSection[], numberHolds: [] as NumberHold[] };
  if (!lotteries.some((l) => l.subCategoryId === subCategoryId)) throw notEnabled();

  const now = currentDateTime();
  const day = now.slice(0, 10);
  const recent = (await db<LotterygamesRow>('lotterygames')
    .where('sub_category', String(subCategoryId))
    .whereBetween('draw_date', [addDays(day, -6), addDays(day, 1)])
    .orderBy([
      { column: 'draw_date', order: 'desc' },
      { column: 'draw_time', order: 'desc' },
    ])) as LotterygamesRow[];
  const at = (d: LotterygamesRow) => `${d.draw_date} ${d.draw_time}`;
  if (!draw) {
    const upcomingToday = recent.filter((d) => d.draw_date === day && at(d) >= now);
    draw = upcomingToday[upcomingToday.length - 1] ?? recent.find((d) => at(d) <= now) ?? recent[0];
  }
  const draws = recent.map((d) => ({ id: d.id, drawDate: d.draw_date, drawTime: d.draw_time, drawn: at(d) <= now }));
  const lottery = lotteries.find((l) => l.subCategoryId === subCategoryId)!.lottery;
  if (!draw) return { lotteries, draws, draw: null, sections: [] as HoldSection[], numberHolds: [] as NumberHold[] };

  const [report, holds, tiers] = await Promise.all([
    digitBidding(draw.id, {}),
    drawHolds(draw),
    db('3d_4d_types').select('id', 'type_name', 'game_type').where('category_id', subCategoryId).orderBy('id'),
  ]);
  const sections = new Map<string, HoldSection>();
  const section = (game: DigitGame, typeId: number | null, typeName: string | null) => {
    const key = `${game}|${typeId ?? ''}`;
    let s = sections.get(key);
    if (!s) {
      const positions = POSITIONS_OF[game];
      s = {
        game,
        typeId,
        typeName,
        positions,
        holds: Object.fromEntries(positions.map((p) => [p, holds.holdFor(p, typeId)])),
        rows: [],
      };
      sections.set(key, s);
    }
    return s;
  };
  // every game and tier of the lottery, so holds can be entered before any sale (H2)
  section('1D', null, null);
  section('2D', null, null);
  for (const t of tiers as { id: number; type_name: string; game_type: number }[])
    section(t.game_type === 2 ? '3D' : '4D', Number(t.id), t.type_name);

  for (const line of report.lines) {
    const game = gameOfNumber(line.number);
    const tier = game === '3D' || game === '4D' ? line.typeId : null;
    const s = section(game, tier, tier ? line.typeName : null);
    let row = s.rows.find((r) => r.number === line.number);
    if (!row) {
      const empty = () => Object.fromEntries(s.positions.map((p) => [p, null])) as Record<string, number | null>;
      row = { number: line.number, held: empty(), sold: empty(), extra: empty(), own: empty() };
      s.rows.push(row);
    }
    row.own[line.position] = holds.ownHold(line.position, tier, line.number);
    row.sold[line.position] = (row.sold[line.position] ?? 0) + line.count;
    // no hold on the position: nothing held and nothing extra ("Nil"), like PHP lottery_bidding /
    // download_holded_csv (owner 2026-12-11)
    if (line.held !== null) row.held[line.position] = (row.held[line.position] ?? 0) + line.held;
    if (line.extra !== null) row.extra[line.position] = (row.extra[line.position] ?? 0) + line.extra;
  }
  // a number held before any sale still shows on the board (with nothing sold yet)
  for (const h of holds.numberHolds) {
    const game = gameOfNumber(h.number);
    const s = section(game, h.typeId, h.typeName);
    let row = s.rows.find((r) => r.number === h.number);
    if (!row) {
      const empty = () => Object.fromEntries(s.positions.map((p) => [p, null])) as Record<string, number | null>;
      row = { number: h.number, held: empty(), sold: empty(), extra: empty(), own: empty() };
      s.rows.push(row);
      s.rows.sort((a, b) => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0));
    }
    row.own[h.position] = h.count;
  }
  const order: DigitGame[] = ['1D', '2D', '3D', '4D'];
  return {
    lotteries,
    draws,
    draw: { id: draw.id, subCategoryId, lottery, drawDate: draw.draw_date, drawTime: draw.draw_time },
    numberHolds: holds.numberHolds,
    sections: [...sections.values()].sort(
      (a, b) => order.indexOf(a.game) - order.indexOf(b.game) || (a.typeId ?? 0) - (b.typeId ?? 0),
    ),
    totalTickets: report.totalTickets,
    totalExtra: report.totalExtra ?? 0,
  };
}

const twelveHour = (time: string) => {
  const [h = '0', m = '00'] = String(time).split(':');
  const hour = Number(h);
  return `${String(hour % 12 || 12).padStart(2, '0')}:${m} ${hour < 12 ? 'AM' : 'PM'}`;
};

/** Held tickets as the PHP "Hold Tickets" CSV (hold_tickets_<date>_<time>.csv). */
export async function holdTicketsCsv(drawId: number) {
  const view = await holdTicketsView({ drawId });
  const draw = view.draw!;
  const text = (v: string | number) => `\t${v}`;
  const out: (string | number)[][] = [
    ['Subcategory', draw.lottery],
    ['Draw Date', text(draw.drawDate)],
    ['Draw Time', text(twelveHour(draw.drawTime))],
    [],
  ];
  for (const s of view.sections) {
    // owner 2026-12-11: 1D lists every number 0-9 and 2D every number 00-99 (from 0, sold or
    // not); 3D / 4D list the numbers sold. Nothing held = "Nil", as in PHP download_holded_csv.
    const full = s.game === '1D' || s.game === '2D';
    const width = s.game === '1D' ? 1 : 2;
    const byNum = new Map(s.rows.map((r) => [r.number, r]));
    const numbers = full
      ? Array.from({ length: 10 ** width }, (_, i) => String(i).padStart(width, '0'))
      : s.rows.filter((r) => s.positions.some((p) => (r.sold[p] ?? 0) > 0)).map((r) => r.number);
    if (!numbers.length) continue;
    out.push([s.typeName ? `${s.game} - Hold Numbers - ${s.typeName}` : `${s.game} - Hold Numbers`]);
    out.push(['Number', ...s.positions.map((p) => `${p}-Count (Hold - ${s.holds[p] ?? 0})`)]);
    for (const n of numbers) out.push([text(n), ...s.positions.map((p) => text(byNum.get(n)?.held[p] || 'Nil'))]);
    out.push([]);
  }
  const cell = (v: string | number) => {
    const t = String(v);
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return {
    fileName: `hold_tickets_${draw.drawDate}_${String(draw.drawTime).replace(/:/g, '-')}.csv`,
    csv: out.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n',
  };
}
