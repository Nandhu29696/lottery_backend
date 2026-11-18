import { addDays } from '../common/time.js';
import { env } from '../config/env.js';
import { db } from '../db/knex.js';
import { withTransaction } from '../db/transaction.js';
import { invalidateCatalogue } from '../modules/admin/admin-common.js';
import { checkDigitDraws, checkKuberaDraws, generateDigitDraws, generateKuberaDraws, } from '../modules/schedule/draw-generator.js';
import { cleanupTables, orphanedUploads } from './cleanup.js';
export const JOB_NAMES = ['digit-draws', 'kubera-draws', 'earnings-reset', 'cleanup'];
const minutesLeftInDay = (time) => 24 * 60 - 1 - (Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));
export const JOBS = {
    'digit-draws': {
        name: 'digit-draws',
        description: 'Create the digit draws of the day from the draw templates',
        time: env.JOB_DIGIT_DRAWS_TIME,
        graceMinutes: minutesLeftInDay(env.JOB_DIGIT_DRAWS_TIME),
        async run({ date, mode }) {
            if (mode === 'live') {
                const result = await withTransaction((trx) => generateDigitDraws(date, trx));
                if (result.created)
                    invalidateCatalogue();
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
                if (results.some((r) => r.created))
                    invalidateCatalogue();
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
            const before = (await db('admin').select('id', 'Earned_amount').orderBy('id'));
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
//# sourceMappingURL=definitions.js.map