import type { Knex } from 'knex';
import { exec, legacyRef, type Executor } from '../executor.js';

/**
 * Read-only history queries for customers (Phase 8). The Kubera queries
 * reproduce the PHP SQL (date formats and Won / Lost / Pending rules) so the
 * legacy endpoints answer exactly as before.
 */

/** PHP Kubera status: Pending while booking is open today or no result yet; Won on a position match. */
const kuberaStatusSql = (today: string, now: string) => `
  CASE
    WHEN (klg.draw_date = '${today}' AND klg.end_time > '${now}') THEN 'Pending'
    WHEN kdr.id IS NULL THEN 'Pending'
    WHEN ${kuberaMatchSql} THEN 'Won'
    ELSE 'Lost'
  END`;

const kuberaMatchSql = `(${['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']
  .map((p) => `(kp.selected_position = '${p}' AND kp.number = kdr.winning_numbers_${p.toLowerCase()})`)
  .join(' OR ')})`;

const SAFE_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_TIME = /^\d{2}:\d{2}:\d{2}$/;
function assertSafe(today: string, now: string) {
  // Values are interpolated into SQL (as in PHP); they always come from the server clock.
  if (!SAFE_DATE.test(today) || !SAFE_TIME.test(now)) throw new Error('Invalid clock value');
}

const kuberaLineColumns = (q: Knex) => [
  'kp.id',
  'kp.user_id',
  'kp.game_id',
  'kp.selected_position',
  'kp.number',
  'kp.count',
  q.raw("DATE_FORMAT(kp.created_at, '%d-%m-%Y') AS date"),
  q.raw("DATE_FORMAT(kp.created_at, '%h:%i %p') AS time"),
];

export interface KuberaHistoryRow {
  id: string | number;
  user_id: number;
  game_id: string;
  selected_position: string;
  number: string;
  count: number;
  date: string;
  time: string;
  total_amount: string;
  game_start_time: string;
  game_end_time: string;
  status?: string;
}

