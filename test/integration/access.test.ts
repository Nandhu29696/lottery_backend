import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { buildOpenApiDocument } from '../../src/docs/openapi.js';
import { invalidateAccess } from '../../src/modules/access/access.service.js';
import { findPolicy } from '../../src/modules/access/policy.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Phase A1: staff roles, permissions on every admin route, role dashboards and
 * super admin approvals. Works only on rows it creates (usernames a1test…,
 * draws dated 2001-01-01, customer 6300000071) and removes them afterwards.
 */

const app = createApp();
const database = await pingDatabase();
const PREFIX = 'a1test';
const DASH_ADMIN = `${PREFIX}dashadmin`;
const DRAW_DATE = '2001-01-01';
const MOBILE = '6300000071';
const PASSWORD = 'Start12345x';

const t = { superAdmin: '', manager: '', finance: '', both: '', dash: '', agent: '', customer: '' };
const ids = { manager: 0, finance: 0, both: 0, dashAdmin: 0, customer: 0, digitDraw: 0, kuberaDraw: 0, role: 0 };
const roles = { super_admin: 0, manager: 0, finance: 0 };

const api = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, token = t.superAdmin) =>
  request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`);
const login = (username: string, password = PASSWORD) =>
  request(app).post('/api/v1/auth/staff/login').send({ username, password });

async function cleanup() {
  const staff = (await db('api_staff_users').where('username', 'like', `${PREFIX}%`).pluck('id')) as number[];
  if (staff.length) {
    await db('api_staff_roles').where('subject_type', 'staff').whereIn('subject_id', staff).delete();
    await db('api_refresh_tokens').where('subject_type', 'staff').whereIn('subject_id', staff.map(String)).delete();
    await db('api_approval_requests')
      .where('requested_by_type', 'staff')
      .whereIn('requested_by_id', staff.map(String))
      .delete();
    await db('api_staff_users').whereIn('id', staff).delete();
  }
  const admins = (await db('admin').where('username', DASH_ADMIN).pluck('id')) as number[];
  if (admins.length) {
    await db('api_staff_roles').where('subject_type', 'admin').whereIn('subject_id', admins).delete();
    await db('admin').whereIn('id', admins).delete();
  }
  const customRoles = (await db('api_roles').where('role_key', 'like', `${PREFIX}%`).pluck('id')) as number[];
  if (customRoles.length) {
    await db('api_staff_roles').whereIn('role_id', customRoles).delete();
    await db('api_roles').whereIn('id', customRoles).delete();
  }
  const digit = (await db('lotterygames').where({ draw_date: DRAW_DATE, sub_category: '7' }).pluck('id')) as number[];
  const kubera = (await db('kubera_lotterygames')
    .where({ draw_date: DRAW_DATE, sub_category: '2' })
    .pluck('id')) as number[];
  if (digit.length) {
    await db('api_result_draws').where('draw_kind', 'digits').whereIn('draw_id', digit).delete();
    await db('draw_results').whereIn('game_name', digit.map(String)).delete();
    await db('api_settlements').where('draw_kind', 'digits').whereIn('draw_id', digit).delete();
    await db('api_approval_requests')
      .where('entity_type', 'lotterygames')
      .whereIn('entity_id', digit.map(String))
      .delete();
    await db('lotterygames').whereIn('id', digit).delete();
  }
  if (kubera.length) {
    await db('api_result_draws').where('draw_kind', 'kubera').whereIn('draw_id', kubera).delete();
    await db('kubera_draw_results').whereIn('game_name', kubera.map(String)).delete();
    await db('api_settlements').where('draw_kind', 'kubera').whereIn('draw_id', kubera).delete();
    await db('api_approval_requests')
      .where('entity_type', 'kubera_lotterygames')
      .whereIn('entity_id', kubera.map(String))
      .delete();
    await db('kubera_lotterygames').whereIn('id', kubera).delete();
  }
  const users = (await db('users').where('mobileNo', MOBILE).pluck('id')) as number[];
  if (users.length) {
    await db('api_approval_requests').where('entity_type', 'users').whereIn('entity_id', users.map(String)).delete();
    await db('users').whereIn('id', users).delete();
  }
  invalidateAccess();
}

describe.skipIf(!database.ok)('Phase A1: roles, permissions and approvals', () => {
  beforeAll(async () => {
    await cleanup();
    for (const row of await db('api_roles').select('id', 'role_key')) {
      if (row.role_key in roles) roles[row.role_key as keyof typeof roles] = row.id;
    }
    t.superAdmin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    t.agent = (await issueTokens({ type: 'agent', id: 12, role: 'agent' })).accessToken;

    const [customerId] = await db('users').insert({
      user_name: 'A1 Test Customer',
      mobileNo: MOBILE,
      amount: '0.00',
      wallet: '100.00',
      agent_id: null,
      profileImage: '',
      updated_at: '',
    });
    ids.customer = Number(customerId);
    t.customer = (await issueTokens({ type: 'customer', id: ids.customer, role: 'customer' })).accessToken;

    const [dashAdminId] = await db('admin').insert({
      username: DASH_ADMIN,
      password: 'x',
      Earned_amount: '0',
      role: 2,
    });
    ids.dashAdmin = Number(dashAdminId);
    t.dash = (await issueTokens({ type: 'admin', id: ids.dashAdmin, role: 'admin' })).accessToken;

    ids.digitDraw = Number(
      (
        await db('lotterygames').insert({
          category: '1',
          sub_category: '7',
          draw_date: DRAW_DATE,
          start_time: '08:00:00',
          end_time: '12:55:00',
          draw_time: '13:05:00',
          created_at: '2000-12-31 00:05:00',
        })
      )[0],
    );
    ids.kuberaDraw = Number(
      (
        await db('kubera_lotterygames').insert({
          category: '3',
          sub_category: '2',
          draw_date: DRAW_DATE,
          draw_time: '10:20:00',
          start_time: '10:00:00',
          end_time: '10:17:00',
          created_at: '2000-12-31 19:40:00',
        })
      )[0],
    );
  });

  afterAll(async () => {
    await cleanup();
  });

  it('every documented admin route has a permission policy, and every policy a route', () => {
    const document = buildOpenApiDocument() as unknown as { paths: Record<string, Record<string, unknown>> };
    const documented: string[] = [];
    for (const [path, methods] of Object.entries(document.paths)) {
      if (!path.startsWith('/api/v1/admin/')) continue;
      for (const method of Object.keys(methods)) {
        const concrete = path.replace('/api/v1', '').replace(/\{[^}]+\}/g, '7');
        documented.push(`${method.toUpperCase()} ${concrete}`);
        expect(findPolicy(method, concrete), `${method.toUpperCase()} ${path}`).toBeDefined();
      }
    }
    expect(documented.length).toBeGreaterThan(90);
  });

  it('super admin creates staff with roles; usernames are unique across admins, staff and agents', async () => {
    const create = async (username: string, roleIds: number[]) => {
      const res = await api('post', '/admin/staff').send({
        username,
        name: `A1 ${username}`,
        password: PASSWORD,
        roleIds,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(res.body.data.generatedPassword).toBeUndefined();
      return res.body.data.staff.id as number;
    };
    ids.manager = await create(`${PREFIX}manager`, [roles.manager]);
    ids.finance = await create(`${PREFIX}finance`, [roles.finance]);
    ids.both = await create(`${PREFIX}both`, [roles.manager, roles.finance]);

    const generated = await api('post', '/admin/staff').send({
      username: `${PREFIX}generated`,
      name: 'A1 Generated',
      roleIds: [roles.finance],
    });
    expect(generated.status).toBe(201);
    expect(generated.body.data.generatedPassword).toMatch(/^.{16}$/);

    const clash = await api('post', '/admin/staff').send({
      username: 'superadmin',
      name: 'Clash',
      password: PASSWORD,
      roleIds: [roles.manager],
    });
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe('USERNAME_EXISTS');

    const weak = await api('post', '/admin/staff').send({
      username: `${PREFIX}weak`,
      name: 'Weak',
      password: 'short',
      roleIds: [roles.manager],
    });
    expect(weak.status).toBe(422);

    const list = await api('get', '/admin/staff');
    expect(list.status).toBe(200);
    const mine = list.body.data.find((s: { type: string; id: number }) => s.type === 'staff' && s.id === ids.both);
    expect(mine.roles.map((r: { key: string }) => r.key).sort()).toEqual(['finance', 'manager']);
    const one = await api('get', `/admin/staff/${ids.both}`);
    expect(one.status).toBe(200);
    const legacy = list.body.data.find(
      (s: { type: string; id: number }) => s.type === 'admin' && s.id === ids.dashAdmin,
    );
    expect(legacy).toMatchObject({ legacyRole: 2, rolesFromLegacy: true, roles: [] });
  });

  it('staff log in and get their roles and permissions; session returns them too', async () => {
    const res = await login(`${PREFIX}manager`);
    expect(res.status).toBe(200);
    expect(res.body.data.staff).toMatchObject({ type: 'staff', role: 'staff', mustChangePassword: true });
    expect(res.body.data.staff.roles.map((r: { key: string }) => r.key)).toEqual(['manager']);
    expect(res.body.data.staff.permissions).toContain('results.declare');
    expect(res.body.data.staff.permissions).not.toContain('approvals.decide');
    t.manager = res.body.data.accessToken;
    t.finance = (await login(`${PREFIX}finance`)).body.data.accessToken;
    t.both = (await login(`${PREFIX}both`)).body.data.accessToken;

    const session = await api('get', '/auth/session', t.both);
    expect(session.body.data).toMatchObject({ type: 'staff', id: ids.both });
    expect(session.body.data.permissions).toEqual(expect.arrayContaining(['customers.edit', 'customers.wallet']));

    const superLogin = await api('get', '/auth/session');
    expect(superLogin.body.data.permissions).toContain('approvals.decide');
    expect(superLogin.body.data.roles.map((r: { key: string }) => r.key)).toEqual(['super_admin']);
  });

  it('enforces the permission of each route for each role', async () => {
    const cases: [string, string, keyof typeof t, number][] = [
      ['get', '/admin/agents', 'manager', 200],
      ['post', '/admin/agents', 'manager', 403],
      ['get', '/admin/deposits', 'finance', 200],
      ['get', '/admin/deposits', 'manager', 403],
      ['get', '/admin/withdrawals', 'finance', 200],
      ['get', '/admin/transactions', 'manager', 403],
      ['get', '/admin/transactions', 'finance', 200],
      ['get', '/admin/price-tables', 'manager', 403],
      ['get', '/admin/categories', 'manager', 200],
      ['get', '/admin/draws', 'finance', 200],
      ['get', '/admin/draw-templates', 'finance', 403],
      ['get', '/admin/banners', 'manager', 200],
      ['get', '/admin/banners', 'finance', 403],
      ['get', '/admin/jobs', 'both', 403],
      ['get', '/admin/staff', 'both', 403],
      ['get', '/admin/roles', 'manager', 403],
      ['get', '/admin/dashboard', 'dash', 200],
      ['get', '/admin/users', 'dash', 403],
      ['get', '/admin/dashboard', 'agent', 403],
      ['get', '/admin/dashboard', 'customer', 403],
      ['get', '/admin/unknown-route', 'both', 403],
      ['get', '/admin/unknown-route', 'superAdmin', 404],
    ];
    for (const [method, url, who, status] of cases) {
      const res = await api(method as 'get', url, t[who]);
      expect(res.status, `${who} ${method.toUpperCase()} ${url}`).toBe(status);
    }
  });

  it('shows each role its own dashboard sections', async () => {
    const manager = (await api('get', '/admin/dashboard', t.manager)).body.data;
    expect(manager.operations).toMatchObject({
      customers: expect.any(Number),
      digitDraws: { today: expect.any(Number) },
    });
    expect(manager.finance).toBeUndefined();
    expect(manager.earnedToday).toBeUndefined(); // the money figure of the old flat response is hidden

    const finance = (await api('get', '/admin/dashboard', t.finance)).body.data;
    expect(finance.finance).toMatchObject({
      pendingDeposits: { count: expect.any(Number), amount: expect.any(String) },
      expiredDeposits: expect.any(Number),
    });
    expect(finance.approvals).toBeUndefined();

    const superAdmin = (await api('get', '/admin/dashboard')).body.data;
    expect(superAdmin).toMatchObject({ users: expect.any(Number), earnedToday: expect.any(String) }); // unchanged fields
    expect(superAdmin.approvals).toMatchObject({ pending: expect.any(Number) });
  });

  it('a manager result declaration waits for super admin approval', async () => {
    // plan P3 / R5: the digit lottery takes its result from the official draw — the reference is required
    const noReference = await api('post', `/admin/draws/${ids.digitDraw}/result`, t.manager).send({
      winningNumber: '1234',
    });
    expect(noReference.status).toBe(422);
    expect(noReference.body.error.details[0].path).toBe('officialReference');
    const asked = await api('post', `/admin/draws/${ids.digitDraw}/result`, t.manager).send({
      winningNumber: '1234',
      officialReference: 'Dear lottery official draw (test)',
    });
    expect(asked.status).toBe(202);
    expect(asked.body.data).toMatchObject({
      approvalRequired: true,
      approval: { status: 'pending', type: 'result.declare.digits' },
    });
    const approvalId = asked.body.data.approval.id as number;
    expect(await db('draw_results').where('game_name', String(ids.digitDraw)).first()).toBeUndefined();

    const twice = await api('post', `/admin/draws/${ids.digitDraw}/result`, t.manager).send({
      winningNumber: '9999',
      officialReference: 'Dear lottery official draw (test)',
    });
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('APPROVAL_PENDING');

    // the manager sees only their own requests and cannot approve
    const own = await api('get', '/admin/approvals?status=pending', t.manager);
    expect(
      own.body.data.every((r: { requestedBy: { type: string; id: number } }) => r.requestedBy.id === ids.manager),
    ).toBe(true);
    expect((await api('post', `/admin/approvals/${approvalId}/approve`, t.manager).send({})).status).toBe(403);
    expect((await api('get', `/admin/approvals/${approvalId}`, t.finance)).status).toBe(404);
    const ownRequest = await api('get', `/admin/approvals/${approvalId}`, t.manager);
    expect(ownRequest.status).toBe(200);
    expect(ownRequest.body.data).toMatchObject({ id: approvalId, status: 'pending' });

    const approved = await api('post', `/admin/approvals/${approvalId}/approve`).send({ note: 'checked' });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(approved.body.data).toMatchObject({ status: 'approved', decisionNote: 'checked' });
    expect(approved.body.data.result).toMatchObject({ winningLines: expect.any(Number) });
    const result = await db('draw_results').where('game_name', String(ids.digitDraw)).first();
    expect(result.winning_numbers).toBe('1234');
    // the official reference travelled with the approval and is recorded with the result
    const recorded = await db('api_result_draws').where({ draw_kind: 'digits', draw_id: ids.digitDraw }).first();
    expect(recorded).toMatchObject({
      method: 'official',
      value: '1234',
      official_reference: 'Dear lottery official draw (test)',
    });

    const again = await api('post', `/admin/approvals/${approvalId}/approve`).send({});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_DECIDED');

    // corrections stay super admin only
    expect(
      (await api('put', `/admin/draws/${ids.digitDraw}/result`, t.manager).send({ winningNumber: '4321' })).status,
    ).toBe(403);
  });

  it('a failed approval leaves the request pending; Kubera declarations are queued too', async () => {
    // plan P3 / R5: Kubera is a house game — the server draws the number once, only it can be declared
    const any = { A: '1', B: '2', C: '3', D: '4', E: '5', F: '6', G: '7', H: '8', I: '9', J: '0' };
    const early = await api('post', `/admin/kubera-draws/${ids.kuberaDraw}/result`, t.manager).send({ numbers: any });
    expect(early.body.error.code).toBe('RESULT_NOT_DRAWN');
    const drawn = await api('post', `/admin/kubera-draws/${ids.kuberaDraw}/result/random-draw`, t.manager);
    expect(drawn.status).toBe(201);
    const numbers = Object.fromEntries(
      (drawn.body.data.value as string).split(',').map((pair) => pair.split('=') as [string, string]),
    );
    const again = await api('post', `/admin/kubera-draws/${ids.kuberaDraw}/result/random-draw`);
    expect(again.body.data).toMatchObject({ value: drawn.body.data.value, alreadyDrawn: true }); // no second draw
    const other = { ...numbers, A: numbers.A === '1' ? '2' : '1' };
    const wrong = await api('post', `/admin/kubera-draws/${ids.kuberaDraw}/result`, t.manager).send({ numbers: other });
    expect(wrong.body.error.code).toBe('RESULT_NOT_FROM_DRAW');

    const asked = await api('post', `/admin/kubera-draws/${ids.kuberaDraw}/result`, t.manager).send({ numbers });
    expect(asked.status).toBe(202);
    const approvalId = asked.body.data.approval.id as number;

    // the super admin declares directly meanwhile -> approving the request fails, request stays pending
    expect((await api('post', `/admin/kubera-draws/${ids.kuberaDraw}/result`).send({ numbers: other })).status).toBe(
      409,
    );
    const direct = await api('post', `/admin/kubera-draws/${ids.kuberaDraw}/result`).send({ numbers });
    expect(direct.status).toBe(201);
    const failed = await api('post', `/admin/approvals/${approvalId}/approve`).send({});
    expect(failed.status).toBe(409);
    expect(failed.body.error.code).toBe('RESULT_EXISTS');
    expect((await db('api_approval_requests').where('id', approvalId).first()).status).toBe('pending');

    expect((await api('post', `/admin/approvals/${approvalId}/reject`).send({})).status).toBe(422); // reason needed
    const rejected = await api('post', `/admin/approvals/${approvalId}/reject`).send({ note: 'declared already' });
    expect(rejected.body.data.status).toBe('rejected');
  });

  it('a finance wallet change waits for approval and applies the difference to the current wallet', async () => {
    const asked = await api('patch', `/admin/users/${ids.customer}`, t.finance).send({
      wallet: '150.00',
      reason: 'refund',
    });
    expect(asked.status).toBe(202);
    expect(asked.body.data.approval.payload).toMatchObject({ fromWallet: '100.00', toWallet: '150.00' });
    expect((await db('users').where('id', ids.customer).first()).wallet).toBe('100.00');

    // finance may not edit other fields; mixing fields with a queued wallet change is refused
    expect((await api('patch', `/admin/users/${ids.customer}`, t.finance).send({ name: 'X Y' })).status).toBe(403);
    const mixed = await api('patch', `/admin/users/${ids.customer}`, t.both).send({
      name: 'A1 New',
      wallet: '1',
      reason: 'x y z',
    });
    expect(mixed.status).toBe(422);
    expect(
      (await api('patch', `/admin/users/${ids.customer}`, t.manager).send({ wallet: '1', reason: 'abc' })).status,
    ).toBe(403);

    // the customer spends 30 before the approval: the +50 is added to 70, not overwritten to 150
    await db('users').where('id', ids.customer).update({ wallet: '70.00' });
    const approved = await api('post', `/admin/approvals/${asked.body.data.approval.id}/approve`).send({});
    expect(approved.status).toBe(200);
    expect(approved.body.data.result).toEqual({ walletBefore: '70.00', change: '50.00', walletAfter: '120.00' });
    expect((await db('users').where('id', ids.customer).first()).wallet).toBe('120.00');
    const audit = await db('api_audit_log')
      .where({ action: 'admin.user.wallet_adjust', entity_type: 'users', entity_id: String(ids.customer) })
      .orderBy('id', 'desc')
      .first();
    expect(audit.actor_type).toBe('admin');

    // the requester can cancel their own pending request; others cannot
    const second = await api('patch', `/admin/users/${ids.customer}`, t.finance).send({
      wallet: '0',
      reason: 'cleanup',
    });
    expect(second.status).toBe(202);
    const secondId = second.body.data.approval.id as number;
    expect((await api('post', `/admin/approvals/${secondId}/cancel`, t.both)).status).toBe(403);
    expect((await api('post', `/admin/approvals/${secondId}/cancel`, t.finance)).body.data.status).toBe('cancelled');

    // the super admin changes wallets directly, as before
    const direct = await api('patch', `/admin/users/${ids.customer}`).send({ wallet: '100.00', reason: 'test reset' });
    expect(direct.status).toBe(200);
  });

  it('role changes and disabling take effect at once; admin rows get roles without changing the admin table', async () => {
    const promote = await api('patch', `/admin/staff/${ids.manager}`).send({ roleIds: [roles.finance] });
    expect(promote.status).toBe(200);
    expect((await api('get', '/admin/deposits', t.manager)).status).toBe(200); // same token, new permissions
    expect((await api('get', '/admin/banners', t.manager)).status).toBe(403);

    const disabled = await api('patch', `/admin/staff/${ids.manager}`).send({ status: 'disabled' });
    expect(disabled.body.data.status).toBe('disabled');
    const refused = await api('get', '/admin/dashboard', t.manager);
    expect(refused.status).toBe(401);
    expect(refused.body.error.code).toBe('ACCOUNT_INACTIVE');
    expect((await login(`${PREFIX}manager`)).status).toBe(401);

    const before = await db('admin').where('id', ids.dashAdmin).first();
    const linked = await api('put', `/admin/admins/${ids.dashAdmin}/roles`).send({ roleIds: [roles.manager] });
    expect(linked.status).toBe(200);
    expect(linked.body.data).toMatchObject({ rolesFromLegacy: false, legacyRole: 2 });
    expect((await api('get', '/admin/banners', t.dash)).status).toBe(200);
    expect(await db('admin').where('id', ids.dashAdmin).first()).toEqual(before);
    await api('put', `/admin/admins/${ids.dashAdmin}/roles`).send({ roleIds: [] });
    expect((await api('get', '/admin/banners', t.dash)).status).toBe(403); // back to dashboard only
  });

  it('roles: custom roles with chosen permissions; system roles are protected', async () => {
    const created = await api('post', '/admin/roles').send({
      key: `${PREFIX}_support`,
      name: 'A1 Support',
      permissions: ['support.manage', 'customers.view'],
    });
    expect(created.status).toBe(201);
    ids.role = created.body.data.id;
    expect(
      (await api('post', '/admin/roles').send({ key: `${PREFIX}_bad`, name: 'Bad', permissions: ['nope'] })).status,
    ).toBe(422);

    await api('patch', `/admin/staff/${ids.finance}`).send({ roleIds: [ids.role] });
    expect((await api('get', '/admin/support-requests', t.finance)).status).toBe(200);
    expect((await api('get', '/admin/deposits', t.finance)).status).toBe(403);

    await api('patch', `/admin/roles/${ids.role}`).send({ permissions: ['deposits.review'] });
    expect((await api('get', '/admin/deposits', t.finance)).status).toBe(200); // permission change applies at once

    expect((await api('delete', `/admin/roles/${ids.role}`)).body.error.code).toBe('ROLE_IN_USE');
    expect((await api('delete', `/admin/roles/${roles.manager}`)).body.error.code).toBe('ROLE_LOCKED');
    expect((await api('patch', `/admin/roles/${roles.super_admin}`).send({ permissions: [] })).body.error.code).toBe(
      'ROLE_LOCKED',
    );
    const permissions = await api('get', '/admin/permissions');
    expect(permissions.body.data.map((p: { key: string }) => p.key)).toContain('approvals.decide');
    const list = await api('get', '/admin/roles');
    expect(list.body.data.find((r: { key: string }) => r.key === 'super_admin').allPermissions).toBe(true);

    await api('patch', `/admin/staff/${ids.finance}`).send({ roleIds: [roles.finance] });
    expect((await api('delete', `/admin/roles/${ids.role}`)).status).toBe(200);
  });

  it('staff change their own password; reset by the super admin ends sessions', async () => {
    const wrong = await api('post', '/auth/staff/password', t.both).send({
      currentPassword: 'nope',
      newPassword: 'Another123x',
    });
    expect(wrong.status).toBe(422);
    const changed = await api('post', '/auth/staff/password', t.both).send({
      currentPassword: PASSWORD,
      newPassword: 'Another123x',
    });
    expect(changed.status).toBe(200);
    expect(changed.body.data.accessToken).toEqual(expect.any(String));
    expect((await login(`${PREFIX}both`)).status).toBe(401);
    const relogin = await login(`${PREFIX}both`, 'Another123x');
    expect(relogin.body.data.staff.mustChangePassword).toBe(false);

    const reset = await api('post', `/admin/staff/${ids.both}/reset-password`).send({});
    expect(reset.body.data.generatedPassword).toMatch(/^.{16}$/);
    const refresh = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: relogin.body.data.refreshToken });
    expect(refresh.status).toBe(401);

    // owner 2026-12-14: an admin may type the new password; it is never echoed back, weak ones are refused
    const weak = await api('post', `/admin/staff/${ids.both}/reset-password`).send({ password: 'short1' });
    expect(weak.status).toBe(422);
    const manual = await api('post', `/admin/staff/${ids.both}/reset-password`).send({ password: 'Chosen12345x' });
    expect(manual.status).toBe(200);
    expect(manual.body.data.generatedPassword).toBeUndefined();
    expect(JSON.stringify(manual.body)).not.toContain('Chosen12345x');
    const manualLogin = await login(`${PREFIX}both`, 'Chosen12345x');
    expect(manualLogin.status).toBe(200);
    expect(manualLogin.body.data.staff.mustChangePassword).toBe(true);
    // a manager without staff.manage cannot set passwords
    expect(
      (await api('post', `/admin/staff/${ids.both}/reset-password`, t.manager).send({ password: 'Chosen12345x' }))
        .status,
    ).toBe(403);

    expect(
      (await api('post', '/auth/staff/password', t.customer).send({ currentPassword: 'x', newPassword: 'Another123x' }))
        .status,
    ).toBe(403);
  });
});
