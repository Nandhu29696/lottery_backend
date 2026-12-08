import { mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { hashBcrypt } from '../../src/modules/auth/passwords.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Phase A3: the web panel served at / (fixture build in test/fixtures/admin-ui),
 * and the cookie session mode it uses (refresh token in an HttpOnly cookie).
 */

const app = createApp();
const database = await pingDatabase();
const USERNAME = 'a3testmanager';
const PASSWORD = 'Panel12345x';
const HTML = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

const page = (path: string) => request(app).get(path).set('Accept', HTML);
const cookieOf = (res: request.Response) =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('chakra_rt=')) ?? '';
const valueOf = (setCookie: string) => setCookie.split(';')[0]!;

describe('Phase A3: web panel at /', () => {
  it('serves the panel page for browser page requests, with its security headers', async () => {
    const res = await page('/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('content="25"'); // ADMIN_UI_IDLE_MINUTES filled in
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['cache-control']).toBe('no-cache');

    // deep links work after a browser refresh
    expect((await page('/reports/tickets')).text).toContain('chakra-idle-minutes');
    expect((await page('/money/approvals?status=pending')).status).toBe(200);
  });

  it('a panel rebuild while the server runs is picked up without a restart (owner 2026-12-08)', async () => {
    const indexFile = path.resolve(env.ADMIN_UI_DIR, 'index.html');
    const original = readFileSync(indexFile, 'utf8');
    try {
      writeFileSync(indexFile, original.replace('</head>', '<meta name="rebuilt" content="yes"></head>'));
      const later = new Date(Date.now() + 60_000);
      utimesSync(indexFile, later, later);
      const res = await page('/');
      expect(res.status).toBe(200);
      expect(res.text).toContain('name="rebuilt"');
      expect(res.text).toContain('content="25"'); // settings still filled in
    } finally {
      writeFileSync(indexFile, original);
    }
    expect((await page('/')).text).not.toContain('name="rebuilt"');
  });

  it('serves built files with a long cache; never shadows the API, docs or health routes', async () => {
    const asset = await request(app).get('/assets/app-abc123.js');
    expect(asset.status).toBe(200);
    expect(asset.headers['cache-control']).toContain('immutable');

    const api = await page(`${env.API_V1_PREFIX}/does-not-exist`);
    expect(api.status).toBe(404);
    expect(api.headers['content-type']).toContain('application/json');
    expect((await page(`${env.LEGACY_PREFIX}/nothing-here`)).headers['content-type']).not.toContain('text/html');
    expect((await page('/health')).body).toMatchObject({ status: 'ok' });
    expect((await page('/uploads/users/missing.png')).status).toBe(404);

    // API clients and tools keep the JSON 404 for unknown paths
    const tool = await request(app).get('/unknown-path');
    expect(tool.status).toBe(404);
    expect(tool.headers['content-type']).toContain('application/json');
    expect((await request(app).post('/').set('Accept', HTML)).status).toBe(404);
  });

  it('A9: sends the precompressed copy to browsers that accept it, the plain file otherwise', async () => {
    const zipped = await request(app).get('/assets/app-abc123.js').set('Accept-Encoding', 'gzip, deflate, br');
    expect(zipped.status).toBe(200);
    expect(zipped.headers['content-encoding']).toBe('gzip'); // the fixture has no .br copy
    expect(zipped.headers['content-type']).toContain('javascript');
    expect(zipped.headers['vary']).toContain('Accept-Encoding');
    expect(zipped.headers['cache-control']).toContain('immutable');
    expect(zipped.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(zipped.text).toContain('fixture'); // decoded by the client

    const plain = await request(app).get('/assets/app-abc123.js').set('Accept-Encoding', 'identity');
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(plain.text).toContain('fixture');

    // names are matched against the files found at start-up only
    expect((await request(app).get('/assets/..%2Findex.html.js').set('Accept-Encoding', 'gzip')).status).toBe(404);
  });
});

describe('Phase A6: public uploads readable by other origins', () => {
  it('serves profile / QR / banner images with Cross-Origin-Resource-Policy: cross-origin', async () => {
    const dir = path.resolve(env.UPLOAD_ROOT, env.UPLOAD_DIR_QR);
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'a6-corp-test.png');
    writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    try {
      const res = await request(app).get(`/uploads/${env.UPLOAD_DIR_QR}/a6-corp-test.png`);
      expect(res.status).toBe(200);
      expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
      expect(res.headers['content-security-policy']).toContain('sandbox');
    } finally {
      rmSync(file, { force: true });
    }
  });
});