export const historyRepository = {
  /** PHP get_my_lotteries: the user's digit draws (first-purchase order) with draw row and sub-category name. */
  myDigitDraws(userId: number, trx?: Executor) {
    return exec(trx)('digits_prizeselection as d')
      .join('lotterygames as lg', 'lg.id', 'd.ticket_id')
      .leftJoin('ticket_category as tc', 'tc.id', 'lg.sub_category')
      .where('d.user_id', userId)
      .groupBy('d.ticket_id')
      .orderByRaw('MIN(d.id)')
      .select('lg.*', 'tc.sub_category as sub_category_name', 'd.ticket_id');
  },

  /** v1 summary per draw: lines, tickets, spent (count × unit price), winnings, result. */
  myDigitDrawSummaries(userId: number, offset: number, limit: number, trx?: Executor) {
    const q = exec(trx);
    return q('digits_prizeselection as d')
      .join('lotterygames as lg', 'lg.id', 'd.ticket_id')
      .leftJoin('ticket_category as tc', 'tc.id', 'lg.sub_category')
      .leftJoin('draw_results as dr', 'dr.game_name', 'lg.id')
      .where('d.user_id', userId)
      .groupBy('d.ticket_id')
      .orderBy([
        { column: 'lg.draw_date', order: 'desc' },
        { column: 'lg.draw_time', order: 'desc' },
        { column: 'd.ticket_id', order: 'desc' },
      ])
      .offset(offset)
      .limit(limit)
      .select(
        'lg.id as draw_id',
        'lg.sub_category',
        'tc.sub_category as name',
        'lg.draw_date',
        'lg.draw_time',
        'dr.winning_numbers',
        q.raw('COUNT(*) AS line_count'),
        q.raw('SUM(d.count) AS ticket_count'),
        q.raw('SUM(d.count * d.amount) AS spent'),
        q.raw('SUM(d.winning_amount) AS winnings'),
      );
  },

  async countMyDigitDraws(userId: number, trx?: Executor): Promise<number> {
    const row = (await exec(trx)('digits_prizeselection')
      .countDistinct({ n: 'ticket_id' })
      .where('user_id', userId)
      .first()) as { n: number | string } | undefined;
    return Number(row?.n ?? 0);
  },

  /** PHP get_kubera_current_tickets (time-window variants included). */
  kuberaCurrent(
    userId: number,
    opts: { date: string; startMax?: string; endMin?: string; now?: string },
    trx?: Executor,
  ) {
    const q = exec(trx);
    const query = q('kubera_prizeselection as kp')
      .leftJoin('kubera_lotterygames as klg', 'kp.game_id', 'klg.id')
      .select(
        ...kuberaLineColumns(q),
        'kp.amount as total_amount',
        q.raw("DATE_FORMAT(klg.start_time, '%h:%i %p') AS game_start_time"),
        q.raw("DATE_FORMAT(klg.end_time, '%h:%i %p') AS game_end_time"),
      )
      .where('klg.draw_date', opts.date)
      .where('kp.user_id', userId);
    if (opts.now) query.where('klg.start_time', '<', opts.now).where('klg.end_time', '>', opts.now);
    else query.where('klg.start_time', '<=', opts.startMax!).where('klg.end_time', '>=', opts.endMin!);
    return query as unknown as Promise<KuberaHistoryRow[]>;
  },

  /** PHP get_kubera_all_tickets: every line with its status, newest draw first. */
  kuberaAll(userId: number, today: string, now: string, trx?: Executor) {
    assertSafe(today, now);
    const q = exec(trx);
    return q('kubera_prizeselection as kp')
      .leftJoin('kubera_draw_results as kdr', 'kp.game_id', 'kdr.game_name')
      .leftJoin('kubera_lotterygames as klg', 'kp.game_id', 'klg.id')
      .select(
        ...kuberaLineColumns(q),
        q.raw("DATE_FORMAT(klg.start_time, '%h:%i %p') AS game_start_time"),
        q.raw("DATE_FORMAT(klg.end_time, '%h:%i %p') AS game_end_time"),
        'kp.amount as total_amount',
        q.raw(`${kuberaStatusSql(today, now)} AS status`),
      )
      .where('kp.user_id', userId)
      .orderByRaw('CAST(kp.game_id AS UNSIGNED) DESC') as unknown as Promise<KuberaHistoryRow[]>;
  },

  /** PHP get_kubera_winning_tickets: today's finished draws, winning lines only. */
  kuberaWinning(userId: number, today: string, now: string, trx?: Executor) {
    const q = exec(trx);
    return q('kubera_prizeselection as kp')
      .join('kubera_draw_results as kdr', 'kp.game_id', 'kdr.game_name')
      .leftJoin('kubera_lotterygames as klg', 'kp.game_id', 'klg.id')
      .select(
        ...kuberaLineColumns(q),
        'kp.amount as total_amount',
        q.raw("DATE_FORMAT(klg.start_time, '%h:%i %p') AS game_start_time"),
        q.raw("DATE_FORMAT(klg.end_time, '%h:%i %p') AS game_end_time"),
      )
      .where('kp.user_id', userId)
      .where('klg.draw_date', today)
      .where('klg.end_time', '<', now)
      .whereRaw(kuberaMatchSql)
      .orderByRaw('CAST(kp.game_id AS UNSIGNED) DESC') as unknown as Promise<KuberaHistoryRow[]>;
  },

  /** PHP get_kubera_today_tickets: today's lines summed per draw time, position and number. */
  kuberaToday(userId: number, today: string, now: string, trx?: Executor) {
    assertSafe(today, now);
    const q = exec(trx);
    return q('kubera_prizeselection as kp')
      .leftJoin('kubera_draw_results as kdr', 'kp.game_id', 'kdr.game_name')
      .leftJoin('kubera_lotterygames as klg', 'kp.game_id', 'klg.id')
      .select(
        q.raw("DATE_FORMAT(kp.created_at, '%d-%m-%Y') AS date"),
        q.raw("DATE_FORMAT(klg.start_time, '%h:%i %p') AS game_start_time"),
        q.raw("DATE_FORMAT(klg.end_time, '%h:%i %p') AS game_end_time"),
        'kp.selected_position',
        'kp.number',
        q.raw('SUM(kp.count) AS total_count'),
        q.raw('SUM(kp.amount) AS total_amount'),
        q.raw(`${kuberaStatusSql(today, now)} AS status`),
      )
      .where('kp.user_id', userId)
      .where('klg.draw_date', today)
      .groupBy(['klg.draw_date', 'klg.start_time', 'klg.end_time', 'kp.selected_position', 'kp.number'])
      .orderByRaw('CAST(kp.game_id AS UNSIGNED) DESC') as unknown as Promise<
      {
        date: string;
        game_start_time: string;
        game_end_time: string;
        selected_position: string;
        number: string;
        total_count: string;
        total_amount: string;
        status: string;
      }[]
    >;
  },

  /** v1: Kubera lines with status and draw info, newest first, paginated. */
  kuberaLines(
    userId: number,
    today: string,
    now: string,
    filter: { winningOnly?: boolean; date?: string },
    offset: number,
    limit: number,
    trx?: Executor,
  ) {
    assertSafe(today, now);
    const q = exec(trx);
    const query = q('kubera_prizeselection as kp')
      .leftJoin('kubera_draw_results as kdr', 'kp.game_id', 'kdr.game_name')
      .leftJoin('kubera_lotterygames as klg', 'kp.game_id', 'klg.id')
      .where('kp.user_id', userId)
      .select(
        'kp.id',
        'kp.game_id',
        'klg.draw_date',
        'klg.draw_time',
        'kp.selected_position',
        'kp.number',
        'kp.count',
        'kp.amount',
        'kp.winning_amount',
        'kp.created_at',
        q.raw(`${kuberaStatusSql(today, now)} AS status`),
      )
      .orderBy('kp.id', 'desc')
      .offset(offset)
      .limit(limit);
    if (filter.winningOnly) query.where('kp.winning_amount', '>', 0);
    if (filter.date) query.where('klg.draw_date', filter.date);
    return query;
  },

  /** Unused PHP result-history tables (always empty in the data) — read so legacy answers stay identical. */
  legacyResultHistory(
    table: 'digits_game_result_history' | 'state_lottery_result_history',
    subCategoryId: string,
    trx?: Executor,
  ) {
    return exec(trx)(table).where('title', legacyRef(subCategoryId)).limit(10);
  },
};
