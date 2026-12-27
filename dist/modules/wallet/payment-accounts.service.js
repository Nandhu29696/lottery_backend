import { conflict } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { currentDateTime, today } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
/** Routing status from the figures of one account (exported for tests). */
export function paymentAccountStatus(a) {
    const limit = legacyMoney(a.dailyLimit);
    const accepted = legacyMoney(a.acceptedToday);
    const left = limit.minus(accepted).minus(a.pendingAmount);
    const availableForNew = (left.lessThan(0) ? legacyMoney(0) : left).toFixed(2);
    if (a.enabled !== 1)
        return { status: 'disabled', availableForNew };
    if (accepted.greaterThanOrEqualTo(limit))
        return { status: 'limit_reached', availableForNew };
    if (left.lessThan(env.DEPOSIT_MIN_AMOUNT))
        return { status: 'limit_reserved', availableForNew };
    return { status: 'receiving', availableForNew };
}
export async function listPaymentAccountsWithUsage(date = today(), executor = db) {
    const usage = executor('api_deposit_account_acceptances')
        .select('account_id')
        .sum({ acceptedToday: 'amount' })
        .where('accepted_on', date)
        .groupBy('account_id')
        .as('usage');
    const rows = (await executor('upi_details as u')
        .leftJoin('api_payment_account_settings as s', 's.account_id', 'u.id')
        .leftJoin(usage, 'usage.account_id', 'u.id')
        .select('u.id', 'u.name', 'u.upi_id', 'u.time_slot', 'u.upi_qr_code', 's.enabled', 's.daily_limit as dailyLimit', 'usage.acceptedToday')
        .orderBy('u.id'));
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
export async function assertPaymentAccountCanReceive(accountId, amount, executor = db) {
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
        .first());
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
export async function pendingDepositsByAccount(executor = db) {
    const rows = (await executor('recharge_request as r')
        .join('api_deposit_request_settings as e', 'e.recharge_request_id', 'r.id')
        .where('r.status', 0)
        .where('e.expires_at', '>', currentDateTime())
        .groupBy('r.account_id')
        .select('r.account_id')
        .count({ n: '*' })
        .sum({ amount: 'r.amount' }));
    return new Map(rows.map((r) => [Number(r.account_id), { count: Number(r.n), amount: legacyMoney(r.amount ?? 0).toFixed(2) }]));
}
//# sourceMappingURL=payment-accounts.service.js.map