import { exec } from '../executor.js';
/** api_otp_codes, api_refresh_tokens (Node-owned). Times are IST strings from the app clock. */
export const otpCodesRepository = {
    async create(data, trx) {
        const [id] = await exec(trx)('api_otp_codes').insert(data);
        return Number(id);
    },
    /** Most recent code issued to a mobile (any purpose). */
    findLatest(mobile, trx) {
        return exec(trx)('api_otp_codes').where('mobile', mobile).orderBy('id', 'desc').first();
    },
    /** Latest code that is still usable (not consumed). Locked so parallel verifies cannot both succeed. */
    findLatestOpenForUpdate(mobile, trx) {
        return trx('api_otp_codes')
            .where('mobile', mobile)
            .whereNull('consumed_at')
            .orderBy('id', 'desc')
            .forUpdate()
            .first();
    },
    incrementAttempts(id, trx) {
        return trx('api_otp_codes')
            .where('id', id)
            .update({ attempts: trx.raw('attempts + 1') });
    },
    markConsumed(id, at, trx) {
        return trx('api_otp_codes').where('id', id).whereNull('consumed_at').update({ consumed_at: at });
    },
    /** Retires every open code of a mobile (used when a new code is issued). */
    consumeAllOpen(mobile, at, trx) {
        return exec(trx)('api_otp_codes').where('mobile', mobile).whereNull('consumed_at').update({ consumed_at: at });
    },
    async countSince(mobile, since, trx) {
        const row = (await exec(trx)('api_otp_codes')
            .count({ n: '*' })
            .where('mobile', mobile)
            .where('created_at', '>=', since)
            .first());
        return Number(row?.n ?? 0);
    },
};
export const refreshTokensRepository = {
    async create(data, trx) {
        const [id] = await exec(trx)('api_refresh_tokens').insert(data);
        return Number(id);
    },
    findByHashForUpdate(tokenHash, trx) {
        return trx('api_refresh_tokens').where('token_hash', tokenHash).forUpdate().first();
    },
    findByHash(tokenHash, trx) {
        return exec(trx)('api_refresh_tokens').where('token_hash', tokenHash).first();
    },
    revoke(id, at, replacedBy, trx) {
        return trx('api_refresh_tokens')
            .where('id', id)
            .whereNull('revoked_at')
            .update({ revoked_at: at, replaced_by: replacedBy });
    },
    /** Revokes every active token of a subject (logout everywhere / token theft response). */
    revokeAllForSubject(subjectType, subjectId, at, trx) {
        return exec(trx)('api_refresh_tokens')
            .where({ subject_type: subjectType, subject_id: subjectId })
            .whereNull('revoked_at')
            .update({ revoked_at: at });
    },
};
//# sourceMappingURL=auth.repository.js.map