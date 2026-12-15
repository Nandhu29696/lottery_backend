import type { Knex } from 'knex';
import { legacyMoney, type Money } from '../../common/money.js';
import { pageMeta, toOffset, type Pagination } from '../../common/pagination.js';
import { db } from '../../db/knex.js';

/**
 * "Accounts" reports of the PHP admin panel (Shop_Management controller of the
 * customer platform — despite the name it reports CUSTOMER tickets, not shops):
 * tickets, history (per agent), payments, accounts and game-wise views for
 * digits and Kubera. Phase A2.
 *
 * Same tables and sums as PHP. Differences (docs/PHP_VS_NODE_CHANGES.md §7):
 * every filter applies the same way in every report, customers without an agent
 * (agent_id NULL or 0) form ONE "Admin" group, the Kubera accounts and game-wise
 * breakdowns PHP calls but never implemented exist here, and N+1 queries per row
 * are replaced by one grouped query.
 */

export type Game = 'digits' | 'kubera';
export type GroupView = 'agent' | 'customer';

export interface ReportFilter {
  from: string;
  to: string;
  /** 0 = customers without an agent ("Admin" in PHP). */
  agentId?: number;
  subCategoryId?: number;
  drawId?: number;
  userId?: number;
  /** owner 2026-12-13: only draws at this time (HH:MM:SS). */
  drawTime?: string;
}

const SOURCE = {
  digits: { lines: 'digits_prizeselection', draws: 'lotterygames', drawKey: 'd.ticket_id' },
  kubera: { lines: 'kubera_prizeselection', draws: 'kubera_lotterygames', drawKey: 'd.game_id' },
} as const;

/** Customers without an agent (NULL or 0) are one group with key 0, named "Admin" like PHP. */
const AGENT_KEY = 'CASE WHEN s.agent_id IS NULL OR s.agent_id = 0 THEN 0 ELSE s.agent_id END';

/**
 * Sales of a line: digit lines keep the price of ONE ticket in `amount`, so their
 * sales are amount × count; Kubera lines already keep the line total. PHP added the
 * digit unit prices without the count and undercounted sales; owner 2026-12-14:
 * report tickets × price.
 */
export const LINE_SALES = { digits: 'd.amount * d.count', kubera: 'd.amount' } as const;

const sums = (game: Game) => [
  db.raw('COALESCE(SUM(d.count), 0) AS count'),
  db.raw(`COALESCE(SUM(${LINE_SALES[game]}), 0) AS sales`),
  db.raw('COALESCE(SUM(d.winning_amount), 0) AS winnings'),
];

interface SumRow {
  count: number | string;
  sales: number | string;
  winnings: number | string;
}

const money = (value: Money) => value.toFixed(2);

/**
 * Price of one ticket and the line total. Customer digit lines (1D–4D) keep the
 * price of one ticket in `amount`; customer Kubera lines and all shop lines keep
 * the line total. `amount` itself is returned unchanged.
 */
export function lineMoney(kind: 'unit' | 'total' | Game, amount: Money, count: number) {
  const perTicket = kind === 'digits' || kind === 'unit';
  const total = perTicket ? amount.times(count) : amount;
  const unit = perTicket || count <= 0 ? amount : amount.div(count);
  return { unitPrice: money(unit), lineTotal: money(total) };
}

/** count, sales, winnings and balance (sales − winnings) of a summed row. */
function figures(row: SumRow | undefined) {
  const sales = legacyMoney(row?.sales);
  const winnings = legacyMoney(row?.winnings);
  return {
    count: Number(row?.count ?? 0),
    sales: money(sales),
    winnings: money(winnings),
    balance: money(sales.minus(winnings)),
  };
}

