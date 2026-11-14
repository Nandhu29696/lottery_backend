import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../common/errors.js';
import { currentDateTime, dateTimeIn, now, parseDateTime } from '../../common/time.js';
import { env, isProduction } from '../../config/env.js';
import { otpCodesRepository } from '../../db/repositories/auth.repository.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import { getContext } from '../../logging/context.js';
import { smsProvider } from './sms.js';

/**
 * Server-side OTP (fixes plan defect D1 for /api/v1): codes are stored only as
 * an HMAC, expire after OTP_TTL_SECONDS, allow OTP_MAX_ATTEMPTS tries and are
 * single-use. Issuing a new code retires the previous open codes of the mobile.
 */

export type OtpPurpose = 'login' | 'signup';

function hashCode(mobile: string, code: string): string {
  return createHmac('sha256', `${env.JWT_REFRESH_SECRET}:otp`).update(`${mobile}:${code}`).digest('hex');
}

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

export function generateCode(length = env.OTP_LENGTH): string {
  return String(randomInt(0, 10 ** length)).padStart(length, '0');
}

export interface IssuedOtp {
  /** Plain code — only returned so the legacy routes can echo it (LEGACY_RETURN_OTP). */
  code: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

export async function issueOtp(mobile: string, purpose: OtpPurpose): Promise<IssuedOtp> {
  const latest = await otpCodesRepository.findLatest(mobile);
  if (latest && env.OTP_RESEND_COOLDOWN_SECONDS > 0) {
    const elapsed = now().diff(parseDateTime(latest.created_at), 'seconds').seconds;
    if (elapsed < env.OTP_RESEND_COOLDOWN_SECONDS) {
      const wait = Math.ceil(env.OTP_RESEND_COOLDOWN_SECONDS - elapsed);
      throw new AppError(
        429,
        'OTP_COOLDOWN',
        `Please wait ${wait} seconds before requesting a new OTP`,
        undefined,
        wait,
      );
    }
  }

  const code = generateCode();
  const issuedAt = currentDateTime();
  await otpCodesRepository.consumeAllOpen(mobile, issuedAt);
  await otpCodesRepository.create({
    mobile,
    purpose,
    code_hash: hashCode(mobile, code),
    max_attempts: env.OTP_MAX_ATTEMPTS,
    expires_at: dateTimeIn(env.OTP_TTL_SECONDS),
    created_at: issuedAt,
    ip: getContext()?.ip ?? null,
  });

  // Side effect outside any transaction; a failed SMS surfaces as 503 so the user can retry.
  try {
    await smsProvider.sendOtp(mobile, code);
  } catch (error) {
    logActivity({ action: `auth.otp.${purpose}.send`, status: 'failure', details: { mobile }, error });
    throw new AppError(503, 'SMS_FAILED', (error as Error).message, undefined, 5);
  }

  logActivity({ action: `auth.otp.${purpose}.send`, details: { mobile, provider: smsProvider.name } });
  return { code, expiresInSeconds: env.OTP_TTL_SECONDS, resendAfterSeconds: env.OTP_RESEND_COOLDOWN_SECONDS };
}

/**
 * Verifies and consumes the latest open code for `mobile`.
 * Throws 401 INVALID_OTP / OTP_EXPIRED / OTP_LOCKED; never reveals which part was wrong beyond that.
 */
export async function verifyOtp(mobile: string, code: string): Promise<void> {
  const bypass = !isProduction && env.OTP_DEV_BYPASS_CODE !== '' && code === env.OTP_DEV_BYPASS_CODE;

  const outcome = await withTransaction(
    async (trx) => {
      const otp = await otpCodesRepository.findLatestOpenForUpdate(mobile, trx);
      if (!otp) return bypass ? 'ok' : 'missing';

      const at = currentDateTime();
      if (bypass) {
        await otpCodesRepository.markConsumed(otp.id, at, trx);
        return 'ok';
      }
      if (otp.expires_at < at) return 'expired';
      if (otp.attempts >= otp.max_attempts) return 'locked';

      if (!sameHash(otp.code_hash, hashCode(mobile, code))) {
        await otpCodesRepository.incrementAttempts(otp.id, trx);
        // Commit the attempt even though the verify fails.
        return otp.attempts + 1 >= otp.max_attempts ? 'locked' : 'invalid';
      }
      await otpCodesRepository.markConsumed(otp.id, at, trx);
      return 'ok';
    },
    { label: 'auth.otp.verify' },
  );

  if (outcome === 'ok') {
    logActivity({ action: 'auth.otp.verify', details: { mobile, bypass } });
    return;
  }

  logActivity({ action: 'auth.otp.verify', status: 'failure', details: { mobile, reason: outcome } });
  const messages = {
    missing: ['INVALID_OTP', 'Invalid OTP'],
    invalid: ['INVALID_OTP', 'Invalid OTP'],
    expired: ['OTP_EXPIRED', 'OTP has expired, please request a new one'],
    locked: ['OTP_LOCKED', 'Too many wrong attempts, please request a new OTP'],
  } as const;
  const [errorCode, message] = messages[outcome];
  throw new AppError(401, errorCode, message);
}
