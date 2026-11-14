import { mkdirSync, existsSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { fixedClock, setClock, today } from '../../src/common/time.js';
import { env } from '../../src/config/env.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { cleanupTables, orphanedUploads } from '../../src/jobs/cleanup.js';
import { dueJobs, runManually, Scheduler } from '../../src/jobs/scheduler.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Phase 10 scheduled jobs. Draws are generated for dates in 2099 (no real draws
 * there) and removed afterwards; admin earnings are restored.
 */

const app = createApp();
const database = await pingDatabase();
const DAY = '2099-02-01';
const CLOCK_DAY = '2099-02-03';
const ORPHAN = path.resolve(env.UPLOAD_ROOT, env.UPLOAD_DIR_USERS, 'user_phase10orphan_test.jpg');

let earnings: { id: number; Earned_amount: string }[] = [];
let templateCount = 0;
let firstRunId = Number.MAX_SAFE_INTEGER;

async function cleanup() {
  await db('lotterygames').where('draw_date', '>=', '2099-01-01').delete();
  await db('kubera_lotterygames').where('draw_date', '>=', '2099-01-01').delete();
  await db('api_job_runs').where('run_key', 'like', '2099-%').delete();
  await db('api_job_runs').where('id', '>=', firstRunId).where('run_key', 'like', 'manual-%').delete();
  await db('api_idempotency_keys').where('idem_key', 'like', 'phase10-%').delete();
  await db('api_otp_codes').where('mobile', '6300000099').delete();
  await db('api_refresh_tokens').where('token_hash', 'like', 'phase10%').delete();
  for (const file of [ORPHAN]) if (existsSync(file)) rmSync(file);
  rmSync(path.resolve(env.UPLOAD_ROOT, '_orphaned'), { recursive: true, force: true });
}

