import type { Knex } from 'knex';
import { legacyMoney } from '../../common/money.js';
import { addDays, currentDateTime, today } from '../../common/time.js';
import { db } from '../../db/knex.js';
import type { Principal } from '../auth/tokens.service.js';

/**
 * APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md §3 (W2, W3): who accepted or rejected each
 * deposit and who completed or failed each withdrawal, and when; the accounts credited
 * and debited; and one history of everything that happened to a customer's account.
 * Decisions taken in the PHP panel have no row: they read as "decided in the old panel".
 */

export type WalletKind = 'deposit' | 'withdrawal';
export type WalletDecision = 'accepted' | 'rejected' | 'completed' | 'failed';

export function recordWalletDecision(
  trx: Knex.Transaction,
  kind: WalletKind,
  requestId: number,
  decision: WalletDecision,
  actor: Principal,
  note?: string | null,
) {
  return trx('api_wallet_decisions').insert({
    kind,
    request_id: requestId,
    decision,
    decided_by_type: actor.type,
    decided_by_id: String(actor.id),
    decided_at: currentDateTime(),
    // owner 2026-12-14: how a withdrawal was paid (method and reference), or why it failed
    note: note?.trim() ? note.trim().slice(0, 200) : null,
  });
}

export interface DecisionView {
  decision: WalletDecision;
  decidedAt: string;
  decidedBy: { type: string; id: string; name: string | null };
  /** owner 2026-12-14: the payment note of the decision (method and reference), null without one */
  comment: string | null;
}

/** Decisions of many requests at once, with the approver's name. */
export async function decisionsOf(kind: WalletKind, ids: number[]): Promise<Map<number, DecisionView>> {
  if (!ids.length) return new Map();
  const rows = (await db('api_wallet_decisions as d')
    .leftJoin('admin as ad', function joinAdmin() {
      this.on('ad.id', '=', 'd.decided_by_id').andOnVal('d.decided_by_type', '=', 'admin');
    })
    .leftJoin('api_staff_users as st', function joinStaff() {
      this.on('st.id', '=', 'd.decided_by_id').andOnVal('d.decided_by_type', '=', 'staff');
    })
    .where('d.kind', kind)
    .whereIn('d.request_id', ids)
    .select(
      'd.request_id',
      'd.decision',
      'd.decided_at',
      'd.decided_by_type',
      'd.decided_by_id',
      'd.note',
      db.raw('COALESCE(ad.username, st.name) AS name'),
    )) as {
    request_id: number;
    decision: WalletDecision;
    decided_at: string;
    decided_by_type: string;
    decided_by_id: string;
    note: string | null;
    name: string | null;
  }[];
  return new Map(
    rows.map((r) => [
      r.request_id,
      {
        decision: r.decision,
        decidedAt: r.decided_at,
        decidedBy: { type: r.decided_by_type, id: r.decided_by_id, name: r.name },
        comment: r.note ?? null,
      },
    ]),
  );
}

/** The UPI accounts deposits were paid into. */
export async function upiAccountsOf(ids: number[]) {
  const wanted = [...new Set(ids.filter((id) => id > 0))];
  if (!wanted.length) return new Map<number, { id: number; name: string; upiId: string }>();
  const rows = (await db('upi_details').whereIn('id', wanted).select('id', 'name', 'upi_id')) as {
    id: number;
    name: string;
    upi_id: string;
  }[];
  return new Map(rows.map((r) => [r.id, { id: r.id, name: r.name, upiId: r.upi_id }]));
}

/** The bank account a withdrawal is paid to (masked). */
export async function bankAccountsOf(userIds: number[]) {
  const wanted = [...new Set(userIds)];
  if (!wanted.length) return new Map<number, { holder: string; accountMasked: string; ifsc: string }>();
  const rows = (await db('bank_accounts')
    .whereIn('user_id', wanted)
    .select('user_id', 'name_in_book', 'account_no', 'ifsc_code')) as {
    user_id: number;
    name_in_book: string;
    account_no: string;
    ifsc_code: string;
  }[];
  return new Map(
    rows.map((r) => [
      r.user_id,
      { holder: r.name_in_book, accountMasked: `****${String(r.account_no).slice(-4)}`, ifsc: r.ifsc_code },
    ]),
  );
}

const OLD_PANEL = 'Decided in the old panel';
const depositStatus = (status: number) => (status === 1 ? 'accepted' : status === 2 ? 'rejected' : 'pending');

export interface HistoryEvent {
  at: string;
  kind: 'account' | 'deposit' | 'withdrawal' | 'transaction';
  title: string;
  amount: string | null;
  status: string;
  reference: string | null;
  account: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  /** owner 2026-12-14: payment note of a withdrawal (method and reference) */
  note?: string | null;
}

