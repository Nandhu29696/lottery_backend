import type { Knex } from 'knex';
import { conflict } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { currentDateTime, today } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';

/**
 * Why an account is or is not given to customers for new deposits:
 * - receiving: enabled, with room left after approved and waiting deposits;
 * - disabled: switched off by staff;
 * - limit_reached: approved deposits today have reached the daily limit;
 * - limit_reserved: deposits still waiting for approval would fill the rest
 *   of the limit, so new customers are sent to another account (the waiting
 *   ones are not touched and can still be approved).
 * Accounts that are full come back by themselves the next day (IST midnight).
 */
export type PaymentAccountStatus = 'receiving' | 'disabled' | 'limit_reached' | 'limit_reserved';

export interface PaymentAccountUsage {
  id: number;
  name: string;
  upi_id: string;
  time_slot: string;
  upi_qr_code: string;
  enabled: number;
  dailyLimit: string;
  acceptedToday: string;
  remainingToday: string;
  limitReached: boolean;
  /** deposits waiting for approval (not expired) */
  pendingCount: number;
  pendingAmount: string;
  /** what new deposits may still add: limit - approved today - waiting */
  availableForNew: string;
  /** true when new customers may be sent to this account */
  routable: boolean;
  status: PaymentAccountStatus;
}

/** Routing status from the figures of one account (exported for tests). */
export function paymentAccountStatus(a: {
  enabled: number;
  dailyLimit: string;
  acceptedToday: string;
  pendingAmount: string;
}): { status: PaymentAccountStatus; availableForNew: string } {
  const limit = legacyMoney(a.dailyLimit);
  const accepted = legacyMoney(a.acceptedToday);
  const left = limit.minus(accepted).minus(a.pendingAmount);
  const availableForNew = (left.lessThan(0) ? legacyMoney(0) : left).toFixed(2);
  if (a.enabled !== 1) return { status: 'disabled', availableForNew };
  if (accepted.greaterThanOrEqualTo(limit)) return { status: 'limit_reached', availableForNew };
  if (left.lessThan(env.DEPOSIT_MIN_AMOUNT)) return { status: 'limit_reserved', availableForNew };
  return { status: 'receiving', availableForNew };
}

export async function listPaymentAccountsWithUsage(
  date = today(),
  executor: Knex | Knex.Transaction = db,
): Promise<PaymentAccountUsage[]> {
  const usage = executor('api_deposit_account_acceptances')
    .select('account_id')
    .sum({ acceptedToday: 'amount' })
    .where('accepted_on', date)
    .groupBy('account_id')
    .as('usage');
  const rows = (await executor('upi_details as u')
    .leftJoin('api_payment_account_settings as s', 's.account_id', 'u.id')
    .leftJoin(usage, 'usage.account_id', 'u.id')
    .select(
      'u.id',
      'u.name',
      'u.upi_id',
      'u.time_slot',
      'u.upi_qr_code',
      's.enabled',
      's.daily_limit as dailyLimit',
      'usage.acceptedToday',
    )
    .orderBy('u.id')) as Record<string, unknown>[];
  const pending = await pendingDepositsByAccount(executor);

  return rows.map((row) => {
    const dailyLimit = legacyMoney(row.dailyLimit ?? '100000.00');
    const acceptedToday = legacyMoney(row.acceptedToday ?? 0);
    const remaining = dailyLimit.minus(acceptedToday);
    const waiting = pending.get(Number(row.id)) ?? { count: 0, amount: '0.00' };
    const routing = paymentAccountStatus({
      enabled: Number(row.enabled ?? 0),
      dailyLimit: dailyLimit.toFixed(2),
      acceptedToday: acceptedToday.toFixed(2),
      pendingAmount: waiting.amount,
    });
    return {
      id: Number(row.id),
      name: String(row.name),
      upi_id: String(row.upi_id),
      time_slot: String(row.time_slot),
      upi_qr_code: String(row.upi_qr_code),
      enabled: Number(row.enabled ?? 0),
      dailyLimit: dailyLimit.toFixed(2),
      acceptedToday: acceptedToday.toFixed(2),
      remainingToday: (remaining.lessThan(0) ? legacyMoney(0) : remaining).toFixed(2),
      limitReached: acceptedToday.greaterThanOrEqualTo(dailyLimit),
      pendingCount: waiting.count,
      pendingAmount: waiting.amount,
      availableForNew: routing.availableForNew,
      routable: routing.status === 'receiving',
      status: routing.status,
    };
  });
}

export async function assertPaymentAccountCanReceive(
  accountId: number,
  amount: string,
  executor: Knex | Knex.Transaction = db,
): Promise<string> {
  const settings = await executor('api_payment_account_settings')
    .select('enabled', 'daily_limit')
    .where('account_id', accountId)
    .forUpdate()
    .first();
  if (!settings || Number(settings.enabled) !== 1) {
    throw conflict('PAYMENT_ACCOUNT_DISABLED', 'This payment account is not accepting deposits.');
  }
  const day = today();
  const usage = (await executor('api_deposit_account_acceptances')
    .where({ account_id: accountId, accepted_on: day })
    .sum({ total: 'amount' })
    .first()) as { total: string | null } | undefined;
  const accepted = legacyMoney(usage?.total ?? 0);
  const requested = legacyMoney(amount);
  const limit = legacyMoney(settings.daily_limit);
  if (accepted.plus(requested).greaterThan(limit)) {
    throw conflict('PAYMENT_ACCOUNT_DAILY_LIMIT', 'This payment account has reached its daily deposit limit.', {
      accountId,
      dailyLimit: limit.toFixed(2),
      acceptedToday: accepted.toFixed(2),
      remainingToday: limit.minus(accepted).toFixed(2),
    });
  }
  return day;
}

/**
 * Owner 2026-12-08: deposits still waiting for approval, per account (not yet
 * expired). They do not count toward the daily limit until approved; shown to
 * staff so they can see what approving them would add.
 */
export async function pendingDepositsByAccount(executor: Knex | Knex.Transaction = db) {
  const rows = (await executor('recharge_request as r')
    .join('api_deposit_request_settings as e', 'e.recharge_request_id', 'r.id')
    .where('r.status', 0)
    .where('e.expires_at', '>', currentDateTime())
    .groupBy('r.account_id')
    .select('r.account_id')
    .count({ n: '*' })
    .sum({ amount: 'r.amount' })) as { account_id: number; n: number | string; amount: string | null }[];
  return new Map(
    rows.map((r) => [Number(r.account_id), { count: Number(r.n), amount: legacyMoney(r.amount ?? 0).toFixed(2) }]),
  );
}
