import { notFound } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { addDays, currentDateTime, today } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { agentNewCustomers } from '../admin/customer-joins.service.js';
import { inactiveCustomersAlert } from '../admin/inactive-customers.service.js';
import {
  commissionPayable,
  dailyTrend,
  latestPendingApprovals,
  todaysDraws,
  todayTotals,
  TREND_DAYS,
} from './dashboard.service.js';

/** Admin / agent dashboards and the draw risk reports (bidding, holds). */

const count = async (query: Promise<unknown>) => Number(((await query) as { n?: number | string } | undefined)?.n ?? 0);

/**
 * Owner 2027-01-01: the dashboard counted expired deposit requests as pending, so its tile showed
 * an amount while the Deposits screen had nothing waiting. Same rule as listDeposits.
 */
const undecidedDeposits = (state: 'waiting' | 'expired') =>
  db('recharge_request as r')
    .join('api_deposit_request_settings as e', 'e.recharge_request_id', 'r.id')
    .where('r.status', 0)
    .where('e.expires_at', state === 'waiting' ? '>' : '<=', currentDateTime());

export async function adminDashboard() {
  const day = today();
  const [users, draws, results, transactions, pendingDeposits, pendingWithdrawals, admin, sales] = await Promise.all([
    count(db('users').count({ n: '*' }).first()),
    count(db('lotterygames').count({ n: '*' }).first()),
    count(db('draw_results').count({ n: '*' }).first()),
    count(db('transactions').count({ n: '*' }).first()),
    count(undecidedDeposits('waiting').count({ n: '*' }).first()),
    count(db('transactions').where({ transaction_type: 'Withdrawal', status: 'Pending' }).count({ n: '*' }).first()),
    db('admin').select('Earned_amount').where('id', env.ADMIN_EARNINGS_ACCOUNT_ID).first(),
    db('transactions')
      .where('transaction_type', 'Ticket Purchase')
      .where('status', 'Completed')
      .whereBetween('date', [`${day} 00:00:00`, `${day} 23:59:59`])
      .sum({ total: 'amount' })
      .first(),
  ]);
  return {
    // Same four counters and earnings figure as the PHP dashboard ...
    users,
    draws,
    results,
    transactions,
    earnedToday: legacyMoney(admin?.Earned_amount).toFixed(2),
    // ... plus work queues
    pendingDeposits,
    pendingWithdrawals,
    ticketSalesToday: legacyMoney((sales as { total?: string } | undefined)?.total).toFixed(2),
  };
}

/** Today's draws of one game and how many of them are past their draw time without a result. */
async function drawsToday(drawTable: string, resultTable: string) {
  const day = today();
  const now = currentDateTime();
  const [total, awaiting] = await Promise.all([
    count(db(drawTable).where('draw_date', day).count({ n: '*' }).first()),
    count(
      db(`${drawTable} as g`)
        .where('g.draw_date', day)
        .whereRaw("CONCAT(g.draw_date, ' ', g.draw_time) <= ?", [now])
        .whereNotExists(db(`${resultTable} as r`).select(db.raw('1')).whereRaw('r.game_name = CAST(g.id AS CHAR)'))
        .count({ n: '*' })
        .first(),
    ),
  ]);
  return { today: total, awaitingResult: awaiting };
}

/**
 * Phase A1: the dashboard per role. Sections appear only with their permission:
 * `operations` (dashboard.operations), `finance` (dashboard.finance) and
 * `approvals` (approvals.decide). The original flat fields are kept for callers
 * that may see both sections (the super admin), so existing clients keep working.
 */
