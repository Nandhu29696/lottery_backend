# Security review — admin and agent web panel (Phase A9, 2026-11-18)

Scope: the web panel served by backend-node at `/` (`admin-ui/`, `src/admin-ui.ts`), its sign-in and session handling (`src/modules/auth`), and the permission gate in front of every `/api/v1/admin` route (`src/modules/access`). The API itself was reviewed in Phase 12 ([SECURITY_REVIEW.md](SECURITY_REVIEW.md)); the PHP panel is out of scope. It keeps its own known holes until it is switched off in A10.

**Summary.** No open high-risk finding in the panel. Two findings were fixed in A9:

- Panel sessions used to last 30 days on the server.
- Sign-in attempts were limited per IP only.

Three items need the owner's acceptance (§3), and one test run is still outstanding (§4).

## 1. Checks

| Area | Result | Evidence |
| --- | --- | --- |
| Content-Security-Policy | ✅ The panel can load scripts only from its own files: no inline or external scripts, no `eval`. Connections go to this server only. Images come from this server, the upload host and the `ADMIN_UI_IMAGE_ORIGINS` list. `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`. ⚠️ `style-src 'unsafe-inline'` is needed because Ant Design injects its styles at run time; this lets inline *styles* through, not scripts (accepted, §3) | `ADMIN_UI_CSP` in `src/admin-ui.ts`; `test/unit/admin-ui.test.ts` |
| Clickjacking | ✅ The panel cannot be shown inside another site's frame (`frame-ancestors 'none'` and `X-Frame-Options: DENY`) | same; `test/integration/admin-ui.test.ts` |
| Token storage | ✅ The 15-minute access token lives in page memory only. The panel never uses localStorage or sessionStorage (checked in the source). The refresh token lives in a cookie with these flags:<br>• **HttpOnly**: page scripts cannot read it<br>• **SameSite=Strict**: never sent with requests from other sites<br>• **Secure**: in production and over HTTPS<br>• path limited to `/api/v1/auth` | `session-cookie.ts`, `api/client.ts` |
| Session lifetime | ✅ **Fixed in A9.** The cookie used to carry a 30-day refresh token. Now:<br>• It is a browser-session cookie, so closing the browser ends the session.<br>• The server refuses a panel token that has not been renewed for `ADMIN_UI_IDLE_MINUTES` plus one access-token lifetime (default 30 + 15 minutes). A copied cookie or a forgotten tab therefore cannot bring a session back.<br>• Mobile apps (JSON mode) keep their 30-day tokens unchanged. | `rotateRefreshToken(…, maxIdleSeconds)`, `panelIdleSeconds()`; `test/integration/auth-hardening-a9.test.ts` |
| Inactivity sign-out | ✅ The page signs out after `ADMIN_UI_IDLE_MINUTES` without mouse, keyboard or scroll activity. The server now enforces the same limit (row above) | `AuthProvider.tsx` |
| CSRF | ✅ Refresh and sign-out need the `X-Session-Mode` header, which another site can only send after a CORS preflight. CORS is closed to other sites, and SameSite=Strict keeps the cookie off cross-site requests. All other calls use the in-memory bearer token, never a cookie | `session-cookie.ts` |
| Password guessing | ✅ **Fixed in A9.** Two limits apply:<br>• **Per IP:** 10 tries per minute (`RATE_LIMIT_LOGIN_MAX`).<br>• **Per username, any IP:** 10 *failed* sign-ins per 15 minutes (`RATE_LIMIT_LOGIN_ACCOUNT_MAX`). Usernames are matched ignoring case. Successful sign-ins do not count. | `loginAccountLimiter`; `auth-hardening-a9.test.ts` |
| Authorization | ✅ The server decides every request; hiding menus in the panel is only a convenience.<br>• Every admin route is in a policy table, and a route missing from the table is refused.<br>• **Permission matrix:** 109 routes × 8 kinds of caller (super admin, manager, finance, manager + finance, admin without a role, disabled staff, agent, customer) are sent through the real guard. The result is kept in [PERMISSION_MATRIX.md](PERMISSION_MATRIX.md), so any change in who can do what fails the test until it is reviewed.<br>• Agents are refused on all admin routes; admins and staff are refused on agent routes. | `test/unit/permission-matrix.test.ts`, `test/integration/agent-panel-a8.test.ts` |
| Agent data isolation | ✅ The agent id always comes from the sign-in token. Tests confirm:<br>• customer, transaction, price and payout lists contain only the agent's own rows;<br>• another agent's price table answers 404, for reading and for changing. | `agent-self.routes.ts`; `agent-panel-a8.test.ts` |
| Separation of duties | ✅ A manager's result declarations and finance's wallet changes wait for super-admin approval (HTTP 202). Only the super admin manages staff and roles, and corrects results. | `approvals.service.ts`; matrix test "sensitive actions" |
| Cross-site scripting (XSS) | ✅ React escapes everything it shows, and the panel source has no `dangerouslySetInnerHTML`, `eval` or `new Function`. Uploaded files are served with a `sandbox` CSP and `nosniff` (Phase 12) | source search; `app.ts` |
| Secrets in the bundle | ✅ After every panel build, `scripts/check-panel-bundle.ts` searches the built files for:<br>• the value of every secret-looking setting in the server environment;<br>• private keys and database URLs;<br>• source maps.<br>Result: 94 files checked, nothing found. A planted value was caught. | `npm run build:admin` |
| Dependencies | ✅ The server's runtime dependencies (`npm audit --omit=dev`) have 0 known vulnerabilities. ⚠️ Development-only tools have advisories (§3) | `npm audit` |
| Caching | ✅ The page itself is `no-cache`. Hashed files are cached for one year (`immutable`). Compressed copies carry `Vary: Accept-Encoding` and the same security headers | `src/admin-ui.ts` |

