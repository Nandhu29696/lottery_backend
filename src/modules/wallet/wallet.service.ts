import { AppError, conflict, notFound } from '../../common/errors.js';
import { legacyMoney, money, type Money } from '../../common/money.js';
import { currentDateTime, dateTimeIn, today } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { bankAccountsRepository, usersRepository } from '../../db/repositories/identity.repository.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import {
  RECHARGE_STATUS,
  TRANSACTION_TYPE,
  transactionsRepository,
  withdrawalTotalsRepository,
} from '../../db/repositories/wallet.repository.js';
import type { BankAccountsRow, RechargeRequestRow, TransactionsRow } from '../../db/schema.generated.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import { recordWalletDecision } from './wallet-decisions.js';
import type { Principal } from '../auth/tokens.service.js';
import { assertPaymentAccountCanReceive } from './payment-accounts.service.js';

/**
 * Wallet (plan Phase 7). Balances live on `users`:
 *   wallet = deposited money (spent on tickets)   amount = winnings
 * Deposits: customer request (recharge_request) -> admin accepts -> wallet += amount.
 * Withdrawals: customer request (transactions, Pending) -> admin completes ->
 *   taken from winnings first, then wallet; daily total in tbl_user_financial.
 */

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

export async function getProfile(userId: number) {
  const user = await usersRepository.findById(userId);
  if (!user) return null;
  const [totalWithdrawn, todayWithdrawn, agentRow] = await Promise.all([
    withdrawalTotalsRepository.totalWithdrawn(userId),
    withdrawalTotalsRepository.withdrawnOn(userId, today()),
    // owner 2026-12-11: the customer's dashboard shows the agent they joined with
    user.agent_id
      ? (db('agents').where('id', user.agent_id).select('id', 'name', 'referral_code').first() as Promise<
          { id: number; name: string; referral_code: string | null } | undefined
        >)
      : undefined,
  ]);
  const agent = agentRow
    ? { id: Number(agentRow.id), name: String(agentRow.name).trim(), referralCode: agentRow.referral_code ?? null }
    : null;
  return { user, totalWithdrawn, todayWithdrawn, agent };
}

export async function updateProfile(userId: number, name: string, profileImage?: string) {
  const updated = await usersRepository.updateProfile(userId, {
    user_name: name,
    ...(profileImage ? { profileImage } : {}),
  });
  logActivity({
    action: 'profile.update',
    actor: { type: 'customer', id: userId },
    details: { name, imageChanged: Boolean(profileImage) },
  });
  return updated;
}

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

export async function listTransactions(
  userId: number,
  filter: { type?: string; status?: string; offset: number; limit: number },
): Promise<{ rows: TransactionsRow[]; total: number }> {
  const base = () => {
    const q = db<TransactionsRow>('transactions').where('user_name', String(userId));
    if (filter.type) q.where('transaction_type', filter.type);
    if (filter.status) q.where('status', filter.status);
    return q;
  };
  const [rows, count] = await Promise.all([
    base().orderBy('id', 'desc').offset(filter.offset).limit(filter.limit),
    base().count({ n: '*' }).first(),
  ]);
  return { rows, total: Number((count as { n: number } | undefined)?.n ?? 0) };
}

// ---------------------------------------------------------------------------
// Bank account (one per user)
// ---------------------------------------------------------------------------

export type BankDetails = Omit<BankAccountsRow, 'id' | 'user_id'>;

export async function addBankAccount(userId: number, details: BankDetails) {
  const id = await withTransaction(async (trx) => {
    await trx('users').select('id').where('id', userId).forUpdate().first();
    if (await bankAccountsRepository.findByUserId(userId, trx)) {
      throw conflict('BANK_ACCOUNT_EXISTS', 'Bank account already exists for this user');
    }
    return bankAccountsRepository.create(userId, details, trx);
  });
  logActivity({ action: 'wallet.bank_account.add', actor: { type: 'customer', id: userId }, details: { ...details } });
  return id;
}

export async function updateBankAccount(userId: number, details: BankDetails) {
  const rows = await bankAccountsRepository.updateByUserId(userId, details);
  logActivity({
    action: 'wallet.bank_account.update',
    actor: { type: 'customer', id: userId },
    details: { ...details },
  });
  return rows;
}

// ---------------------------------------------------------------------------
// Deposits (recharge requests)
// ---------------------------------------------------------------------------

