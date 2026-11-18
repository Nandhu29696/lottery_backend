import { createHash, randomBytes } from 'node:crypto';
import { errors as joseErrors, jwtVerify, SignJWT } from 'jose';
import { AppError, unauthorized } from '../../common/errors.js';
import { currentDateTime, dateTimeIn } from '../../common/time.js';
import { env } from '../../config/env.js';
import { refreshTokensRepository } from '../../db/repositories/auth.repository.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import { getContext } from '../../logging/context.js';

/**
 * Access token: short-lived JWT (HS256) — stateless, so thousands of logged-in
 * users cost nothing on the server. Refresh token: random opaque string, stored
 * only as SHA-256, rotated on every use. Re-use of a rotated token revokes all
 * sessions of that subject (stolen-token detection).
 */

/** `staff` = manager / finance accounts in api_staff_users (phase A1); `shop` = shop counters (plan P4, api_shops). */
export type SubjectType = 'customer' | 'agent' | 'admin' | 'staff' | 'shop';
/** Coarse role carried in the token. Admin panel access is decided by permissions (modules/access). */
export type Role = 'customer' | 'agent' | 'admin' | 'super_admin' | 'staff' | 'shop';

export interface Principal {
  type: SubjectType;
  id: number;
  role: Role;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  refreshExpiresIn: number;
}

const accessKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

/** "15m" / "1h" / "30d" -> seconds */
export function durationToSeconds(value: string): number {
  const match = /^(\d+)([smhd])$/.exec(value);
  if (!match) throw new Error(`Invalid duration: ${value}`);
  const units = { s: 1, m: 60, h: 3600, d: 86400 } as const;
  return Number(match[1]) * units[match[2] as keyof typeof units];
}

const ACCESS_TTL = durationToSeconds(env.JWT_ACCESS_EXPIRES_IN);
const REFRESH_TTL = durationToSeconds(env.JWT_REFRESH_EXPIRES_IN);

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

async function signAccessToken(principal: Principal): Promise<string> {
  return new SignJWT({ typ: principal.type, role: principal.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(principal.id))
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL}s`)
    .sign(accessKey);
}

export async function verifyAccessToken(token: string): Promise<Principal> {
  try {
    const { payload } = await jwtVerify(token, accessKey, {
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      algorithms: ['HS256'],
    });
    const id = Number(payload.sub);
    const type = payload.typ as SubjectType;
    const role = payload.role as Role;
    if (!Number.isInteger(id) || !type || !role) throw unauthorized('Invalid token');
    return { type, id, role };
  } catch (error) {
    if (error instanceof joseErrors.JWTExpired) throw new AppError(401, 'TOKEN_EXPIRED', 'Access token has expired');
    if (error instanceof AppError) throw error;
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid access token');
  }
}

/** Creates a new session (refresh token row) and returns both tokens. */
export async function issueTokens(principal: Principal, deviceId?: string | null): Promise<TokenPair> {
  const refreshToken = randomBytes(48).toString('base64url');
  const context = getContext();
  await refreshTokensRepository.create({
    token_hash: hashToken(refreshToken),
    subject_type: principal.type,
    subject_id: String(principal.id),
    device_id: deviceId ?? null,
    user_agent: null,
    ip: context?.ip ?? null,
    expires_at: dateTimeIn(REFRESH_TTL),
    created_at: currentDateTime(),
  });
  return {
    accessToken: await signAccessToken(principal),
    refreshToken,
    tokenType: 'Bearer',
    expiresIn: ACCESS_TTL,
    refreshExpiresIn: REFRESH_TTL,
  };
}

/**
 * Exchanges a refresh token for a new pair. `resolvePrincipal` re-reads the
 * subject so a blocked agent / deleted user cannot keep refreshing.
 */
export async function rotateRefreshToken(
  refreshToken: string,
  resolvePrincipal: (type: SubjectType, id: number) => Promise<Principal | null>,
  /** Web panel (phase A9): a token not renewed for this long is refused, even before its expiry. */
  maxIdleSeconds?: number,
): Promise<TokenPair> {
  const tokenHash = hashToken(refreshToken);
  const now = currentDateTime();
  const idleSince = maxIdleSeconds ? dateTimeIn(-maxIdleSeconds) : null;

  const result = await withTransaction(
    async (trx) => {
      const row = await refreshTokensRepository.findByHashForUpdate(tokenHash, trx);
      if (!row) return { kind: 'invalid' as const };
      if (row.revoked_at) {
        // A rotated token was presented again: assume theft, end every session of the subject.
        await refreshTokensRepository.revokeAllForSubject(row.subject_type, row.subject_id, now, trx);
        return { kind: 'reused' as const, row };
      }
      if (row.expires_at < now) return { kind: 'expired' as const };
      if (idleSince && row.created_at < idleSince) {
        await refreshTokensRepository.revoke(row.id, now, null, trx);
        return { kind: 'expired' as const };
      }

      const principal = await resolvePrincipal(row.subject_type as SubjectType, Number(row.subject_id));
      if (!principal) {
        await refreshTokensRepository.revoke(row.id, now, null, trx);
        return { kind: 'inactive' as const };
      }

      const nextToken = randomBytes(48).toString('base64url');
      const nextId = await refreshTokensRepository.create(
        {
          token_hash: hashToken(nextToken),
          subject_type: row.subject_type,
          subject_id: row.subject_id,
          device_id: row.device_id,
          user_agent: row.user_agent,
          ip: getContext()?.ip ?? null,
          expires_at: dateTimeIn(REFRESH_TTL),
          created_at: now,
        },
        trx,
      );
      await refreshTokensRepository.revoke(row.id, now, nextId, trx);
      return { kind: 'ok' as const, principal, nextToken };
    },
    { label: 'auth.refresh' },
  );

  switch (result.kind) {
    case 'ok':
      logActivity({ action: 'auth.token.refresh', actor: { type: result.principal.type, id: result.principal.id } });
      return {
        accessToken: await signAccessToken(result.principal),
        refreshToken: result.nextToken,
        tokenType: 'Bearer',
        expiresIn: ACCESS_TTL,
        refreshExpiresIn: REFRESH_TTL,
      };
    case 'reused':
      logActivity({
        action: 'auth.token.reuse_detected',
        status: 'failure',
        actor: { type: result.row.subject_type, id: result.row.subject_id },
        message: 'rotated refresh token reused - all sessions revoked',
      });
      throw new AppError(401, 'TOKEN_REUSED', 'Session is no longer valid, please log in again');
    case 'expired':
      throw new AppError(401, 'TOKEN_EXPIRED', 'Session has expired, please log in again');
    case 'inactive':
      throw new AppError(401, 'ACCOUNT_INACTIVE', 'Account is not active');
    default:
      throw new AppError(401, 'INVALID_TOKEN', 'Invalid refresh token');
  }
}

/** Logout: revokes one refresh token (idempotent). */
export async function revokeRefreshToken(refreshToken: string): Promise<void> {
  await withTransaction(async (trx) => {
    const row = await refreshTokensRepository.findByHashForUpdate(hashToken(refreshToken), trx);
    if (row && !row.revoked_at) {
      await refreshTokensRepository.revoke(row.id, currentDateTime(), null, trx);
      logActivity({ action: 'auth.logout', actor: { type: row.subject_type, id: row.subject_id } });
    }
  });
}
