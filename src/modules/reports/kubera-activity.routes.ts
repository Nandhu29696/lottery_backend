import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { legacyMoney } from '../../common/money.js';
import { pageMeta, paginationQuery, toOffset } from '../../common/pagination.js';
import { sendOk } from '../../common/response.js';
import { addDays, today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { db } from '../../db/knex.js';
import { adminArea, dateInput, documentRoutes, invalidField } from '../admin/admin-common.js';
import { toCsv } from './reports.service.js';

/**
 * APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md §6 (K1, decision D14): Kubera buying and selling
 * in one list — tickets customers bought in the app and tickets shops sold at the counter —
 * with one date range, filters and totals per side.
 */

const query = paginationQuery.extend({
  from: dateInput.optional().openapi({ description: 'First draw date; default 6 days before `to`' }),
  to: dateInput.optional().openapi({ description: 'Last draw date; default today' }),
  side: z.enum(['all', 'bought', 'sold']).default('all').openapi({
    description: 'bought = customer app purchases, sold = shop counter sales',
  }),
  subCategoryId: z.coerce.number().int().positive().optional(),
  drawId: z.coerce.number().int().positive().optional(),
  format: z.enum(['json', 'csv']).default('json'),
});

documentRoutes('Admin: reports', [
  {
    method: 'get',
    path: '/api/v1/admin/reports/kubera-activity',
    summary:
      'Kubera buying and selling together: customer app purchases and shop counter sales, with dates, filters, totals per side and CSV',
    query,
  },
]);

type Q = z.infer<typeof query> & { from: string; to: string };

function bought(q: Q) {
  const b = db('kubera_prizeselection as k')
    .join('kubera_lotterygames as d', db.raw('d.id = CAST(k.game_id AS UNSIGNED)'))
    .leftJoin('users as u', 'u.id', 'k.user_id')
    .leftJoin('ticket_category as tc', db.raw('tc.id = d.sub_category'))
    .whereBetween('d.draw_date', [q.from, q.to])
    .select(
      db.raw("'bought' AS side"),
      'k.id',
      db.raw('u.user_name AS who'),
      'd.id as drawId',
      'd.draw_date as drawDate',
      'd.draw_time as drawTime',
      'tc.sub_category as lottery',
      'k.selected_position as position',
      'k.number',
      'k.count',
      'k.amount',
      'k.winning_amount as winnings',
      'k.created_at as at',
    );
  if (q.subCategoryId) b.where('d.sub_category', String(q.subCategoryId));
  if (q.drawId) b.where('d.id', q.drawId);
  return b;
}

function sold(q: Q) {
  const s = db('api_shop_kubera_lines as l')
    .join('kubera_lotterygames as d', 'd.id', 'l.draw_id')
    .leftJoin('api_shops as s', 's.id', 'l.shop_id')
    .leftJoin('ticket_category as tc', db.raw('tc.id = d.sub_category'))
    .whereBetween('d.draw_date', [q.from, q.to])
    .select(
      db.raw("'sold' AS side"),
      'l.id',
      db.raw("CONCAT(s.shop_name, ' (', s.unique_name, ')') AS who"),
      'd.id as drawId',
      'd.draw_date as drawDate',
      'd.draw_time as drawTime',
      'tc.sub_category as lottery',
      'l.position',
      'l.number',
      'l.count',
      'l.amount',
      'l.winning_amount as winnings',
      'l.created_at as at',
    );
  if (q.subCategoryId) s.where('d.sub_category', String(q.subCategoryId));
  if (q.drawId) s.where('d.id', q.drawId);
  return s;
}

async function totals(builder: ReturnType<typeof bought>) {
  const row = (await db
    .from(builder.as('t'))
    .select(
      db.raw('COUNT(*) AS line_count'),
      db.raw('COALESCE(SUM(t.count), 0) AS tickets'),
      db.raw('COALESCE(SUM(t.amount), 0) AS amount'),
      db.raw('COALESCE(SUM(t.winnings), 0) AS winnings'),
    )
    .first()) as { line_count: number; tickets: number; amount: string; winnings: string } | undefined;
  return {
    lines: Number(row?.line_count ?? 0),
    tickets: Number(row?.tickets ?? 0),
    amount: legacyMoney(row?.amount).toFixed(2),
    winnings: legacyMoney(row?.winnings).toFixed(2),
  };
}

export const kuberaActivityRouter = Router();

kuberaActivityRouter.get('/admin/reports/kubera-activity', ...adminArea, async (req, res) => {
  const raw = validate(query, req.query);
  const to = raw.to ?? today();
  const from = raw.from ?? addDays(to, -6);
  if (from > to) throw invalidField('from', '`from` must not be after `to`');
  if (DateTime.fromISO(to).diff(DateTime.fromISO(from), 'days').days > 366) {
    throw invalidField('to', 'The period can be at most 366 days');
  }
  const q: Q = { ...raw, from, to };
  const parts = [...(q.side !== 'sold' ? [bought(q)] : []), ...(q.side !== 'bought' ? [sold(q)] : [])];
  const union = parts.length === 2 ? parts[0]!.unionAll(parts[1]!) : parts[0]!;
  const csv = q.format === 'csv';
  const { offset, limit } = csv ? { offset: 0, limit: 50_000 } : toOffset(q);
  const [rows, boughtTotals, soldTotals] = await Promise.all([
    db
      .from(union.as('a'))
      .select('*')
      .orderBy('a.at', 'desc')
      .orderBy('a.id', 'desc')
      .offset(offset)
      .limit(limit) as Promise<Record<string, unknown>[]>,
    q.side !== 'sold' ? totals(bought(q)) : null,
    q.side !== 'bought' ? totals(sold(q)) : null,
  ]);
  const view = rows.map((r) => ({
    side: r.side as 'bought' | 'sold',
    id: Number(r.id),
    who: (r.who as string | null) ?? null,
    drawId: Number(r.drawId),
    drawDate: r.drawDate,
    drawTime: r.drawTime,
    lottery: r.lottery ?? null,
    position: r.position,
    number: String(r.number),
    count: Number(r.count),
    amount: legacyMoney(r.amount).toFixed(2),
    winnings: legacyMoney(r.winnings).toFixed(2),
    at: r.at,
  }));
  if (csv) {
    res
      .status(200)
      .type('text/csv; charset=utf-8')
      .attachment(`kubera-buying-selling-${from}-${to}.csv`)
      .send(
        toCsv(
          [
            'Side',
            'Customer / shop',
            'Draw',
            'Date',
            'Time',
            'Lottery',
            'Position',
            'Number',
            'Count',
            'Amount',
            'Winnings',
            'At',
          ],
          view.map((r) => [
            r.side === 'bought' ? 'Bought in app' : 'Sold at shop',
            r.who,
            r.drawId,
            String(r.drawDate),
            String(r.drawTime),
            r.lottery as string | null,
            String(r.position),
            r.number,
            r.count,
            r.amount,
            r.winnings,
            String(r.at),
          ]),
        ),
      );
    return;
  }
  const lines = (boughtTotals?.lines ?? 0) + (soldTotals?.lines ?? 0);
  sendOk(
    res,
    { from, to, side: q.side, totals: { bought: boughtTotals, sold: soldTotals }, rows: view },
    pageMeta(q, lines),
  );
});
