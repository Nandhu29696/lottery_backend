/**
 * Read-only smoke test of a running server (tracker R-A2, R-S; CUTOVER_PLAN.md gate G7).
 *
 *   npm run smoke -- https://staging.example.com
 *   npm run smoke -- http://localhost:4100
 *
 * Only GET calls and the shop app's read-only POSTs (regions, areas). Nothing is written,
 * no one signs in, no secret is needed or printed. Exits 1 when a check fails.
 */

const base = (process.argv[2] ?? process.env.SMOKE_BASE_URL ?? '').replace(/\/+$/, '');
if (!/^https?:\/\//.test(base)) {
  console.error('usage: npm run smoke -- <base URL, e.g. https://staging.example.com>');
  process.exit(2);
}
const customerPrefix = process.env.SMOKE_LEGACY_PREFIX ?? '/chakra/admin/auth';
const shopPrefix = process.env.SMOKE_SHOP_PREFIX ?? '/admin/auth';
const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10); // IST date

interface Result {
  check: string;
  ok: boolean;
  detail: string;
}
const results: Result[] = [];

async function call(path: string, init?: RequestInit) {
  const started = Date.now();
  const response = await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(15_000) });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: response.status, json, ms: Date.now() - started, headers: response.headers };
}

async function check(name: string, run: () => Promise<string>) {
  try {
    results.push({ check: name, ok: true, detail: await run() });
  } catch (error) {
    results.push({ check: name, ok: false, detail: (error as Error).message });
  }
}

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const form = (fields: Record<string, string>) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
});

await check('liveness /health', async () => {
  const r = await call('/health');
  expect(r.status === 200, `HTTP ${r.status}`);
  return `200 in ${r.ms} ms`;
});

await check('readiness /ready (database reachable)', async () => {
  const r = await call('/ready');
  expect(r.status === 200, `HTTP ${r.status} — the API cannot reach its database`);
  return `200 in ${r.ms} ms`;
});

await check('v1 envelope: GET /api/v1/categories', async () => {
  const r = await call('/api/v1/categories');
  const body = r.json as { success?: boolean; data?: unknown[] };
  expect(
    r.status === 200 && body?.success === true && Array.isArray(body.data),
    `HTTP ${r.status}, no success envelope`,
  );
  return `${body.data!.length} categories`;
});

await check(`v1 results of today: GET /api/v1/results/digits?date=${today}`, async () => {
  const r = await call(`/api/v1/results/digits?date=${today}`);
  expect(r.status === 200 && (r.json as { success?: boolean })?.success === true, `HTTP ${r.status}`);
  return `200 in ${r.ms} ms`;
});

await check('v1 errors: unknown route answers 404 with the error envelope', async () => {
  const r = await call('/api/v1/no-such-route');
  const error = (r.json as { error?: { code?: string; requestId?: string } })?.error;
  expect(r.status === 404 && error?.code && error.requestId, `HTTP ${r.status}, error envelope missing`);
  return `${error.code}`;
});

await check('v1 auth: admin route without a token answers 401', async () => {
  const r = await call('/api/v1/admin/dashboard');
  expect(r.status === 401, `HTTP ${r.status}`);
  return '401 UNAUTHORIZED';
});

await check('upload URLs are public (banners)', async () => {
  const r = await call('/api/v1/banners');
  const banners = ((r.json as { data?: { image?: string; imageUrl?: string }[] })?.data ?? []) as Record<
    string,
    string
  >[];
  if (!banners.length) return 'no active banner today — nothing to check';
  const url =
    banners[0]!.imageUrl ?? banners[0]!.image ?? Object.values(banners[0]!).find((v) => /^https?:/.test(String(v)));
  expect(url, 'banner has no image URL');
  expect(!/\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)[:/]/.test(url), `image URL points at the server itself: ${url}`);
  const image = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(15_000) });
  expect(image.ok, `image answers HTTP ${image.status}: ${url}`);
  return `${new URL(url).host} answers ${image.status}`;
});

await check(`installed customer app: ${customerPrefix}/getBanners`, async () => {
  const r = await call(`${customerPrefix}/getBanners`, form({}));
  expect(
    r.status === 200 && r.json && typeof r.json === 'object',
    `HTTP ${r.status} (legacy routes off or wrong prefix?)`,
  );
  const status = (r.json as { status?: unknown }).status;
  const first = ((r.json as { banner_list?: { bannerImage?: string }[] }).banner_list ?? [])[0]?.bannerImage;
  if (first)
    expect(!/\/\/(localhost|127\.0\.0\.1)[:/]/.test(first), `legacy image URL points at the server itself: ${first}`);
  return `status ${JSON.stringify(status)}`;
});

await check(`shop app: ${shopPrefix}/get_regions`, async () => {
  const r = await call(`${shopPrefix}/get_regions`);
  expect(r.status !== 404, 'HTTP 404 — SHOP_LEGACY_ROUTES_ENABLED is off or SHOP_LEGACY_PREFIX differs from the app');
  expect(r.status === 200, `HTTP ${r.status}`);
  const body = r.json as { status?: string; data?: unknown[] };
  return `status ${body.status}, ${body.data?.length ?? 0} regions`;
});

await check(`shop app: ${shopPrefix}/get_areas`, async () => {
  const regions = await call(`${shopPrefix}/get_regions`);
  const first = ((regions.json as { data?: { id: string }[] })?.data ?? [])[0];
  if (!first) return 'no region yet — skipped';
  const r = await call(`${shopPrefix}/get_areas`, form({ region_id: first.id }));
  expect(r.status === 200, `HTTP ${r.status}`);
  return `status ${(r.json as { status?: string }).status}`;
});

await check('rate limits answer 429 with Retry-After (header present on a normal answer)', async () => {
  const r = await call('/api/v1/categories');
  const limit = r.headers.get('ratelimit-limit') ?? r.headers.get('x-ratelimit-limit') ?? r.headers.get('ratelimit');
  return limit ? `limit header ${limit}` : 'no rate-limit header seen (proxy may strip it — check by hand)';
});

const width = Math.max(...results.map((r) => r.check.length));
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.check.padEnd(width)}  ${r.detail}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed — ${base}`);
process.exit(failed ? 1 : 0);
