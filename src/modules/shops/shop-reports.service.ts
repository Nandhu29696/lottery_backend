import type { Knex } from 'knex';
import { DateTime } from 'luxon';
import { legacyMoney } from '../../common/money.js';
import { currentTime, normalizeTime, today } from '../../common/time.js';
import { db } from '../../db/knex.js';

/**
 * Plan P4 / S4: what shops sold and how many (decision D5: "buy / sold" = tickets sold to
 * players at the counter). Sales are what the player paid (line totals); winnings are what
 * the shop pays its winners at the counter; balance = sales − winnings, which the shop owes
 * the company. PHP left Kubera out of the shop balance; here both games are counted.
 */

const hm = (time: string) => DateTime.fromFormat(normalizeTime(time), 'HH:mm:ss').toFormat('hh:mm a');
const dmy = (date: string) => DateTime.fromISO(date).toFormat('dd-MM-yyyy');
const num = (v: unknown) => Number(v ?? 0);
const m2 = (v: unknown) => legacyMoney(v).toFixed(2);

// ---------------------------------------------------------------------------
// Shop app: today's tickets (PHP get_digits_today_tickets / get_kubera_today_tickets)
// ---------------------------------------------------------------------------

export async function todayDigitTickets(shopId: number, subCategory: number) {
  const day = today();
  const rows = (await db('api_shop_digit_lines as d')
    .join('lotterygames as lg', 'lg.id', 'd.draw_id')
    .leftJoin('ticket_category as tc', db.raw('tc.id = lg.sub_category'))
    .where('d.shop_id', shopId)
    .where('lg.draw_date', day)
    .where('lg.sub_category', String(subCategory))
    .groupBy(
      'lg.id',
      'lg.start_time',
      'lg.draw_time',
      'tc.sub_category',
      'd.game_type',
      'd.position',
      'd.number',
      'd.price_id_3d',
      'd.price_id_4d',
    )
    .select(
      'lg.id as game_id',
      'lg.start_time',
      'lg.draw_time',
      'tc.sub_category',
      'd.game_type',
      'd.position',
      'd.number',
      'd.price_id_3d',
      'd.price_id_4d',
      db.raw('SUM(d.count) AS total_count'),
      db.raw('SUM(d.amount) AS total_amount'),
      db.raw('SUM(d.winning_amount) AS total_winning'),
    )
    .orderBy('lg.start_time')
    .orderBy('d.game_type')
    .orderBy('d.number')) as Record<string, unknown>[];
  return {
    day,
    rows: rows.map((r): Record<string, unknown> & { start: string; end: string } => ({
      ...r,
      start: hm(String(r.start_time)),
      end: hm(String(r.draw_time)),
    })),
  };
}

/** v1 shape of today's Kubera tickets: dates YYYY-MM-DD, times HH:mm:ss (API contract). */
export async function todayKuberaTicketsV1(shopId: number) {
  const day = today();
  const now = currentTime();
  const rows = (await db('api_shop_kubera_lines as k')
    .join('kubera_lotterygames as klg', 'klg.id', 'k.draw_id')
    .leftJoin('kubera_draw_results as kdr', db.raw('kdr.game_name = CAST(klg.id AS CHAR)'))
    .where('k.shop_id', shopId)
    .where('klg.draw_date', day)
    .groupBy(
      'klg.id',
      'klg.draw_date',
      'klg.start_time',
      'klg.end_time',
      'klg.draw_time',
      'k.position',
      'k.number',
      'kdr.id',
    )
    .select(
      'klg.id as draw_id',
      'klg.draw_date',
      'klg.start_time',
      'klg.end_time',
      'klg.draw_time',
      'kdr.id as result_id',
      ...'abcdefghij'.split('').map((p) => `kdr.winning_numbers_${p}`),
      'k.position',
      'k.number',
      db.raw('SUM(k.count) AS total_count'),
      db.raw('SUM(k.amount) AS total_amount'),
      db.raw('SUM(k.winning_amount) AS total_winning'),
    )
    .orderBy('klg.id', 'desc')) as Record<string, unknown>[];
  return rows.map((r) => {
    const open = r.draw_date === day && normalizeTime(String(r.end_time)) > now;
    const winning = r[`winning_numbers_${String(r.position).toLowerCase()}`];
    return {
      drawId: Number(r.draw_id),
      drawDate: String(r.draw_date),
      startTime: normalizeTime(String(r.start_time)),
      endTime: normalizeTime(String(r.end_time)),
      drawTime: normalizeTime(String(r.draw_time)),
      position: String(r.position),
      number: String(r.number),
      tickets: num(r.total_count),
      amount: m2(r.total_amount),
      winnings: m2(r.total_winning),
      result: open || !r.result_id ? 'waiting' : String(winning) === String(r.number) ? 'won' : 'not_won',
    };
  });
}

