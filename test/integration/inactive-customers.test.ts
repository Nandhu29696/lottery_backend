import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Owner 2026-12-14: admins are told about customers with no activity for more
 * than 15 days, with the last activity and its date. Uses its own customers,
 * removed afterwards with their transactions and sessions.
 */
const { createApp } = await import('../../src/app.js');
const { db, pingDatabase } = await import('../../src/db/knex.js');
const { issueTokens } = await import('../../src/modules/auth/tokens.service.js');
const { now } = await import('../../src/common/time.js');

const app = createApp();
const database = await pingDatabase();
const NAME = 'Inactive test';
const t = { admin: '' };
const ids = { quiet: 0, recent: 0, signedIn: 0, never: 0 };
const ago = (days: number) => now().minus({ days }).toFormat('yyyy-MM-dd HH:mm:ss');

const get = (url: string, token = t.admin) => request(app).get(`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

async function cleanup() {
  const users = (await db('users').where('user_name', 'like', `${NAME}%`).pluck('id')) as number[];
  if (!users.length) return;
  await db('transactions')
    .whereIn(
      'user_name',
      users.map((id) => String(id)),
    )
    .delete();
  await db('api_refresh_tokens')
    .where('subject_type', 'customer')
    .whereIn(
      'subject_id',
      users.map((id) => String(id)),
    )
    .delete();
  await db('users').whereIn('id', users).delete();
}

async function customer(suffix: string, mobile: string) {
  const [id] = await db('users').insert({
    user_name: `${NAME} ${suffix}`,
    mobileNo: mobile,
    profileImage: '',
    wallet: '0.00',
    amount: '0.00',
    updated_at: ago(60),
  });
  return Number(id);
}

async function transaction(userId: number, type: string, at: string) {
  await db('transactions').insert({
    transaction_id: `INACT${userId}${Date.now()}${Math.floor(Math.random() * 1000)}`,
    user_name: String(userId),
    transaction_type: type,
    amount: '10.00',
    date: at,
    status: 'Completed',
    created_at: at,
    updated_at: at,
  });
}

describe.skipIf(!database.ok)('inactive customers', () => {
  beforeAll(async () => {
    await cleanup();
    t.admin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    ids.quiet = await customer('quiet', '6000000001');
    ids.recent = await customer('recent', '6000000002');
    ids.signedIn = await customer('signed in', '6000000003');
    ids.never = await customer('never', '6000000004');
    await transaction(ids.quiet, 'Ticket Purchase', ago(40));
    await transaction(ids.quiet, 'Deposit', ago(20));
    await transaction(ids.recent, 'Ticket Purchase', ago(2));
    await transaction(ids.signedIn, 'Ticket Purchase', ago(30));
    // an app sign-in counts as activity too
    await db('api_refresh_tokens').insert({
      token_hash: `inactive-test-${ids.signedIn}-${Date.now()}`,
      subject_type: 'customer',
      subject_id: String(ids.signedIn),
      expires_at: ago(-30),
      created_at: ago(1),
    });
  });

  afterAll(async () => {
    await cleanup();
  });

  it('lists customers quiet for more than 15 days with their last activity', async () => {
    const res = await get('/admin/inactive-customers?limit=100');
    expect(res.status).toBe(200);
    expect(res.body.meta.days).toBe(15);
    const mine = (res.body.data as { id: number }[]).filter((c) => Object.values(ids).includes(c.id));
    expect(mine.map((c) => c.id).sort()).toEqual([ids.quiet, ids.never].sort());
    const quiet = res.body.data.find((c: { id: number }) => c.id === ids.quiet);
    expect(quiet).toMatchObject({
      name: `${NAME} quiet`,
      mobile: '6000000001',
      lastActivity: 'Deposit',
      daysInactive: 20,
    });
    expect(quiet.lastActivityAt.slice(0, 10)).toBe(ago(20).slice(0, 10));
    expect(res.body.data.find((c: { id: number }) => c.id === ids.never)).toMatchObject({
      lastActivityAt: null,
      lastActivity: null,
      daysInactive: null,
    });

    // a longer window leaves out the one quiet for 20 days
    const longer = await get('/admin/inactive-customers?days=25&limit=100');
    expect((longer.body.data as { id: number }[]).some((c) => c.id === ids.quiet)).toBe(false);
    expect((await get('/admin/inactive-customers?days=0')).status).toBe(422);
  });

  it('shows the count and the latest on the admin dashboard', async () => {
    const res = await get('/admin/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.data.inactiveCustomers).toMatchObject({ days: 15, count: expect.any(Number) });
    expect(res.body.data.inactiveCustomers.count).toBeGreaterThanOrEqual(2);
  });

  it('needs customers.view', async () => {
    expect((await request(app).get('/api/v1/admin/inactive-customers')).status).toBe(401);
    const agent = (await issueTokens({ type: 'agent', id: 12, role: 'agent' })).accessToken;
    expect((await get('/admin/inactive-customers', agent)).status).toBe(403);
  });
});
