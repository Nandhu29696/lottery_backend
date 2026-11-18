/**
 * Plan P2 / R2: writes docs/PAYBACK_REVIEW.md — every prize table (admin defaults
 * and each agent) with its payback, its status against the target and, for every
 * game above the target, the whole-rupee prizes that bring it to the target with the
 * same ticket price. Read-only: nothing in the database changes. The owner approves
 * the proposed values before any table is edited (decision D3).
 *
 *   npx tsx scripts/payback-review.ts
 */
import { writeFileSync } from 'node:fs';
import { db } from '../src/db/knex.js';
import { paybackPercent } from '../src/modules/payback/payback.js';
import { reviewTables } from '../src/modules/payback/payback.service.js';

const STATUS = { above: '🔴 above', on_target: '🟢 on target', below: '🟡 below' } as const;
const rupees = (v: string) => (v === '' ? '—' : `₹${Number(v).toLocaleString('en-IN')}`);

try {
  const review = await reviewTables();
  const lines: string[] = [
    '# Prize table payback review',
    '',
    `Generated ${new Date().toISOString().slice(0, 10)} by \`scripts/payback-review.ts\` from the database in \`.env\`. Read-only: no table was changed.`,
    '',
    `Target: ${review.targets['1D']} % of sales paid back as winnings on average (decision D2; per game: ${Object.entries(
      review.targets,
    )
      .map(([g, t]) => `${g} ${t} %`)
      .join(
        ', ',
      )}). Payback = expected prize ÷ ticket price when every result is equally likely; 3D / 4D pay the highest matching tier only. Agent commission comes out of the house share.`,
    '',
    `**${review.summary.tables} tables, ${review.summary.games} games: ${review.summary.above} above the target, ${review.summary.onTarget} on target (within 5 points under), ${review.summary.below} further below.**`,
    '',
    'Proposed prizes keep the ticket price and scale every prize of the game by the same factor, rounded down to round figures. **Nothing is applied until the owner approves** (D3); games below the target are listed for information.',
    '',
    "**Agent tables, 1D / 2D / Kubera:** settlement pays an agent's customers the **admin** prize for these games (as PHP did); the agent table's own prize amounts are shown to customers in the app but not paid. So those rows use the admin prize against the agent's price, and the proposal is the lowest ticket price that keeps payback within the target (or follows from approving the admin prizes).",
    '',
    '| Owner | Lottery | Game | Price | Prizes paid | Payback | Status | Proposal | Payback after |',
    '| --- | --- | --- | ---: | --- | ---: | --- | --- | ---: |',
  ];
  for (const row of review.rows) {
    for (const g of row.games) {
      if (g.payback === null) continue;
      const paid = `${g.prizes.map(rupees).join(' / ')}${g.prizeSource === 'admin' ? ' (admin prize)' : ''}`;
      const proposal = g.suggestedPrizes
        ? `Prizes ${g.suggestedPrizes.map(rupees).join(' / ')}`
        : g.suggestedPrice
          ? `Price ${rupees(g.suggestedPrice)}`
          : '';
      const after = g.suggestedPrizes
        ? paybackPercent(g.game, g.price, g.suggestedPrizes)
        : g.suggestedPrice
          ? paybackPercent(g.game, g.suggestedPrice, g.prizes)
          : null;
      lines.push(
        `| ${row.owner.name} | ${row.lottery ?? `#${row.subCategoryId}`} | ${g.label.trim()} | ${rupees(g.price)} | ${paid} | ${g.payback} % | ${STATUS[g.status!]} | ${proposal} | ${after === null ? '' : `${after} %`} |`,
      );
    }
  }
  lines.push(
    '',
    'Prize order: 1D, 2D and Kubera have one prize; 3D = ABC / BC / C; 4D = ABCD / BCD / CD / D.',
    '',
    '"(deleted)" owners: price tables still in the database for agents that no longer exist (removed in PHP). Listed for completeness; whether to remove them is a separate decision.',
    '',
  );
  writeFileSync('docs/PAYBACK_REVIEW.md', lines.join('\n'));
  console.log(
    `docs/PAYBACK_REVIEW.md: ${review.summary.games} games — ${review.summary.above} above, ${review.summary.onTarget} on target, ${review.summary.below} below`,
  );
} finally {
  await db.destroy();
}