export async function todayKuberaTickets(shopId: number) {
  const day = today();
  const now = currentTime();
  const rows = (await db('api_shop_kubera_lines as k')
    .join('kubera_lotterygames as klg', 'klg.id', 'k.draw_id')
    .leftJoin('kubera_draw_results as kdr', db.raw('kdr.game_name = CAST(klg.id AS CHAR)'))
    .where('k.shop_id', shopId)
    .where('klg.draw_date', day)
    .groupBy('klg.id', 'klg.draw_date', 'klg.start_time', 'klg.end_time', 'k.position', 'k.number', 'kdr.id')
    .select(
      'klg.id as draw_id',
      'klg.draw_date',
      'klg.start_time',
      'klg.end_time',
      'kdr.id as result_id',
      ...'abcdefghij'.split('').map((p) => `kdr.winning_numbers_${p}`),
      'k.position',
      'k.number',
      db.raw('SUM(k.count) AS total_count'),
      db.raw('SUM(k.amount) AS total_amount'),
      db.raw('SUM(k.winning_amount) AS total_winning'),
    )
    .orderBy('klg.id', 'desc')) as Record<string, unknown>[];
  return rows.map((r) => {
    const open = r.draw_date === day && normalizeTime(String(r.end_time)) > now;
    const winning = r[`winning_numbers_${String(r.position).toLowerCase()}`];
    const status = open || !r.result_id ? 'Pending' : String(winning) === String(r.number) ? 'Won' : 'Lost';
    return {
      date: dmy(String(r.draw_date)),
      game_start_time: hm(String(r.start_time)),
      game_end_time: hm(String(r.end_time)),
      selected_position: String(r.position),
      number: String(r.number),
      total_count: String(num(r.total_count)),
      total_amount: m2(r.total_amount),
      total_winning: m2(r.total_winning),
      status,
    };
  });
}

// ---------------------------------------------------------------------------
// Shop account report (PHP get_shop_account_report, with Kubera added)
// ---------------------------------------------------------------------------

export interface AccountGame {
  game: 'digits' | 'kubera';
  categoryName: string | null;
  subCategory: string;
  /** HH:mm:ss (the shop app's legacy route shows it as "hh:mm AM") */
  drawTime: string;
  sales: string;
  winning: string;
  balance: string;
}

