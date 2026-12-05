import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { cache } from '../../src/common/cache.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { DATA_HIDDEN_KEY } from '../../src/modules/access/data-visibility.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Super admin "Sign-off" button: hides all panel data from every other admin-panel
 * user and every agent (HTTP 423 DATA_HIDDEN) until switched off. Uses a temporary
 * manager and agent, and puts the setting back to what it was before the test.
 */

const app = createApp();
const database = await pingDatabase();
const PREFIX = 'dvtest_';
const t = { admin: '', manager: '', agent: '' };
let before: Record<string, unknown> | undefined;
let firstToken = 0;

const call = (method: 'get' | 'put', url: string, token: string) =>
  request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

async function cleanup() {
  const staff = (await db('api_staff_users').where('username', 'like', `${PREFIX}%`).pluck('id')) as number[];
  if (staff.length) {
    await db('api_staff_roles').where('subject_type', 'staff').whereIn('subject_id', staff).delete();
    await db('api_refresh_tokens').where('subject_type', 'staff').whereIn('subject_id', staff.map(String)).delete();
    await db('api_staff_users').whereIn('id', staff).delete();
  }
  const agents = (await db('agents').where('username', 'like', `${PREFIX}%`).pluck('id')) as number[];
  if (agents.length) {
    const tables = (await db('3d_lottery').whereIn('agent_id', agents).pluck('id')) as number[];
    await db('3d_price_selections').whereIn('lottery_id', tables.map(String)).delete();
    await db('4d_price_selections').whereIn('lottery_id', tables).delete();
    await db('3d_lottery').whereIn('id', tables).delete();
    await db('kubera_tickets').whereIn('agent_id', agents).delete();
    await db('api_refresh_tokens').where('subject_type', 'agent').whereIn('subject_id', agents.map(String)).delete();
    await db('agents').whereIn('id', agents).delete();
  }
}

async function restoreSetting() {
  if (before) await db('api_settings').where('key', DATA_HIDDEN_KEY).update(before);
  else await db('api_settings').where('key', DATA_HIDDEN_KEY).delete();
  cache.invalidate('setting:');
}

describe.skipIf(!database.ok)('super admin Sign-off: hide all data', () => {
  beforeAll(async () => {
    before = await db('api_settings').where('key', DATA_HIDDEN_KEY).first();
    await cleanup();
    firstToken = Number((await db('api_refresh_tokens').max({ m: 'id' }).first())?.m ?? 0);
    t.admin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    const manager = await db('api_roles').where('role_key', 'manager').first('id');
    const created = await request(app)
      .post('/api/v1/admin/staff')
      .set('Authorization', `Bearer ${t.admin}`)
      .send({ username: `${PREFIX}manager`, name: 'DV Manager', password: 'Start12345x', roleIds: [manager.id] });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    t.manager = (await issueTokens({ type: 'staff', id: created.body.data.staff.id, role: 'staff' })).accessToken;
    const agent = await request(app)
      .post('/api/v1/admin/agents')
      .set('Authorization', `Bearer ${t.admin}`)
      .send({
        name: 'DV Agent',
        phone: '6300000094',
        email: 'dv.agent@example.invalid',
        username: `${PREFIX}agent`,
        password: 'secret99',
      });
    expect(agent.status, JSON.stringify(agent.body)).toBe(201);
    t.agent = (await issueTokens({ type: 'agent', id: agent.body.data.id, role: 'agent' })).accessToken;
  });

  afterAll(async () => {
    await restoreSetting();
    await cleanup();
    await db('api_refresh_tokens')
      .where('id', '>', firstToken)
      .where({ subject_type: 'admin', subject_id: '1' })
      .delete();
  });

  it('only the super admin can switch it; everyone else gets 423 until it is switched off', async () => {
    try {
      // status: everyone may read it, only the super admin may change it
      expect((await call('get', '/admin/data-visibility', t.admin)).body.data).toMatchObject({
        hidden: false,
        canChange: true,
      });
      expect((await call('get', '/admin/data-visibility', t.manager)).body.data).toMatchObject({
        hidden: false,
        canChange: false,
      });
      expect((await call('put', '/admin/data-visibility', t.manager).send({ hidden: true })).status).toBe(403);
      expect((await call('put', '/admin/data-visibility', t.agent).send({ hidden: true })).status).toBe(403);
      expect((await call('put', '/admin/data-visibility', t.admin).send({ hidden: 'yes' })).status).toBe(422);

      // data shown
      expect((await call('get', '/admin/dashboard', t.manager)).status).toBe(200);
      expect((await call('get', '/agent/dashboard', t.agent)).status).toBe(200);

      // hide
      const hide = await call('put', '/admin/data-visibility', t.admin).send({ hidden: true });
      expect(hide.status).toBe(200);
      expect(hide.body.data).toMatchObject({ hidden: true, canChange: true });
      const audit = await db('api_audit_log')
        .where({ action: 'panel.data_hidden', entity_id: DATA_HIDDEN_KEY })
        .orderBy('id', 'desc')
        .first();
      expect(audit).toBeTruthy();

      const managerData = await call('get', '/admin/dashboard', t.manager);
      expect(managerData.status).toBe(423);
      expect(managerData.body.error.code).toBe('DATA_HIDDEN');
      expect((await call('get', '/admin/customers', t.manager)).status).toBe(423);
      expect((await call('get', '/agent/dashboard', t.agent)).status).toBe(423);
      expect((await call('get', '/agent/tickets', t.agent)).status).toBe(423);
      expect((await call('get', '/agent/payback/target', t.agent)).status).toBe(423);
      // the status routes stay open, so the panels can show the notice
      expect((await call('get', '/admin/data-visibility', t.manager)).body.data).toMatchObject({
        hidden: true,
        canChange: false,
      });
      expect((await call('get', '/agent/data-visibility', t.agent)).body.data).toMatchObject({
        hidden: true,
        canChange: false,
      });
      // the super admin sees no data either, but can still read and change the switch
      expect((await call('get', '/admin/dashboard', t.admin)).status).toBe(423);
      expect((await call('get', '/admin/data-visibility', t.admin)).body.data).toMatchObject({
        hidden: true,
        canChange: true,
      });
      // the customer app is not affected
      expect((await request(app).get('/api/v1/categories')).status).not.toBe(423);

      // show again
      expect((await call('put', '/admin/data-visibility', t.admin).send({ hidden: false })).body.data.hidden).toBe(
        false,
      );
      expect((await call('get', '/admin/dashboard', t.manager)).status).toBe(200);
      expect((await call('get', '/agent/dashboard', t.agent)).status).toBe(200);
    } finally {
      await restoreSetting();
    }
  });
});
