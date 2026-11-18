import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { createClient } from 'redis';
import { AppError } from '../common/errors.js';
import { env } from '../config/env.js';
import { logger } from '../logging/logger.js';
import { metrics } from '../observability/metrics.js';
let redis;
function redisClient() {
    if (!redis) {
        redis = createClient({
            url: env.REDIS_URL,
            // Never queue commands while disconnected: the limiter must fail open at once, not hang requests.
            disableOfflineQueue: true,
            socket: { connectTimeout: 2000, reconnectStrategy: (retries) => Math.min(retries * 200, 5000) },
        });
        redis.on('error', (error) => logger.warn({ err: error }, 'rate-limit redis error'));
        redis.connect().catch((error) => logger.error({ err: error }, 'rate-limit redis connect failed'));
    }
    return redis;
}
/** Closes the Redis connection (graceful shutdown). */
export async function closeRateLimitStore() {
    const client = redis;
    redis = undefined;
    if (!client)
        return;
    // quit() waits for the server, which may be gone: close the socket at once when not ready.
    if (client.isReady)
        await client.quit().catch(() => undefined);
    else
        client.destroy();
}
function store(name) {
    if (env.RATE_LIMIT_STORE !== 'redis')
        return undefined; // express-rate-limit MemoryStore
    return new RedisStore({
        prefix: `chakra:rl:${name}:`,
        sendCommand: (...args) => redisClient().sendCommand(args),
    });
}
const windowMs = env.RATE_LIMIT_WINDOW_SECONDS * 1000;
const perProcess = (limit) => env.RATE_LIMIT_STORE === 'memory' ? Math.max(1, Math.ceil(limit / env.RATE_LIMIT_PROCESSES)) : limit;
function limiter(name, limit, code, key, extra = {}) {
    return rateLimit({
        windowMs,
        limit: perProcess(limit),
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        keyGenerator: key,
        store: store(name),
        passOnStoreError: true,
        handler: (_req, _res, next) => {
            metrics.rateLimited.inc({ limiter: name });
            next(new AppError(429, code, 'Too many requests, please slow down', undefined, env.RATE_LIMIT_WINDOW_SECONDS));
        },
        ...extra,
    });
}
const ip = (req) => ipKeyGenerator(req.ip ?? 'unknown');
const field = (req, ...names) => {
    const sources = [req.body, req.query];
    for (const source of sources)
        for (const name of names)
            if (source?.[name] !== undefined)
                return String(source[name]);
    return '';
};
const mobileOf = (req) => field(req, 'mobile', 'mobile_number', 'mobileNo');
/**
 * The customer behind a request: the token's subject on v1; on legacy routes the
 * user id the app sends (untrusted, D2 — the per-IP global limit still applies).
 */
const customerKey = (req) => {
    if (req.principal)
        return `${req.principal.type}:${req.principal.id}`;
    const userId = field(req, 'user_id', 'userId');
    return userId ? `legacy:${userId}` : `ip:${ip(req)}`;
};
/** Whole API, per IP (generous). */
export const globalLimiter = limiter('global', env.RATE_LIMIT_GLOBAL_MAX, 'RATE_LIMITED', ip, {
    skip: (req) => req.path === '/health' || req.path === '/ready' || req.path === '/metrics',
});
/** OTP sending: per IP + mobile, so one device cannot SMS-bomb a number. */
export const otpLimiter = limiter('otp', env.RATE_LIMIT_OTP_MAX, 'OTP_RATE_LIMITED', (req) => `${ip(req)}|${mobileOf(req)}`);
/** Password / OTP verification attempts, per IP. */
export const loginLimiter = limiter('login', env.RATE_LIMIT_LOGIN_MAX, 'LOGIN_RATE_LIMITED', ip);
/**
 * Phase A9: failed panel sign-ins per username (admins, staff and agents share one form),
 * whatever the IP — so guessing one account's password from many addresses stays slow.
 * Only failures count; the account is blocked for the window, then free again.
 */
const ACCOUNT_WINDOW_SECONDS = 15 * 60;
export const loginAccountLimiter = limiter('login-account', env.RATE_LIMIT_LOGIN_ACCOUNT_MAX, 'LOGIN_RATE_LIMITED', (req) => `user:${field(req, 'username').trim().toLowerCase() || ip(req)}`, {
    windowMs: ACCOUNT_WINDOW_SECONDS * 1000,
    skipSuccessfulRequests: true,
    handler: (_req, _res, next) => {
        metrics.rateLimited.inc({ limiter: 'login-account' });
        next(new AppError(429, 'LOGIN_RATE_LIMITED', 'Too many failed sign-ins for this account, try again later', undefined, ACCOUNT_WINDOW_SECONDS));
    },
});
/**
 * Token refreshes, per IP. A refresh token (48 random bytes) cannot be guessed, so this
 * only stops floods; it must not share the strict login budget, because the web panel
 * refreshes on every page load and many people share one office or mobile-carrier IP.
 */
export const refreshLimiter = limiter('refresh', env.RATE_LIMIT_REFRESH_MAX, 'RATE_LIMITED', ip);
/** Ticket purchases per customer (normal play is far below; stops scripted floods). */
export const purchaseLimiter = limiter('purchase', env.RATE_LIMIT_PURCHASE_MAX, 'PURCHASE_RATE_LIMITED', customerKey);
/** Deposit and withdrawal requests per customer. */
export const walletLimiter = limiter('wallet', env.RATE_LIMIT_WALLET_MAX, 'WALLET_RATE_LIMITED', customerKey);
//# sourceMappingURL=rate-limit.js.map