export async function shopAccountReport(shopId: number, from: string, to: string) {
  const digits = (await db('api_shop_digit_lines as d')
    .join('lotterygames as lg', 'lg.id', 'd.draw_id')
    .leftJoin('ticket_category as tc', db.raw('tc.id = lg.sub_category'))
    .where('d.shop_id', shopId)
    .whereBetween('lg.draw_date', [from, to])
    .groupBy('lg.draw_date', 'lg.sub_category', 'lg.draw_time', 'tc.sub_category')
    .select(
      'lg.draw_date',
      'lg.sub_category',
      'lg.draw_time',
      'tc.sub_category as category_name',
      db.raw('SUM(d.amount) AS sales'),
      db.raw('SUM(d.winning_amount) AS winning'),
    )) as Record<string, unknown>[];
  const kubera = (await db('api_shop_kubera_lines as k')
    .join('kubera_lotterygames as klg', 'klg.id', 'k.draw_id')
    .leftJoin('ticket_category as tc', db.raw('tc.id = klg.sub_category'))
    .where('k.shop_id', shopId)
    .whereBetween('klg.draw_date', [from, to])
    .groupBy('klg.draw_date', 'klg.sub_category', 'klg.draw_time', 'tc.sub_category')
    .select(
      'klg.draw_date',
      'klg.sub_category',
      'klg.draw_time',
      'tc.sub_category as category_name',
      db.raw('SUM(k.amount) AS sales'),
      db.raw('SUM(k.winning_amount) AS winning'),
    )) as Record<string, unknown>[];

  // the old shop system's tickets (imported history, P4-S0) count like the shop's own sales
  const history = (await db('api_shop_history_lines as h')
    .join('api_shop_history_draws as hd', 'hd.id', 'h.history_draw_id')
    .leftJoin('ticket_category as tc', 'tc.id', 'hd.sub_category_id')
    .where('h.shop_id', shopId)
    .whereBetween('hd.draw_date', [from, to])
    .groupBy('h.kind', 'hd.draw_date', 'hd.sub_category_id', 'hd.draw_time', 'tc.sub_category')
    .select(
      'h.kind',
      'hd.draw_date',
      'hd.sub_category_id as sub_category',
      'hd.draw_time',
      'tc.sub_category as category_name',
      db.raw('SUM(h.amount) AS sales'),
      db.raw('SUM(h.winning_amount) AS winning'),
    )) as Record<string, unknown>[];

  // one row per game, date, lottery and draw time, whichever system sold it
  type DrawRow = Record<string, unknown> & { game: 'digits' | 'kubera' };
  const byDraw = new Map<string, DrawRow>();
  const all: DrawRow[] = [
    ...digits.map((x) => ({ ...x, game: 'digits' as const })),
    ...kubera.map((x) => ({ ...x, game: 'kubera' as const })),
    ...history.map((x) => ({ ...x, game: x.kind === 'kubera' ? ('kubera' as const) : ('digits' as const) })),
  ];
  for (const r of all) {
    const key = `${r.game}|${String(r.draw_date)}|${Number(r.sub_category)}|${normalizeTime(String(r.draw_time))}`;
    const prev = byDraw.get(key);
    byDraw.set(
      key,
      prev
        ? {
            ...prev,
            sales: legacyMoney(prev.sales).plus(legacyMoney(r.sales)).toFixed(2),
            winning: legacyMoney(prev.winning).plus(legacyMoney(r.winning)).toFixed(2),
          }
        : r,
    );
  }
  const rows = [...byDraw.values()];
  rows.sort(
    (a, b) =>
      String(b.draw_date).localeCompare(String(a.draw_date)) ||
      a.game.localeCompare(b.game) ||
      Number(a.sub_category) - Number(b.sub_category) ||
      normalizeTime(String(a.draw_time)).localeCompare(normalizeTime(String(b.draw_time))),
  );

  const days = new Map<
    string,
    {
      date: string;
      games: AccountGame[];
      sales: ReturnType<typeof legacyMoney>;
      winning: ReturnType<typeof legacyMoney>;
    }
  >();
  let sales = legacyMoney(0);
  let winning = legacyMoney(0);
  for (const r of rows) {
    const date = String(r.draw_date);
    const s = legacyMoney(r.sales);
    const w = legacyMoney(r.winning);
    const day = days.get(date) ?? { date, games: [], sales: legacyMoney(0), winning: legacyMoney(0) };
    day.games.push({
      game: r.game,
      categoryName: (r.category_name as string | null) ?? null,
      subCategory: String(r.sub_category),
      drawTime: normalizeTime(String(r.draw_time)),
      sales: s.toFixed(2),
      winning: w.toFixed(2),
      balance: s.minus(w).toFixed(2),
    });
    day.sales = day.sales.plus(s);
    day.winning = day.winning.plus(w);
    days.set(date, day);
    sales = sales.plus(s);
    winning = winning.plus(w);
  }
  return {
    days: [...days.values()].map((d) => ({
      date: d.date,
      games: d.games,
      totalSales: d.sales.toFixed(2),
      totalWinning: d.winning.toFixed(2),
      balance: d.sales.minus(d.winning).toFixed(2),
    })),
    total: { sales: sales.toFixed(2), winning: winning.toFixed(2), balance: sales.minus(winning).toFixed(2) },
  };
}

