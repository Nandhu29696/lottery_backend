import { AppError, notFound } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { today } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import type { HoldBidsRow, LotterygamesRow } from '../../db/schema.generated.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import type { Principal } from '../auth/tokens.service.js';

/** Admin / agent dashboards and the draw risk reports (bidding, holds). */

const count = async (query: Promise<unknown>) => Number(((await query) as { n?: number | string } | undefined)?.n ?? 0);

export async function adminDashboard() {
  const day = today();
  const [users, draws, results, transactions, pendingDeposits, pendingWithdrawals, admin, sales] = await Promise.all([
    count(db('users').count({ n: '*' }).first()),
    count(db('lotterygames').count({ n: '*' }).first()),
    count(db('draw_results').count({ n: '*' }).first()),
    count(db('transactions').count({ n: '*' }).first()),
    count(db('recharge_request').where('status', 0).count({ n: '*' }).first()),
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

/** PHP Agent::dashboard(): own customers, draws, results and commission earned. */
export async function agentDashboard(agentId: number) {
  const [customers, draws, results, earned] = await Promise.all([
    count(db('users').where('agent_id', agentId).count({ n: '*' }).first()),
    count(db('lotterygames').count({ n: '*' }).first()),
    count(db('draw_results').count({ n: '*' }).first()),
    db('commission_earned').where('agent_id', agentId).orderBy('id').first(),
  ]);
  return {
    customers,
    draws,
    results,
    commissionEarned: legacyMoney(earned?.commission_earned).toFixed(2),
    totalSales: legacyMoney(earned?.total_sales).toFixed(2),
  };
}

// ---------------------------------------------------------------------------
// Bidding report (PHP submit_lottery_subcategory) and holds (PHP hold_number)
// ---------------------------------------------------------------------------

export interface BiddingFilter {
  agentId?: number;
  userId?: number;
}

async function findDraw(drawId: number): Promise<LotterygamesRow> {
  const draw = await db<LotterygamesRow>('lotterygames').where('id', drawId).first();
  if (!draw) throw notFound('Draw not found');
  return draw;
}

/** Tickets sold per number, position and 3D/4D tier for one digit draw, plus the admin holds. */
export async function digitBidding(drawId: number, filter: BiddingFilter) {
  const draw = await findDraw(drawId);
  const tierSql =
    'CASE WHEN LENGTH(d.number) = 3 THEN t3.type_id WHEN LENGTH(d.number) = 4 THEN t4.type_id ELSE NULL END';
  const query = db('digits_prizeselection as d')
    .leftJoin('3d_price_selections as t3', 't3.id', 'd.3d_id')
    .leftJoin('4d_price_selections as t4', 't4.id', 'd.4d_id')
    .leftJoin('users as s', 's.id', 'd.user_id')
    .where('d.ticket_id', drawId)
    .select('d.number', 'd.selected_position', db.raw(`${tierSql} AS type_id`), db.raw('SUM(d.count) AS count'))
    .groupBy('d.number', 'd.selected_position', db.raw(tierSql))
    .orderBy('d.number', 'asc');
  if (filter.userId) query.where('d.user_id', filter.userId);
  if (filter.agentId) query.where('s.agent_id', filter.agentId);
  const rows = (await query) as { number: string; selected_position: string; type_id: number | null; count: string }[];

  const typeIds = [...new Set(rows.map((r) => r.type_id).filter((id): id is number => Boolean(id)))];
  const types = typeIds.length ? await db('3d_4d_types').select('id', 'type_name').whereIn('id', typeIds) : [];
  const typeNames = new Map(types.map((t: { id: number; type_name: string }) => [t.id, t.type_name]));
  const holds = await db<HoldBidsRow>('hold_bids').where('ticket_id', drawId).orderBy('id');

  return {
    draw: { id: draw.id, subCategoryId: Number(draw.sub_category), drawDate: draw.draw_date, drawTime: draw.draw_time },
    lines: rows.map((r) => ({
      number: r.number,
      position: r.selected_position,
      typeId: r.type_id ? Number(r.type_id) : null,
      typeName: r.type_id ? (typeNames.get(Number(r.type_id)) ?? null) : null,
      count: Number(r.count),
    })),
    holds: holds.map((h) => ({
      id: h.id,
      position: h.position,
      typeId: h.type_id ? Number(h.type_id) : null,
      count: h.count,
    })),
    totalTickets: rows.reduce((n, r) => n + Number(r.count), 0),
  };
}

/** Tickets sold for a position (optionally one 3D/4D tier) — the most that may be held. */
async function soldForHold(drawId: number, position: string, typeId: number | null) {
  const query = db('digits_prizeselection').where('ticket_id', drawId).sum({ total: 'count' });
  if (typeId !== null) {
    const type = await db('3d_4d_types').select('id', 'game_type').where('id', typeId).first();
    if (!type)
      throw new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', [
        { path: 'typeId', message: 'Unknown 3D/4D type' },
      ]);
    const table = type.game_type === 2 ? '3d_price_selections' : '4d_price_selections';
    const column = type.game_type === 2 ? '3d_id' : '4d_id';
    const priceIds = (await db(table).select('id').where('type_id', typeId)).map((r: { id: number }) => r.id);
    if (!priceIds.length) return 0;
    query.whereIn(column, priceIds);
  }
  if (position) query.where('selected_position', position);
  return Number(((await query.first()) as { total?: string } | undefined)?.total ?? 0);
}

/**
 * Sets the held count for a position (and tier) of a draw; 0 removes the hold.
 * The count may not exceed the tickets sold (PHP rule).
 */
export async function setHold(
  drawId: number,
  position: string,
  typeId: number | null,
  holdCount: number,
  actor: Principal,
) {
  const draw = await findDraw(drawId);
  const maxAllowed = await soldForHold(drawId, position, typeId);
  const drawDatetime = `${draw.draw_date} ${draw.draw_time}`;

  const result = await withTransaction(async (trx) => {
    const match = trx<HoldBidsRow>('hold_bids').where({
      position,
      subcategory_id: Number(draw.sub_category),
      draw_datetime: drawDatetime,
      ticket_id: drawId,
    });
    if (typeId !== null) match.where('type_id', String(typeId));
    else match.where((q) => q.whereNull('type_id').orWhere('type_id', ''));
    const existing = await match.forUpdate().first();

    if (holdCount === 0) {
      if (existing) await trx('hold_bids').where('id', existing.id).delete();
      return { action: existing ? 'removed' : 'none', count: 0 };
    }
    if (holdCount > maxAllowed) {
      throw new AppError(409, 'HOLD_LIMIT_EXCEEDED', `Hold limit exceeded. Allowed: ${maxAllowed}`, {
        allowed: maxAllowed,
      });
    }
    if (existing) {
      await trx('hold_bids').where('id', existing.id).update({ count: holdCount });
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
  });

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
  return { ...result, allowed: maxAllowed };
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
    draw: { id: draw.id, drawDate: draw.draw_date, drawTime: draw.draw_time },
    lines: rows.map((r) => ({
      position: r.selected_position,
      number: r.number,
      count: Number(r.count),
      amount: legacyMoney(r.amount).toFixed(2),
    })),
    totalTickets: rows.reduce((n, r) => n + Number(r.count), 0),
  };
}

/** RFC 4180 CSV (formula-injection safe: cells starting with = + - @ are prefixed with '). */
export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  const cell = (value: string | number | null) => {
    let text = value === null ? '' : String(value);
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
