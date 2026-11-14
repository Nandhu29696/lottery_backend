import { currentDateTime } from '../../common/time.js';
import { exec, generateTransactionId, legacyRef, type Executor } from '../executor.js';
import type { RechargeRequestRow, TransactionsRow, UpiDetailsRow } from '../schema.generated.js';

/** transactions, recharge_request, upi_details, tbl_user_financial */

export const TRANSACTION_TYPE = {
  TICKET_PURCHASE: 'Ticket Purchase',
  WITHDRAWAL: 'Withdrawal',
  RECHARGE: 'Recharge',
} as const;
export type TransactionStatus = TransactionsRow['status'];

export const RECHARGE_STATUS = { PENDING: 0, ACCEPTED: 1, REJECTED: 2 } as const;

export const transactionsRepository = {
  /** Inserts a ledger row; `transactions.user_name` holds the user id as text. */
  async create(
    data: { userId: number; type: string; amount: string; status: TransactionStatus },
    trx?: Executor,
  ): Promise<{ id: number; transactionId: string }> {
    const transactionId = generateTransactionId();
    const now = currentDateTime();
    const [id] = await exec(trx)('transactions').insert({
      transaction_id: transactionId,
      user_name: legacyRef(data.userId),
      transaction_type: data.type,
      amount: data.amount,
      date: now,
      status: data.status,
    });
    return { id: Number(id), transactionId };
  },

  findById(id: number, trx?: Executor): Promise<TransactionsRow | undefined> {
    return exec(trx)<TransactionsRow>('transactions').where('id', id).first();
  },

  listByUser(userId: number, trx?: Executor): Promise<TransactionsRow[]> {
    return exec(trx)<TransactionsRow>('transactions').where('user_name', legacyRef(userId)).orderBy('id');
  },

  findPendingWithdrawal(userId: number, trx?: Executor): Promise<TransactionsRow | undefined> {
    return exec(trx)<TransactionsRow>('transactions')
      .where({ user_name: legacyRef(userId), transaction_type: TRANSACTION_TYPE.WITHDRAWAL, status: 'Pending' })
      .first();
  },

  /** Changes status only from the expected current status; returns rows affected (0 = already processed). */
  updateStatusIf(id: number, from: TransactionStatus, to: TransactionStatus, trx: Executor): Promise<number> {
    return trx('transactions').where({ id, status: from }).update({ status: to });
  },
};

export const rechargeRequestsRepository = {
  async transactionIdExists(upiTransactionId: string, trx?: Executor): Promise<boolean> {
    const row = await exec(trx)('recharge_request').select('id').where('transactionId', upiTransactionId).first();
    return Boolean(row);
  },

  async create(
    data: Pick<RechargeRequestRow, 'user_id' | 'name' | 'amount' | 'account_id' | 'transactionId'> & {
      payment_proof: string;
    },
    trx?: Executor,
  ): Promise<number> {
    const [id] = await exec(trx)('recharge_request').insert({
      ...data,
      status: RECHARGE_STATUS.PENDING,
      is_read: 0,
      created_at: currentDateTime(),
    });
    return Number(id);
  },

  findById(id: number, trx?: Executor): Promise<RechargeRequestRow | undefined> {
    return exec(trx)<RechargeRequestRow>('recharge_request').where('id', id).first();
  },

  /** Pending -> accepted/rejected exactly once (0 rows = already processed). */
  setStatusIfPending(id: number, status: number, trx: Executor): Promise<number> {
    return trx('recharge_request').where({ id, status: RECHARGE_STATUS.PENDING }).update({ status });
  },
};

export const upiAccountsRepository = {
  /** Random account for the IST time slot, like PHP ORDER BY RAND() LIMIT 1. */
  findRandomForSlot(slot: string, trx?: Executor): Promise<UpiDetailsRow | undefined> {
    return exec(trx)<UpiDetailsRow>('upi_details').where('time_slot', slot).orderByRaw('RAND()').first();
  },

  findRandom(trx?: Executor): Promise<UpiDetailsRow | undefined> {
    return exec(trx)<UpiDetailsRow>('upi_details').orderByRaw('RAND()').first();
  },

  list(trx?: Executor): Promise<UpiDetailsRow[]> {
    return exec(trx)<UpiDetailsRow>('upi_details').orderBy('id');
  },
};

export const withdrawalTotalsRepository = {
  async totalWithdrawn(userId: number, trx?: Executor): Promise<string> {
    const row = (await exec(trx)('tbl_user_financial')
      .sum({ total: 'today_withdrawal' })
      .where('user_id', userId)
      .first()) as { total: string | null } | undefined;
    return row?.total ?? '0';
  },

  /** PHP reads the first row for the date (one row per user per day is expected). */
  async withdrawnOn(userId: number, date: string, trx?: Executor): Promise<string> {
    const row = await exec(trx)('tbl_user_financial')
      .select('today_withdrawal')
      .where({ user_id: userId, created_at: date })
      .orderBy('id')
      .first();
    return (row as { today_withdrawal: string | null } | undefined)?.today_withdrawal ?? '0';
  },

  /** Adds to the user's row for `date` (creating it when missing), inside the caller's transaction. */
  async add(userId: number, date: string, amount: string, trx: Executor): Promise<void> {
    const existing = await trx('tbl_user_financial')
      .select('id')
      .where({ user_id: userId, created_at: date })
      .orderBy('id')
      .forUpdate()
      .first();
    if (existing) {
      await trx('tbl_user_financial')
        .where('id', existing.id)
        .update({ today_withdrawal: trx.raw('today_withdrawal + ?', [amount]) });
    } else {
      await trx('tbl_user_financial').insert({ user_id: userId, today_withdrawal: amount, created_at: date });
    }
  },
};