/** Lines of one game joined to their draw and customer, with every filter applied. */
function lines(game: Game, filter: ReportFilter, options: { scope?: 'all' | 'period' } = {}): Knex.QueryBuilder {
  const source = SOURCE[game];
  const query = db(`${source.lines} as d`)
    .leftJoin(`${source.draws} as l`, 'l.id', source.drawKey)
    .leftJoin('users as s', 's.id', 'd.user_id')
    .where('l.draw_date', '>=', filter.from)
    .where('l.draw_date', '<=', filter.to);
  if (filter.agentId !== undefined) {
    if (filter.agentId === 0) query.where((q) => q.where('s.agent_id', 0).orWhereNull('s.agent_id'));
    else query.where('s.agent_id', filter.agentId);
  }
  if (filter.userId) query.where('d.user_id', filter.userId);
  // "all games" totals ignore the game-specific filters (sub-category and draw), as in PHP
  if (options.scope !== 'period') {
    if (filter.subCategoryId) query.where('l.sub_category', String(filter.subCategoryId));
    if (filter.drawId) query.where('l.id', filter.drawId);
    if (filter.drawTime) query.where('l.draw_time', filter.drawTime);
  }
  return query;
}

async function totalsOf(game: Game, filter: ReportFilter) {
  return figures((await lines(game, filter).select(sums(game)).first()) as SumRow | undefined);
}

const time = (value: unknown) => (value === null || value === undefined ? null : String(value));

// ---------------------------------------------------------------------------
// Tickets (PHP get_shop_tickets / get_shop_kubera_tickets)
// ---------------------------------------------------------------------------

/** Tickets sold per draw, position, number (and 3D/4D price row), newest draw first. */
export async function ticketReport(game: Game, filter: ReportFilter, page: Pagination | null) {
  const grouped = lines(game, filter)
    .leftJoin('ticket_category as tc', 'tc.id', 'l.sub_category')
    .select(
      'l.id as draw_id',
      db.raw('MAX(l.sub_category) AS sub_category'),
      db.raw('MAX(tc.sub_category) AS category_name'),
      db.raw('MAX(l.draw_date) AS draw_date'),
      db.raw('MAX(l.draw_time) AS draw_time'),
      db.raw('MAX(l.start_time) AS start_time'),
      db.raw('MAX(l.end_time) AS end_time'),
      'd.selected_position',
      'd.number',
      ...sums(game),
    )
    .groupBy('l.id', 'd.selected_position', 'd.number');

  if (game === 'digits') {
    grouped
      .leftJoin('3d_price_selections as ps3', 'ps3.id', 'd.3d_id')
      .leftJoin('4d_price_selections as ps4', 'ps4.id', 'd.4d_id')
      .leftJoin('3d_4d_types as t3', 't3.id', 'ps3.type_id')
      .leftJoin('3d_4d_types as t4', 't4.id', 'ps4.type_id')
      .select(
        db.raw('MAX(d.game_type) AS game_type'),
        db.raw('MAX(COALESCE(ps3.type_id, ps4.type_id)) AS tier_id'),
        db.raw('MAX(COALESCE(t3.type_name, t4.type_name)) AS tier_name'),
      )
      .groupBy('d.game_type', 'd.3d_id', 'd.4d_id');
  }
  grouped
    .orderByRaw('MAX(l.draw_date) DESC, MAX(l.draw_time) DESC')
    .orderBy('l.id', 'desc')
    .orderBy('d.selected_position')
    .orderBy('d.number');

  const totals = await totalsOf(game, filter);
  let rows: Record<string, unknown>[];
  let meta: Record<string, unknown> | undefined;
  if (page) {
    const { offset, limit } = toOffset(page);
    const [list, count] = await Promise.all([
      grouped.clone().offset(offset).limit(limit),
      db.from(grouped.clone().clearOrder().as('g')).count({ n: '*' }).first(),
    ]);
    rows = list;
    meta = pageMeta(page, Number((count as { n?: number | string } | undefined)?.n ?? 0));
  } else {
    rows = await grouped.limit(50_000);
  }
  return {
    rows: rows.map((r) => ({
      drawId: Number(r.draw_id),
      subCategoryId: Number(r.sub_category),
      category: (r.category_name as string | null) ?? null,
      drawDate: time(r.draw_date),
      drawTime: time(r.draw_time),
      startTime: time(r.start_time),
      endTime: time(r.end_time),
      position: r.selected_position as string,
      number: r.number as string,
      ...(game === 'digits'
        ? {
            gameType: (r.game_type as string) || `${String(r.number).length}D`,
            tierId: r.tier_id === null || r.tier_id === undefined ? null : Number(r.tier_id),
            tierName: (r.tier_name as string | null) ?? null,
          }
        : {}),
      ...figures(r as unknown as SumRow),
    })),
    totals,
    meta,
  };
}