// ---------------------------------------------------------------------------
// Admin: sales per shop, draw or day; tickets; bills
// ---------------------------------------------------------------------------

export interface ShopReportFilter {
  from: string;
  to: string;
  game: 'all' | 'digits' | 'kubera';
  shopId?: number;
  shopIds?: number[];
  agentId?: number;
  regionId?: number;
  areaId?: number;
  /** Lottery (ticket_category id). */
  subCategoryId?: number;
  /** A draw of this system (needs one game); excludes the old system's history. */
  drawId?: number;
  /** A draw of the old shop system's history; excludes this system's lines. */
  historyDrawId?: number;
  /** owner 2026-12-13: only draws at this time (HH:MM:SS). */
  drawTime?: string;
}

function linesOf(game: 'digits' | 'kubera', f: ShopReportFilter) {
  const q =
    game === 'digits'
      ? db('api_shop_digit_lines as l').join('lotterygames as dr', 'dr.id', 'l.draw_id')
      : db('api_shop_kubera_lines as l').join('kubera_lotterygames as dr', 'dr.id', 'l.draw_id');
  q.join('api_shops as s', 's.id', 'l.shop_id').whereBetween('dr.draw_date', [f.from, f.to]);
  if (f.agentId !== undefined) {
    q.join('api_shop_agent_assignments as owner', 'owner.shop_id', 's.id').where('owner.agent_id', f.agentId);
  }
  if (f.shopId !== undefined) q.where('l.shop_id', f.shopId);
  if (f.shopIds !== undefined) q.whereIn('l.shop_id', f.shopIds);
  if (f.regionId !== undefined) q.where('s.region_id', f.regionId);
  if (f.areaId !== undefined) q.where('s.area_id', f.areaId);
  if (f.subCategoryId !== undefined) q.where('dr.sub_category', String(f.subCategoryId));
  if (f.drawId !== undefined) q.where('l.draw_id', f.drawId);
  if (f.historyDrawId !== undefined) q.whereRaw('1 = 0');
  if (f.drawTime !== undefined) q.where('dr.draw_time', f.drawTime);
  return q;
}

/** The old shop system's imported tickets (P4-S0), with the same filters as linesOf. */
function historyLinesOf(game: 'digits' | 'kubera', f: ShopReportFilter) {
  const q = db('api_shop_history_lines as l')
    .join('api_shop_history_draws as dr', 'dr.id', 'l.history_draw_id')
    .join('api_shops as s', 's.id', 'l.shop_id')
    .where('l.kind', game)
    .whereBetween('dr.draw_date', [f.from, f.to]);
  if (f.agentId !== undefined) {
    q.join('api_shop_agent_assignments as owner', 'owner.shop_id', 's.id').where('owner.agent_id', f.agentId);
  }
  if (f.shopId !== undefined) q.where('l.shop_id', f.shopId);
  if (f.shopIds !== undefined) q.whereIn('l.shop_id', f.shopIds);
  if (f.regionId !== undefined) q.where('s.region_id', f.regionId);
  if (f.areaId !== undefined) q.where('s.area_id', f.areaId);
  if (f.subCategoryId !== undefined) q.where('dr.sub_category_id', f.subCategoryId);
  if (f.historyDrawId !== undefined) q.where('dr.id', f.historyDrawId);
  if (f.drawId !== undefined) q.whereRaw('1 = 0');
  if (f.drawTime !== undefined) q.where('dr.draw_time', f.drawTime);
  return q;
}

const games = (f: ShopReportFilter) => (f.game === 'all' ? (['digits', 'kubera'] as const) : ([f.game] as const));

