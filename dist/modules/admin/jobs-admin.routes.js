import { Router } from 'express';
import { z } from 'zod';
import { sendOk } from '../../common/response.js';
import { today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { env } from '../../config/env.js';
import { jobRunsRepository } from '../../db/repositories/system.repository.js';
import { JOBS, JOB_NAMES } from '../../jobs/definitions.js';
import { runManually } from '../../jobs/scheduler.js';
import { principalOf } from '../../middleware/auth.js';
import { audit, dateInput, documentRoutes, adminArea } from './admin-common.js';
/** /api/v1/admin/jobs — schedule, recent runs and manual runs of the daily jobs (super admin). */
const jobParam = z.object({ name: z.enum(JOB_NAMES) });
const runsQuery = z.object({
    job: z.enum(JOB_NAMES).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
});
const runBody = z
    .object({
    /** The day the job runs for (default today, IST). digit-draws: the day the PHP cron would run. */
    date: dateInput.optional(),
    /** Default: shadow while JOBS_MODE is off/shadow, live when JOBS_MODE=live. */
    mode: z.enum(['shadow', 'live']).optional(),
})
    .openapi('JobRun');
documentRoutes('Admin: jobs', [
    { method: 'get', path: '/api/v1/admin/jobs', summary: 'Job schedule, mode and recent runs', query: runsQuery },
    {
        method: 'post',
        path: '/api/v1/admin/jobs/{name}/run',
        summary: 'Run a job now (shadow = check only, live = do the work)',
        params: jobParam,
        body: runBody,
    },
]);
export const jobsAdminRouter = Router();
jobsAdminRouter.use('/admin/jobs', ...adminArea);
jobsAdminRouter.get('/admin/jobs', async (req, res) => {
    const query = validate(runsQuery, req.query);
    const runs = await jobRunsRepository.recent(query.limit, query.job);
    sendOk(res, {
        mode: env.JOBS_MODE,
        jobs: JOB_NAMES.map((name) => ({
            name,
            description: JOBS[name].description,
            time: JOBS[name].time,
            graceMinutes: JOBS[name].graceMinutes,
        })),
        runs: runs.map((r) => ({
            id: r.id,
            job: r.job_name,
            runKey: r.run_key,
            status: r.status,
            startedAt: r.started_at,
            finishedAt: r.finished_at,
            error: r.error,
            details: typeof r.details === 'string' ? JSON.parse(r.details) : r.details,
        })),
    });
});
jobsAdminRouter.post('/admin/jobs/:name/run', async (req, res) => {
    const { name } = validate(jobParam, req.params);
    const body = validate(runBody, req.body ?? {});
    const mode = body.mode ?? (env.JOBS_MODE === 'live' ? 'live' : 'shadow');
    const actor = principalOf(req);
    const report = await runManually(name, body.date ?? today(), mode);
    await audit(actor, 'admin.job.run', { type: 'api_job_runs', id: report.runId }, { after: { name, mode, date: body.date, status: report.status } });
    sendOk(res, report);
});
//# sourceMappingURL=jobs-admin.routes.js.map