export async function adminDashboardFor(access: { permissions: readonly string[] }, days: number = TREND_DAYS.default) {
  const has = (p: string) => access.permissions.includes(p);
  const withMoney = has('dashboard.finance');
  const day = today();
  // owner 2026-12-14: the India date every "today" figure is for, shown on the dashboard
  const result: Record<string, unknown> = { date: day };

  if (has('dashboard.operations') && has('dashboard.finance')) Object.assign(result, await adminDashboard());

  if (has('dashboard.operations')) {
    const [customers, digitDraws, kuberaDraws, unreadSupport] = await Promise.all([
      count(db('users').count({ n: '*' }).first()),
      drawsToday('lotterygames', 'draw_results'),
      drawsToday('kubera_lotterygames', 'kubera_draw_results'),
      count(db('support_requests').where('is_read', '0').count({ n: '*' }).first()),
    ]);
    result.operations = {
      customers,
      digitDraws,
      kuberaDraws,
      unreadSupportRequests: unreadSupport,
      // Phase A4: today's tickets and draws (work queue); sales per draw only with dashboard.finance
      today: await todayTotals(false),
      drawsToday: await todaysDraws(withMoney),
    };
  }

  // Phase A4: tickets per day; sales and winnings per day only with dashboard.finance
  if (has('dashboard.operations') || withMoney) result.trend = await dailyTrend(days, { withMoney });

  if (has('dashboard.finance')) {
    const sumOf = (row: unknown) => legacyMoney((row as { total?: string } | undefined)?.total).toFixed(2);
    const [admin, sales, deposits, expired, withdrawals] = await Promise.all([
      db('admin').select('Earned_amount').where('id', env.ADMIN_EARNINGS_ACCOUNT_ID).first(),
      db('transactions')
        .where({ transaction_type: 'Ticket Purchase', status: 'Completed' })
        .whereBetween('date', [`${day} 00:00:00`, `${day} 23:59:59`])
        .sum({ total: 'amount' })
        .first(),
      undecidedDeposits('waiting').count({ n: '*' }).sum({ total: 'r.amount' }).first(),
      undecidedDeposits('expired').count({ n: '*' }).first(),
      db('transactions')
        .where({ transaction_type: 'Withdrawal', status: 'Pending' })
        .count({ n: '*' })
        .sum({ total: 'amount' })
        .first(),
    ]);
    result.finance = {
      ticketSalesToday: sumOf(sales),
      adminEarned: legacyMoney(admin?.Earned_amount).toFixed(2),
      pendingDeposits: { count: await count(Promise.resolve(deposits)), amount: sumOf(deposits) },
      expiredDeposits: await count(Promise.resolve(expired)),
      pendingWithdrawals: { count: await count(Promise.resolve(withdrawals)), amount: sumOf(withdrawals) },
      today: await todayTotals(true),
      commissionPayable: await commissionPayable(),
    };
  }

  // owner 2026-12-14: customers with no activity for more than 15 days
  if (has('customers.view')) result.inactiveCustomers = await inactiveCustomersAlert();

  if (has('approvals.decide')) {
    result.approvals = {
      pending: await count(db('api_approval_requests').where('status', 'pending').count({ n: '*' }).first()),
      latest: await latestPendingApprovals(5),
    };
  }
  return result;
}

/**
 * Phase A4: the agent dashboard of the web panel — PHP's figures plus payouts
 * received and the daily trend of the agent's own customers.
 */
export async function agentDashboardFor(agentId: number, days: number = TREND_DAYS.default) {
  const [base, paid, trend, newCustomers, commissionByDraw] = await Promise.all([
    agentDashboard(agentId),
    db('agent_payouts').where('agent_id', agentId).sum({ total: 'payout_amount' }).first(),
    dailyTrend(days, { withMoney: true, agentId }),
    agentNewCustomers(agentId),
    agentCommissionByDraw(agentId, addDays(today(), -(days - 1)), today()),
  ]);
  return {
    ...base,
    // owner 2026-12-13: customers who joined this week / this month, and commission per draw
    newCustomers,
    commissionByDraw,
    // commission_earned holds the unpaid balance (settlement adds, payouts subtract)
    commissionBalance: base.commissionEarned,
    paidOut: legacyMoney((paid as { total?: string } | undefined)?.total).toFixed(2),
    trend,
  };
}

/**
 * Owner 2026-12-13: the agent's commission per draw (digit and Kubera) for the dashboard period,
 * newest draw first: tickets and sales of the agent's customers, ticket commission, win commission
 * (count × per-ticket win commission, as in the commission report) and the total.
 */
