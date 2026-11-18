import { createHash } from 'node:crypto';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Phase A9 security hardening of the panel sign-in: failed sign-ins limited per
 * username, a browser-session refresh cookie, and panel sessions that end on the
 * server after the inactivity limit. Imports the app after adjusting the limits.
 */
process.env.RATE_LIMIT_LOGIN_ACCOUNT_MAX = '3';
process.env.ADMIN_UI_IDLE_MINUTES = '20';

const { createApp } = await import('../../src/app.js');
const { db, pingDatabase } = await import('../../src/db/knex.js');
const { env } = await import('../../src/config/env.js');
const { issueTokens, revokeRefreshToken } = await import('../../src/modules/auth/tokens.service.js');
const { panelIdleSeconds } = await import('../../src/modules/auth/session-cookie.js');
const { dateTimeIn } = await import('../../src/common/time.js');

const app = createApp();
const database = await pingDatabase();
const issued: string[] = [];
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

afterAll(async () => {
  for (const token of issued) await revokeRefreshToken(token).catch(() => undefined);
  await db.destroy();
});

const refreshWithCookie = (token: string) =>
  request(app)
    .post(`${env.API_V1_PREFIX}/auth/refresh`)
    .set('X-Session-Mode', 'cookie')
    .set('Cookie', `chakra_rt=${encodeURIComponent(token)}`);

/** Makes a refresh token look as if it was last renewed `seconds` ago. */
async function age(token: string, seconds: number) {
  const updated = await db('api_refresh_tokens')
    .where('token_hash', hash(token))
    .update({ created_at: dateTimeIn(-seconds) });
  expect(updated).toBe(1);
}

describe.skipIf(!database.ok)('Phase A9: sign-in hardening', () => {
  it('blocks one username after repeated failures, whatever the IP; other accounts stay open', async () => {
    const attempt = (username: string) =>
      request(app).post(`${env.API_V1_PREFIX}/auth/staff/login`).send({ username, password: 'wrong-password' });
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await attempt('a9-ghost-account')).status);
    expect(statuses).toEqual([401, 401, 401, 429, 429]);
    const blocked = await attempt('A9-Ghost-Account'); // same account, other spelling
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBe(15 * 60);
    expect((await attempt('a9-other-account')).status).toBe(401);
  });

  it('panel sessions end on the server after the inactivity limit; app sessions are unchanged', async () => {
    expect(panelIdleSeconds()).toBe(20 * 60 + 15 * 60); // idle minutes + one access-token lifetime

    const fresh = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).refreshToken;
    issued.push(fresh);
    const ok = await refreshWithCookie(fresh);
    expect(ok.status).toBe(200);
    const setCookie = String(ok.headers['set-cookie']);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).not.toMatch(/Max-Age|Expires=(?!Thu, 01 Jan 1970)/i); // ends with the browser session
    const next = /chakra_rt=([^;]+)/.exec(setCookie)![1]!;
    issued.push(decodeURIComponent(next));

    const quiet = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).refreshToken;
    issued.push(quiet);
    await age(quiet, panelIdleSeconds() + 60);
    const refused = await refreshWithCookie(quiet);
    expect(refused.status).toBe(401);
    expect(refused.body.error.code).toBe('TOKEN_EXPIRED');
    expect(String(refused.headers['set-cookie'])).toContain('chakra_rt=;');

    // the mobile apps (JSON mode) keep their 30-day refresh tokens
    const app30 = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).refreshToken;
    issued.push(app30);
    await age(app30, panelIdleSeconds() + 60);
    const json = await request(app).post(`${env.API_V1_PREFIX}/auth/refresh`).send({ refreshToken: app30 });
    expect(json.status).toBe(200);
    issued.push(json.body.data.refreshToken);
  });
});