export const SUMMARY_GROUPS = ['shop', 'area', 'region', 'draw', 'day', 'game'] as const;
type Group = (typeof SUMMARY_GROUPS)[number];

const GAME_ORDER = ['1D', '2D', '3D', '4D', 'KUBERA'];

/** Groups a shop line query (this system's or the old system's) and adds the group's columns. */
function groupLines(
  q: Knex.QueryBuilder,
  select: (string | Knex.Raw)[],
  group: Group,
  game: 'digits' | 'kubera',
  history: boolean,
) {
  if (group === 'shop') {
    q.leftJoin('api_shop_regions as r', 'r.id', 's.region_id').leftJoin('api_shop_areas as a', 'a.id', 's.area_id');
    q.groupBy('s.id', 's.shop_name', 's.unique_name', 'r.name', 'a.name');
    select.push(
      's.id as shopId',
      's.shop_name as shopName',
      's.unique_name as uniqueName',
      'r.name as regionName',
      'a.name as areaName',
    );
  } else if (group === 'area') {
    q.leftJoin('api_shop_regions as r', 'r.id', 's.region_id').leftJoin('api_shop_areas as a', 'a.id', 's.area_id');
    q.groupBy('s.area_id', 'a.name', 'r.name');
    select.push('s.area_id as areaId', 'a.name as areaName', 'r.name as regionName');
  } else if (group === 'region') {
    q.leftJoin('api_shop_regions as r', 'r.id', 's.region_id');
    q.groupBy('s.region_id', 'r.name');
    select.push('s.region_id as regionId', 'r.name as regionName');
  } else if (group === 'draw') {
    if (history) {
      q.leftJoin('ticket_category as tc', 'tc.id', 'dr.sub_category_id');
      q.groupBy('dr.id', 'dr.draw_date', 'dr.draw_time', 'tc.sub_category', 'dr.result_value');
      select.push(
        'dr.id as historyDrawId',
        'dr.draw_date as drawDate',
        'dr.draw_time as drawTime',
        'tc.sub_category as lottery',
        db.raw('dr.result_value IS NOT NULL AS declared'),
      );
    } else {
      q.leftJoin('ticket_category as tc', db.raw('tc.id = dr.sub_category'));
      q.groupBy('dr.id', 'dr.draw_date', 'dr.draw_time', 'tc.sub_category');
      select.push(
        'dr.id as drawId',
        'dr.draw_date as drawDate',
        'dr.draw_time as drawTime',
        'tc.sub_category as lottery',
        db.raw(
          game === 'digits'
            ? `(SELECT COUNT(*) FROM draw_results x WHERE x.game_name = CAST(dr.id AS CHAR)) AS declared`
            : `(SELECT COUNT(*) FROM kubera_draw_results x WHERE x.game_name = CAST(dr.id AS CHAR)) AS declared`,
        ),
      );
    }
  } else if (group === 'game') {
    // game type and 3D / 4D tier (PHP Shop Accounts / Game Report). The old system's
    // tickets keep their game type, but not a tier of this system (its price ids differ).
    if (game === 'kubera') {
      select.push(db.raw("'KUBERA' AS gameType"), db.raw('NULL AS typeId'), db.raw('NULL AS typeName'));
    } else if (history) {
      q.groupBy('l.game_type');
      select.push('l.game_type as gameType', db.raw('NULL AS typeId'), db.raw('NULL AS typeName'));
    } else {
      q.leftJoin('3d_price_selections as p3', 'p3.id', 'l.price_id_3d')
        .leftJoin('4d_price_selections as p4', 'p4.id', 'l.price_id_4d')
        .leftJoin('3d_4d_types as t', db.raw('t.id = COALESCE(p3.type_id, p4.type_id)'));
      q.groupBy('l.game_type', 't.id', 't.type_name');
      select.push('l.game_type as gameType', 't.id as typeId', 't.type_name as typeName');
    }
  } else {
    q.groupBy('dr.draw_date');
    select.push('dr.draw_date as drawDate');
  }
}