// ---------------------------------------------------------------------------
// One row per ticket line, with its customer (agent panel "Tickets")
// ---------------------------------------------------------------------------

export type TicketStatus = 'won' | 'lost' | 'waiting';

const RESULT_TABLE = { digits: 'draw_results', kubera: 'kubera_draw_results' } as const;

/** Lines with their draw, customer and lottery; `status` = won (paid), lost (result out) or waiting. */
function ticketLines(game: Game, filter: ReportFilter, status?: TicketStatus) {
  const declared = db(`${RESULT_TABLE[game]} as r`).select(db.raw('1')).whereRaw('r.game_name = CAST(l.id AS CHAR)');
  const query = lines(game, filter);
  if (status === 'won') query.where('d.winning_amount', '>', 0);
  if (status === 'lost')
    query.where((q) => q.where('d.winning_amount', '<=', 0).orWhereNull('d.winning_amount')).whereExists(declared);
  if (status === 'waiting')
    query.where((q) => q.where('d.winning_amount', '<=', 0).orWhereNull('d.winning_amount')).whereNotExists(declared);
  return { query, declared };
}

/**
 * Every ticket line of the filtered customers, newest first: who bought, which
 * draw, position, number, game type / tier, count, amount, winnings and status.
 * Totals cover all rows of the filter (not only the page).
 */
/**
 * Owner 2026-12-13: the draw times of a game in a date range (for the "Draw time" filter of
 * Reports → Tickets), with the lotteries that draw at each time.
 */
export async function drawTimes(game: Game, f: { from: string; to: string; subCategoryId?: number }) {
  const q = db(`${SOURCE[game].draws} as l`)
    .leftJoin('ticket_category as c', 'c.id', 'l.sub_category')
    .whereBetween('l.draw_date', [f.from, f.to])
    .distinct('l.draw_time', 'c.sub_category as lottery')
    .orderBy('l.draw_time');
  if (f.subCategoryId) q.where('l.sub_category', String(f.subCategoryId));
  const times = new Map<string, Set<string>>();
  for (const r of (await q) as { draw_time: unknown; lottery: unknown }[]) {
    const time = String(r.draw_time ?? '').slice(0, 8);
    if (!/^\d{2}:\d{2}:\d{2}$/.test(time)) continue;
    const set = times.get(time) ?? new Set<string>();
    if (r.lottery) set.add(String(r.lottery).trim());
    times.set(time, set);
  }
  return [...times].map(([drawTime, lotteries]) => ({ drawTime, lotteries: [...lotteries].sort() }));
}

