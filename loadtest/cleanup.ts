/**
 * Removes everything seed.ts and the load test created and restores the admin
 * earnings recorded before the test.   npx tsx loadtest/cleanup.ts
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../src/db/knex.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, '.state.json');
const state = existsSync(file)
  ? (JSON.parse(readFileSync(file, 'utf8')) as { drawId: number; admin: { id: number; Earned_amount: string }[] })
  : undefined;

const ids = (await db('users').where('mobileNo', 'like', '555%').pluck('id')) as number[];
const keys = ids.map(String);
for (let i = 0; i < ids.length; i += 1000) {
  const chunk = ids.slice(i, i + 1000);
  const chunkKeys = keys.slice(i, i + 1000);
  await db('digits_prizeselection').whereIn('user_id', chunk).delete();
  await db('kubera_prizeselection').whereIn('user_id', chunk).delete();
  await db('transactions').whereIn('user_name', chunkKeys).delete();
  await db('api_idempotency_keys').where('subject_type', 'customer').whereIn('subject_id', chunkKeys).delete();
  await db('api_refresh_tokens').where('subject_type', 'customer').whereIn('subject_id', chunkKeys).delete();
  await db('users').whereIn('id', chunk).delete();
}
if (state) {
  await db('hold_bids').where('ticket_id', state.drawId).delete();
  await db('lotterygames').where('id', state.drawId).delete();
  for (const row of state.admin) await db('admin').where('id', row.id).update({ Earned_amount: row.Earned_amount });
  rmSync(file);
}
rmSync(path.join(here, 'k6', 'tokens.json'), { force: true });
console.log(
  `removed ${ids.length} load-test customers${state ? `, draw ${state.drawId}, admin earnings restored` : ''}`,
);
await db.destroy();