export interface DepositInput {
  userId: number;
  name: string;
  amount: string;
  upiTransactionId: string;
  accountId: number;
  proofFile: string;
}

/**
 * Stores a pending deposit. The duplicate check and the insert run under one
 * lock so the same UPI reference cannot be submitted twice in parallel
 * (PHP: check-then-insert with no lock).
 */
export async function createDepositRequest(input: DepositInput): Promise<number> {
  let id: number;
  try {
    id = await withTransaction(
      async (trx) => {
        const existing = await trx('recharge_request')
          .select('id')
          .where('transactionId', input.upiTransactionId)
          .first();
        if (existing) throw conflict('DUPLICATE_TRANSACTION_ID', 'This transaction ID has already been used.');
        await assertPaymentAccountCanReceive(input.accountId, input.amount, trx);
        const [newId] = await trx('recharge_request').insert({
          user_id: input.userId,
          name: input.name,
          amount: input.amount,
          account_id: input.accountId,
          transactionId: input.upiTransactionId,
          payment_proof: input.proofFile,
          status: RECHARGE_STATUS.PENDING,
          is_read: 0,
          created_at: currentDateTime(),
        });
        await trx('api_deposit_request_settings').insert({
          recharge_request_id: Number(newId),
          expires_at: dateTimeIn(86400),
        });
        await trx('api_deposit_transaction_ids').insert({
          recharge_request_id: Number(newId),
          transaction_id: input.upiTransactionId,
        });
        return Number(newId);
      },
      { label: 'wallet.deposit.request' },
    );
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
      throw conflict('DUPLICATE_TRANSACTION_ID', 'This transaction ID has already been used.');
    }
    throw error;
  }
  logActivity({
    action: 'wallet.deposit.request',
    actor: { type: 'customer', id: input.userId },
    entity: { type: 'recharge_request', id },
    details: { amount: input.amount, accountId: input.accountId, transactionId: input.upiTransactionId },
  });
  return id;
}

export function listDeposits(filter: {
  userId?: number;
  status?: 'pending' | 'accepted' | 'rejected' | 'expired';
  offset: number;
  limit: number;
}) {
  const base = () => {
    const q = db<RechargeRequestRow>('recharge_request as r').leftJoin(
      'api_deposit_request_settings as settings',
      'settings.recharge_request_id',
      'r.id',
    );
    if (filter.userId) q.where('r.user_id', filter.userId);
    if (filter.status === 'accepted') q.where('r.status', RECHARGE_STATUS.ACCEPTED);
    else if (filter.status === 'rejected') q.where('r.status', RECHARGE_STATUS.REJECTED);
    else if (filter.status === 'pending') {
      q.where('r.status', RECHARGE_STATUS.PENDING).where('settings.expires_at', '>', currentDateTime());
    } else if (filter.status === 'expired') {
      q.where('r.status', RECHARGE_STATUS.PENDING).where('settings.expires_at', '<=', currentDateTime());
    }
    return q;
  };
  return Promise.all([
    base()
      .leftJoin('users as u', 'u.id', 'r.user_id')
      .select('r.*', 'u.user_name', 'settings.expires_at')
      .orderBy('r.id', 'desc')
      .offset(filter.offset)
      .limit(filter.limit),
    base().count({ n: '*' }).first(),
  ]);
}

/**
 * Admin decision. Credits the amount STORED on the request (PHP credited the
 * amount passed in the URL — D6) and only from the pending state.
 */