export async function customerTickets(
  game: Game,
  filter: ReportFilter,
  page: Pagination | null,
  status?: TicketStatus,
) {
  const { query, declared } = ticketLines(game, filter, status);
  const list = query
    .clone()
    .leftJoin('ticket_category as tc', 'tc.id', 'l.sub_category')
    // the customer's agent (owner 2026-12-08: show who each ticket belongs to)
    .leftJoin('agents as ag', 'ag.id', 's.agent_id')
    .select(
      'd.id',
      'd.user_id',
      's.user_name',
      's.mobileNo',
      'ag.id as agent_id',
      'ag.name as agent_name',
      'ag.referral_code as agent_code',
      'l.id as draw_id',
      'l.draw_date',
      'l.draw_time',
      'l.sub_category',
      'tc.sub_category as category_name',
      'd.selected_position',
      'd.number',
      'd.game_type',
      'd.count',
      'd.amount',
      'd.winning_amount',
      'd.created_at',
      db.raw(`EXISTS(${declared.toQuery()}) AS declared`),
    )
    .orderBy('d.id', 'desc');
  if (game === 'digits') {
    list
      .leftJoin('3d_price_selections as ps3', 'ps3.id', 'd.3d_id')
      .leftJoin('4d_price_selections as ps4', 'ps4.id', 'd.4d_id')
      .select(db.raw('COALESCE(ps3.type_name, ps4.type_name) AS tier_name'));
  }

  const [rows, totalsRow, count] = await Promise.all([
    page ? list.clone().offset(toOffset(page).offset).limit(toOffset(page).limit) : list.clone().limit(50_000),
    query.clone().select(sums(game)).first(),
    query.clone().count({ n: '*' }).first(),
  ]);
  const total = Number((count as { n?: number | string } | undefined)?.n ?? 0);
  return {
    rows: (rows as Record<string, unknown>[]).map((r) => {
      const winnings = legacyMoney(r.winning_amount as string | null);
      return {
        id: Number(r.id),
        userId: Number(r.user_id),
        customerName: (r.user_name as string | null) ?? null,
        customerMobile: (r.mobileNo as string | null) ?? null,
        agentId: r.agent_id ? Number(r.agent_id) : null,
        agentName: (r.agent_name as string | null) ?? null,
        agentCode: (r.agent_code as string | null) ?? null,
        drawId: Number(r.draw_id),
        drawDate: time(r.draw_date),
        drawTime: time(r.draw_time),
        subCategoryId: Number(r.sub_category),
        category: ((r.category_name as string | null) ?? '').trim() || null,
        position: r.selected_position as string,
        number: r.number as string,
        gameType: (r.game_type as string) || null,
        ...(game === 'digits' ? { tierName: ((r.tier_name as string | null) ?? '').trim() || null } : {}),
        count: Number(r.count),
        amount: money(legacyMoney(r.amount as string | null)),
        // owner 2026-12-08: digit lines store the price of one ticket, Kubera lines the line total;
        // both figures are given so every screen can show what the line cost
        ...lineMoney(game, legacyMoney(r.amount as string | null), Number(r.count)),
        winnings: money(winnings),
        status: (winnings.gt(0) ? 'won' : Number(r.declared) ? 'lost' : 'waiting') as TicketStatus,
        boughtAt: time(r.created_at),
      };
    }),
    totals: figures(totalsRow as SumRow | undefined),
    meta: page ? pageMeta(page, total) : undefined,
  };
}

/**
 * One row per customer who bought in the period ("who bought"): tickets, sales,
 * winnings and the last purchase; `game` 'all' adds digits and Kubera together.
 */
export async function buyersReport(game: Game | 'all', filter: ReportFilter) {
  const games: Game[] = game === 'all' ? ['digits', 'kubera'] : [game];
  const parts = await Promise.all(
    games.map(
      (g) =>
        lines(g, filter)
          .select(
            'd.user_id',
            db.raw('MAX(s.user_name) AS customer_name'),
            db.raw('MAX(s.mobileNo) AS customer_mobile'),
            db.raw('COUNT(*) AS line_count'),
            db.raw('MAX(d.created_at) AS last_bought'),
            ...sums(g),
          )
          .groupBy('d.user_id') as Promise<
          (SumRow & {
            user_id: number;
            customer_name: string | null;
            customer_mobile: string | null;
            line_count: number | string;
            last_bought: unknown;
          })[]
        >,
    ),
  );
  const byUser = new Map<
    number,
    {
      name: string | null;
      mobile: string | null;
      lines: number;
      count: number;
      sales: Money;
      winnings: Money;
      last: string | null;
    }
  >();
  for (const row of parts.flat()) {
    const id = Number(row.user_id);
    const entry = byUser.get(id) ?? {
      name: row.customer_name,
      mobile: row.customer_mobile,
      lines: 0,
      count: 0,
      sales: legacyMoney('0'),
      winnings: legacyMoney('0'),
      last: null,
    };
    entry.lines += Number(row.line_count);
    entry.count += Number(row.count);
    entry.sales = entry.sales.plus(legacyMoney(row.sales));
    entry.winnings = entry.winnings.plus(legacyMoney(row.winnings));
    const last = time(row.last_bought);
    if (last && (!entry.last || last > entry.last)) entry.last = last;
    byUser.set(id, entry);
  }
  const rows = [...byUser.entries()]
    .map(([userId, e]) => ({
      userId,
      customerName: e.name,
      customerMobile: e.mobile,
      purchases: e.lines,
      tickets: e.count,
      sales: money(e.sales),
      winnings: money(e.winnings),
      balance: money(e.sales.minus(e.winnings)),
      lastBoughtAt: e.last,
    }))
    .sort((a, b) => Number(b.sales) - Number(a.sales) || a.userId - b.userId);
  const sum = (key: 'sales' | 'winnings') => rows.reduce((t, r) => t.plus(legacyMoney(r[key])), legacyMoney('0'));
  return {
    rows,
    totals: {
      buyers: rows.length,
      tickets: rows.reduce((t, r) => t + r.tickets, 0),
      sales: money(sum('sales')),
      winnings: money(sum('winnings')),
      balance: money(sum('sales').minus(sum('winnings'))),
    },
  };
}

