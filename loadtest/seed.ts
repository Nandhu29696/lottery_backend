/**
 * Load-test seed (NEVER against production data): creates N temporary customers
 * (mobile 555xxxxxxx — not a real Indian range) with a wallet, one digit draw of
 * today open for booking on sub-category 7 (Dear lottery), and access tokens.
 * Writes loadtest/.state.json for the runners, verify.ts and cleanup.ts.
 *
 *   npx tsx loadtest/seed.ts --users 3000
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentDateTime, today } from '../src/common/time.js';
import { env } from '../src/config/env.js';
import { db } from '../src/db/knex.js';
import { issueTokens } from '../src/modules/auth/tokens.service.js';

const args = new Map(process.argv.slice(2).map((a, i, all) => [a, all[i + 1]] as const));
const users = Number(args.get('--users') ?? 500);
const SUB_CATEGORY = 7;
const WALLET = '100000.00';
const here = path.dirname(fileURLToPath(import.meta.url));

if (env.NODE_ENV === 'production') throw new Error('refusing to seed load-test data in production');
if (await db('users').where('mobileNo', 'like', '555%').first()) {
  throw new Error('load-test customers already exist: run loadtest/cleanup.ts first');
}

const admin = (await db('admin').select('id', 'Earned_amount').orderBy('id')) as {
  id: number;
  Earned_amount: string;
}[];
const [drawId] = await db('lotterygames').insert({
  category: '1',
  sub_category: String(SUB_CATEGORY),
  draw_date: today(),
  start_time: '00:00:01',
  end_time: '23:58:00',
  draw_time: '23:59:00',
  created_at: currentDateTime(),
});

const ids: number[] = [];
for (let i = 0; i < users; i += 500) {
  const rows = Array.from({ length: Math.min(500, users - i) }, (_, k) => ({
    user_name: `Load Test ${i + k}`,
    mobileNo: `555${String(i + k).padStart(7, '0')}`,
    amount: '0.00',
    wallet: WALLET,
    agent_id: null,
    profileImage: '',
    updated_at: '',
  }));
  await db('users').insert(rows);
}
ids.push(...(await db('users').where('mobileNo', 'like', '555%').orderBy('id').pluck('id')));

const tokens: string[] = [];
for (const id of ids) tokens.push((await issueTokens({ type: 'customer', id, role: 'customer' })).accessToken);

const state = {
  createdAt: currentDateTime(),
  drawId: Number(drawId),
  subCategoryId: SUB_CATEGORY,
  wallet: WALLET,
  userIds: ids,
  tokens,
  admin,
};
writeFileSync(path.join(here, '.state.json'), JSON.stringify(state));
writeFileSync(path.join(here, 'k6', 'tokens.json'), JSON.stringify({ drawId: Number(drawId), tokens }));
console.log(`seeded ${ids.length} customers, draw ${drawId}; tokens valid for ${env.JWT_ACCESS_EXPIRES_IN}`);
await db.destroy();