/**
 * Everything that happened to a customer's account in a period, newest first: the
 * account approval, each deposit (requested and decided), each withdrawal (requested and
 * decided) and every other wallet transaction (purchases, winnings, wallet changes).
 */
export async function customerHistory(userId: number, from?: string, to?: string) {
  const end = to ?? today();
  const start = from ?? addDays(end, -89);
  const range: [string, string] = [`${start} 00:00:00`, `${end} 23:59:59`];
  const [approval, deposits, transactions] = await Promise.all([
    db('api_account_approvals as ap')
      .leftJoin('admin as ad', function joinAdmin() {
        this.on('ad.id', '=', 'ap.decided_by_id').andOnVal('ap.decided_by_type', '=', 'admin');
      })
      .leftJoin('api_staff_users as st', function joinStaff() {
        this.on('st.id', '=', 'ap.decided_by_id').andOnVal('ap.decided_by_type', '=', 'staff');
      })
      .where({ 'ap.subject_type': 'customer', 'ap.subject_id': userId })
      .select('ap.*', db.raw('COALESCE(ad.username, st.name) AS approver'))
      .first(),
    db('recharge_request').where('user_id', userId).whereBetween('created_at', range).orderBy('id', 'desc').limit(500),
    db('transactions').where('user_name', String(userId)).whereBetween('date', range).orderBy('id', 'desc').limit(1000),
  ]);
  const withdrawals = (transactions as Record<string, unknown>[]).filter((t) => t.transaction_type === 'Withdrawal');
  const [depositDecisions, withdrawalDecisions, upi, banks] = await Promise.all([
    decisionsOf(
      'deposit',
      (deposits as { id: number }[]).map((d) => d.id),
    ),
    decisionsOf(
      'withdrawal',
      withdrawals.map((w) => Number(w.id)),
    ),
    upiAccountsOf((deposits as { account_id: number }[]).map((d) => Number(d.account_id))),
    bankAccountsOf([userId]),
  ]);
  const who = (d?: DecisionView) => (d ? (d.decidedBy.name ?? `${d.decidedBy.type} ${d.decidedBy.id}`) : null);
  const bank = banks.get(userId);
  const events: HistoryEvent[] = [];

  if (approval) {
    events.push({
      at: String(approval.decided_at ?? approval.created_at),
      kind: 'account',
      title: approval.status === 'pending' ? 'Account waiting for approval' : `Account ${approval.status}`,
      amount: null,
      status: approval.status,
      reference: approval.reason ?? null,
      account: null,
      decidedBy:
        approval.decided_by_type === 'system' ? 'Automatic (approval not required)' : (approval.approver ?? null),
      decidedAt: approval.decided_at ?? null,
    });
  }
  for (const d of deposits as Record<string, unknown>[]) {
    const decision = depositDecisions.get(Number(d.id));
    const account = upi.get(Number(d.account_id));
    const status = depositStatus(Number(d.status));
    events.push({
      at: String(d.created_at),
      kind: 'deposit',
      title: 'Deposit by UPI',
      amount: legacyMoney(d.amount).toFixed(2),
      status,
      reference: String(d.transactionId),
      account: `Paid to ${account ? `${account.name} (${account.upiId})` : 'UPI account'} · credits the wallet`,
      decidedBy: who(decision) ?? (status === 'pending' ? null : OLD_PANEL),
      decidedAt: decision?.decidedAt ?? null,
    });
  }
  for (const t of transactions as Record<string, unknown>[]) {
    const isWithdrawal = t.transaction_type === 'Withdrawal';
    const decision = isWithdrawal ? withdrawalDecisions.get(Number(t.id)) : undefined;
    events.push({
      at: String(t.date),
      kind: isWithdrawal ? 'withdrawal' : 'transaction',
      title: String(t.transaction_type),
      amount: legacyMoney(t.amount).toFixed(2),
      status: String(t.status),
      reference: String(t.transaction_id),
      account: isWithdrawal
        ? `Debits winnings, then wallet · paid to ${bank ? `${bank.holder} ${bank.accountMasked} (${bank.ifsc})` : 'the bank account on file'}`
        : null,
      decidedBy: isWithdrawal ? (who(decision) ?? (t.status === 'Pending' ? null : OLD_PANEL)) : null,
      decidedAt: decision?.decidedAt ?? null,
      ...(isWithdrawal ? { note: decision?.comment ?? null } : {}),
    });
  }
  events.sort((a, b) => b.at.localeCompare(a.at));
  return { from: start, to: end, events };
}
