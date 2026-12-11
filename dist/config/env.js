import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
loadDotenv({ quiet: true });
const bool = (fallback) => z.stringbool().default(fallback);
const csv = (fallback) => z
    .string()
    .default(fallback)
    .transform((value) => value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean));
const logLevel = z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);
const schema = z.object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    APP_NAME: z.string().default('chakra-api'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().positive().default(4000),
    TZ: z.string().default('Asia/Kolkata'),
    APP_PUBLIC_URL: z.url().default('http://localhost:4000'),
    API_V1_PREFIX: z.string().default('/api/v1'),
    LEGACY_PREFIX: z.string().default('/chakra/admin/auth'),
    LEGACY_ROUTES_ENABLED: bool(true),
    /**
     * Plan P4 / S5: the installed Sri Chakra shop app's endpoints (base URL …/admin/auth/).
     * On by default for the installed app; set SHOP_LEGACY_ROUTES_ENABLED=false to disable.
     * Like PHP, the app sends no token, so these trust the shop id in the request.
     */
    SHOP_LEGACY_PREFIX: z.string().default('/admin/auth'),
    SHOP_LEGACY_ROUTES_ENABLED: bool(true),
    /** §4 (R1): declaring or correcting a result needs a fresh pre-check (`checkId`). */
    RESULT_PRECHECK_REQUIRED: bool(true),
    /**
     * §7: published results by e-mail and WhatsApp. Secrets only here, never in code.
     * A channel with no settings is shown as "not configured" and sends nothing.
     */
    RESULT_NOTIFICATIONS_ENABLED: bool(false),
    SMTP_HOST: z.string().default(''),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: bool(false),
    SMTP_USER: z.string().default(''),
    SMTP_PASSWORD: z.string().default(''),
    MAIL_FROM: z.string().default(''),
    /** `meta` = WhatsApp Cloud API (graph.facebook.com); `none` = off. */
    WHATSAPP_PROVIDER: z.enum(['none', 'meta']).default('none'),
    WHATSAPP_TOKEN: z.string().default(''),
    WHATSAPP_PHONE_NUMBER_ID: z.string().default(''),
    /** Approved template with two body variables: {{1}} lottery and draw, {{2}} result. */
    WHATSAPP_TEMPLATE: z.string().default(''),
    WHATSAPP_TEMPLATE_LANGUAGE: z.string().default('en'),
    WHATSAPP_API_VERSION: z.string().default('v21.0'),
    CORS_ORIGINS: csv(''),
    TRUST_PROXY: bool(false),
    DB_HOST: z.string().min(1),
    DB_PORT: z.coerce.number().int().positive().default(3306),
    DB_NAME: z.string().min(1),
    DB_USER: z.string().min(1),
    DB_PASSWORD: z.string().default(''),
    DB_CHARSET: z.string().default('utf8mb4'),
    DB_TIMEZONE: z.string().default('+05:30'),
    DB_SQL_MODE: z.string().default('NO_ENGINE_SUBSTITUTION'),
    DB_DATE_STRINGS: bool(true),
    DB_DECIMAL_AS_STRING: bool(true),
    DB_POOL_MIN: z.coerce.number().int().min(0).default(0),
    DB_POOL_MAX: z.coerce.number().int().positive().default(10),
    /** Purchase transactions running at once per process (default: half the pool, so reads always get a connection). */
    DB_WRITE_CONCURRENCY: z.coerce.number().int().positive().optional(),
    /** How long a purchase may wait for a write slot before 503 SERVICE_BUSY. */
    DB_WRITE_QUEUE_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
    DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
    DB_ACQUIRE_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),
    DB_TX_MAX_RETRIES: z.coerce.number().int().min(0).max(10).default(3),
    CACHE_ENABLED: bool(true),
    CACHE_DEFAULT_TTL_SECONDS: z.coerce.number().int().min(0).default(15),
    CACHE_MAX_ENTRIES: z.coerce.number().int().positive().default(1000),
    SERVER_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
    SERVER_KEEP_ALIVE_TIMEOUT_MS: z.coerce.number().int().positive().default(65000),
    JSON_BODY_LIMIT: z.string().default('1mb'),
    DB_SSL: bool(false),
    DB_MIGRATIONS_TABLE: z.string().default('api_knex_migrations'),
    DB_OWN_TABLE_PREFIX: z.string().default('api_'),
    LOG_LEVEL: logLevel.default('info'),
    LOG_FILE_LEVEL: logLevel.default('debug'),
    LOG_DIR: z.string().default('./logs'),
    LOG_TO_CONSOLE: bool(true),
    LOG_TO_FILE: bool(true),
    LOG_PRETTY: bool(false),
    LOG_ROTATE_FREQUENCY: z.enum(['daily', 'hourly']).default('daily'),
    LOG_ROTATE_MAX_SIZE: z.string().default('50m'),
    LOG_RETENTION_FILES: z.coerce.number().int().positive().default(30),
    LOG_HTTP_ENABLED: bool(true),
    LOG_HTTP_BODY: bool(true),
    LOG_HTTP_RESPONSE_BODY: bool(false),
    LOG_HTTP_BODY_MAX_CHARS: z.coerce.number().int().positive().default(2000),
    LOG_HTTP_IGNORE_PATHS: csv('/health'),
    LOG_SQL_ENABLED: bool(true),
    LOG_SQL_BINDINGS: bool(true),
    LOG_SQL_SLOW_MS: z.coerce.number().int().min(0).default(500),
    LOG_ACTIVITY_ENABLED: bool(true),
    API_DOCS_ENABLED: bool(false),
    /** Admin / agent web panel (admin-ui, ADMIN_PANEL_PLAN.md A3): served at / from this folder when it exists. */
    ADMIN_UI_ENABLED: bool(true),
    ADMIN_UI_DIR: z.string().default('./admin-ui/dist'),
    /** Extra hosts the panel may show images from (old PHP banners link to the live site), comma separated origins. */
    ADMIN_UI_IMAGE_ORIGINS: csv(''),
    /** Minutes without activity before the web panel signs the user out. */
    ADMIN_UI_IDLE_MINUTES: z.coerce.number().int().min(1).max(720).default(30),
    ADMIN_EARNINGS_ACCOUNT_ID: z.coerce.number().int().positive().default(1),
    /** Plan P2: share of sales a prize table may pay back on average (percent; decision D2). */
    PAYBACK_TARGET_PERCENT: z.coerce.number().min(1).max(100).default(70),
    /** Optional per-game targets, e.g. "4D=65,KUBERA=70" (games 1D, 2D, 3D, 4D, KUBERA). */
    PAYBACK_TARGET_BY_GAME: csv(''),
    /**
     * Plan P3 / R3: what one number may cost in one draw. report = shown on the results
     * screen only (no purchase is refused); enforce = a purchase that would take a number
     * over its cap is refused; off = not computed.
     */
    EXPOSURE_LIMIT_MODE: z.enum(['off', 'report', 'enforce']).default('report'),
    /**
     * Owner 2026-12-11: the most tickets one number may sell in one draw (api_number_limits, set per
     * lottery and game in the panel). off = not checked (default; switched on only with the owner's
     * approval); enforce = a purchase or shop bill that would take a number past its limit is refused.
     */
    NUMBER_LIMIT_MODE: z.enum(['off', 'enforce']).default('off'),
    /**
     * Shop sign-in device check (owner 2026-12-08/09). update = for the first days after the
     * release, every sign-in of an active shop is accepted and the phone's device id is saved,
     * so shops moving from the old app get going; strict = the device id must match (the first
     * sign-in of an old-app shop and an admin Reset device still set it). Switch to strict
     * once the shops have signed in (owner: 3-4 days after the release) and restart.
     */
    SHOP_DEVICE_CHECK: z.enum(['update', 'strict']).default('update'),
    /** cap per number = this percent of the draw's expected sales (average of the lottery's recent draws) */
    EXPOSURE_CAP_PERCENT: z.coerce.number().min(1).max(1000).default(70),
    /** cap per number never below this many rupees (small or new lotteries) */
    EXPOSURE_CAP_MIN: z.coerce.number().min(0).default(10000),
    /** how many recent declared draws of the lottery set its expected sales */
    EXPOSURE_HISTORY_DRAWS: z.coerce.number().int().min(1).max(100).default(10),
    // Plan §1.6 fixes for the LEGACY routes (v1 always applies them). Off = identical to PHP.
    FIX_SERVER_SIDE_PRICING: bool(false),
    FIX_DIGIT_BOOKING_CUTOFF: bool(false),
    FIX_WITHDRAW_BALANCE_CHECK: bool(false),
    /** PHP never pays 1D/2D agent WIN commission (refactoring bug, plan D16). Off = PHP behaviour. */
    FIX_DIGIT_WIN_COMMISSION_1D2D: bool(false),
    ORDER_MAX_LINES: z.coerce.number().int().positive().default(1000),
    ORDER_MAX_COUNT_PER_LINE: z.coerce.number().int().positive().default(9999),
    IDEMPOTENCY_TTL_HOURS: z.coerce.number().int().positive().default(24),
    KUBERA_ROLLOVER_TIME: z
        .string()
        .regex(/^\d{2}:\d{2}:\d{2}$/)
        .default('19:40:00'),
    // Scheduled jobs (worker process, src/worker.ts). Times are IST "HH:MM".
    /** off = worker idle; shadow = only check what PHP's cron created and report differences; live = Node creates/resets. */
    JOBS_MODE: z.enum(['off', 'shadow', 'live']).default('shadow'),
    JOBS_TICK_SECONDS: z.coerce.number().int().min(5).max(300).default(30),
    JOB_DIGIT_DRAWS_TIME: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .default('00:05'),
    JOB_KUBERA_DRAWS_TIME: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .default('19:40'),
    JOB_EARNINGS_RESET_TIME: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .default('00:05'),
    /** A missed earnings reset is skipped after this many minutes (a late reset would wipe the day's earnings). */
    JOB_EARNINGS_RESET_GRACE_MINUTES: z.coerce.number().int().min(1).max(720).default(60),
    JOB_CLEANUP_TIME: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .default('03:30'),
    /** Orphaned upload files (not referenced by any row, older than a day): report only, or move them to UPLOAD_ROOT/_orphaned/. */
    UPLOAD_ORPHAN_ACTION: z.enum(['report', 'quarantine']).default('report'),
    UPLOAD_ROOT: z.string().default('./storage/uploads'),
    UPLOAD_PUBLIC_BASE_URL: z.string().default('http://localhost:4000/uploads'),
    UPLOAD_DIR_USERS: z.string().default('users'),
    UPLOAD_DIR_PAYMENT_PROOFS: z.string().default('payment_proofs'),
    UPLOAD_DIR_QR: z.string().default('qr_image'),
    UPLOAD_DIR_BANNERS: z.string().default('banners'),
    DEFAULT_PROFILE_IMAGE: z.string().default('default.png'),
    UPLOAD_MAX_FILE_MB: z.coerce.number().positive().default(5),
    UPLOAD_ALLOWED_IMAGE_TYPES: csv('jpg,jpeg,png,gif,webp'),
    UPLOAD_ALLOWED_PROOF_TYPES: csv('jpg,jpeg,png,gif,webp,pdf'),
    // v1 wallet limits (legacy routes keep PHP behaviour)
    WITHDRAW_MIN_AMOUNT: z.coerce.number().nonnegative().default(100),
    WITHDRAW_MAX_AMOUNT: z.coerce.number().positive().default(100000),
    DEPOSIT_MIN_AMOUNT: z.coerce.number().positive().default(1),
    DEPOSIT_MAX_AMOUNT: z.coerce.number().positive().default(100000),
    // Authentication
    JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters (openssl rand -hex 48)'),
    JWT_REFRESH_SECRET: z.string().min(32, 'must be at least 32 characters (openssl rand -hex 48)'),
    JWT_ACCESS_EXPIRES_IN: z
        .string()
        .regex(/^\d+[smhd]$/, 'use e.g. 15m, 1h, 30d')
        .default('15m'),
    JWT_REFRESH_EXPIRES_IN: z
        .string()
        .regex(/^\d+[smhd]$/, 'use e.g. 15m, 1h, 30d')
        .default('30d'),
    JWT_ISSUER: z.string().default('chakra-api'),
    JWT_AUDIENCE: z.string().default('chakra-apps'),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
    ADMIN_PASSWORD_REHASH_ON_LOGIN: bool(false),
    OTP_LENGTH: z.coerce.number().int().min(4).max(8).default(6),
    OTP_TTL_SECONDS: z.coerce.number().int().positive().default(300),
    OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(0).default(60),
    /** Testing/debugging only: include the plaintext OTP in v1 customer auth responses. */
    API_RETURN_OTP: bool(false),
    LEGACY_RETURN_OTP: bool(true),
    OTP_DEV_BYPASS_CODE: z.string().regex(/^\d*$/).default(''),
    SMS_PROVIDER: z.enum(['console', 'authkey']).default('console'),
    AUTHKEY_BASE_URL: z.url().default('https://api.authkey.io/request'),
    AUTHKEY_API_KEY: z.string().default(''),
    AUTHKEY_SID: z.string().default(''),
    AUTHKEY_COUNTRY_CODE: z.string().default('91'),
    SMS_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
    RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
    // 1000 per minute per IP (owner 2026-12-07): many mobile users share one carrier IP, and the panel's own files count too
    RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().positive().default(1000),
    RATE_LIMIT_OTP_MAX: z.coerce.number().int().positive().default(5),
    RATE_LIMIT_LOGIN_MAX: z.coerce.number().int().positive().default(10),
    /** failed panel sign-ins per username in 15 minutes (phase A9) */
    RATE_LIMIT_LOGIN_ACCOUNT_MAX: z.coerce.number().int().positive().default(10),
    /** Token refreshes per IP: refresh tokens cannot be guessed, but every page load and app start refreshes (many users share an office or carrier IP). */
    RATE_LIMIT_REFRESH_MAX: z.coerce.number().int().positive().default(120),
    RATE_LIMIT_PURCHASE_MAX: z.coerce.number().int().positive().default(60),
    /** Deposit / withdrawal requests per customer per window. */
    RATE_LIMIT_WALLET_MAX: z.coerce.number().int().positive().default(10),
    /**
     * memory = per process (limits are divided by RATE_LIMIT_PROCESSES so a PM2 cluster
     * behaves roughly like one limit); redis = shared exact counters (REDIS_URL).
     */
    RATE_LIMIT_STORE: z.enum(['memory', 'redis']).default('memory'),
    RATE_LIMIT_PROCESSES: z.coerce.number().int().positive().default(1),
    REDIS_URL: z.string().default(''),
    /** GET /metrics (Prometheus text). Empty token: only requests from this machine (127.0.0.1 / ::1). */
    METRICS_ENABLED: bool(true),
    METRICS_TOKEN: z.string().default(''),
    /** >0: every process also serves /metrics on 127.0.0.1:(METRICS_PORT + PM2 instance number). */
    METRICS_PORT: z.coerce.number().int().min(0).max(65000).default(0),
});
const parsed = schema.safeParse(process.env);
if (!parsed.success) {
    // The logger is not available yet (it is configured from these values).
    const problems = parsed.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`);
    console.error(`Invalid environment configuration:\n${problems.join('\n')}`);
    process.exit(1);
}
export const env = parsed.data;
export const isProduction = env.NODE_ENV === 'production';
if (env.RATE_LIMIT_STORE === 'redis' && !env.REDIS_URL) {
    console.error('Invalid environment configuration:\n  - REDIS_URL: required when RATE_LIMIT_STORE=redis');
    process.exit(1);
}
if (isProduction && env.OTP_DEV_BYPASS_CODE) {
    console.error('Invalid environment configuration:\n  - OTP_DEV_BYPASS_CODE: must be empty in production');
    process.exit(1);
}
/**
 * Settings that are legal but risky in production; logged as warnings at startup
 * (see productionWarnings() callers in server.ts / worker.ts).
 */
export function productionWarnings() {
    if (!isProduction)
        return [];
    const warnings = [];
    if (!env.TRUST_PROXY) {
        warnings.push('TRUST_PROXY=false: behind nginx every user shares the proxy IP and per-IP rate limits block everyone');
    }
    if (env.RATE_LIMIT_STORE === 'memory' && env.RATE_LIMIT_PROCESSES === 1 && process.env.API_INSTANCES !== '1') {
        warnings.push('RATE_LIMIT_STORE=memory with a PM2 cluster: set RATE_LIMIT_PROCESSES to the number of API processes, or use redis');
    }
    if (env.API_DOCS_ENABLED)
        warnings.push('API_DOCS_ENABLED=true: the API documentation (incl. admin routes) is public');
    if (env.SMS_PROVIDER === 'console')
        warnings.push('SMS_PROVIDER=console: OTPs are only written to the log, no SMS is sent');
    if (env.API_RETURN_OTP)
        warnings.push('API_RETURN_OTP=true: plaintext OTPs are exposed by v1 customer auth responses');
    if (env.METRICS_ENABLED && !env.METRICS_TOKEN) {
        warnings.push('METRICS_TOKEN is empty: /metrics answers only requests from this machine');
    }
    if (env.LOG_HTTP_RESPONSE_BODY)
        warnings.push('LOG_HTTP_RESPONSE_BODY=true: slow and fills the disk under load');
    return warnings;
}
//# sourceMappingURL=env.js.map