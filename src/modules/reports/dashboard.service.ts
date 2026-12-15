import { DateTime } from 'luxon';
import { legacyMoney } from '../../common/money.js';
import { currentDateTime, today } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { LINE_SALES } from './accounts-reports.service.js';

/**
 * Figures for the role dashboards of the web panel (ADMIN_PANEL_PLAN.md A4):
 * the daily trend, today's draws as a work queue, pending approvals and the
 * commission still owed to agents. Money fields are only added for callers
 * allowed to see money (the caller decides with `withMoney`).
 */

const money = (value: unknown) => legacyMoney(value).toFixed(2);

export const TREND_DAYS = { min: 7, max: 90, default: 14 } as const;

export interface TrendPoint {
  date: string;
  digitsTickets: number;
  kuberaTickets: number;
  digitsSales?: string;
  kuberaSales?: string;
  winnings?: string;
}

/**
 * Tickets (and, with money, sales and winnings) per draw date for the last `days`
 * days including today; days without sales are 0. `agentId` limits it to the
 * customers of one agent (agent dashboard).
 */
export async function dailyTrend(days: number, options: { withMoney: boolean; agentId?: number }) {
  const last = today();
  const first = DateTime.fromISO(last)
    .minus({ days: days - 1 })
    .toISODate()!;
  // digit lines keep the price of one ticket, Kubera lines the line total (owner 2026-12-14: tickets × price)
  const perGame = async (lines: string, draws: string, key: string, sales: string) => {
    const query = db(`${lines} as d`)
      .join(`${draws} as l`, 'l.id', key)
      .whereBetween('l.draw_date', [first, last])
      .select(
        'l.draw_date as day',
        db.raw('COALESCE(SUM(d.count), 0) AS tickets'),
        db.raw(`COALESCE(SUM(${sales}), 0) AS sales`),
        db.raw('COALESCE(SUM(d.winning_amount), 0) AS winnings'),
      )
      .groupBy('l.draw_date');
    if (options.agentId !== undefined)
      query.join('users as s', 's.id', 'd.user_id').where('s.agent_id', options.agentId);
    return new Map(
      ((await query) as { day: string; tickets: string; sales: string; winnings: string }[]).map((r) => [
        String(r.day).slice(0, 10),
        r,
      ]),
    );
  };
  const [digits, kubera] = await Promise.all([
    perGame('digits_prizeselection', 'lotterygames', 'd.ticket_id', LINE_SALES.digits),
    perGame('kubera_prizeselection', 'kubera_lotterygames', 'd.game_id', LINE_SALES.kubera),
  ]);

  const points: TrendPoint[] = [];
  for (let d = DateTime.fromISO(first); d.toISODate()! <= last; d = d.plus({ days: 1 })) {
    const date = d.toISODate()!;
    const g = digits.get(date);
    const k = kubera.get(date);
    const point: TrendPoint = {
      date,
      digitsTickets: Number(g?.tickets ?? 0),
      kuberaTickets: Number(k?.tickets ?? 0),
    };
    if (options.withMoney) {
      point.digitsSales = money(g?.sales);
      point.kuberaSales = money(k?.sales);
      point.winnings = money(legacyMoney(g?.winnings).plus(legacyMoney(k?.winnings)));
    }
    points.push(point);
  }
  return { from: first, to: last, points };
}

export type DrawStatus = 'upcoming' | 'open' | 'closed' | 'awaiting_result' | 'declared';

export interface TodayDraw {
  kind: 'digits' | 'kubera';
  drawId: number;
  lottery: string | null;
  startTime: string;
  endTime: string;
  drawTime: string;
  status: DrawStatus;
  tickets: number;
  sales?: string;
}

/** A draw's state at `now` (IST "YYYY-MM-DD HH:mm:ss"). */
export function drawStatus(
  draw: { draw_date: string; start_time: string; end_time: string; draw_time: string },
  hasResult: boolean,
  now: string,
): DrawStatus {
  if (hasResult) return 'declared';
  const at = (t: string) => `${String(draw.draw_date).slice(0, 10)} ${t}`;
  if (now < at(draw.start_time)) return 'upcoming';
  if (now < at(draw.end_time)) return 'open';
  if (now < at(draw.draw_time)) return 'closed';
  return 'awaiting_result';
}