describe.skipIf(!database.ok)('Phase A3: cookie session mode', () => {
  let staffId = 0;

  beforeAll(async () => {
    await db('api_staff_users').where('username', USERNAME).delete();
    const [id] = await db('api_staff_users').insert({
      username: USERNAME,
      password_hash: await hashBcrypt(PASSWORD, 4),
      name: 'A3 Manager',
      status: 'active',
      must_change_password: true,
    });
    staffId = Number(id);
    const role = await db('api_roles').where('role_key', 'manager').first();
    await db('api_staff_roles').insert({ subject_type: 'staff', subject_id: staffId, role_id: role.id });
  });

  afterAll(async () => {
    await db('api_staff_roles').where({ subject_type: 'staff', subject_id: staffId }).delete();
    await db('api_refresh_tokens')
      .where({ subject_type: 'staff', subject_id: String(staffId) })
      .delete();
    await db('api_staff_users').where('id', staffId).delete();
  });

  it('login, refresh, reuse detection and logout with the HttpOnly cookie', async () => {
    const login = await request(app)
      .post('/api/v1/auth/staff/login')
      .set('X-Session-Mode', 'cookie')
      .send({ username: USERNAME, password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.data.refreshToken).toBeUndefined(); // never visible to page scripts
    expect(login.body.data.accessToken).toEqual(expect.any(String));
    const first = cookieOf(login);
    expect(first).toMatch(/HttpOnly/i);
    expect(first).toMatch(/SameSite=Strict/i);
    expect(first).toContain(`Path=${env.API_V1_PREFIX}/auth`);

    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Session-Mode', 'cookie')
      .set('Cookie', valueOf(first));
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.refreshToken).toBeUndefined();
    const second = cookieOf(refreshed);
    expect(valueOf(second)).not.toBe(valueOf(first));

    // the old cookie again = stolen-token detection: every session ends, cookie cleared
    const reused = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Session-Mode', 'cookie')
      .set('Cookie', valueOf(first));
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe('TOKEN_REUSED');
    expect(cookieOf(reused)).toMatch(/chakra_rt=;/);

    const none = await request(app).post('/api/v1/auth/refresh').set('X-Session-Mode', 'cookie');
    expect(none.status).toBe(401);
    expect(none.body.error.code).toBe('NO_SESSION');

    const again = await request(app)
      .post('/api/v1/auth/staff/login')
      .set('X-Session-Mode', 'cookie')
      .send({ username: USERNAME, password: PASSWORD });
    const out = await request(app)
      .post('/api/v1/auth/logout')
      .set('X-Session-Mode', 'cookie')
      .set('Cookie', valueOf(cookieOf(again)));
    expect(out.status).toBe(204);
    expect(cookieOf(out)).toMatch(/chakra_rt=;/);
    const afterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Session-Mode', 'cookie')
      .set('Cookie', valueOf(cookieOf(again)));
    expect(afterLogout.status).toBe(401);
  });

  it('apps without the header keep the JSON mode', async () => {
    const login = await request(app).post('/api/v1/auth/staff/login').send({ username: USERNAME, password: PASSWORD });
    expect(login.body.data.refreshToken).toEqual(expect.any(String));
    expect(cookieOf(login)).toBe('');
  });

  it('the session tells the panel the name and whether the password must be changed', async () => {
    const staff = (await issueTokens({ type: 'staff', id: staffId, role: 'staff' })).accessToken;
    const session = await request(app).get('/api/v1/auth/session').set('Authorization', `Bearer ${staff}`);
    expect(session.body.data).toMatchObject({ type: 'staff', name: 'A3 Manager', mustChangePassword: true });

    const agent = (await issueTokens({ type: 'agent', id: 12, role: 'agent' })).accessToken;
    const agentSession = await request(app).get('/api/v1/auth/session').set('Authorization', `Bearer ${agent}`);
    expect(agentSession.body.data).toMatchObject({ type: 'agent', id: 12, name: expect.any(String) });
  });
});