export async function agentCommissionByDraw(agentId: number, from: string, to: string) {
  const rows = (await db('agent_commission_earned')
    .where('agent_id', agentId)
    .whereIn('category', [1, 3])
    .where('date', '>=', from)
    .where('date', '<=', to)
    .select(
      'category',
      'ticket_id',
      db.raw(
        'SUM(count) AS tickets, SUM(ticket_commission) AS ticket_commission, SUM(count * win_commission) AS win_commission',
      ),
    )
    .groupBy('category', 'ticket_id')) as {
    category: number | string;
    ticket_id: number;
    tickets: string | number;
    ticket_commission: string | null;
    win_commission: string | null;
  }[];
  const idsOf = (category: number) =>
    rows.filter((r) => Number(r.category) === category).map((r) => Number(r.ticket_id));
  const drawsOf = (table: string, ids: number[]) =>
    ids.length
      ? (db(`${table} as g`)
          .leftJoin('ticket_category as c', 'c.id', 'g.sub_category')
          .whereIn('g.id', ids)
          .select('g.id', 'g.draw_date', 'g.draw_time', 'c.sub_category as lottery') as Promise<
          { id: number; draw_date: string; draw_time: string; lottery: string | null }[]
        >)
      : Promise.resolve([]);
  // sales: what the customers this commission was earned on paid for their tickets in that draw
  // digit lines keep the price of one ticket, Kubera lines the line total (owner 2026-12-14: tickets × price)
  const salesOf = (table: string, category: number, ids: number[], lineSales: string) =>
    ids.length
      ? (db(`${table} as l`)
          .join(
            db('agent_commission_earned')
              .where({ agent_id: agentId, category })
              .whereIn('ticket_id', ids)
              .distinct('user_id', 'ticket_id')
              .as('a'),
            function () {
              this.on('a.user_id', 'l.user_id').andOn('a.ticket_id', 'l.ticket_id');
            },
          )
          .whereIn('l.ticket_id', ids)
          .groupBy('l.ticket_id')
          .select('l.ticket_id', db.raw(`SUM(${lineSales}) AS sales`)) as Promise<
          { ticket_id: number; sales: string | null }[]
        >)
      : Promise.resolve([]);
  const [digitDraws, kuberaDraws, digitSales, kuberaSales] = await Promise.all([
    drawsOf('lotterygames', idsOf(1)),
    drawsOf('kubera_lotterygames', idsOf(3)),
    salesOf('digits_prizeselection', 1, idsOf(1), 'l.amount * l.count'),
    salesOf('kubera_prizeselection', 3, idsOf(3), 'l.amount'),
  ]);
  const draws = new Map<string, { draw_date: string; draw_time: string; lottery: string | null }>([
    ...digitDraws.map((d) => [`1|${d.id}`, d] as const),
    ...kuberaDraws.map((d) => [`3|${d.id}`, d] as const),
  ]);
  const sales = new Map<string, string | null>([
    ...digitSales.map((r) => [`1|${r.ticket_id}`, r.sales] as const),
    ...kuberaSales.map((r) => [`3|${r.ticket_id}`, r.sales] as const),
  ]);
  return rows
    .map((r) => {
      const key = `${Number(r.category)}|${Number(r.ticket_id)}`;
      const draw = draws.get(key);
      const ticket = legacyMoney(r.ticket_commission);
      const win = legacyMoney(r.win_commission);
      return {
        kind: Number(r.category) === 1 ? ('digits' as const) : ('kubera' as const),
        drawId: Number(r.ticket_id),
        drawDate: draw?.draw_date ?? null,
        drawTime: draw?.draw_time ?? null,
        lottery: draw?.lottery ? String(draw.lottery).trim() : null,
        tickets: Number(r.tickets),
        sales: legacyMoney(sales.get(key)).toFixed(2),
        ticketCommission: ticket.toFixed(2),
        winCommission: win.toFixed(2),
        commission: ticket.plus(win).toFixed(2),
      };
    })
    .sort(
      (a, b) =>
        `${b.drawDate ?? ''} ${b.drawTime ?? ''}`.localeCompare(`${a.drawDate ?? ''} ${a.drawTime ?? ''}`) ||
        b.drawId - a.drawId,
    );
}

/** PHP Agent::dashboard(): own customers, draws, results and commission earned. */
export async function agentDashboard(agentId: number) {
  const [customers, draws, results, earned, agent] = await Promise.all([
    count(db('users').where('agent_id', agentId).count({ n: '*' }).first()),
    count(db('lotterygames').count({ n: '*' }).first()),
    count(db('draw_results').count({ n: '*' }).first()),
    db('commission_earned').where('agent_id', agentId).orderBy('id').first(),
    db('agents').where('id', agentId).select('name', 'referral_code').first() as Promise<
      { name: string; referral_code: string | null } | undefined
    >,
  ]);
  return {
    // owner 2026-12-11: the agent sees the referral code customers type when they sign up
    name: agent ? String(agent.name).trim() : null,
    referralCode: agent?.referral_code ?? null,
    customers,
    draws,
    results,
    commissionEarned: legacyMoney(earned?.commission_earned).toFixed(2),
    totalSales: legacyMoney(earned?.total_sales).toFixed(2),
  };
}

// Bidding of Kubera draws (digit bidding and holds: holds.service.ts)
// ---------------------------------------------------------------------------

export interface BiddingFilter {
  agentId?: number;
  userId?: number;
}

/** Kubera tickets sold per position and number. */
export async function kuberaBidding(drawId: number, filter: BiddingFilter) {
  const draw = await db('kubera_lotterygames').where('id', drawId).first();
  if (!draw) throw notFound('Draw not found');
  const query = db('kubera_prizeselection as k')
    .leftJoin('users as s', 's.id', 'k.user_id')
    .where('k.game_id', String(drawId))
    .select('k.selected_position', 'k.number', db.raw('SUM(k.count) AS count'), db.raw('SUM(k.amount) AS amount'))
    .groupBy('k.selected_position', 'k.number')
    .orderBy(['k.selected_position', 'k.number']);
  if (filter.userId) query.where('k.user_id', filter.userId);
  if (filter.agentId) query.where('s.agent_id', filter.agentId);
  const rows = (await query) as { selected_position: string; number: string; count: string; amount: string }[];
  return {
    draw: {
      id: draw.id,
      subCategoryId: Number(draw.sub_category),
      drawDate: draw.draw_date,
      drawTime: draw.draw_time,
    },
    lines: rows.map((r) => ({
      position: r.selected_position,
      number: r.number,
      count: Number(r.count),
      amount: legacyMoney(r.amount).toFixed(2),
    })),
    totalTickets: rows.reduce((n, r) => n + Number(r.count), 0),
  };
}

/**
 * RFC 4180 CSV (formula-injection safe: cells starting with = + - @ are prefixed with ').
 * Plain numbers (e.g. a negative balance "-120.00") and a lone "-" are not formulas and stay
 * as they are, so spreadsheets read them as numbers.
 */
export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  const cell = (value: string | number | null) => {
    let text = value === null ? '' : String(value);
    if (/^[=+\-@]/.test(text) && !/^-(\d+(\.\d+)?)?$/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