export async function decideDeposit(id: number, decision: 'accept' | 'reject', actor: Principal) {
  const result = await withTransaction(
    async (trx) => {
      const request = await trx<RechargeRequestRow>('recharge_request').where('id', id).forUpdate().first();
      if (!request) throw notFound('Deposit request not found');
      if (request.status !== RECHARGE_STATUS.PENDING) {
        throw conflict('ALREADY_PROCESSED', 'This recharge request has already been processed.');
      }
      const expiry = await trx('api_deposit_request_settings')
        .select('expires_at')
        .where('recharge_request_id', id)
        .forUpdate()
        .first();
      if (!expiry || String(expiry.expires_at) <= currentDateTime()) {
        throw conflict('DEPOSIT_EXPIRED', 'This deposit request has expired.');
      }

      let amount: Money = money(0);
      if (decision === 'accept') {
        amount = legacyMoney(request.amount);
        if (!amount.greaterThan(0))
          throw new AppError(422, 'INVALID_AMOUNT', 'The requested amount is not a positive number');
        const acceptedOn = await assertPaymentAccountCanReceive(request.account_id, amount.toFixed(2), trx);
        const user = await usersRepository.lockForUpdate(trx, request.user_id);
        if (!user) throw notFound('The customer of this request no longer exists');
        await trx('api_deposit_account_acceptances').insert({
          recharge_request_id: id,
          account_id: request.account_id,
          accepted_on: acceptedOn,
          amount: amount.toFixed(2),
        });
        await trx('users')
          .where('id', request.user_id)
          .update({ wallet: trx.raw('COALESCE(wallet, 0) + ?', [amount.toFixed(2)]) });
      }
      const status = decision === 'accept' ? RECHARGE_STATUS.ACCEPTED : RECHARGE_STATUS.REJECTED;
      await trx('recharge_request').where('id', id).update({ status, is_read: 1 });
      await recordWalletDecision(trx, 'deposit', id, decision === 'accept' ? 'accepted' : 'rejected', actor);
      await auditRepository.record(
        {
          actorType: actor.type,
          actorId: actor.id,
          action: `wallet.deposit.${decision}`,
          entityType: 'recharge_request',
          entityId: id,
          before: { status: request.status },
          after: { status, credited: amount.toFixed(2), userId: request.user_id },
        },
        trx,
      );
      return { id, userId: request.user_id, status, credited: amount.toFixed(2) };
    },
    { label: 'wallet.deposit.decide' },
  );
  logActivity({ action: `wallet.deposit.${decision}`, entity: { type: 'recharge_request', id }, details: result });
  return result;
}

export async function extendDepositExpiry(id: number, expiresAt: string, actor: Principal) {
  await withTransaction(async (trx) => {
    const request = await trx<RechargeRequestRow>('recharge_request').where('id', id).forUpdate().first();
    if (!request) throw notFound('Deposit request not found');
    if (request.status !== RECHARGE_STATUS.PENDING) {
      throw conflict('ALREADY_PROCESSED', 'Only a pending deposit request can have its expiry changed.');
    }
    if (expiresAt <= currentDateTime()) {
      throw new AppError(422, 'INVALID_EXPIRY', 'Expiry must be in the future.');
    }
    const settings = await trx('api_deposit_request_settings')
      .select('expires_at')
      .where('recharge_request_id', id)
      .forUpdate()
      .first();
    if (!settings) throw notFound('Deposit expiry settings not found');
    await trx('api_deposit_request_settings')
      .where('recharge_request_id', id)
      .update({
        expires_at: expiresAt,
        updated_by_type: actor.type,
        updated_by_id: String(actor.id),
        updated_at: currentDateTime(),
      });
    await auditRepository.record(
      {
        actorType: actor.type,
        actorId: actor.id,
        action: 'wallet.deposit.expiry.extend',
        entityType: 'recharge_request',
        entityId: id,
        before: { expiresAt: settings.expires_at },
        after: { expiresAt },
      },
      trx,
    );
  });
  return { id, expiresAt };
}

// ---------------------------------------------------------------------------
// Withdrawals
// ---------------------------------------------------------------------------

/**
 * Creates a pending withdrawal. The customer's row is locked so "one pending
 * withdrawal at a time" holds under parallel requests. `checkBalance` is the
 * D8 fix (always on for v1, switchable for legacy).
 */
export async function requestWithdrawal(userId: number, amount: Money, checkBalance: boolean) {
  const txn = await withTransaction(
    async (trx) => {
      const user = await usersRepository.lockForUpdate(trx, userId);
      if (!user) throw notFound('User not found');
      if (await transactionsRepository.findPendingWithdrawal(userId, trx)) {
        throw conflict('PENDING_WITHDRAWAL', 'You already have a pending withdrawal request');
      }
      if (checkBalance) {
        const available = legacyMoney(user.wallet).plus(legacyMoney(user.amount));
        if (available.lessThan(amount)) {
          throw new AppError(409, 'INSUFFICIENT_BALANCE', 'Insufficient balance', {
            requested: amount.toFixed(2),
            available: available.toFixed(2),
          });
        }
      }
      return transactionsRepository.create(
        { userId, type: TRANSACTION_TYPE.WITHDRAWAL, amount: amount.toFixed(2), status: 'Pending' },
        trx,
      );
    },
    { label: 'wallet.withdraw.request' },
  );
  logActivity({
    action: 'wallet.withdraw.request',
    actor: { type: 'customer', id: userId },
    entity: { type: 'transactions', id: txn.id },
    details: { amount: amount.toFixed(2), transactionId: txn.transactionId },
  });
  return txn;
}