/** Today's digit and Kubera draws in draw-time order: the operations work queue. */
export async function todaysDraws(withMoney: boolean): Promise<TodayDraw[]> {
  const day = today();
  const now = currentDateTime();
  const load = async (kind: 'digits' | 'kubera') => {
    const [draws, lines, results] =
      kind === 'digits'
        ? ['lotterygames', 'digits_prizeselection', 'draw_results']
        : ['kubera_lotterygames', 'kubera_prizeselection', 'kubera_draw_results'];
    const key = kind === 'digits' ? 'd.ticket_id' : 'd.game_id';
    const rows = (await db(`${draws} as g`)
      .leftJoin('ticket_category as tc', 'tc.id', 'g.sub_category')
      .where('g.draw_date', day)
      .select(
        'g.id',
        'g.draw_date',
        'g.start_time',
        'g.end_time',
        'g.draw_time',
        'tc.sub_category as lottery',
        db.from(`${lines} as d`).whereRaw(`${key} = g.id`).select(db.raw('COALESCE(SUM(d.count), 0)')).as('tickets'),
        db
          .from(`${lines} as d`)
          .whereRaw(`${key} = g.id`)
          .select(db.raw(`COALESCE(SUM(${LINE_SALES[kind]}), 0)`))
          .as('sales'),
        db
          .from(`${results} as r`)
          .whereRaw('r.game_name = CAST(g.id AS CHAR)')
          .select(db.raw('COUNT(*)'))
          .as('results'),
      )) as {
      id: number;
      draw_date: string;
      start_time: string;
      end_time: string;
      draw_time: string;
      lottery: string | null;
      tickets: string;
      sales: string;
      results: string;
    }[];
    return rows.map((r): TodayDraw => ({
      kind,
      drawId: Number(r.id),
      lottery: r.lottery,
      startTime: String(r.start_time),
      endTime: String(r.end_time),
      drawTime: String(r.draw_time),
      status: drawStatus(r, Number(r.results) > 0, now),
      tickets: Number(r.tickets),
      ...(withMoney ? { sales: money(r.sales) } : {}),
    }));
  };
  const all = [...(await load('digits')), ...(await load('kubera'))];
  return all.sort((a, b) => a.drawTime.localeCompare(b.drawTime) || a.kind.localeCompare(b.kind));
}

/**
 * Commission earned by agents and not yet paid out (commission_earned running totals),
 * existing agents only: PHP deleted agents even with commission owed, and those
 * leftover rows can no longer be paid — the same total as the payouts screen.
 */
export async function commissionPayable(): Promise<string> {
  const row = await db('commission_earned as c')
    .join('agents as a', 'a.id', 'c.agent_id')
    .sum({ total: 'c.commission_earned' })
    .first();
  return money((row as { total?: string } | undefined)?.total);
}

/** The newest pending approval requests (super admin work queue). */
export async function latestPendingApprovals(limit = 5) {
  const rows = (await db('api_approval_requests')
    .where('status', 'pending')
    .orderBy('id', 'desc')
    .limit(limit)
    .select(
      'id',
      'type',
      'entity_type',
      'entity_id',
      'reason',
      'requested_by_type',
      'requested_by_id',
      'requested_at',
    )) as {
    id: number;
    type: string;
    entity_type: string | null;
    entity_id: string | null;
    reason: string | null;
    requested_by_type: string;
    requested_by_id: string;
    requested_at: string;
  }[];
  return rows.map((r) => ({
    id: Number(r.id),
    type: r.type,
    entity: r.entity_type ? { type: r.entity_type, id: r.entity_id } : null,
    reason: r.reason,
    requestedBy: { type: r.requested_by_type, id: Number(r.requested_by_id) },
    requestedAt: r.requested_at,
  }));
}

/** Tickets and winnings of today's draws (by draw date). */
export async function todayTotals(withMoney: boolean) {
  const { points } = await dailyTrend(1, { withMoney });
  const p = points[0]!;
  return {
    tickets: { digits: p.digitsTickets, kubera: p.kuberaTickets },
    ...(withMoney ? { sales: { digits: p.digitsSales!, kubera: p.kuberaSales! }, winnings: p.winnings! } : {}),
  };
}
