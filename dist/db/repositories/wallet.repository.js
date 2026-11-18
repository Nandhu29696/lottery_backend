import { currentDateTime } from '../../common/time.js';
import { exec, generateTransactionId, legacyRef } from '../executor.js';
/** transactions, recharge_request, upi_details, tbl_user_financial */
export const TRANSACTION_TYPE = {
    TICKET_PURCHASE: 'Ticket Purchase',
    WITHDRAWAL: 'Withdrawal',
    RECHARGE: 'Recharge',
};
export const RECHARGE_STATUS = { PENDING: 0, ACCEPTED: 1, REJECTED: 2 };
export const transactionsRepository = {
    /** Inserts a ledger row; `transactions.user_name` holds the user id as text. */
    async create(data, trx) {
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
    findById(id, trx) {
        return exec(trx)('transactions').where('id', id).first();
    },
    listByUser(userId, trx) {
        return exec(trx)('transactions').where('user_name', legacyRef(userId)).orderBy('id');
    },
    findPendingWithdrawal(userId, trx) {
        return exec(trx)('transactions')
            .where({ user_name: legacyRef(userId), transaction_type: TRANSACTION_TYPE.WITHDRAWAL, status: 'Pending' })
            .first();
    },
    /** Changes status only from the expected current status; returns rows affected (0 = already processed). */
    updateStatusIf(id, from, to, trx) {
        return trx('transactions').where({ id, status: from }).update({ status: to });
    },
};
export const rechargeRequestsRepository = {
    async transactionIdExists(upiTransactionId, trx) {
        const row = await exec(trx)('recharge_request').select('id').where('transactionId', upiTransactionId).first();
        return Boolean(row);
    },
    async create(data, trx) {
        const [id] = await exec(trx)('recharge_request').insert({
            ...data,
            status: RECHARGE_STATUS.PENDING,
            is_read: 0,
            created_at: currentDateTime(),
        });
        return Number(id);
    },
    findById(id, trx) {
        return exec(trx)('recharge_request').where('id', id).first();
    },
    /** Pending -> accepted/rejected exactly once (0 rows = already processed). */
    setStatusIfPending(id, status, trx) {
        return trx('recharge_request').where({ id, status: RECHARGE_STATUS.PENDING }).update({ status });
    },
};
export const upiAccountsRepository = {
    /** Random account for the IST time slot, like PHP ORDER BY RAND() LIMIT 1. */
    findRandomForSlot(slot, trx) {
        return exec(trx)('upi_details').where('time_slot', slot).orderByRaw('RAND()').first();
    },
    findRandom(trx) {
        return exec(trx)('upi_details').orderByRaw('RAND()').first();
    },
    list(trx) {
        return exec(trx)('upi_details').orderBy('id');
    },
};
export const withdrawalTotalsRepository = {
    async totalWithdrawn(userId, trx) {
        const row = (await exec(trx)('tbl_user_financial')
            .sum({ total: 'today_withdrawal' })
            .where('user_id', userId)
            .first());
        return row?.total ?? '0';
    },
    /** PHP reads the first row for the date (one row per user per day is expected). */
    async withdrawnOn(userId, date, trx) {
        const row = await exec(trx)('tbl_user_financial')
            .select('today_withdrawal')
            .where({ user_id: userId, created_at: date })
            .orderBy('id')
            .first();
        return row?.today_withdrawal ?? '0';
    },
    /** Adds to the user's row for `date` (creating it when missing), inside the caller's transaction. */
    async add(userId, date, amount, trx) {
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
        }
        else {
            await trx('tbl_user_financial').insert({ user_id: userId, today_withdrawal: amount, created_at: date });
        }
    },
};
//# sourceMappingURL=wallet.repository.js.map