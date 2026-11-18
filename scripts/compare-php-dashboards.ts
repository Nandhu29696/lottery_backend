/**
 * Phase A9 side-by-side check: the PHP dashboards' SQL (copied from
 * chakra/admin/application/controllers/Welcome.php::dashboard and Agent.php::dashboard)
 * against what the Node panel shows, on the database in .env. Read-only.
 *
 *   npx tsx scripts/compare-php-dashboards.ts
 *
 * Exits 1 when a figure differs. PHP's agent figures come from the first
 * commission_earned row of the agent, exactly as `->row_array()` reads it.
 */
import { db } from '../src/db/knex.js';
import { env } from '../src/config/env.js';
import { ALL_PERMISSIONS } from '../src/modules/access/permissions.js';
import { adminDashboardFor, agentDashboardFor } from '../src/modules/reports/reports.service.js';

type Row = Record<string, unknown>;
const first = async (sql: string, bindings: unknown[] = []) => ((await db.raw(sql, bindings)) as [Row[]])[0][0] ?? {};
const num = (v: unknown) => Number(v ?? 0);
const money = (v: unknown) => num(v).toFixed(2);

const checks: { what: string; php: string; node: string }[] = [];
const check = (what: string, php: unknown, node: unknown) =>
  checks.push({ what, php: String(php), node: String(node) });

try {
  // --- admin dashboard (Welcome::dashboard) ---------------------------------
  const php = {
    users: num((await first('SELECT COUNT(*) as user_count FROM users')).user_count),
    lotteries: num((await first('SELECT COUNT(*) as lottery_count FROM lotterygames')).lottery_count),
    prizes: num((await first('SELECT COUNT(*) as prizes_count FROM draw_results')).prizes_count),
    transactions: num((await first('SELECT COUNT(*) as count_transaction FROM transactions')).count_transaction),
    earned: money((await first('SELECT Earned_amount FROM admin WHERE id = 1')).Earned_amount),
  };
  const node = (await adminDashboardFor({ permissions: ALL_PERMISSIONS })) as Row & {
    operations?: Row;
    finance?: Row;
  };
  check('Admin · users (PHP user_count)', php.users, node.users);
  check('Admin · users on the operations card', php.users, node.operations?.customers);
  check('Admin · lottery draws (PHP lottery_count)', php.lotteries, node.draws);
  check('Admin · results (PHP prizes_count)', php.prizes, node.results);
  check('Admin · transactions (PHP count_transaction)', php.transactions, node.transactions);
  check(
    `Admin · earned (admin id ${env.ADMIN_EARNINGS_ACCOUNT_ID}; PHP reads id 1)`,
    php.earned,
    node.finance?.adminEarned,
  );

  // --- agent dashboard (Agent::dashboard), every agent -----------------------
  const agents = (await db('agents').select('id', 'name').orderBy('id')) as { id: number; name: string }[];
  for (const agent of agents) {
    const users = num(
      (await first('SELECT COUNT(*) as user_count FROM users where agent_id = ?', [agent.id])).user_count,
    );
    const earnedRow = await first('SELECT * FROM commission_earned WHERE agent_id = ? LIMIT 1', [agent.id]);
    const mine = (await agentDashboardFor(agent.id)) as Row;
    check(`Agent ${agent.id} ${agent.name} · customers`, users, mine.customers);
    check(
      `Agent ${agent.id} ${agent.name} · commission earned`,
      money(earnedRow.commission_earned),
      mine.commissionBalance,
    );
  }

  const width = Math.max(...checks.map((c) => c.what.length));
  let differ = 0;
  for (const c of checks) {
    const same = c.php === c.node;
    if (!same) differ++;
    console.log(
      `${same ? 'same ' : 'DIFF '} ${c.what.padEnd(width)}  PHP ${c.php.padStart(12)}  Node ${c.node.padStart(12)}`,
    );
  }
  console.log(`\n${checks.length} figures compared, ${differ} different`);
  process.exitCode = differ ? 1 : 0;
} finally {
  await db.destroy();
}
