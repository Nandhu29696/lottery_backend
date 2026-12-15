import { DateTime } from 'luxon';
import { BUSINESS_ZONE, now } from '../../common/time.js';
import { pageMeta, toOffset, type Pagination } from '../../common/pagination.js';
import { db } from '../../db/knex.js';

/**
 * Customers with no activity for a number of days (owner 2026-12-14: tell the
 * admins about customers quiet for more than 15 days).
 *
 * "Activity" is the latest of:
 * - a wallet transaction (ticket purchase, deposit, withdrawal, winning…),
 *   `transactions.date`;
 * - a sign-in or app session refresh, `api_refresh_tokens.created_at`.
 * Customers with neither are listed as "no activity recorded".
 */

export const INACTIVE_DAYS_DEFAULT = 15;

export interface InactiveCustomer {
  id: number;
  name: string;
  mobile: string;
  agentId: number | null;
  agentName: string | null;
  /** IST 'yyyy-MM-dd HH:mm:ss', or null when nothing was ever recorded */
  lastActivityAt: string | null;
  /** what the last activity was: a transaction type ("Ticket Purchase"…) or "App sign-in" */
  lastActivity: string | null;
  /** whole days since the last activity; null when nothing was recorded */
  daysInactive: number | null;
}

const sqlTime = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return DateTime.fromJSDate(value).setZone(BUSINESS_ZONE).toFormat('yyyy-MM-dd HH:mm:ss');
  const text = String(value);
  return text.startsWith('0000') ? null : text.slice(0, 19);
};

async function lastActivityByCustomer() {
  const [transactions, sessions] = await Promise.all([
    db('transactions as t')
      .join(
        db('transactions').select('user_name').max({ at: 'date' }).groupBy('user_name').as('m'),
        function joinLatest() {
          this.on('m.user_name', '=', 't.user_name').andOn('m.at', '=', 't.date');
        },
      )
      .select('t.user_name', 't.date', 't.transaction_type') as Promise<
      { user_name: string; date: unknown; transaction_type: string }[]
    >,
    db('api_refresh_tokens')
      .where('subject_type', 'customer')
      .select('subject_id')
      .max({ at: 'created_at' })
      .groupBy('subject_id') as Promise<{ subject_id: string; at: unknown }[]>,
  ]);
  const latest = new Map<number, { at: string; what: string }>();
  const keep = (id: number, at: string | null, what: string) => {
    if (!Number.isInteger(id) || !at) return;
    const seen = latest.get(id);
    if (!seen || at > seen.at) latest.set(id, { at, what });
  };
  for (const t of transactions) keep(Number(t.user_name), sqlTime(t.date), t.transaction_type);
  for (const s of sessions) keep(Number(s.subject_id), sqlTime(s.at), 'App sign-in');
  return latest;
}

/** Customers with no activity for more than `days` days, longest quiet first. */
export async function findInactiveCustomers(days = INACTIVE_DAYS_DEFAULT): Promise<InactiveCustomer[]> {
  const [customers, latest] = await Promise.all([
    db('users as u')
      .leftJoin('agents as a', 'a.id', 'u.agent_id')
      .select('u.id', 'u.user_name', 'u.mobileNo', 'u.agent_id', 'a.name as agent_name') as Promise<
      { id: number; user_name: string; mobileNo: string; agent_id: number | null; agent_name: string | null }[]
    >,
    lastActivityByCustomer(),
  ]);
  const current = now();
  const cutoff = current.minus({ days }).toFormat('yyyy-MM-dd HH:mm:ss');
  const rows: InactiveCustomer[] = [];
  for (const c of customers) {
    const last = latest.get(Number(c.id));
    if (last && last.at >= cutoff) continue;
    const at = last ? DateTime.fromSQL(last.at, { zone: BUSINESS_ZONE }) : null;
    rows.push({
      id: Number(c.id),
      name: c.user_name,
      mobile: c.mobileNo,
      agentId: c.agent_id ? Number(c.agent_id) : null,
      agentName: c.agent_id ? c.agent_name : null,
      lastActivityAt: last?.at ?? null,
      lastActivity: last?.what ?? null,
      daysInactive: at?.isValid ? Math.floor(current.diff(at, 'days').days) : null,
    });
  }
  // the ones that went quiet most recently first; never-active customers last
  return rows.sort((a, b) => {
    if (a.lastActivityAt === b.lastActivityAt) return b.id - a.id;
    if (a.lastActivityAt === null) return 1;
    if (b.lastActivityAt === null) return -1;
    return a.lastActivityAt < b.lastActivityAt ? 1 : -1;
  });
}

export async function listInactiveCustomers(days: number, page: Pagination) {
  const all = await findInactiveCustomers(days);
  const { offset, limit } = toOffset(page);
  return { customers: all.slice(offset, offset + limit), meta: pageMeta(page, all.length) };
}

/** Dashboard alert: how many, and the few who went quiet most recently. */
export async function inactiveCustomersAlert(days = INACTIVE_DAYS_DEFAULT, show = 5) {
  const all = await findInactiveCustomers(days);
  return { days, count: all.length, latest: all.slice(0, show) };
}
