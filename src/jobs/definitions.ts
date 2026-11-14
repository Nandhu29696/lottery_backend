import { addDays } from '../common/time.js';
import { env } from '../config/env.js';
import { db } from '../db/knex.js';
import { withTransaction } from '../db/transaction.js';
import { invalidateCatalogue } from '../modules/admin/admin-common.js';
import {
  checkDigitDraws,
  checkKuberaDraws,
  generateDigitDraws,
  generateKuberaDraws,
} from '../modules/schedule/draw-generator.js';
import { cleanupTables, orphanedUploads } from './cleanup.js';

/**
 * The daily jobs (PHP cron URLs → Node worker):
 *   digit-draws      00:05  Auth::add_digit_newgame   draws of today (tomorrow when the window crosses midnight)
 *   kubera-draws     19:40  Auth::add_kubera_newgame  the 21 Kubera draws of tomorrow
 *   earnings-reset   00:05  Auth::reset_admin_earned  admin.Earned_amount = 0
 *   cleanup          03:30  (new)                     expired api_* rows, orphaned upload report
 *
 * shadow mode: nothing is written; the job checks what PHP's cron produced and
 * fails when it differs (missing or duplicated draws), so the switch-over can be
 * made only after several clean days. live mode: Node does the work itself.
 */

export type JobMode = 'shadow' | 'live';
export interface JobContext {
  /** IST date the run is for (the day the PHP cron would have run). */
  date: string;
  mode: JobMode;
}
export interface JobOutcome {
  details: Record<string, unknown>;
  /** Set when the run found a problem: the run is recorded as failed and retried. */
  problem?: string;
}
export interface JobDefinition {
  name: JobName;
  description: string;
  /** IST "HH:MM". */
  time: string;
  /** How long after `time` a missed run may still start (worker down, retries). */
  graceMinutes: number;
  run(context: JobContext): Promise<JobOutcome>;
}

export const JOB_NAMES = ['digit-draws', 'kubera-draws', 'earnings-reset', 'cleanup'] as const;
export type JobName = (typeof JOB_NAMES)[number];

const minutesLeftInDay = (time: string) => 24 * 60 - 1 - (Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));

export const JOBS: Record<JobName, JobDefinition> = {
  'digit-draws': {
    name: 'digit-draws',
    description: 'Create the digit draws of the day from the draw templates',
    time: env.JOB_DIGIT_DRAWS_TIME,
    graceMinutes: minutesLeftInDay(env.JOB_DIGIT_DRAWS_TIME),
    async run({ date, mode }) {
      if (mode === 'live') {
        const result = await withTransaction((trx) => generateDigitDraws(date, trx));
        if (result.created) invalidateCatalogue();
        return { details: result };
      }
      const check = await checkDigitDraws(date, db);
      const problems = check.missing.length + check.duplicated.length;
      return {
        details: check,
        problem: problems
          ? `${check.missing.length} expected draw(s) missing, ${check.duplicated.length} duplicated`
          : undefined,
      };
    },
  },
  'kubera-draws': {
    name: 'kubera-draws',
    description: 'Create the 21 Kubera draws of the next day',
    time: env.JOB_KUBERA_DRAWS_TIME,
    graceMinutes: minutesLeftInDay(env.JOB_KUBERA_DRAWS_TIME),
    async run({ date, mode }) {
      const drawDate = addDays(date, 1);
      if (mode === 'live') {
        const results = await withTransaction((trx) => generateKuberaDraws(drawDate, 'all', trx));
        if (results.some((r) => r.created)) invalidateCatalogue();
        return { details: { drawDate, results } };
      }
      const check = await checkKuberaDraws(drawDate, db);
      return {
        details: { drawDate, ...check },
        problem: check.problems.length
          ? `${check.problems.length} Kubera sub-category(ies) differ from the 21 slots`
          : undefined,
      };
    },
  },
  'earnings-reset': {
    name: 'earnings-reset',
    description: "Reset the admin's earnings of the day (admin.Earned_amount = 0)",
    time: env.JOB_EARNINGS_RESET_TIME,
    graceMinutes: env.JOB_EARNINGS_RESET_GRACE_MINUTES,
    async run({ mode }) {
      const before = (await db('admin').select('id', 'Earned_amount').orderBy('id')) as {
        id: number;
        Earned_amount: string;
      }[];
      if (mode === 'live') {
        // PHP: $this->db->set('Earned_amount', 0.00)->update('admin') — every admin row
        const updated = await db('admin').update({ Earned_amount: '0' });
        return { details: { before, updated } };
      }
      return { details: { before, note: 'shadow mode: not reset (PHP cron does it)' } };
    },
  },
  cleanup: {
    name: 'cleanup',
    description: 'Delete expired OTP / token / idempotency rows; report orphaned upload files',
    time: env.JOB_CLEANUP_TIME,
    graceMinutes: minutesLeftInDay(env.JOB_CLEANUP_TIME),
    // Node-owned housekeeping: runs the same way in shadow and live mode.
    async run() {
      const tables = await cleanupTables();
      const uploads = await orphanedUploads();
      return { details: { deleted: tables, uploads } };
    },
  },
};