// ---------------------------------------------------------------------------
// History: sales and winnings per agent (PHP get_shop_digit_history / kubera)
// ---------------------------------------------------------------------------

export async function agentHistory(game: Game, filter: ReportFilter) {
  const rows: Record<string, unknown>[] = await lines(game, filter)
    .leftJoin('agents as a', 'a.id', 's.agent_id')
    .select(db.raw(`${AGENT_KEY} AS agent_key`), db.raw('MAX(a.name) AS agent_name'), ...sums(game))
    .groupByRaw(AGENT_KEY)
    .orderByRaw(AGENT_KEY);
  return {
    rows: rows.map((r) => ({
      agentId: Number(r.agent_key),
      agentName: Number(r.agent_key) === 0 ? 'Admin' : ((r.agent_name as string | null) ?? `Agent ${r.agent_key}`),
      ...figures(r as unknown as SumRow),
    })),
    totals: await totalsOf(game, filter),
  };
}

// ---------------------------------------------------------------------------
// Payments and accounts: per agent or per customer (PHP get_shop_*_payments / *_accounts)
// ---------------------------------------------------------------------------

function groupKey(view: GroupView) {
  return view === 'agent' ? AGENT_KEY : 'd.user_id';
}

async function groupedFigures(game: Game, filter: ReportFilter, view: GroupView, scope?: 'period') {
  const key = groupKey(view);
  const query = lines(game, filter, { scope })
    .leftJoin('agents as a', 'a.id', 's.agent_id')
    .select(
      db.raw(`${key} AS group_key`),
      db.raw('MAX(a.name) AS agent_name'),
      // owner 2026-12-14: the customer's agent, from the customer record (users.agent_id)
      db.raw('MAX(a.id) AS agent_id'),
      db.raw('MAX(a.referral_code) AS agent_code'),
      db.raw('MAX(s.user_name) AS customer_name'),
      db.raw('MAX(s.mobileNo) AS customer_mobile'),
      ...sums(game),
    )
    .groupByRaw(key)
    .orderByRaw(key);
  return (await query) as (SumRow & GroupRow)[];
}

interface GroupRow {
  group_key: number | string;
  agent_name: string | null;
  agent_id: number | string | null;
  agent_code: string | null;
  customer_name: string | null;
  customer_mobile: string | null;
}

function groupLabel(view: GroupView, row: GroupRow) {
  const id = Number(row.group_key);
  if (view === 'agent') return { agentId: id, agentName: id === 0 ? 'Admin' : (row.agent_name ?? `Agent ${id}`) };
  const agentId = row.agent_id ? Number(row.agent_id) : null;
  return {
    userId: id,
    customerName: row.customer_name,
    customerMobile: row.customer_mobile,
    // owner 2026-12-14: which agent the customer belongs to; null = no agent (admin prices)
    agentId,
    agentName: agentId ? (row.agent_name ?? `Agent ${agentId}`) : null,
    agentCode: agentId ? row.agent_code : null,
  };
}

