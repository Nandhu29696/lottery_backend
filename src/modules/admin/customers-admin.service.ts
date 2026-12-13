import { notFound } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { pageMeta, toOffset, type Pagination } from '../../common/pagination.js';
import { currentDateTime } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { refreshTokensRepository } from '../../db/repositories/auth.repository.js';
import { bankAccountsRepository } from '../../db/repositories/identity.repository.js';
import { RECHARGE_STATUS, withdrawalTotalsRepository } from '../../db/repositories/wallet.repository.js';
import type { BankAccountsRow, TransactionsRow, UsersRow } from '../../db/schema.generated.js';
import { withTransaction } from '../../db/transaction.js';
import type { Principal } from '../auth/tokens.service.js';
import { uploadUrl } from '../content/content.service.js';
import { toCsv } from '../reports/reports.service.js';
import { recordAgentLink } from './customer-joins.service.js';
import { audit, duplicate, inUse, invalidField } from './admin-common.js';

/**
 * Customer management (PHP UserManagement: user_list / get_user_list_ajax /
 * update_ticket / delete_ticket / transaction / bankdetails / export_to_excel).
 * "ticket" in the PHP names means the `users` row.
 */

export interface UserFilter {
  /** 0 = customers without an agent (PHP: agent_id 0 or NULL). */
  agentId?: number;
  search?: string;
}

type UserListRow = UsersRow & { agent_name: string | null; agent_referral_code: string | null };