describe.skipIf(!database.ok)('scheduled jobs', () => {
  beforeAll(async () => {
    await cleanup();
    firstRunId = Number(((await db('api_job_runs').max({ m: 'id' }).first()) as { m: number | null }).m ?? 0) + 1;
    earnings = await db('admin').select('id', 'Earned_amount').orderBy('id');
    templateCount = Number(((await db('lotterydigitgames').count({ n: '*' }).first()) as { n: number }).n);
  });

  afterEach(() => setClock(null));

  afterAll(async () => {
    setClock(null);
    for (const row of earnings) await db('admin').where('id', row.id).update({ Earned_amount: row.Earned_amount });
    await cleanup();
  });

  it('knows which jobs are due (grace windows)', () => {
    const names = (time: string) => dueJobs(time).map((j) => j.name);
    expect(names('00:04')).toEqual([]);
    expect(names('00:05')).toEqual(['digit-draws', 'earnings-reset']);
    expect(names('01:05')).toEqual(['digit-draws', 'earnings-reset']);
    expect(names('01:06')).toEqual(['digit-draws']); // a late earnings reset would wipe the morning
    expect(names('19:45')).toEqual(['digit-draws', 'kubera-draws', 'cleanup']);
    expect(names('23:59')).toEqual(['digit-draws', 'kubera-draws', 'cleanup']);
  });

  it('digit draws: PHP rule (midnight-crossing templates dated the next day), idempotent, shadow detects gaps', async () => {
    const live = await runManually('digit-draws', DAY, 'live');
    expect(live.status).toBe('succeeded');
    expect(live.details!.created).toBe(templateCount);

    const created = await db('lotterygames').where('draw_date', '>=', DAY);
    expect(created).toHaveLength(templateCount);
    // template 1 (15:15 → 15:00) crosses midnight: its draw is for the next day
    const crossing = (await db('lotterydigitgames').whereRaw('start_time >= end_time')) as { draw_time: string }[];
    expect(created.filter((d: { draw_date: string }) => d.draw_date === '2099-02-02')).toHaveLength(crossing.length);

    expect((await runManually('digit-draws', DAY, 'live')).details!.created).toBe(0);
    expect((await runManually('digit-draws', DAY, 'shadow')).status).toBe('succeeded');

    await db('lotterygames').where('id', created[0].id).delete();
    const shadow = await runManually('digit-draws', DAY, 'shadow');
    expect(shadow.status).toBe('failed');
    expect(shadow.error).toBe('1 expected draw(s) missing, 0 duplicated');
    expect(await db('lotterygames').where('draw_date', '>=', DAY)).toHaveLength(templateCount - 1); // shadow writes nothing
  });

  it('Kubera draws: the 21 slots of the next day per sub-category', async () => {
    const shadowBefore = await runManually('kubera-draws', DAY, 'shadow');
    expect(shadowBefore.status).toBe('failed');
    const live = await runManually('kubera-draws', DAY, 'live');
    expect(live.status).toBe('succeeded');
    expect(live.details!.drawDate).toBe('2099-02-02');
    const subCategories = Number(
      ((await db('ticket_category').where('category', '3').count({ n: '*' }).first()) as { n: number }).n,
    );
    expect(await db('kubera_lotterygames').where('draw_date', '2099-02-02')).toHaveLength(21 * subCategories);
    expect((await runManually('kubera-draws', DAY, 'shadow')).status).toBe('succeeded');
  });

  it('earnings reset: live resets every admin row like PHP, shadow only reports', async () => {
    await db('admin').update({ Earned_amount: '123.5' });
    const shadow = await runManually('earnings-reset', DAY, 'shadow');
    expect(shadow.status).toBe('succeeded');
    expect((await db('admin').where('id', 1).first()).Earned_amount).toBe('123.5');
    const live = await runManually('earnings-reset', DAY, 'live');
    expect(live.details!.updated).toBe(earnings.length);
    expect(
      (await db('admin').select('Earned_amount')).every((r: { Earned_amount: string }) => r.Earned_amount === '0'),
    ).toBe(true);
  });

  it('scheduler: one run per job and day across workers, retries failures, takes over stale runs', async () => {
    setClock(fixedClock(`${CLOCK_DAY} 00:06:00`));
    expect(today()).toBe(CLOCK_DAY);
    // two workers by mistake: each due job still runs once
    const [a, b] = await Promise.all([new Scheduler('shadow').tick(), new Scheduler('shadow').tick()]);
    const runs = [...a, ...b];
    expect(runs.map((r) => r.job).sort()).toEqual(['digit-draws', 'earnings-reset']);
    expect(runs.find((r) => r.job === 'digit-draws')!.status).toBe('failed'); // no 2099-02-03 draws exist
    expect(await new Scheduler('shadow').tick()).toEqual([]); // nothing to redo yet

    // 15 minutes later the failed run is retried; the succeeded one is not
    setClock(fixedClock(`${CLOCK_DAY} 00:22:00`));
    await runManually('digit-draws', CLOCK_DAY, 'live'); // e.g. the PHP cron ran late
    const retry = await new Scheduler('shadow').tick();
    expect(retry.map((r) => [r.job, r.status])).toEqual([['digit-draws', 'succeeded']]);
    const rows = await db('api_job_runs').where('run_key', CLOCK_DAY);
    expect(rows).toHaveLength(2);

    // a run left "running" by a crashed worker is taken over after 30 minutes
    await db('api_job_runs')
      .where({ run_key: CLOCK_DAY, job_name: 'digit-draws' })
      .update({ status: 'running', started_at: `${CLOCK_DAY} 00:22:00` });
    setClock(fixedClock(`${CLOCK_DAY} 00:40:00`));
    expect(await new Scheduler('shadow').tick()).toEqual([]);
    setClock(fixedClock(`${CLOCK_DAY} 00:53:00`));
    expect((await new Scheduler('shadow').tick()).map((r) => r.job)).toEqual(['digit-draws']);
  });

  it('cleanup: expired api rows go, revoked-but-valid tokens stay, orphaned uploads are only reported or quarantined', async () => {
    await db('api_idempotency_keys').insert([
      {
        idem_key: 'phase10-old',
        subject_type: 'customer',
        subject_id: '1',
        endpoint: 'x',
        request_hash: 'h',
        expires_at: '2000-01-01 00:00:00',
      },
      {
        idem_key: 'phase10-new',
        subject_type: 'customer',
        subject_id: '1',
        endpoint: 'x',
        request_hash: 'h',
        expires_at: '2099-01-01 00:00:00',
      },
    ]);
    await db('api_otp_codes').insert({
      mobile: '6300000099',
      purpose: 'login',
      code_hash: 'x',
      expires_at: '2000-01-01 00:05:00',
      created_at: '2000-01-01 00:00:00',
    });
    await db('api_refresh_tokens').insert([
      { token_hash: 'phase10expired', subject_type: 'customer', subject_id: '1', expires_at: '2000-01-01 00:00:00' },
      {
        token_hash: 'phase10revoked',
        subject_type: 'customer',
        subject_id: '1',
        expires_at: '2099-01-01 00:00:00',
        revoked_at: '2026-01-01 00:00:00',
      },
    ]);
    const deleted = await cleanupTables();
    expect(deleted.idempotencyKeys).toBeGreaterThanOrEqual(1);
    expect(await db('api_idempotency_keys').where('idem_key', 'like', 'phase10-%').pluck('idem_key')).toEqual([
      'phase10-new',
    ]);
    expect(await db('api_otp_codes').where('mobile', '6300000099').first()).toBeUndefined();
    expect(await db('api_refresh_tokens').where('token_hash', 'like', 'phase10%').pluck('token_hash')).toEqual([
      'phase10revoked',
    ]);

    mkdirSync(path.dirname(ORPHAN), { recursive: true });
    writeFileSync(ORPHAN, 'x');
    const twoDaysAgo = new Date(Date.now() - 2 * 86400 * 1000);
    utimesSync(ORPHAN, twoDaysAgo, twoDaysAgo);
    const report = await orphanedUploads('report');
    expect(report.folders[env.UPLOAD_DIR_USERS]!.orphaned).toContain(path.basename(ORPHAN));
    expect(existsSync(ORPHAN)).toBe(true);
    const moved = await orphanedUploads('quarantine');
    expect(moved.folders[env.UPLOAD_DIR_USERS]!.moved).toBeGreaterThanOrEqual(1);
    expect(existsSync(ORPHAN)).toBe(false);
  });

  it('admin endpoints: schedule, runs and manual run (super admin only)', async () => {
    const superAdmin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    const admin = (await issueTokens({ type: 'admin', id: 2, role: 'admin' })).accessToken;
    expect((await request(app).get('/api/v1/admin/jobs').set('Authorization', `Bearer ${admin}`)).status).toBe(403);
    const list = await request(app)
      .get('/api/v1/admin/jobs?job=digit-draws')
      .set('Authorization', `Bearer ${superAdmin}`);
    expect(list.status).toBe(200);
    expect(list.body.data.jobs.map((j: { name: string }) => j.name)).toEqual([
      'digit-draws',
      'kubera-draws',
      'earnings-reset',
      'cleanup',
    ]);
    expect(list.body.data.runs.length).toBeGreaterThan(0);

    const run = await request(app)
      .post('/api/v1/admin/jobs/kubera-draws/run')
      .set('Authorization', `Bearer ${superAdmin}`)
      .send({ date: DAY, mode: 'shadow' });
    expect(run.status).toBe(200);
    expect(run.body.data).toMatchObject({ job: 'kubera-draws', mode: 'shadow', status: 'succeeded' });
    const unknown = await request(app)
      .post('/api/v1/admin/jobs/nope/run')
      .set('Authorization', `Bearer ${superAdmin}`)
      .send({});
    expect(unknown.status).toBe(422);
  });
});