/**
 * Sales, winnings and balance of one game per group, plus `allGamesSales`: digit +
 * Kubera sales of the group in the period (ignores sub-category and draw filters,
 * like PHP's "total sales" column).
 */
export async function paymentsReport(game: Game, filter: ReportFilter, view: GroupView) {
  const [rows, digitsAll, kuberaAll] = await Promise.all([
    groupedFigures(game, filter, view),
    groupedFigures('digits', filter, view, 'period'),
    groupedFigures('kubera', filter, view, 'period'),
  ]);
  const allGames = new Map<number, Money>();
  for (const row of [...digitsAll, ...kuberaAll]) {
    const key = Number(row.group_key);
    allGames.set(key, (allGames.get(key) ?? legacyMoney(0)).plus(legacyMoney(row.sales)));
  }
  return {
    rows: rows.map((r) => ({
      ...groupLabel(view, r),
      ...figures(r),
      allGamesSales: money(allGames.get(Number(r.group_key)) ?? legacyMoney(0)),
    })),
    totals: await totalsOf(game, filter),
  };
}

/** Per group, with a breakdown by game type and 3D/4D tier (digits) or by position (Kubera). */
export async function accountsReport(game: Game, filter: ReportFilter, view: GroupView) {
  const key = groupKey(view);
  const breakdownQuery = lines(game, filter)
    .select(db.raw(`${key} AS group_key`), ...sums(game))
    .groupByRaw(key);
  if (game === 'digits') {
    breakdownQuery
      .leftJoin('3d_price_selections as ps3', 'ps3.id', 'd.3d_id')
      .leftJoin('4d_price_selections as ps4', 'ps4.id', 'd.4d_id')
      .leftJoin('3d_4d_types as t3', 't3.id', 'ps3.type_id')
      .leftJoin('3d_4d_types as t4', 't4.id', 'ps4.type_id')
      .select(
        'd.game_type',
        db.raw('COALESCE(ps3.type_id, ps4.type_id) AS tier_id'),
        db.raw('MAX(COALESCE(t3.type_name, t4.type_name)) AS tier_name'),
      )
      .groupBy('d.game_type')
      .groupByRaw('COALESCE(ps3.type_id, ps4.type_id)')
      .orderBy('d.game_type')
      .orderByRaw('COALESCE(ps3.type_id, ps4.type_id)');
  } else {
    breakdownQuery.select('d.selected_position').groupBy('d.selected_position').orderBy('d.selected_position');
  }
  const [rows, parts] = await Promise.all([groupedFigures(game, filter, view), breakdownQuery]);

  const byGroup = new Map<number, Record<string, unknown>[]>();
  for (const part of parts as Record<string, unknown>[]) {
    const list = byGroup.get(Number(part.group_key)) ?? [];
    list.push(
      game === 'digits'
        ? {
            gameType: part.game_type as string,
            tierId: part.tier_id === null ? null : Number(part.tier_id),
            tierName: (part.tier_name as string | null) ?? (part.game_type as string),
            ...figures(part as unknown as SumRow),
          }
        : { position: part.selected_position as string, ...figures(part as unknown as SumRow) },
    );
    byGroup.set(Number(part.group_key), list);
  }
  return {
    rows: rows.map((r) => ({
      ...groupLabel(view, r),
      ...figures(r),
      breakdown: byGroup.get(Number(r.group_key)) ?? [],
    })),
    totals: await totalsOf(game, filter),
  };
}

// ---------------------------------------------------------------------------
// Game-wise: per lottery and draw time (PHP get_*_gamewise_report / _accounts)
// ---------------------------------------------------------------------------

