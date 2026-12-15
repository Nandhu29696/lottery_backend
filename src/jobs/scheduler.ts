import { randomBytes } from 'node:crypto';
import { currentDateTime, currentTime, dateTimeIn, now, today } from '../common/time.js';
import { env } from '../config/env.js';
import { jobRunsRepository } from '../db/repositories/system.repository.js';
import { logActivity } from '../logging/activity.js';
import { loggers } from '../logging/logger.js';
import { metrics } from '../observability/metrics.js';
import { autoDeclareDue, type AutoDeclareReport } from '../modules/results/auto-results.service.js';
import { JOBS, JOB_NAMES, type JobDefinition, type JobMode, type JobName } from './definitions.js';

/**
 * Runs the daily jobs from ONE worker process (src/worker.ts).
 *
 * Every tick (JOBS_TICK_SECONDS) each job whose IST time has passed today, and is
 * still inside its grace window, is claimed in api_job_runs (unique job + date) —
 * so it runs once per day even if several workers are started by mistake, and a
 * worker that was down at the scheduled minute catches up when it comes back.
 * A failed run is retried every RETRY_MINUTES while inside the grace window; a run
 * left "running" by a crashed process is taken over after STALE_MINUTES.
 * Every tick also declares the due draws of lotteries with automatic results on.
 */

const log = loggers.job;
export const RETRY_MINUTES = 15;
export const STALE_MINUTES = 30;

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Jobs due now (scheduled time passed today, grace window not over). */
export function dueJobs(time = currentTime()): JobDefinition[] {
  const minute = toMinutes(time);
  return JOB_NAMES.map((name) => JOBS[name]).filter((job) => {
    const late = minute - toMinutes(job.time);
    return late >= 0 && late <= job.graceMinutes;
  });
}

export interface RunReport {
  job: JobName;
  runKey: string;
  mode: JobMode;
  status: 'succeeded' | 'failed' | 'not-claimed';
  runId?: number;
  details?: Record<string, unknown>;
  error?: string;
  durationMs?: number;
}

async function execute(
  job: JobDefinition,
  runId: number,
  runKey: string,
  date: string,
  mode: JobMode,
): Promise<RunReport> {
  const started = Date.now();
  try {
    const outcome = await job.run({ date, mode });
    const status = outcome.problem ? 'failed' : 'succeeded';
    metrics.jobRuns.inc({ job: job.name, mode, status });
    await jobRunsRepository.finish(runId, status, { mode, ...outcome.details }, outcome.problem);
    const report: RunReport = {
      job: job.name,
      runKey,
      mode,
      status,
      runId,
      details: outcome.details,
      error: outcome.problem,
      durationMs: Date.now() - started,
    };
    log[status === 'failed' ? 'warn' : 'info']({ ...report }, `job ${job.name} ${status}`);
    logActivity({
      action: `job.${job.name}`,
      status: status === 'failed' ? 'failure' : 'success',
      actor: { type: 'system', id: 'worker' },
      message: outcome.problem,
      details: { runKey, mode, durationMs: report.durationMs },
    });
    return report;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    metrics.jobRuns.inc({ job: job.name, mode, status: 'crashed' });
    await jobRunsRepository.finish(runId, 'failed', { mode }, message).catch(() => undefined);
    log.error({ err: error, job: job.name, runKey, mode }, `job ${job.name} crashed`);
    logActivity({ action: `job.${job.name}`, status: 'failure', actor: { type: 'system', id: 'worker' }, error });
    return { job: job.name, runKey, mode, status: 'failed', runId, error: message, durationMs: Date.now() - started };
  }
}

/** Claims (or retries) today's run of a job and executes it. */
export async function runScheduled(job: JobDefinition, mode: JobMode): Promise<RunReport> {
  const date = today();
  const runId =
    (await jobRunsRepository.claim(job.name, date)) ??
    (await jobRunsRepository.reclaim(job.name, date, dateTimeIn(-RETRY_MINUTES * 60), dateTimeIn(-STALE_MINUTES * 60)));
  if (!runId) return { job: job.name, runKey: date, mode, status: 'not-claimed' };
  return execute(job, runId, date, date, mode);
}

/** Admin "run now": a separate run record (key manual-…), for any date. */
export async function runManually(name: JobName, date: string, mode: JobMode): Promise<RunReport> {
  const job = JOBS[name];
  const runKey = `manual-${now().toFormat('yyyyMMddHHmmss')}-${randomBytes(3).toString('hex')}`;
  const runId = await jobRunsRepository.claim(job.name, runKey);
  if (!runId) throw new Error('could not record the manual run');
  return execute(job, runId, runKey, date, mode);
}

export class Scheduler {
  private timer: NodeJS.Timeout | undefined;
  private current: Promise<void> | undefined;

  constructor(private readonly mode: JobMode) {}

  start(): void {
    log.info(
      { mode: this.mode, tickSeconds: env.JOBS_TICK_SECONDS, jobs: JOB_NAMES.map((n) => `${n}@${JOBS[n].time}`) },
      'scheduler started',
    );
    const tick = () => {
      if (this.current) return; // previous tick still running
      this.current = this.tick()
        .then(() => undefined)
        .finally(() => (this.current = undefined));
    };
    tick();
    this.timer = setInterval(tick, env.JOBS_TICK_SECONDS * 1000);
  }

  /** One pass over the due jobs, one after the other. */
  async tick(): Promise<RunReport[]> {
    const reports: RunReport[] = [];
    for (const job of dueJobs()) {
      try {
        const report = await runScheduled(job, this.mode);
        if (report.status !== 'not-claimed') reports.push(report);
      } catch (error) {
        log.error({ err: error, job: job.name }, 'could not claim job run');
      }
    }
    await this.autoResults();
    return reports;
  }

  /**
   * Owner 2026-12-14: results of the lotteries with automatic results on, once
   * sales have closed and the draw time has passed (opt-in per lottery by a super
   * admin, server-drawn lotteries only; see auto-results.service.ts).
   */
  async autoResults(): Promise<AutoDeclareReport[]> {
    try {
      const reports = await autoDeclareDue();
      for (const r of reports) {
        log[r.status === 'declared' ? 'info' : 'warn']({ ...r }, `automatic result ${r.status}`);
      }
      return reports;
    } catch (error) {
      log.error({ err: error }, 'automatic results check failed');
      return [];
    }
  }

  /** Stops ticking and waits for a running job to finish. */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.current;
    log.info({ at: currentDateTime() }, 'scheduler stopped');
  }
}