/** Merge key of a summary part: one row per shop, area, region, day or game type / tier; draws stay per game. */
function partKey(group: Group, p: Record<string, unknown>) {
  switch (group) {
    case 'shop':
      return `s${p.shopId}`;
    case 'area':
      return `a${p.areaId ?? ''}`;
    case 'region':
      return `r${p.regionId ?? ''}`;
    case 'day':
      return `d${p.drawDate}`;
    case 'game': {
      const type = String(p.gameType).toUpperCase();
      const tiered = type === '3D' || type === '4D';
      return `g${type}|${tiered ? (p.history ? 'old' : (p.typeId ?? '')) : ''}`;
    }
    default:
      return p.history ? `${p.game}h${p.historyDrawId}` : `${p.game}${p.drawId}`;
  }
}

/** Sales, tickets, bills, winnings and balance, grouped by shop, area, region, draw, day or game type / tier. */
export async function shopSalesSummary(f: ShopReportFilter, group: Group) {
  const parts: Record<string, unknown>[] = [];
  for (const game of games(f)) {
    const q = linesOf(game, f);
    const select: (string | Knex.Raw)[] = [
      db.raw('SUM(l.amount) AS sales'),
      db.raw('SUM(l.count) AS tickets'),
      db.raw('COUNT(*) AS line_count'),
      db.raw('COUNT(DISTINCT l.bill_id) AS bills'),
      db.raw('SUM(l.winning_amount) AS winnings'),
    ];
    groupLines(q, select, group, game, false);
    for (const row of (await q.select(select)) as Record<string, unknown>[]) {
      if (group === 'game' && num(row.line_count) === 0) continue;
      parts.push({ ...row, game, history: false });
    }

    // imported history of the old shop system: same figures, bills counted by bill number
    const h = historyLinesOf(game, f);
    const hSelect: (string | Knex.Raw)[] = [
      db.raw('SUM(l.amount) AS sales'),
      db.raw('SUM(l.count) AS tickets'),
      db.raw('COUNT(*) AS line_count'),
      db.raw('COUNT(DISTINCT l.bill_no) AS bills'),
      db.raw('SUM(l.winning_amount) AS winnings'),
    ];
    groupLines(h, hSelect, group, game, true);
    for (const row of (await h.select(hSelect)) as Record<string, unknown>[]) {
      if (group === 'game' && num(row.line_count) === 0) continue;
      parts.push({ ...row, ...(group === 'draw' ? { drawId: null } : {}), game, history: true });
    }
  }

  // one row per shop / day across both games; draws stay per game
  const merged = new Map<string, Record<string, unknown>>();
  for (const p of parts) {
    const key = partKey(group, p);
    const prev = merged.get(key);
    const sales = legacyMoney(p.sales).plus(legacyMoney(prev?.sales));
    const winnings = legacyMoney(p.winnings).plus(legacyMoney(prev?.winnings));
    merged.set(key, {
      ...(prev ?? p),
      ...(group === 'draw' ? { game: p.game, declared: num(p.declared) > 0 } : {}),
      ...(group !== 'draw' ? { game: prev && prev.game !== p.game ? 'all' : p.game } : {}),
      ...(group === 'game'
        ? {
            gameType: String(p.gameType).toUpperCase(),
            typeId: p.typeId === null || p.typeId === undefined ? null : num(p.typeId),
            typeName: (p.typeName as string | null) ?? null,
            /** true: the old shop system's tickets, whose 3D / 4D tier is not recorded */
            oldSystem: Boolean(p.history) && ['3D', '4D'].includes(String(p.gameType).toUpperCase()),
          }
        : {}),
      sales: sales.toFixed(2),
      winnings: winnings.toFixed(2),
      balance: sales.minus(winnings).toFixed(2),
      tickets: num(p.tickets) + num(prev?.tickets),
      lines: num(p.line_count) + num(prev?.lines),
      bills: num(p.bills) + num(prev?.bills),
    });
  }
  const rows = [...merged.values()].map((r) => {
    const { line_count: _ignored, history: _history, ...rest } = r;
    return group === 'draw' ? { ...rest, history: r.history } : rest;
  });
  const byName = (a: unknown, b: unknown) => String(a ?? '~').localeCompare(String(b ?? '~'));
  rows.sort((a, b) => {
    switch (group) {
      case 'shop':
        return legacyMoney(b.sales).comparedTo(legacyMoney(a.sales));
      case 'area':
        return byName(a.areaName, b.areaName);
      case 'region':
        return byName(a.regionName, b.regionName);
      case 'game':
        return (
          GAME_ORDER.indexOf(String(a.gameType)) - GAME_ORDER.indexOf(String(b.gameType)) ||
          Number(a.oldSystem) - Number(b.oldSystem) ||
          num(a.typeId) - num(b.typeId)
        );
      default:
        return (
          String(b.drawDate).localeCompare(String(a.drawDate)) ||
          String(b.drawTime ?? '').localeCompare(String(a.drawTime ?? ''))
        );
    }
  });
  const totals = rows.reduce<{
    sales: ReturnType<typeof legacyMoney>;
    winnings: ReturnType<typeof legacyMoney>;
    tickets: number;
    bills: number;
  }>(
    (t, r) => ({
      sales: t.sales.plus(legacyMoney(r.sales)),
      winnings: t.winnings.plus(legacyMoney(r.winnings)),
      tickets: t.tickets + num(r.tickets),
      bills: t.bills + num(r.bills),
    }),
    { sales: legacyMoney(0), winnings: legacyMoney(0), tickets: 0, bills: 0 },
  );
  return {
    rows,
    totals: {
      sales: totals.sales.toFixed(2),
      winnings: totals.winnings.toFixed(2),
      balance: totals.sales.minus(totals.winnings).toFixed(2),
      tickets: totals.tickets,
      // one bill can hold several game types: count each bill once in the game-wise total
      bills: group === 'game' ? await distinctBills(f) : totals.bills,
    },
  };
}

