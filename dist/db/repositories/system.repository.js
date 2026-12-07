import { currentDateTime } from '../../common/time.js';
import { getContext } from '../../logging/context.js';
import { exec } from '../executor.js';
export const auditRepository = {
    /** Writes an audit row; pass the business transaction so the audit commits or rolls back with it. */
    async record(entry, trx) {
        const context = getContext();
        await exec(trx)('api_audit_log').insert({
            actor_type: entry.actorType,
            actor_id: entry.actorId === undefined ? null : String(entry.actorId),
            action: entry.action,
            entity_type: entry.entityType ?? null,
            entity_id: entry.entityId === undefined ? null : String(entry.entityId),
            before_json: entry.before === undefined ? null : JSON.stringify(entry.before),
            after_json: entry.after === undefined ? null : JSON.stringify(entry.after),
            request_id: context?.requestId ?? null,
            ip: context?.ip ?? null,
        });
    },
};
export const jobRunsRepository = {
    /**
     * Claims a run (job + key, e.g. the IST date). Returns the run id, or null when
     * another process already claimed it — guarantees once-per-day jobs across a cluster.
     */
    async claim(jobName, runKey, trx) {
        // INSERT IGNORE: an existing run (the normal case on every scheduler tick after
        // the job ran) inserts nothing and returns id 0, instead of a duplicate-key error
        // that the SQL logger would write as ERROR every tick.
        const [id] = await exec(trx)('api_job_runs')
            .insert({
            job_name: jobName,
            run_key: runKey,
            status: 'running',
            started_at: currentDateTime(),
        })
            .onConflict()
            .ignore();
        return Number(id) > 0 ? Number(id) : null;
    },
    /**
     * Takes over an existing run for a retry: a failed run whose last attempt ended
     * before `failedBefore`, or a run still marked running since before `staleBefore`
     * (its process died). Atomic: only one process can win the UPDATE.
     */
    async reclaim(jobName, runKey, failedBefore, staleBefore) {
        const run = await exec()('api_job_runs').where({ job_name: jobName, run_key: runKey }).first();
        if (!run)
            return null;
        const updated = await exec()('api_job_runs')
            .where('id', run.id)
            .where((q) => q
            .where((f) => f.where('status', 'failed').where('finished_at', '<', failedBefore))
            .orWhere((r) => r.where('status', 'running').where('started_at', '<', staleBefore)))
            .update({ status: 'running', started_at: currentDateTime(), finished_at: null, error: null });
        return updated ? run.id : null;
    },
    async finish(id, status, details, error, trx) {
        await exec(trx)('api_job_runs')
            .where('id', id)
            .update({
            status,
            finished_at: currentDateTime(),
            details: details === undefined ? null : JSON.stringify(details),
            error: error ?? null,
        });
    },
    recent(limit, jobName) {
        const query = exec()('api_job_runs').orderBy('id', 'desc').limit(limit);
        if (jobName)
            query.where('job_name', jobName);
        return query;
    },
};
//# sourceMappingURL=system.repository.js.map