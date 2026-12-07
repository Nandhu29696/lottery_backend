import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * Error handling of the panel and what the server logs, in a real browser.
 * Read-only on the database: failures (500, no connection, expired session,
 * malformed answers) are simulated in the browser with page.route(), so the
 * server and its data are never put in a bad state. The last test reads the
 * server's log files of today (LOG_DIR) and checks request ids and redaction.
 */

type RoleKey = 'super_admin' | 'manager' | 'finance' | 'agent';
const accounts = () =>
  JSON.parse(readFileSync('e2e/.auth/accounts.json', 'utf8')) as Record<
    RoleKey,
    { username: string; password: string }
  >;

/** Request ids the server sent back during these tests (looked up in the logs at the end). */
const seenRequestIds = new Set<string>();

function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('response', (r) => {
    const id = r.headers()['x-request-id'];
    // ids starting e2e-ref- belong to answers simulated in the browser, never sent by the server
    if (id && !id.startsWith('e2e-ref-') && new URL(r.url()).pathname.startsWith('/api/')) seenRequestIds.add(id);
  });
  return problems;
}

async function signIn(page: Page, role: RoleKey) {
  const { username, password } = accounts()[role];
  await page.goto('/login');
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('button[type=submit]').click();
  await expect(page.locator('.crumbs b')).toHaveText('Dashboard');
}

/** The customers list request (the Customers screen calls GET /api/v1/admin/users). */
const customersList = (url: URL) => url.pathname === '/api/v1/admin/users';

const errorBody = (status: number, code: string, message: string, requestId: string) => ({
  status,
  contentType: 'application/json',
  headers: { 'x-request-id': requestId },
  body: JSON.stringify({ error: { code, message, requestId } }),
});

test('sign-in: a wrong password is refused with a message and nothing breaks', async ({ page }) => {
  const problems = watch(page);
  await page.goto('/login');
  await page.locator('#username').fill(accounts().manager.username);
  await page.locator('#password').fill('not-the-password-1');
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/auth/staff/login')),
    page.locator('button[type=submit]').click(),
  ]);
  expect(response.status()).toBe(401);
  expect(response.headers()['x-request-id']).toBeTruthy();
  await expect(page.locator('.ant-alert-error')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  expect(problems).toEqual([]);
});

test('an address that does not exist shows "Page not found" inside the panel', async ({ page }) => {
  const problems = watch(page);
  await signIn(page, 'manager');
  await page.goto('/no-such-screen');
  await expect(page.getByText('Page not found')).toBeVisible();
  await page.getByRole('button', { name: 'Go to the dashboard' }).click();
  await expect(page.locator('.crumbs b')).toHaveText('Dashboard');
  expect(problems).toEqual([]);
});

test('server error (500): the screen shows the message and a reference; the panel keeps working', async ({ page }) => {
  const problems = watch(page);
  await signIn(page, 'manager');
  await page.route(customersList, (route) =>
    route.fulfill(errorBody(500, 'INTERNAL_ERROR', 'The server had a problem. Please try again.', 'e2e-ref-500')),
  );
  await page.goto('/customers');
  const alert = page.locator('.ant-alert-error');
  await expect(alert).toBeVisible({ timeout: 20_000 }); // react-query retries a 5xx twice first
  await expect(alert).toContainText('The server had a problem');
  await expect(alert).toContainText('e2e-ref-500');
  await page.unroute(customersList);
  await page.locator('.app-sidebar a[data-nav-item="/"]').click();
  await expect(page.locator('.crumbs b')).toHaveText('Dashboard');
  expect(problems).toEqual([]);
});

