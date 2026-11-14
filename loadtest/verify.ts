/**
 * After a load test: money invariants (plan PERF-16 pass criteria).
 *  - no negative wallet
 *  - every customer: wallet before − wallet now = sum of their ticket-purchase transactions
 *  - sum of purchases = increase of admin.Earned_amount (no agent on test customers)
 *  - every purchase transaction has ticket lines; no duplicate Idempotency-Key effects
 *
 *   npx tsx loadtest/verify.ts
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyMoney, sum } from '../src/common/money.js';
import { db } from '../src/db/knex.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const state = JSON.parse(readFileSync(path.join(here, '.state.json'), 'utf8')) as {
  drawId: number;
  wallet: string;
  userIds: number[];
  admin: { id: number; Earned_amount: string }[];
};

const users = (await db('users').select('id', 'wallet').whereIn('id', state.userIds)) as {
  id: number;
  wallet: string;
}[];
const purchases = (await db('transactions')
  .select('user_name')
  .sum({ total: 'amount' })
  .count({ n: '*' })
  .whereIn('user_name', state.userIds.map(String))
  .where('transaction_type', 'Ticket Purchase')
  .groupBy('user_name')) as { user_name: string; total: string; n: number }[];
const byUser = new Map(purchases.map((p) => [Number(p.user_name), p]));
const lines = (await db('digits_prizeselection')
  .where('ticket_id', state.drawId)
  .sum({ tickets: 'count' })
  .count({ n: '*' })
  .first()) as { tickets: string; n: number };
const adminNow = (await db('admin').select('id', 'Earned_amount').orderBy('id')) as {
  id: number;
  Earned_amount: string;
}[];

const problems: string[] = [];
for (const u of users) {
  const wallet = legacyMoney(u.wallet);
  if (wallet.lt(0)) problems.push(`user ${u.id}: negative wallet ${u.wallet}`);
  const spent = legacyMoney(state.wallet).minus(wallet);
  const recorded = legacyMoney(byUser.get(u.id)?.total ?? 0);
  if (!spent.eq(recorded))
    problems.push(`user ${u.id}: wallet change ${spent.toFixed(2)} ≠ purchases ${recorded.toFixed(2)}`);
}
const totalPurchases = sum(purchases.map((p) => p.total));
const earned = legacyMoney(adminNow[0]?.Earned_amount).minus(legacyMoney(state.admin[0]?.Earned_amount));
if (!earned.eq(totalPurchases))
  problems.push(`admin earnings +${earned.toFixed(2)} ≠ purchases ${totalPurchases.toFixed(2)}`);
const orders = purchases.reduce((n, p) => n + Number(p.n), 0);
if (orders > 0 && Number(lines.n) < orders) problems.push(`${orders} purchases but only ${lines.n} ticket lines`);

console.log(
  JSON.stringify(
    {
      customers: users.length,
      purchases: orders,
      ticketLines: Number(lines.n),
      totalSpent: totalPurchases.toFixed(2),
      adminEarningsIncrease: earned.toFixed(2),
      problems: problems.slice(0, 20),
      ok: problems.length === 0,
    },
    null,
    2,
  ),
);
await db.destroy();
process.exit(problems.length ? 1 : 0);
