import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { lastConsoleOtp } from '../../src/modules/auth/sms.js';

/**
 * End-to-end auth tests through HTTP against the local database copy.
 * They create a few temporary rows (test customers, one admin, two agents) and
 * delete everything they created in afterAll. Existing users only gain rows in
 * the Node-owned api_* tables, which are cleaned up as well.
 */

const app = createApp();
const database = await pingDatabase();

const EXISTING = { id: 12, mobile: '9791374319' }; // "Sachin" in the dump
const TEST_MOBILES = ['6000000001', '6000000002', '6000000003'];
const ADMIN = { username: 'phase3_test_admin', password: 'Admin@Test1' };
const AGENT = { username: 'phase3_test_agent', password: 'Agent@Test1' };
const INACTIVE_AGENT = { username: 'phase3_inactive_agent', password: 'Agent@Test2' };
const created: { admin?: number; agents: number[] } = { agents: [] };

async function cleanup() {
  const users = await db('users').select('id').whereIn('mobileNo', TEST_MOBILES);
  const customerIds = [...users.map((u: { id: number }) => String(u.id)), String(EXISTING.id)];
  await db('api_otp_codes')
    .whereIn('mobile', [...TEST_MOBILES, EXISTING.mobile])
    .delete();
  await db('api_refresh_tokens').where('subject_type', 'customer').whereIn('subject_id', customerIds).delete();
  await db('api_customer_joins')
    .whereIn(
      'user_id',
      users.map((u: { id: number }) => u.id),
    )
    .delete();
  await db('users').whereIn('mobileNo', TEST_MOBILES).delete();
  if (created.admin) {
    await db('api_refresh_tokens')
      .where({ subject_type: 'admin', subject_id: String(created.admin) })
      .delete();
    await db('admin').where('id', created.admin).delete();
  }
  if (created.agents.length) {
    await db('api_refresh_tokens')
      .where('subject_type', 'agent')
      .whereIn('subject_id', created.agents.map(String))
      .delete();
    await db('agents').whereIn('id', created.agents).delete();
  }
}

async function login(mobile = EXISTING.mobile) {
  const legacy = await request(app).post(`${env.LEGACY_PREFIX}/login`).type('form').send({ mobile_number: mobile });
  const verified = await request(app).post('/api/v1/auth/customer/otp/verify').send({ mobile, otp: legacy.body.otp });
  return verified.body.data as { accessToken: string; refreshToken: string };
}