test('no connection: a failed request says so instead of a blank screen', async ({ page }) => {
  const problems = watch(page);
  await signIn(page, 'manager');
  await page.route(customersList, (route) => route.abort('internetdisconnected'));
  await page.goto('/customers');
  await expect(page.getByText('No connection to the server.').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.app-sidebar')).toBeVisible();
  expect(problems).toEqual([]);
});

test('expired access token: the panel renews the session once and repeats the request', async ({ page }) => {
  const problems = watch(page);
  await signIn(page, 'manager');
  let refused = 0;
  await page.route(customersList, async (route) => {
    if (refused++ === 0) {
      return route.fulfill(errorBody(401, 'TOKEN_EXPIRED', 'Access token expired', 'e2e-ref-401'));
    }
    return route.continue();
  });
  const refresh = page.waitForResponse((r) => r.url().includes('/auth/refresh'));
  await page.goto('/customers');
  expect((await refresh).status()).toBe(200);
  await expect(page.locator('.app-header-title')).toHaveText('Customers');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.ant-alert-error')).toHaveCount(0);
  expect(refused).toBeGreaterThanOrEqual(2);
  expect(problems).toEqual([]);
});

test('session ended elsewhere: the panel goes back to sign-in with a message', async ({ page }) => {
  await signIn(page, 'manager');
  await page.route('**/api/v1/auth/refresh', (route) =>
    route.fulfill(errorBody(401, 'REFRESH_INVALID', 'Session ended', 'e2e-ref-refresh')),
  );
  await page.route(customersList, (route) =>
    route.fulfill(errorBody(401, 'TOKEN_EXPIRED', 'Access token expired', 'e2e-ref-401b')),
  );
  await page.locator('.app-sidebar a[data-nav-item="/customers"]').click();
  await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
  await expect(page.locator('.ant-alert-info')).toBeVisible();
});

test('a malformed server answer does not blank the whole panel', async ({ page }) => {
  const problems = watch(page);
  await signIn(page, 'manager');
  // a dashboard answer without its fields (e.g. a proxy or a half-deployed server)
  await page.route('**/api/v1/admin/dashboard**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: null }) }),
  );
  await page.reload();
  await page.waitForTimeout(2_000);
  // the frame (sidebar + header) must survive; the screen itself may show an error
  await expect(page.locator('.app-sidebar')).toBeVisible();
  await expect(page.locator('.app-header')).toBeVisible();
  await page.unroute('**/api/v1/admin/dashboard**');
  await page.locator('.app-sidebar a[data-nav-item="/customers"]').click();
  await expect(page.locator('.app-header-title')).toHaveText('Customers');
  test.info().annotations.push({ type: 'page errors', description: problems.join(' | ') || 'none' });
});

test('form errors: a wrong current password is shown on the change-password form', async ({ page }) => {
  const problems = watch(page);
  await signIn(page, 'manager');
  await page.goto('/account/password');
  await page.getByLabel('Current password').fill('not-the-password-2');
  await page.getByLabel('New password', { exact: true }).fill('E2e-New-Passw0rd-x9');
  await page.getByLabel('New password again').fill('E2e-New-Passw0rd-x9');
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/auth/staff/password')),
    page.getByRole('button', { name: /change|save/i }).click(),
  ]);
  expect(response.status()).toBeGreaterThanOrEqual(400);
  expect(response.status()).toBeLessThan(500);
  await expect(
    page.locator('.ant-form-item-explain-error, .ant-alert-error, .ant-message-error').first(),
  ).toBeVisible();
  expect(problems).toEqual([]);
});

test('server logs: every request has a request id, lines are JSON, and no password or token is written', async () => {
  await new Promise((r) => setTimeout(r, 1_500)); // let the logger flush
  const dir = path.resolve(process.env.LOG_DIR ?? './logs');
  const since = Date.now() - 30 * 60_000;
  const files = readdirSync(dir)
    .map((f) => path.join(dir, f))
    .filter((f) => statSync(f).mtimeMs >= since);
  test.skip(files.length === 0, `no log files written in ${dir} (LOG_TO_FILE off?)`);

  const secrets = Object.values(accounts()).map((a) => a.password);
  const leaks: string[] = [];
  const badLines: string[] = [];
  const httpIds = new Set<string>();
  for (const file of files) {
    const name = path.basename(file);
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
    for (const line of lines.slice(-20_000)) {
      for (const s of secrets) if (line.includes(s)) leaks.push(`${name}: password of a test account`);
      if (/Bearer\s+ey[A-Za-z0-9_-]{10,}/.test(line)) leaks.push(`${name}: bearer token`);
      if (/chakra_rt=[A-Za-z0-9_-]{10,}/.test(line)) leaks.push(`${name}: refresh cookie`);
      if (/not-the-password-[12]/.test(line)) leaks.push(`${name}: a typed (wrong) password`);
      let parsed: { requestId?: string; channel?: string } | null = null;
      try {
        parsed = JSON.parse(line) as { requestId?: string; channel?: string };
      } catch {
        badLines.push(`${name}: ${line.slice(0, 80)}`);
      }
      if (parsed?.channel === 'http' && parsed.requestId) httpIds.add(parsed.requestId);
    }
  }
  expect([...new Set(leaks)]).toEqual([]);
  expect(badLines.slice(0, 5)).toEqual([]);
  const missing = [...seenRequestIds].filter((id) => !httpIds.has(id));
  expect(seenRequestIds.size).toBeGreaterThan(0);
  expect(missing, 'request ids the browser received but the http log does not have').toEqual([]);
});