/** Per sub-category and draw time; with `breakdown` also per game type / tier (digits) or position (Kubera). */
export async function gameWiseReport(game: Game, filter: ReportFilter, breakdown: boolean) {
  const rows = await lines(game, filter)
    .leftJoin('ticket_category as tc', 'tc.id', 'l.sub_category')
    .select('l.sub_category', 'l.draw_time', db.raw('MAX(tc.sub_category) AS category_name'), ...sums(game))
    .groupBy('l.sub_category', 'l.draw_time')
    .orderByRaw('l.sub_category + 0')
    .orderBy('l.draw_time');

  const parts = new Map<string, Record<string, unknown>[]>();
  if (breakdown) {
    const query = lines(game, filter)
      .select('l.sub_category', 'l.draw_time', ...sums(game))
      .groupBy('l.sub_category', 'l.draw_time');
    if (game === 'digits') {
      query
        .leftJoin('3d_price_selections as ps3', 'ps3.id', 'd.3d_id')
        .leftJoin('4d_price_selections as ps4', 'ps4.id', 'd.4d_id')
        .leftJoin('3d_4d_types as t3', 't3.id', 'ps3.type_id')
        .leftJoin('3d_4d_types as t4', 't4.id', 'ps4.type_id')
        .select(
          'd.game_type',
          db.raw('COALESCE(ps3.type_id, ps4.type_id) AS tier_id'),
          db.raw('MAX(COALESCE(t3.type_name, t4.type_name)) AS tier_name'),
        )
        .groupBy('d.game_type')
        .groupByRaw('COALESCE(ps3.type_id, ps4.type_id)')
        .orderBy('d.game_type');
    } else {
      query.select('d.selected_position').groupBy('d.selected_position').orderBy('d.selected_position');
    }
    for (const part of (await query) as Record<string, unknown>[]) {
      const key = `${part.sub_category}|${part.draw_time}`;
      const sum = figures(part as unknown as SumRow);
      // PHP shows "3D - Box (Rs.10)": the average price per ticket of the group
      const rate = sum.count ? money(legacyMoney(sum.sales).div(sum.count)) : '0.00';
      const list = parts.get(key) ?? [];
      list.push(
        game === 'digits'
          ? {
              gameType: part.game_type as string,
              tierId: part.tier_id === null ? null : Number(part.tier_id),
              tierName: (part.tier_name as string | null) ?? (part.game_type as string),
              rate,
              ...sum,
            }
          : { position: part.selected_position as string, rate, ...sum },
      );
      parts.set(key, list);
    }
  }

  return {
    rows: (rows as Record<string, unknown>[]).map((r) => ({
      subCategoryId: Number(r.sub_category),
      category: (r.category_name as string | null) ?? null,
      drawTime: time(r.draw_time),
      ...figures(r as unknown as SumRow),
      ...(breakdown ? { breakdown: parts.get(`${r.sub_category}|${r.draw_time}`) ?? [] } : {}),
    })),
    totals: await totalsOf(game, filter),
  };
}

// ---------------------------------------------------------------------------
// Old commission_earned table (PHP AdminController::commission_earned)
// ---------------------------------------------------------------------------

/**
 * `commission_earned`: one running-total row per agent — total sales of the agent's
 * customers and the commission NOT YET PAID OUT (settlement adds, payouts subtract).
 * Per-draw detail is in agent_commission_earned (the commission report).
 */
export async function commissionBalances(agentId?: number) {
  const query = db('commission_earned as c')
    .leftJoin('agents as a', 'a.id', 'c.agent_id')
    .select('c.*', 'a.name as agent_name')
    .orderBy('c.id');
  if (agentId) query.where('c.agent_id', agentId);
  const rows = (await query) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: Number(r.id),
    agentId: Number(r.agent_id),
    agentName: (r.agent_name as string | null) ?? null,
    totalSales: money(legacyMoney(r.total_sales)),
    commissionEarned: money(legacyMoney(r.commission_earned)),
    commissionRate: r.commission_rate === null ? null : String(r.commission_rate),
  }));
}

/** Whether the customer joined with this agent's referral code (agent panel filters). */
export async function isCustomerOf(agentId: number, userId: number): Promise<boolean> {
  return Boolean(await db('users').where({ id: userId, agent_id: agentId }).first('id'));
}