/** Bills of the filter, each counted once (this system's bill ids, the old system's bill numbers). */
async function distinctBills(f: ShopReportFilter) {
  let bills = 0;
  for (const game of games(f)) {
    const live = (await linesOf(game, f).countDistinct({ n: 'l.bill_id' }).first()) as { n?: number } | undefined;
    const old = (await historyLinesOf(game, f).countDistinct({ n: 'l.bill_no' }).first()) as { n?: number } | undefined;
    bills += num(live?.n) + num(old?.n);
  }
  return bills;
}

/** Ticket lines of shops (one game), newest first, with result status. */
/** Owner 2026-12-08: ticket result filter (won / not won / waiting), as on the customer ticket lists. */
export type ShopLineStatus = 'won' | 'lost' | 'waiting';

/** Joins the draw result (alias res) and keeps the lines with the asked result. */
function withResult(q: Knex.QueryBuilder, game: 'digits' | 'kubera', status?: ShopLineStatus) {
  const results = game === 'digits' ? 'draw_results' : 'kubera_draw_results';
  q.leftJoin(`${results} as res`, db.raw('res.game_name = CAST(dr.id AS CHAR)'));
  const notWon = (w: Knex.QueryBuilder) => w.where('l.winning_amount', '<=', 0).orWhereNull('l.winning_amount');
  if (status === 'won') q.where('l.winning_amount', '>', 0);
  if (status === 'lost') q.where(notWon).whereNotNull('res.id');
  if (status === 'waiting') q.where(notWon).whereNull('res.id');
  return q;
}