describe.skipIf(!database.ok)('authentication', () => {
  beforeAll(async () => {
    await cleanup();
    const [adminId] = await db('admin').insert({
      username: ADMIN.username,
      password: createHash('md5').update(ADMIN.password).digest('hex'),
      Earned_amount: '0',
      role: 2,
    });
    created.admin = Number(adminId);
    for (const [agent, status] of [
      [AGENT, 'active'],
      [INACTIVE_AGENT, 'inactive'],
    ] as const) {
      const [id] = await db('agents').insert({
        name: agent.username,
        phone: '0000000000',
        email: `${agent.username}@test.local`,
        username: agent.username,
        // Same format PHP password_hash() produces.
        password: bcrypt.hashSync(agent.password, 4).replace(/^\$2b\$/, '$2y$'),
        referral_code: agent.username.toUpperCase(),
        status,
      });
      created.agents.push(Number(id));
    }
  });

  afterAll(async () => {
    await cleanup();
    await db.destroy();
  });

  describe('legacy login / signup (PHP-compatible)', () => {
    it('reports a missing mobile number', async () => {
      const res = await request(app).post(`${env.LEGACY_PREFIX}/login`).type('form').send({});
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: '0', message: 'Mobile number is required' });
    });

    it('reports an unknown user', async () => {
      const res = await request(app)
        .post(`${env.LEGACY_PREFIX}/login`)
        .type('form')
        .send({ mobile_number: '6999999999' });
      expect(res.body).toEqual({ status: '0', message: 'User does not exist' });
    });

    it('returns the PHP login body with the OTP, in the same key order', async () => {
      const res = await request(app)
        .post(`${env.LEGACY_PREFIX}/login`)
        .type('form')
        .send({ mobile_number: EXISTING.mobile });
      expect(res.status).toBe(200);
      expect(Object.keys(res.body)).toEqual(['status', 'message', 'otp', 'user_id']);
      expect(res.body).toMatchObject({ status: '1', message: 'Successfully Logged in', user_id: '12' });
      expect(res.body.otp).toMatch(/^\d{6}$/);
    });

    it('validates signup like PHP', async () => {
      const signup = (body: object) => request(app).post(`${env.LEGACY_PREFIX}/signup`).type('form').send(body);
      expect((await signup({ name: 'A' })).body).toEqual({ status: '0', message: 'Missing required fields' });
      expect((await signup({ name: 'A', mobileNo: '12345' })).body).toEqual({
        status: '0',
        message: 'Invalid mobile number. It must be 10 digits',
      });
      expect((await signup({ name: 'A', mobileNo: EXISTING.mobile })).body).toEqual({
        status: '0',
        message: 'Mobile number already exists',
      });
    });

    it('registers a customer linked to the referring agent', async () => {
      const res = await request(app)
        .post(`${env.LEGACY_PREFIX}/signup`)
        .type('form')
        .send({ name: 'Legacy Test', mobileNo: TEST_MOBILES[0], referralCode: 'MAH123' });
      expect(Object.keys(res.body)).toEqual(['status', 'message', 'user_id', 'otp']);
      expect(res.body).toMatchObject({ status: '1', message: 'Successfully Registered' });
      const user = await db('users').where('id', Number(res.body.user_id)).first();
      expect(user).toMatchObject({ user_name: 'Legacy Test', mobileNo: TEST_MOBILES[0], agent_id: 8 });
      // owner 2026-12-13: the sign-up date and the agent link are recorded
      const join = await db('api_customer_joins').where('user_id', user.id).first();
      expect(join).toMatchObject({ agent_id: 8 });
      expect(join.signed_up_at).toBeTruthy();
      expect(join.agent_linked_at).toEqual(join.signed_up_at);
    });
  });

  describe('v1 customer OTP flow', () => {
    it('rejects invalid input with 422 and unknown users with 404', async () => {
      const bad = await request(app).post('/api/v1/auth/customer/otp').send({ mobile: '5123456789' });
      expect(bad.status).toBe(422);
      const unknown = await request(app).post('/api/v1/auth/customer/otp').send({ mobile: '6999999999' });
      expect(unknown.status).toBe(404);
      expect(unknown.body.error.code).toBe('USER_NOT_FOUND');
    });

    it('signs up, returns the configured OTP, and logs in with the SMS code', async () => {
      const signup = await request(app)
        .post('/api/v1/auth/customer/signup')
        .send({ name: 'V1 Test', mobile: TEST_MOBILES[1] });
      expect(signup.status).toBe(201);
      expect(signup.body.data.otp).toMatchObject({ sentTo: '******0002' });
      expect(signup.body.data.otp.code).toBe('000000');

      const conflict = await request(app)
        .post('/api/v1/auth/customer/signup')
        .send({ name: 'Dup', mobile: TEST_MOBILES[1] });
      expect(conflict.status).toBe(409);

      const verify = await request(app)
        .post('/api/v1/auth/customer/otp/verify')
        .send({ mobile: TEST_MOBILES[1], otp: lastConsoleOtp(TEST_MOBILES[1]) });
      expect(verify.status).toBe(200);
      expect(verify.body.data).toMatchObject({ tokenType: 'Bearer', user: { name: 'V1 Test', agentId: null } });
    });

    it('accepts the code issued by the legacy login (stored server-side)', async () => {
      const tokens = await login();
      const session = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', `Bearer ${tokens.accessToken}`);
      expect(session.status).toBe(200);
      expect(session.body.data).toEqual({ type: 'customer', id: 12, role: 'customer' });
    });

    it('makes each OTP single-use', async () => {
      const legacy = await request(app)
        .post(`${env.LEGACY_PREFIX}/login`)
        .type('form')
        .send({ mobile_number: EXISTING.mobile });
      const body = { mobile: EXISTING.mobile, otp: legacy.body.otp };
      expect((await request(app).post('/api/v1/auth/customer/otp/verify').send(body)).status).toBe(200);
      const again = await request(app).post('/api/v1/auth/customer/otp/verify').send(body);
      expect(again.status).toBe(401);
    });

    it('locks the code after the maximum wrong attempts', async () => {
      const legacy = await request(app)
        .post(`${env.LEGACY_PREFIX}/login`)
        .type('form')
        .send({ mobile_number: EXISTING.mobile });
      const wrong = legacy.body.otp === '000000' ? '111111' : '000000';
      const codes: string[] = [];
      for (let i = 0; i < env.OTP_MAX_ATTEMPTS; i++) {
        const res = await request(app)
          .post('/api/v1/auth/customer/otp/verify')
          .send({ mobile: EXISTING.mobile, otp: wrong });
        codes.push(res.body.error.code);
      }
      expect(codes.slice(0, -1).every((code) => code === 'INVALID_OTP')).toBe(true);
      expect(codes.at(-1)).toBe('OTP_LOCKED');
      const correct = await request(app)
        .post('/api/v1/auth/customer/otp/verify')
        .send({ mobile: EXISTING.mobile, otp: legacy.body.otp });
      expect(correct.body.error.code).toBe('OTP_LOCKED');
    });

    it('lets exactly one of two parallel verifies with the same code succeed', async () => {
      const legacy = await request(app)
        .post(`${env.LEGACY_PREFIX}/login`)
        .type('form')
        .send({ mobile_number: EXISTING.mobile });
      const body = { mobile: EXISTING.mobile, otp: legacy.body.otp };
      const results = await Promise.all(
        Array.from({ length: 5 }, () => request(app).post('/api/v1/auth/customer/otp/verify').send(body)),
      );
      expect(results.filter((r) => r.status === 200).length).toBe(1);
    });
  });

  describe('tokens', () => {
    it('rotates refresh tokens and detects reuse of a rotated token', async () => {
      const first = await login();
      const rotated = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken });
      expect(rotated.status).toBe(200);
      expect(rotated.body.data.refreshToken).not.toBe(first.refreshToken);

      const reused = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken });
      expect(reused.body.error.code).toBe('TOKEN_REUSED');
      // Reuse revokes every session of the user, including the newly rotated one.
      const afterTheft = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: rotated.body.data.refreshToken });
      expect(afterTheft.status).toBe(401);
    });

    it('logs out by revoking the refresh token', async () => {
      const tokens = await login();
      expect((await request(app).post('/api/v1/auth/logout').send({ refreshToken: tokens.refreshToken })).status).toBe(
        204,
      );
      expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken })).status).toBe(
        401,
      );
    });

    it('rejects missing, forged and expired access tokens', async () => {
      expect((await request(app).get('/api/v1/auth/session')).status).toBe(401);
      const forged = await request(app).get('/api/v1/auth/session').set('Authorization', 'Bearer abc.def.ghi');
      expect(forged.body.error.code).toBe('INVALID_TOKEN');

      const expired = await new SignJWT({ typ: 'customer', role: 'customer' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject('12')
        .setIssuer(env.JWT_ISSUER)
        .setAudience(env.JWT_AUDIENCE)
        .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
        .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
        .sign(new TextEncoder().encode(env.JWT_ACCESS_SECRET));
      const res = await request(app).get('/api/v1/auth/session').set('Authorization', `Bearer ${expired}`);
      expect(res.body.error.code).toBe('TOKEN_EXPIRED');

      const otherKey = await new SignJWT({ typ: 'admin', role: 'super_admin' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject('1')
        .setIssuer(env.JWT_ISSUER)
        .setAudience(env.JWT_AUDIENCE)
        .setExpirationTime('5m')
        .sign(new TextEncoder().encode('x'.repeat(64)));
      const tampered = await request(app).get('/api/v1/auth/session').set('Authorization', `Bearer ${otherKey}`);
      expect(tampered.body.error.code).toBe('INVALID_TOKEN');
    });
  });

  describe('staff login', () => {
    const staffLogin = (username: string, password: string) =>
      request(app).post('/api/v1/auth/staff/login').send({ username, password });

    it('logs in an admin with the legacy MD5 password', async () => {
      const res = await staffLogin(ADMIN.username, ADMIN.password);
      expect(res.status).toBe(200);
      expect(res.body.data.staff).toMatchObject({ type: 'admin', role: 'admin', name: ADMIN.username });
    });

    it('logs in an active agent with a PHP $2y$ bcrypt password', async () => {
      const res = await staffLogin(AGENT.username, AGENT.password);
      expect(res.status).toBe(200);
      expect(res.body.data.staff).toMatchObject({ type: 'agent', role: 'agent' });
    });

    it('rejects wrong passwords, unknown users and inactive agents identically', async () => {
      for (const [username, password] of [
        [ADMIN.username, 'wrong'],
        ['no_such_user', 'whatever'],
        [INACTIVE_AGENT.username, INACTIVE_AGENT.password],
      ]) {
        const res = await staffLogin(username!, password!);
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
      }
    });

    it('stops refreshing once an agent is deactivated', async () => {
      const res = await staffLogin(AGENT.username, AGENT.password);
      await db('agents').where('username', AGENT.username).update({ status: 'inactive' });
      const refreshed = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: res.body.data.refreshToken });
      expect(refreshed.body.error.code).toBe('ACCOUNT_INACTIVE');
      await db('agents').where('username', AGENT.username).update({ status: 'active' });
    });
  });

  it('documents the auth routes in OpenAPI', async () => {
    const res = await request(app).get('/docs/openapi.json');
    expect(Object.keys(res.body.paths)).toEqual(
      expect.arrayContaining(['/api/v1/auth/customer/otp', '/api/v1/auth/staff/login', '/api/v1/auth/refresh']),
    );
    expect(res.body.components.securitySchemes.bearerAuth).toBeDefined();
  });
});
