# Security review — Node.js API (Phase 12, 2026-11-07)

Scope: `backend-node/` (the `/api/v1` API, the PHP-compatible legacy routes, the jobs worker). The PHP system was reviewed only where the Node API depends on it. Checklist: OWASP API Security Top 10 (2023).

**Summary.** No open critical issue in the Node code. The remaining high risks come from the **PHP-compatible legacy routes**, which must accept what the installed Android app sends (no login token), and from **PHP endpoints that stay public** until the cut-over (Phase 13). Each is listed with its mitigation and owner below.

## 1. OWASP API Top 10

| # | Risk | Node API status | Evidence |
| --- | --- | --- | --- |
| API1 | Broken object-level authorization | ✅ v1: the user id comes only from the signed token; agents see only their own rows (tested); admin routes need the admin role. ⚠️ Legacy routes trust the `user_id` sent by the app (PHP behaviour, D2) — anyone who knows a user id can read that user's tickets/profile and buy with their wallet | `middleware/auth.ts`, `agent-self.routes.ts`, D2 in the plan |
| API2 | Broken authentication | ✅ OTP checked on the server (5 tries, 5 min, single use), resend cooldown, rate limits on OTP/login/refresh, refresh tokens rotated with theft detection, JWT HS256 pinned (`algorithms: ['HS256']`), secrets ≥ 32 chars enforced at start-up, bypass OTP refused in production. ⚠️ Legacy login still returns the OTP to the app (`LEGACY_RETURN_OTP`, needed by the current APK). ⚠️ Admin passwords are unsalted MD5 in the shared table (D10, decision pending) | `auth/*`, `config/env.ts` |
| API3 | Broken object-property-level authorization | ✅ Every body is parsed by a Zod schema that drops unknown fields (no mass assignment: e.g. a customer cannot send `wallet`); responses are built field by field (no password hashes, bank numbers masked for customers) | all `*.routes.ts` |
| API4 | Unrestricted resource consumption | ✅ Per-IP global limit, OTP/login limits, **per-customer purchase and wallet limits (new)**, body limit 1 MB, upload limit 5 MB, max 1000 lines per order, pagination max 100, DB acquire timeout → 503, request timeout 30 s, purchase write-queue with timeout (new) | `middleware/rate-limit.ts`, `common/semaphore.ts` |
| API5 | Broken function-level authorization | ✅ `requireRole` on every admin/agent route; role-matrix tests (super admin / admin / agent / customer / anonymous). ⚠️ Decision 7.1: the Phase 6–8 admin routes also accept the second admin type | `admin.test.ts` |
| API6 | Unrestricted access to sensitive business flows | ✅ Server-side pricing, booking cut-off, balance checks under row locks, idempotency keys on money-moving calls, one result per draw, payouts reversible. ⚠️ Legacy purchase keeps PHP pricing/cut-off unless the `FIX_*` switches are on | changes document §3–§5 |
| API7 | Server-side request forgery | ✅ The only outbound call is the SMS provider at a fixed configured URL; no user-supplied URLs are fetched | `auth/sms.ts` |
| API8 | Security misconfiguration | ✅ helmet headers, `x-powered-by` off, CORS closed to browsers by default, API docs off by default, production start-up warnings (TRUST_PROXY, rate-limit store, docs, console SMS, metrics token), uploads served with `sandbox` CSP + `nosniff`, payment proofs never public. ⚠️ `TRUST_PROXY` must be `true` behind nginx | `app.ts`, `config/env.ts` |
| API9 | Improper inventory management | ✅ Every v1 route is in the generated OpenAPI document (`/docs/openapi.json` when enabled); legacy routes listed in the plan §3.1 and the changes document; PHP endpoints not ported are listed with reasons | `docs/PHP_VS_NODE_CHANGES.md` §9 |
| API10 | Unsafe consumption of APIs | ✅ SMS provider response is checked and time-limited (5 s); failures are logged, never shown raw | `auth/sms.ts` |

## 2. Specific checks

| Check | Result |
| --- | --- |
| SQL injection | ✅ All queries use Knex bindings. The 7 raw SQL fragments that interpolate text use only constants in the code or values checked by strict patterns (`YYYY-MM-DD`, `HH:MM:SS`) first: `history.repository.ts` (Kubera status), `tickets.repository.ts` (placeholders only), `jobs/cleanup.ts` (internal constants), `reports.service.ts` / `agents-admin.service.ts` (constant CASE expressions) |
| Dependencies | ✅ `npm audit --omit=dev`: 0 vulnerabilities. Dev-only: 10 moderate (one `minimatch` ReDoS in ESLint tooling, not shipped). New packages pinned to releases older than two weeks (`rate-limit-redis@6.0.1`, `redis@6.3.0`, `prom-client@15.1.3`) |
| Secrets | ✅ No secret in the code or docs; `.env` is git-ignored; `.env.example` has placeholders that fail validation (too short). ⚠️ The PHP `database.php` files contain live passwords in the source tree — rotate them (plan §4.6) |
| Uploads | ✅ Type checked from the file content (magic bytes), extension must match, 5 MB cap, names never taken raw (sanitised + random/time prefix), written with `wx` (never overwrite), served from fixed folders with `dotfiles: deny`, sandbox CSP and `nosniff`; payment proofs only via an admin route |
| Logging | ✅ Passwords, OTPs, tokens, authorization headers and bank numbers are redacted (`logging/redact.ts`); response bodies not logged by default; request id on every line |
| Errors | ✅ Production responses never contain stack traces or SQL; 5xx logged with the request id |
| Denial of service by the limiter itself | ✅ Redis store fails open in < 5 s when Redis is down (tested); in-memory fallback divides limits by the process count |
| Money integrity under load | ✅ Load test: 1,751 purchases over three runs, 0 differences between wallets, transactions and admin earnings (`loadtest/verify.ts`) |
| Cron / jobs | ✅ Node jobs run once per day per job (unique claim); manual runs only for the super admin, audited. ⚠️ The PHP cron URLs are public (their key check is commented out) — block them at the proxy after the switch-over |

## 3. Open items (owner: business / operations)

| Priority | Item | Action |
| --- | --- | --- |
| 🔴 Now | PHP `add_wallet` / `recharge` credit any wallet without payment (D18) | Block both URLs in PHP or at the proxy today |
| 🔴 Now | PHP passwords in `database.php` in the source tree | Rotate the database passwords; keep them out of the code |
| 🟠 Before go-live | `TRUST_PROXY=true`, `RATE_LIMIT_STORE=redis` (or `RATE_LIMIT_PROCESSES`), `METRICS_TOKEN`, `API_DOCS_ENABLED=false`, real SMS provider | `.env` on the server (warnings are logged at start-up until done) |
| 🟠 Before go-live | Admin MD5 passwords (D10) | Approve rehash-on-login (`ADMIN_PASSWORD_REHASH_ON_LOGIN`) |
| 🟡 Cut-over | Legacy routes trust `user_id` (D2), legacy login returns the OTP | Retire with the token-based app release (Phase 13); until then the per-IP and per-customer limits apply |
| 🟡 Cut-over | PHP cron URLs public | Block at the proxy once `JOBS_MODE=live` |