export async function shopTicketLines(
  f: ShopReportFilter & { game: 'digits' | 'kubera'; billNo?: string; drawId?: number; status?: ShopLineStatus },
  offset: number,
  limit: number,
) {
  const q = linesOf(f.game, f)
    .join('api_shop_bills as b', 'b.id', 'l.bill_id')
    .leftJoin('ticket_category as tc', db.raw('tc.id = dr.sub_category'));
  if (f.billNo) q.where('b.bill_no', f.billNo);
  withResult(q, f.game, f.status);
  const total = num(((await q.clone().count({ n: '*' }).first()) as { n?: number } | undefined)?.n);
  const rows = (await q
    .clone()
    .select(
      'l.id',
      'b.bill_no as billNo',
      's.id as shopId',
      's.shop_name as shopName',
      's.unique_name as shopCode',
      's.mobile as shopMobile',
      'dr.id as drawId',
      'dr.draw_date as drawDate',
      'dr.draw_time as drawTime',
      'tc.sub_category as lottery',
      f.game === 'digits' ? 'l.game_type as gameType' : db.raw("'KUBERA' AS gameType"),
      'l.position',
      'l.number',
      'l.count',
      'l.unit_price as unitPrice',
      'l.amount',
      'l.winning_amount as winnings',
      'l.created_at as soldAt',
      db.raw('res.id IS NOT NULL AS declared'),
    )
    .orderBy('l.id', 'desc')
    .offset(offset)
    .limit(limit)) as Record<string, unknown>[];
  return {
    total,
    rows: rows.map(({ declared, ...r }): Record<string, unknown> => ({
      ...r,
      count: num(r.count),
      result: legacyMoney(r.winnings).greaterThan(0) ? 'won' : num(declared) ? 'not_won' : 'waiting',
    })),
  };
}

/** Bills of shops: number, game, draw, total, tickets and when it was sold (reserved ones too). */
export async function shopBills(
  f: { from: string; to: string; shopId?: number; game?: 'digits' | 'kubera'; status?: 'reserved' | 'sold' },
  offset: number,
  limit: number,
) {
  const q = db('api_shop_bills as b')
    .join('api_shops as s', 's.id', 'b.shop_id')
    .whereBetween('b.reserved_at', [`${f.from} 00:00:00`, `${f.to} 23:59:59`]);
  if (f.shopId !== undefined) q.where('b.shop_id', f.shopId);
  if (f.game) q.where('b.game', f.game);
  if (f.status) q.where('b.status', f.status);
  const total = num(((await q.clone().count({ n: '*' }).first()) as { n?: number } | undefined)?.n);
  const rows = await q
    .clone()
    .select(
      'b.id',
      'b.bill_no as billNo',
      'b.game',
      'b.status',
      'b.draw_id as drawId',
      'b.total',
      'b.line_count as lines',
      'b.ticket_count as tickets',
      'b.reserved_at as reservedAt',
      'b.sold_at as soldAt',
      'b.device_time as deviceTime',
      's.id as shopId',
      's.shop_name as shopName',
    )
    .orderBy('b.id', 'desc')
    .offset(offset)
    .limit(limit);
  return { total, rows };
}

/** Totals of shop ticket lines (one game) for the same filters as shopTicketLines. Owner 2026-12-08: All tickets view. */
export async function shopTicketTotals(f: ShopReportFilter & { game: 'digits' | 'kubera'; status?: ShopLineStatus }) {
  const row = (await withResult(linesOf(f.game, f), f.game, f.status)
    .select(
      db.raw('COALESCE(SUM(l.count), 0) AS count'),
      db.raw('COALESCE(SUM(l.amount), 0) AS sales'),
      db.raw('COALESCE(SUM(l.winning_amount), 0) AS winnings'),
    )
    .first()) as { count?: number | string; sales?: unknown; winnings?: unknown } | undefined;
  return { count: num(row?.count), sales: legacyMoney(row?.sales), winnings: legacyMoney(row?.winnings) };
}

/** The agent each shop is assigned to (shops without one are left out). */
export async function shopAgents(shopIds: number[]) {
  if (!shopIds.length) return new Map<number, { name: string; code: string | null }>();
  const rows = (await db('api_shop_agent_assignments as a')
    .join('agents as ag', 'ag.id', 'a.agent_id')
    .whereIn('a.shop_id', shopIds)
    .select('a.shop_id', 'ag.name', 'ag.referral_code')) as {
    shop_id: number;
    name: string;
    referral_code: string | null;
  }[];
  return new Map(rows.map((r) => [Number(r.shop_id), { name: r.name, code: r.referral_code ?? null }]));
}
