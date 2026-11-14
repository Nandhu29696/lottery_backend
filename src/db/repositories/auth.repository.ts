import { exec, type Executor } from '../executor.js';
import type { ApiOtpCodesRow, ApiRefreshTokensRow } from '../schema.generated.js';

/** api_otp_codes, api_refresh_tokens (Node-owned). Times are IST strings from the app clock. */

export const otpCodesRepository = {
  async create(
    data: Pick<ApiOtpCodesRow, 'mobile' | 'purpose' | 'code_hash' | 'max_attempts' | 'expires_at' | 'created_at'> & {
      ip: string | null;
    },
    trx?: Executor,
  ): Promise<number> {
    const [id] = await exec(trx)('api_otp_codes').insert(data);
    return Number(id);
  },

  /** Most recent code issued to a mobile (any purpose). */
  findLatest(mobile: string, trx?: Executor): Promise<ApiOtpCodesRow | undefined> {
    return exec(trx)<ApiOtpCodesRow>('api_otp_codes').where('mobile', mobile).orderBy('id', 'desc').first();
  },

  /** Latest code that is still usable (not consumed). Locked so parallel verifies cannot both succeed. */
  findLatestOpenForUpdate(mobile: string, trx: Executor): Promise<ApiOtpCodesRow | undefined> {
    return trx<ApiOtpCodesRow>('api_otp_codes')
      .where('mobile', mobile)
      .whereNull('consumed_at')
      .orderBy('id', 'desc')
      .forUpdate()
      .first();
  },

  incrementAttempts(id: number | string, trx: Executor): Promise<number> {
    return trx('api_otp_codes')
      .where('id', id)
      .update({ attempts: trx.raw('attempts + 1') });
  },

  markConsumed(id: number | string, at: string, trx: Executor): Promise<number> {
    return trx('api_otp_codes').where('id', id).whereNull('consumed_at').update({ consumed_at: at });
  },

  /** Retires every open code of a mobile (used when a new code is issued). */
  consumeAllOpen(mobile: string, at: string, trx?: Executor): Promise<number> {
    return exec(trx)('api_otp_codes').where('mobile', mobile).whereNull('consumed_at').update({ consumed_at: at });
  },

  async countSince(mobile: string, since: string, trx?: Executor): Promise<number> {
    const row = (await exec(trx)('api_otp_codes')
      .count({ n: '*' })
      .where('mobile', mobile)
      .where('created_at', '>=', since)
      .first()) as { n: number | string } | undefined;
    return Number(row?.n ?? 0);
  },
};

export const refreshTokensRepository = {
  async create(
    data: Pick<
      ApiRefreshTokensRow,
      'token_hash' | 'subject_type' | 'subject_id' | 'device_id' | 'user_agent' | 'ip' | 'expires_at' | 'created_at'
    >,
    trx?: Executor,
  ): Promise<number> {
    const [id] = await exec(trx)('api_refresh_tokens').insert(data);
    return Number(id);
  },

  findByHashForUpdate(tokenHash: string, trx: Executor): Promise<ApiRefreshTokensRow | undefined> {
    return trx<ApiRefreshTokensRow>('api_refresh_tokens').where('token_hash', tokenHash).forUpdate().first();
  },

  findByHash(tokenHash: string, trx?: Executor): Promise<ApiRefreshTokensRow | undefined> {
    return exec(trx)<ApiRefreshTokensRow>('api_refresh_tokens').where('token_hash', tokenHash).first();
  },

  revoke(id: number | string, at: string, replacedBy: number | string | null, trx: Executor): Promise<number> {
    return trx('api_refresh_tokens')
      .where('id', id)
      .whereNull('revoked_at')
      .update({ revoked_at: at, replaced_by: replacedBy });
  },

  /** Revokes every active token of a subject (logout everywhere / token theft response). */
  revokeAllForSubject(subjectType: string, subjectId: string, at: string, trx?: Executor): Promise<number> {
    return exec(trx)('api_refresh_tokens')
      .where({ subject_type: subjectType, subject_id: subjectId })
      .whereNull('revoked_at')
      .update({ revoked_at: at });
  },
};