## 2. Fixed in this phase

1. **Panel session lifetime.** The panel's refresh token used to stay valid for 30 days on the server, and the inactivity sign-out ran only in the page. Panel sessions now end when the browser closes, and on the server after the idle limit.
2. **Per-account sign-in limit.** Guessing one account's password from many IP addresses is now slowed to 10 failures per 15 minutes.
3. **Bundle check.** A check for secrets and source maps now runs after every panel build.

## 3. Accepted risks (owner to confirm)

| # | Risk | Why it is accepted / what limits it |
| --- | --- | --- |
| R1 | `style-src 'unsafe-inline'` | Ant Design needs run-time styles. Scripts stay strictly limited, and inline styles cannot run code. |
| R2 | Anyone who knows a username can lock that account's sign-in for 15 minutes with 10 wrong passwords | This is the usual cost of a per-account limit. The lock ends by itself, other accounts are unaffected, and the per-IP limit slows a single source. Raise `RATE_LIMIT_LOGIN_ACCOUNT_MAX` if it happens in practice. |
| R3 | Advisories in development-only tools: picomatch (high, ReDoS) via vite; minimatch (moderate) via eslint | These run only on developer and build machines, with the project's own file patterns as input. They are not in the server or the panel bundle. Update once patched releases are at least two weeks old. |

## 4. Still to do before the switch-over (A10)

- **Browser tests.** `npm run test:e2e:local` (Playwright, installed Edge, on a local copy of the database from `.env.e2e`; the runner and the test setup both refuse a database that is not on this computer) signs in as super admin, manager, finance and an agent and opens every screen of each menu. It also checks that each role is refused other roles' screens and that no screen calls an API its role may not use. The tests only read, but they create temporary accounts, including a super admin, plus one agent and one customer, and delete them afterwards. **Run them on a local or disposable copy of the database, not on staging or live.** They have not been run yet.
- **Behind nginx:**
  - set `TRUST_PROXY=true`, so the per-IP limits see the real address;
  - serve the panel only over HTTPS (the cookie is `Secure` in production);
  - keep `ADMIN_UI_ENABLED=false` on any server that must not show the panel.
- **Retire the PHP panel at the switch.** Its holes from the Phase 12 review remain open while it is reachable: menus are hidden by role, but every page can still be opened by URL, and passwords are stored as MD5.
