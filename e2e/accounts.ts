/**
 * Test accounts for the browser tests (phase A9) — run by e2e/global-setup.ts and
 * e2e/global-teardown.ts, never by hand on production.
 *
 *   npx tsx e2e/accounts.ts create   → writes e2e/.auth/accounts.json (random passwords)
 *   npx tsx e2e/accounts.ts remove   → deletes everything `create` made
 *
 * Creates only rows of its own: staff users `e2e_super`, `e2e_manager`, `e2e_finance`
 * (Node-only api_staff_users, the PHP admin table is not touched), one agent `e2e_agent`
 * (with the copy of the admin prices every new agent gets) and one customer of that
 * agent (mobile 6300000092). `remove` deletes them and their sessions, prices and
 * approval requests; audit-log lines stay, as for every other change.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { env } from '../src/config/env.js';
import { db } from '../src/db/knex.js';
import { createAgent } from '../src/modules/admin/agents-admin.service.js';
import { hashBcrypt } from '../src/modules/auth/passwords.js';

export const ACCOUNTS_FILE = path.resolve('e2e/.auth/accounts.json');
const STAFF = [
  { username: 'e2e_super', name: 'E2E Super', roles: ['super_admin'] },
  { username: 'e2e_manager', name: 'E2E Manager', roles: ['manager'] },
  { username: 'e2e_finance', name: 'E2E Finance', roles: ['finance'] },
] as const;
const AGENT = { username: 'e2e_agent', name: 'E2E Agent', phone: '6300000091', email: 'e2e-agent@example.invalid' };
const CUSTOMER_MOBILE = '6300000092';
const SYSTEM = { type: 'admin' as const, id: 1, role: 'super_admin' as const };

const password = () => `E2e-${randomBytes(9).toString('base64url')}`;

async function remove() {
  const staff = (await db('api_staff_users')
    .whereIn(
      'username',
      STAFF.map((s) => s.username),
    )
    .pluck('id')) as number[];
  if (staff.length) {
    await db('api_staff_roles').where('subject_type', 'staff').whereIn('subject_id', staff).delete();
    await db('api_refresh_tokens').where('subject_type', 'staff').whereIn('subject_id', staff.map(String)).delete();
    await db('api_approval_requests')
      .where('requested_by_type', 'staff')
      .whereIn('requested_by_id', staff.map(String))
      .delete();
    await db('api_staff_users').whereIn('id', staff).delete();
  }
  const agents = (await db('agents').where('username', AGENT.username).pluck('id')) as number[];
  if (agents.length) {
    const tables = (await db('3d_lottery').whereIn('agent_id', agents).pluck('id')) as number[];
    await db('3d_price_selections').whereIn('lottery_id', tables.map(String)).delete();
    await db('4d_price_selections').whereIn('lottery_id', tables).delete();
    await db('3d_lottery').whereIn('id', tables).delete();
    await db('kubera_tickets').whereIn('agent_id', agents).delete(); // Kubera prices
    await db('agent_commision').whereIn('agent_id', agents).delete();
    await db('agent_commission_kubera').whereIn('agent_id', agents).delete();
    await db('api_refresh_tokens').where('subject_type', 'agent').whereIn('subject_id', agents.map(String)).delete();
    await db('agents').whereIn('id', agents).delete();
  }
  await db('users').where('mobileNo', CUSTOMER_MOBILE).delete();
  rmSync(ACCOUNTS_FILE, { force: true });
}

async function create() {
  await remove(); // a run that was stopped half-way leaves nothing behind
  const accounts: Record<string, { username: string; password: string }> = {};
  for (const s of STAFF) {
    const secret = password();
    const [id] = await db('api_staff_users').insert({
      username: s.username,
      password_hash: await hashBcrypt(secret, env.BCRYPT_ROUNDS),
      name: s.name,
      status: 'active',
      must_change_password: false,
      created_by_type: 'system',
      created_by_id: 'e2e/accounts',
    });
    const roles = (await db('api_roles').whereIn('role_key', s.roles).pluck('id')) as number[];
    await db('api_staff_roles').insert(
      roles.map((roleId) => ({ subject_type: 'staff', subject_id: Number(id), role_id: roleId })),
    );
    accounts[s.roles[0]] = { username: s.username, password: secret };
  }
  const agentSecret = password();
  const agent = await createAgent({ ...AGENT, password: agentSecret, status: 'active' }, SYSTEM);
  await db('users').insert({
    user_name: 'E2E Customer',
    mobileNo: CUSTOMER_MOBILE,
    amount: '0.00',
    wallet: '25.00',
    agent_id: agent.id,
    profileImage: '',
    updated_at: '',
  });
  accounts.agent = { username: AGENT.username, password: agentSecret };
  mkdirSync(path.dirname(ACCOUNTS_FILE), { recursive: true });
  writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2));
}

try {
  const action = process.argv[2];
  if (action === 'create') await create();
  else if (action === 'remove') await remove();
  else throw new Error('usage: npx tsx e2e/accounts.ts create|remove');
} finally {
  await db.destroy();
}