function userQuery(filter: UserFilter) {
  const query = db('users as u').leftJoin('agents as a', 'a.id', 'u.agent_id');
  if (filter.agentId === 0) query.where((q) => q.where('u.agent_id', 0).orWhereNull('u.agent_id'));
  else if (filter.agentId !== undefined) query.where('u.agent_id', filter.agentId);
  if (filter.search) {
    const like = `%${filter.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    query.where((q) => q.where('u.user_name', 'like', like).orWhere('u.mobileNo', 'like', like));
  }
  return query;
}

const userView = (u: UserListRow) => ({
  id: u.id,
  name: u.user_name,
  mobile: u.mobileNo,
  wallet: legacyMoney(u.wallet).toFixed(2),
  winnings: legacyMoney(u.amount).toFixed(2),
  agentId: u.agent_id ? Number(u.agent_id) : null,
  agentName: u.agent_name,
  agentReferralCode: u.agent_referral_code,
  referralCode: u.referralCode,
  profileImageUrl: u.profileImage ? uploadUrl(env.UPLOAD_DIR_USERS, u.profileImage) : null,
  updatedAt: u.updated_at,
});

/** PHP get_all_tickets($agent_id): newest first; Node paginates and can search name/mobile. */
export async function listUsers(filter: UserFilter, page: Pagination) {
  const { offset, limit } = toOffset(page);
  const [rows, total] = await Promise.all([
    userQuery(filter)
      .select('u.*', 'a.name as agent_name', 'a.referral_code as agent_referral_code')
      .orderBy('u.id', 'desc')
      .offset(offset)
      .limit(limit),
    userQuery(filter).count({ n: '*' }).first(),
  ]);
  return {
    users: (rows as UserListRow[]).map(userView),
    meta: pageMeta(page, Number((total as { n?: number | string } | undefined)?.n ?? 0)),
  };
}

async function findUserRow(id: number): Promise<UserListRow> {
  const row = (await userQuery({})
    .select('u.*', 'a.name as agent_name', 'a.referral_code as agent_referral_code')
    .where('u.id', id)
    .first()) as UserListRow | undefined;
  if (!row) throw notFound('Customer not found');
  return row;
}

const bankView = (b: BankAccountsRow | undefined) =>
  b
    ? {
        accountHolderName: b.name_in_book,
        accountNumber: b.account_no,
        ifsc: b.ifsc_code,
        upiId: b.upi_address,
        email: b.email_id,
      }
    : null;

async function pendingCounts(userId: number) {
  const [withdrawals, deposits] = await Promise.all([
    db('transactions')
      .where({ user_name: String(userId), transaction_type: 'Withdrawal', status: 'Pending' })
      .count({ n: '*' })
      .first(),
    db('recharge_request').where({ user_id: userId, status: RECHARGE_STATUS.PENDING }).count({ n: '*' }).first(),
  ]);
  const n = (row: unknown) => Number((row as { n?: number | string } | undefined)?.n ?? 0);
  return { pendingWithdrawals: n(withdrawals), pendingDeposits: n(deposits) };
}

/** Customer with bank account (PHP bankdetails), withdrawal total and work queues. */
export async function getUser(id: number) {
  const user = await findUserRow(id);
  const [bank, totalWithdrawn, pending] = await Promise.all([
    bankAccountsRepository.findByUserId(id),
    withdrawalTotalsRepository.totalWithdrawn(id),
    pendingCounts(id),
  ]);
  return {
    ...userView(user),
    bankAccount: bankView(bank),
    totalWithdrawn: legacyMoney(totalWithdrawn).toFixed(2),
    ...pending,
  };
}

export interface UserUpdate {
  name?: string;
  mobile?: string;
  agentId?: number | null;
  wallet?: string;
  reason?: string;
}

/**
 * PHP update_ticket: name, mobile, wallet and agent. Node adds: unique mobile
 * (it is the login), a reason for wallet changes, the user row locked, an audit
 * row with the old and new wallet.
 */
export async function updateUser(id: number, input: UserUpdate, actor: Principal) {
  if (input.wallet !== undefined && !input.reason)
    throw invalidField('reason', 'A reason is required to change the wallet');
  const agentChange = await withTransaction(async (trx) => {
    const before = await trx<UsersRow>('users').where('id', id).forUpdate().first();
    if (!before) throw notFound('Customer not found');

    const changes: Partial<UsersRow> = {};
    if (input.name !== undefined) changes.user_name = input.name;
    if (input.mobile !== undefined && input.mobile !== before.mobileNo) {
      const clash = await trx('users').where('mobileNo', input.mobile).whereNot('id', id).first();
      if (clash) throw duplicate('MOBILE_IN_USE', 'This mobile number belongs to another customer', 'mobile');
      changes.mobileNo = input.mobile;
    }
    if (input.agentId !== undefined) {
      if (input.agentId && !(await trx('agents').where('id', input.agentId).first())) {
        throw invalidField('agentId', 'Unknown agent');
      }
      changes.agent_id = input.agentId || null;
    }
    if (input.wallet !== undefined) changes.wallet = input.wallet;
    if (!Object.keys(changes).length) return null;
    changes.updated_at = currentDateTime();

    await trx('users').where('id', id).update(changes);
    const pick = (row: Partial<UsersRow>) => ({
      name: row.user_name,
      mobile: row.mobileNo,
      agentId: row.agent_id,
      wallet: row.wallet,
    });
    await audit(
      actor,
      input.wallet !== undefined ? 'admin.user.wallet_adjust' : 'admin.user.update',
      { type: 'users', id },
      { before: pick(before), after: { ...pick({ ...before, ...changes }), reason: input.reason } },
      trx,
    );
    const changed = changes.agent_id !== undefined && (changes.agent_id || null) !== (before.agent_id || null);
    return changed ? { agentId: changes.agent_id || null } : null;
  });
  // owner 2026-12-13: when the customer was linked to their agent (agent dashboard: new customers)
  if (agentChange) await recordAgentLink(id, agentChange.agentId);
  return getUser(id);
}

/** Current wallet of a customer (for a wallet-change approval request). */
export async function currentWallet(id: number): Promise<string> {
  const user = await db<UsersRow>('users').select('wallet').where('id', id).first();
  if (!user) throw notFound('Customer not found');
  return legacyMoney(user.wallet).toFixed(2);
}

/**
 * Phase A1: executes an approved wallet change. The request was "set the wallet
 * from X to Y"; by the time the super admin approves, the customer may have
 * bought tickets or won, so the DIFFERENCE (Y − X) is applied to the current
 * wallet instead of overwriting it — no purchase or winning is lost.
 */
export async function applyApprovedWalletChange(
  id: number,
  change: { fromWallet: string; toWallet: string; reason: string; approvalId: number; requestedBy: string },
  actor: Principal,
) {
  const delta = legacyMoney(change.toWallet).minus(legacyMoney(change.fromWallet));
  const outcome = await withTransaction(async (trx) => {
    const before = await trx<UsersRow>('users').where('id', id).forUpdate().first();
    if (!before) throw notFound('Customer not found');
    const after = legacyMoney(before.wallet).plus(delta);
    if (after.lt(0)) {
      throw inUse('WALLET_WOULD_BE_NEGATIVE', 'The wallet would fall below zero; reject this request and ask again', {
        currentWallet: legacyMoney(before.wallet).toFixed(2),
        change: delta.toFixed(2),
      });
    }
    await trx('users')
      .where('id', id)
      .update({ wallet: after.toFixed(2), updated_at: currentDateTime() });
    const result = {
      walletBefore: legacyMoney(before.wallet).toFixed(2),
      change: delta.toFixed(2),
      walletAfter: after.toFixed(2),
    };
    await audit(
      actor,
      'admin.user.wallet_adjust',
      { type: 'users', id },
      {
        before: { wallet: before.wallet },
        after: {
          wallet: result.walletAfter,
          change: result.change,
          reason: change.reason,
          approvalId: change.approvalId,
          requestedBy: change.requestedBy,
        },
      },
      trx,
    );
    return result;
  });
  return outcome;
}

/**
 * PHP delete_ticket deletes the customer outright. Node refuses while the customer
 * still has money or open requests, so no balance silently disappears; their
 * sessions end immediately.
 */
export async function deleteUser(id: number, actor: Principal) {
  return withTransaction(async (trx) => {
    const user = await trx<UsersRow>('users').where('id', id).forUpdate().first();
    if (!user) throw notFound('Customer not found');
    const pending = await pendingCounts(id);
    const wallet = legacyMoney(user.wallet);
    const winnings = legacyMoney(user.amount);
    if (wallet.gt(0) || winnings.gt(0) || pending.pendingWithdrawals || pending.pendingDeposits) {
      throw inUse('USER_HAS_BALANCE', 'The customer still has a balance or pending requests', {
        wallet: wallet.toFixed(2),
        winnings: winnings.toFixed(2),
        ...pending,
      });
    }
    await trx('users').where('id', id).delete();
    await refreshTokensRepository.revokeAllForSubject('customer', String(id), currentDateTime(), trx);
    await audit(actor, 'admin.user.delete', { type: 'users', id }, { before: user }, trx);
    return { id, deleted: true };
  });
}

/** PHP export_to_excel (all customers), with the agent filter of the list screen. */
export async function exportUsersCsv(filter: UserFilter): Promise<string> {
  const rows = (await userQuery(filter)
    .select('u.*', 'a.name as agent_name', 'a.referral_code as agent_referral_code')
    .orderBy('u.id', 'desc')) as UserListRow[];
  return toCsv(
    ['S. No', 'User', 'MobileNo', 'Wallet', 'Winnings', 'Referral Code', 'Agent'],
    rows.map((u, i) => [
      i + 1,
      u.user_name,
      u.mobileNo,
      legacyMoney(u.wallet).toFixed(2),
      legacyMoney(u.amount).toFixed(2),
      u.referralCode ?? '',
      u.agent_name ?? '',
    ]),
  );
}

// ---------------------------------------------------------------------------
// Transactions (PHP UserManagement::transaction — all rows, newest first)
// ---------------------------------------------------------------------------

export interface TransactionFilter {
  userId?: number;
  /** Phase A2: only transactions of this agent's customers (agent panel). */
  agentId?: number;
  type?: string;
  status?: TransactionsRow['status'];
  from?: string;
  to?: string;
}

export async function listAllTransactions(filter: TransactionFilter, page: Pagination) {
  const base = db('transactions as t');
  if (filter.userId) base.where('t.user_name', String(filter.userId));
  if (filter.agentId) base.join('users as ua', 'ua.id', 't.user_name').where('ua.agent_id', filter.agentId);
  if (filter.type) base.where('t.transaction_type', filter.type);
  if (filter.status) base.where('t.status', filter.status);
  if (filter.from) base.where('t.date', '>=', `${filter.from} 00:00:00`);
  if (filter.to) base.where('t.date', '<=', `${filter.to} 23:59:59`);
  const { offset, limit } = toOffset(page);
  const [rows, total] = await Promise.all([
    base
      .clone()
      .leftJoin('users as u', 'u.id', 't.user_name')
      .select('t.*', 'u.user_name as customer_name', 'u.mobileNo as customer_mobile')
      .orderBy('t.id', 'desc')
      .offset(offset)
      .limit(limit),
    base.clone().count({ n: '*' }).first(),
  ]);
  return {
    transactions: (rows as (TransactionsRow & { customer_name: string | null; customer_mobile: string | null })[]).map(
      (t) => ({
        id: t.id,
        transactionId: t.transaction_id,
        userId: Number(t.user_name),
        customerName: t.customer_name,
        customerMobile: t.customer_mobile,
        type: t.transaction_type,
        amount: legacyMoney(t.amount).toFixed(2),
        status: t.status,
        date: t.date,
      }),
    ),
    meta: pageMeta(page, Number((total as { n?: number | string } | undefined)?.n ?? 0)),
  };
}
