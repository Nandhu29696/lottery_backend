import { exec } from '../executor.js';
import { env } from '../../config/env.js';
import { incrementColumn, lockById } from '../transaction.js';
/** users, agents, admin, bank_accounts */
const USER_COLUMNS = [
    'id',
    'user_name',
    'amount',
    'agent_id',
    'mobileNo',
    'referralCode',
    'wallet',
    'profileImage',
    'updated_at',
];
export const usersRepository = {
    findById(id, trx) {
        return exec(trx)('users').select(USER_COLUMNS).where('id', id).first();
    },
    /** mobileNo is not unique in the schema; like PHP, the first (lowest id) row wins. */
    findByMobile(mobile, trx) {
        return exec(trx)('users').select(USER_COLUMNS).where('mobileNo', mobile).orderBy('id').first();
    },
    async create(data, trx) {
        const [id] = await exec(trx)('users').insert({
            user_name: data.user_name,
            mobileNo: data.mobileNo,
            amount: 0,
            agent_id: data.agent_id,
            // NOT NULL without defaults in the legacy schema
            profileImage: '',
            updated_at: '',
        });
        return Number(id);
    },
    async updateProfile(id, data, trx) {
        return exec(trx)('users').where('id', id).update(data);
    },
    /** Locks the user's balance row for the rest of the transaction (PERF-03). */
    lockForUpdate(trx, id) {
        return lockById(trx, 'users', id, [
            'id',
            'wallet',
            'amount',
            'agent_id',
        ]);
    },
    async setBalances(id, balances, trx) {
        return exec(trx)('users').where('id', id).update(balances);
    },
};
export const agentsRepository = {
    findById(id, trx) {
        return exec(trx)('agents').where('id', id).first();
    },
    findByReferralCode(code, trx) {
        return exec(trx)('agents').where('referral_code', code).orderBy('id').first();
    },
    findActiveByUsername(username, trx) {
        return exec(trx)('agents').where({ username, status: 'active' }).first();
    },
};
export const adminRepository = {
    /**
     * `admin.Earned_amount += amount` in place (VARCHAR column, MySQL casts).
     * Hot row shared by every purchase: call LAST in the transaction (PERF-01).
     */
    addEarnings(amount, trx) {
        return incrementColumn(trx, 'admin', { id: env.ADMIN_EARNINGS_ACCOUNT_ID }, 'Earned_amount', amount);
    },
    findByUsername(username, trx) {
        return exec(trx)('admin').where('username', username).first();
    },
    findById(id, trx) {
        return exec(trx)('admin').where('id', id).first();
    },
};
const BANK_COLUMNS = [
    'id',
    'user_id',
    'name_in_book',
    'account_no',
    'ifsc_code',
    'upi_address',
    'email_id',
];
export const bankAccountsRepository = {
    findByUserId(userId, trx) {
        return exec(trx)('bank_accounts')
            .select(BANK_COLUMNS)
            .where('user_id', userId)
            .orderBy('id')
            .first();
    },
    async create(userId, data, trx) {
        const [id] = await exec(trx)('bank_accounts').insert({ user_id: userId, ...data });
        return Number(id);
    },
    updateByUserId(userId, data, trx) {
        return exec(trx)('bank_accounts').where('user_id', userId).update(data);
    },
};
//# sourceMappingURL=identity.repository.js.map