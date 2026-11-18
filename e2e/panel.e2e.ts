import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { toIdentity, type Identity } from '../admin-ui/src/auth/identity.ts';
import { ALL_SCREENS, menuFor, type Screen } from '../admin-ui/src/navigation/menu.ts';

/**
 * Phase A9 — the panel in a real browser, once per role. Read-only on the database:
 * each role signs in, sees exactly its menu, opens every screen of it, and is refused
 * the screens of other roles. Fails on any page error, console error, or API answer
 * 403 / 5xx — a 403 means a screen calls an API its role may not use.
 */

type RoleKey = 'super_admin' | 'manager' | 'finance' | 'agent';
/** Written by e2e/global-setup.ts; read when a test signs in (listing the tests needs no accounts). */
const account = (role: RoleKey) =>
  (
    JSON.parse(readFileSync('e2e/.auth/accounts.json', 'utf8')) as Record<
      RoleKey,
      { username: string; password: string }
    >
  )[role];

interface Watch {
  problems: string[];
  adminCalls: string[];
}

function watch(page: Page): Watch {
  const w: Watch = { problems: [], adminCalls: [] };
  page.on('pageerror', (e) => w.problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    // the first visit asks for a session that does not exist yet (401) — expected
    if (m.type() === 'error' && !/status of 401/.test(m.text())) w.problems.push(`console: ${m.text()}`);
  });
  page.on('response', (r) => {
    const url = new URL(r.url());
    if (!url.pathname.startsWith('/api/')) return;
    if (url.pathname.startsWith('/api/v1/admin')) w.adminCalls.push(url.pathname);
    if (r.status() === 403 || r.status() >= 500)
      w.problems.push(`${r.request().method()} ${url.pathname} → ${r.status()}`);
  });
  return w;
}

async function signIn(page: Page, role: RoleKey): Promise<Identity> {
  await page.goto('/login');
  await page.locator('#username').fill(account(role).username);
  await page.locator('#password').fill(account(role).password);
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/auth/staff/login') && r.request().method() === 'POST'),
    page.locator('button[type=submit]').click(),
  ]);
  expect(response.status()).toBe(200);
  await expect(page.locator('.crumbs b')).toHaveText('Dashboard');
  const session = await page.request.get('/api/v1/auth/session', {
    headers: { Authorization: `Bearer ${(await response.json()).data.accessToken}` },
  });
  return toIdentity((await session.json()).data);
}

/** Opens a screen the way a person does: through the sidebar link. */
async function openFromMenu(page: Page, screen: Screen) {
  await page.locator(`.app-sidebar a[data-nav-item="${screen.path}"]`).click();
  await expect(page).toHaveURL(new RegExp(`${screen.path}$`));
  await expect(page.locator('.app-header-title')).toHaveText(screen.title);
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('No access')).toHaveCount(0);
  await expect(page.locator('.ant-alert-error')).toHaveCount(0);
}

async function walkMenu(page: Page, identity: Identity) {
  const groups = menuFor(identity);
  // the sidebar shows the dashboard, then exactly the screens of the role's groups, each once
  const links = await page
    .locator('.app-sidebar a[data-nav-item]')
    .evaluateAll((items) => items.map((a) => a.getAttribute('data-nav-item') ?? ''));
  const paths = groups.flatMap((g) => g.screens.map((s) => s.path));
  expect(links[0]).toBe('/');
  expect([...links.slice(1)].sort()).toEqual([...paths].sort());
  const sections = await page
    .locator('.app-sidebar [data-nav-section]')
    .evaluateAll((items) => items.map((el) => el.getAttribute('data-nav-section') ?? ''));
  expect(sections).toEqual(
    groups.filter((g) => !(g.screens.length === 1 && g.screens[0]!.title === g.title)).map((g) => g.title),
  );
  for (const group of groups) for (const screen of group.screens) await openFromMenu(page, screen);
  return paths;
}

async function refusedByUrl(page: Page, allowed: string[], paths: string[]) {
  for (const path of paths) {
    expect(allowed, `${path} is in the role's menu`).not.toContain(path);
    await page.goto(path);
    await expect(page.getByText('No access')).toBeVisible();
  }
}

const screenPaths = (prefix: string) => ALL_SCREENS.filter((s) => s.path.startsWith(prefix)).map((s) => s.path);

test('super admin: every admin screen, and the screens only the super admin has', async ({ page }) => {
  const w = watch(page);
  const identity = await signIn(page, 'super_admin');
  const allowed = await walkMenu(page, identity);
  expect(allowed).toEqual(
    ALL_SCREENS.filter((s) => s.access !== 'agent').map((s) => s.path), // every admin screen
  );

  await page.goto('/system/staff');
  await expect(page.getByText('e2e_manager')).toBeVisible();
  await page.goto('/system/roles');
  await expect(page.getByText('Finance').first()).toBeVisible();
  await refusedByUrl(page, allowed, screenPaths('/agent/'));
  expect(w.problems).toEqual([]);
});

test('manager: operations menu only; staff, approvals decisions and money screens refused', async ({ page }) => {
  const w = watch(page);
  const identity = await signIn(page, 'manager');
  const allowed = await walkMenu(page, identity);
  await refusedByUrl(page, allowed, [
    '/system/staff',
    '/system/roles',
    '/games/price-tables',
    ...screenPaths('/agent/'),
  ]);

  // a main task: find a customer and open the side panel
  await page.goto('/customers');
  await page.getByPlaceholder('Name or mobile').fill('6300000092');
  await page.getByPlaceholder('Name or mobile').press('Enter');
  await page.getByRole('button', { name: 'Open' }).first().click();
  await expect(page.locator('.ant-drawer').getByText('E2E Customer').first()).toBeVisible();
  expect(w.problems).toEqual([]);
});

test('finance: money menu; results and staff refused', async ({ page }) => {
  const w = watch(page);
  const identity = await signIn(page, 'finance');
  const allowed = await walkMenu(page, identity);
  await refusedByUrl(page, allowed, [
    '/system/staff',
    '/results/digits',
    '/games/categories',
    ...screenPaths('/agent/'),
  ]);
  expect(w.problems).toEqual([]);
});

test('agent: agent menu only, own data only, never an admin API', async ({ page }) => {
  const w = watch(page);
  const identity = await signIn(page, 'agent');
  expect(identity.type).toBe('agent');
  const allowed = await walkMenu(page, identity);
  expect(allowed).toEqual(screenPaths('/agent/'));

  await page.goto('/agent/customers');
  await expect(page.getByText('E2E Customer')).toBeVisible();
  await page.goto('/agent/prices');
  await expect(page.locator('.ant-card').first()).toBeVisible(); // the copy of the admin prices
  await page.getByRole('tab', { name: 'Kubera' }).click();
  await page.goto('/agent/commission');
  await page.getByRole('tab', { name: 'My commission rules' }).click();
  await expect(page.getByText('Digit games').first()).toBeVisible();

  await refusedByUrl(page, allowed, ['/customers', '/money/deposits', '/system/staff', '/agents/payouts']);
  expect(w.adminCalls).toEqual([]);
  expect(w.problems).toEqual([]);
});

test('signed out: every page leads to the sign-in page; sign-out ends the session', async ({ page }) => {
  await page.goto('/customers');
  await expect(page).toHaveURL(/\/login/);

  await signIn(page, 'manager');
  await page.locator('.user-button').click();
  await page.getByText('Sign out').click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
});
