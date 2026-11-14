import { exec, type Executor } from '../executor.js';
import type { AdminRow, AgentsRow, BankAccountsRow, UsersRow } from '../schema.generated.js';
import { env } from '../../config/env.js';
import { incrementColumn, lockById } from '../transaction.js';

/** users, agents, admin, bank_accounts */

const USER_COLUMNS: (keyof UsersRow)[] = [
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
  findById(id: number, trx?: Executor): Promise<UsersRow | undefined> {
    return exec(trx)<UsersRow>('users').select(USER_COLUMNS).where('id', id).first();
  },

  /** mobileNo is not unique in the schema; like PHP, the first (lowest id) row wins. */
  findByMobile(mobile: string, trx?: Executor): Promise<UsersRow | undefined> {
    return exec(trx)<UsersRow>('users').select(USER_COLUMNS).where('mobileNo', mobile).orderBy('id').first();
  },

  async create(
    data: Pick<UsersRow, 'user_name' | 'mobileNo'> & { agent_id: number | null },
    trx?: Executor,
  ): Promise<number> {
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

  async updateProfile(id: number, data: { user_name: string; profileImage?: string }, trx?: Executor): Promise<number> {
    return exec(trx)('users').where('id', id).update(data);
  },

  /** Locks the user's balance row for the rest of the transaction (PERF-03). */
  lockForUpdate(trx: Parameters<typeof lockById>[0], id: number) {
    return lockById<Pick<UsersRow, 'id' | 'wallet' | 'amount' | 'agent_id'>>(trx, 'users', id, [
      'id',
      'wallet',
      'amount',
      'agent_id',
    ]);
  },

  async setBalances(id: number, balances: { wallet?: string; amount?: string }, trx: Executor): Promise<number> {
    return exec(trx)('users').where('id', id).update(balances);
  },
};

export const agentsRepository = {
  findById(id: number, trx?: Executor): Promise<AgentsRow | undefined> {
    return exec(trx)<AgentsRow>('agents').where('id', id).first();
  },

  findByReferralCode(code: string, trx?: Executor): Promise<AgentsRow | undefined> {
    return exec(trx)<AgentsRow>('agents').where('referral_code', code).orderBy('id').first();
  },

  findActiveByUsername(username: string, trx?: Executor): Promise<AgentsRow | undefined> {
    return exec(trx)<AgentsRow>('agents').where({ username, status: 'active' }).first();
  },
};

export const adminRepository = {
  /**
   * `admin.Earned_amount += amount` in place (VARCHAR column, MySQL casts).
   * Hot row shared by every purchase: call LAST in the transaction (PERF-01).
   */
  addEarnings(amount: string, trx: Executor): Promise<number> {
    return incrementColumn(trx, 'admin', { id: env.ADMIN_EARNINGS_ACCOUNT_ID }, 'Earned_amount', amount);
  },

  findByUsername(username: string, trx?: Executor): Promise<AdminRow | undefined> {
    return exec(trx)<AdminRow>('admin').where('username', username).first();
  },

  findById(id: number, trx?: Executor): Promise<AdminRow | undefined> {
    return exec(trx)<AdminRow>('admin').where('id', id).first();
  },
};

const BANK_COLUMNS: (keyof BankAccountsRow)[] = [
  'id',
  'user_id',
  'name_in_book',
  'account_no',
  'ifsc_code',
  'upi_address',
  'email_id',
];
type BankInput = Omit<BankAccountsRow, 'id' | 'user_id'>;

export const bankAccountsRepository = {
  findByUserId(userId: number, trx?: Executor): Promise<BankAccountsRow | undefined> {
    return exec(trx)<BankAccountsRow>('bank_accounts')
      .select(BANK_COLUMNS)
      .where('user_id', userId)
      .orderBy('id')
      .first();
  },

  async create(userId: number, data: BankInput, trx?: Executor): Promise<number> {
    const [id] = await exec(trx)('bank_accounts').insert({ user_id: userId, ...data });
    return Number(id);
  },

  updateByUserId(userId: number, data: BankInput, trx?: Executor): Promise<number> {
    return exec(trx)('bank_accounts').where('user_id', userId).update(data);
  },
};