export function listWithdrawals(filter: { userId?: number; status?: string; offset: number; limit: number }) {
  const base = () => {
    const q = db<TransactionsRow>('transactions as t').where('t.transaction_type', TRANSACTION_TYPE.WITHDRAWAL);
    if (filter.userId) q.where('t.user_name', String(filter.userId));
    if (filter.status) q.where('t.status', filter.status);
    return q;
  };
  return Promise.all([
    base()
      .leftJoin('users as u', 'u.id', 't.user_name')
      .select('t.*', 'u.user_name as customer_name')
      .orderBy('t.id', 'desc')
      .offset(filter.offset)
      .limit(filter.limit),
    base().count({ n: '*' }).first(),
  ]);
}

/**
 * Admin decision, as PHP Upi::update_status() but only for a PENDING withdrawal
 * (PHP accepted any transaction in any state, so completing twice deducted twice).
 * Completing takes the amount from winnings first, then from the wallet.
 */
export async function decideWithdrawal(
  id: number,
  decision: 'complete' | 'fail',
  actor: Principal,
  note?: string | null,
) {
  const result = await withTransaction(
    async (trx) => {
      const txn = await trx<TransactionsRow>('transactions').where('id', id).forUpdate().first();
      if (!txn || txn.transaction_type !== TRANSACTION_TYPE.WITHDRAWAL) throw notFound('Withdrawal not found');
      if (txn.status !== 'Pending') throw conflict('ALREADY_PROCESSED', `This withdrawal is already ${txn.status}`);

      const userId = Number(txn.user_name);
      const amount = legacyMoney(txn.amount);
      let balances: { winnings: string; wallet: string } | undefined;

      if (decision === 'complete') {
        const user = await usersRepository.lockForUpdate(trx, userId);
        if (!user) throw notFound('The customer of this withdrawal no longer exists');
        let winnings = legacyMoney(user.amount);
        let wallet = legacyMoney(user.wallet);
        if (winnings.plus(wallet).lessThan(amount)) {
          throw new AppError(409, 'INSUFFICIENT_BALANCE', 'Insufficient balance.', {
            requested: amount.toFixed(2),
            available: winnings.plus(wallet).toFixed(2),
          });
        }
        if (winnings.greaterThanOrEqualTo(amount)) {
          winnings = winnings.minus(amount);
        } else {
          wallet = wallet.minus(amount.minus(winnings));
          winnings = money(0);
        }
        await usersRepository.setBalances(userId, { amount: winnings.toFixed(2), wallet: wallet.toFixed(2) }, trx);
        await withdrawalTotalsRepository.add(userId, today(), amount.toFixed(2), trx);
        balances = { winnings: winnings.toFixed(2), wallet: wallet.toFixed(2) };
      }

      const status = decision === 'complete' ? 'Completed' : 'Failed';
      await transactionsRepository.updateStatusIf(id, 'Pending', status, trx);
      await recordWalletDecision(trx, 'withdrawal', id, decision === 'complete' ? 'completed' : 'failed', actor, note);
      await auditRepository.record(
        {
          actorType: actor.type,
          actorId: actor.id,
          action: `wallet.withdraw.${decision}`,
          entityType: 'transactions',
          entityId: id,
          before: { status: txn.status },
          after: { status, amount: amount.toFixed(2), userId, balances, note: note?.trim() || null },
        },
        trx,
      );
      return { id, userId, status, amount: amount.toFixed(2), balances, note: note?.trim() || null };
    },
    { label: 'wallet.withdraw.decide' },
  );
  logActivity({ action: `wallet.withdraw.${decision}`, entity: { type: 'transactions', id }, details: result });
  return result;
}

/** v1 limits for a withdrawal amount (legacy keeps PHP's: any positive number). */
export function assertWithdrawalLimits(amount: Money) {
  if (amount.lessThan(env.WITHDRAW_MIN_AMOUNT) || amount.greaterThan(env.WITHDRAW_MAX_AMOUNT)) {
    throw new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', [
      { path: 'amount', message: `Amount must be between ${env.WITHDRAW_MIN_AMOUNT} and ${env.WITHDRAW_MAX_AMOUNT}` },
    ]);
  }
}
