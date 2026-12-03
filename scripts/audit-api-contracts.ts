/**
 * API contract audit (tracker R-A1) on the REAL responses recorded while the test suite
 * runs (the same recordings as the API reference).
 *
 *   npx tsx scripts/audit-api-contracts.ts <examples.jsonl>     (npm run docs:api runs it)
 *
 * Checks every /api/v1 JSON response against the documented contract
 * (docs/UI_INTEGRATION_GUIDE.md §5):
 *   - success: { success: true, data, meta? }; error: { success: false, error: { code, message, requestId } }
 *   - money is a string with 2 decimals, never a JS number
 *   - dates YYYY-MM-DD, times HH:mm:ss, date-times "YYYY-MM-DD HH:mm:ss" (IST, no offset) — other shapes listed
 *   - a paginated list (page / limit in the query) has meta { page, limit, total, totalPages }
 * Writes docs/API_CONTRACT_AUDIT.md. Legacy routes are left out: they keep PHP's shapes on purpose.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface Recorded {
  method: string;
  route: string | null;
  url: string;
  status: number;
  contentType: string;
  response?: unknown;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = process.argv[2];
if (!file) throw new Error('usage: tsx scripts/audit-api-contracts.ts <examples.jsonl>');
const recorded = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Recorded)
  .filter((r) => r.route?.startsWith('/api/v1') && (r.contentType ?? '').includes('json'));

const MONEY_KEY =
  /^(amount|total|sales|winnings?|wallet|price|balance|commission|profit|credited|charge|grandTotal|unitPrice|ticketPrice|winAmount|prize|netToCustomers|totalWinnings|totalPayout|largestWin|withdrawable|cap|liability|expectedSales|salesSoFar|topPrize)$/i;
const NOT_MONEY = /Percent$|Count$|count$|tickets$|lines$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}:\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const DATE_LIKE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}|^\d{2}[-/]\d{2}[-/]\d{4}|^\d{2}:\d{2}(:\d{2})? ?[AP]M$/i;

type Finding = { rule: string; route: string; detail: string };
const findings = new Map<string, Finding>();
const note = (rule: string, route: string, detail: string) => {
  const key = `${rule}|${route}|${detail.replace(/\d+/g, '#')}`;
  if (!findings.has(key)) findings.set(key, { rule, route, detail });
};
const dateShapes = new Map<string, Set<string>>();

function walk(value: unknown, route: string, key: string, at: string) {
  if (Array.isArray(value)) {
    value.slice(0, 20).forEach((v, i) => walk(v, route, key, `${at}[${i}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) walk(v, route, k, at ? `${at}.${k}` : k);
    return;
  }
  if (MONEY_KEY.test(key) && !NOT_MONEY.test(key) && typeof value === 'number') {
    note('money is a number', route, `${at.replace(/\[\d+\]/g, '[]')} = ${value}`);
  }
  if (typeof value === 'string') {
    const shape = DATETIME.test(value)
      ? 'YYYY-MM-DD HH:mm:ss'
      : DATE.test(value)
        ? 'YYYY-MM-DD'
        : TIME.test(value)
          ? 'HH:mm:ss'
          : DATE_LIKE.test(value)
            ? value.replace(/\d/g, '9')
            : null;
    if (shape) {
      const set = dateShapes.get(shape) ?? new Set();
      set.add(`${route} ${at.replace(/\[\d+\]/g, '[]')}`);
      dateShapes.set(shape, set);
      if (!['YYYY-MM-DD HH:mm:ss', 'YYYY-MM-DD', 'HH:mm:ss'].includes(shape)) {
        note('date or time in another format', route, `${at.replace(/\[\d+\]/g, '[]')} = "${value}"`);
      }
    }
  }
}

const routes = new Set<string>();
for (const r of recorded) {
  const route = `${r.method} ${r.route}`;
  routes.add(route);
  const body = r.response as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') continue;
  if (r.status < 400) {
    if (body.success !== true || !('data' in body))
      note('success envelope', route, `HTTP ${r.status} without { success: true, data }`);
    const query = new URL(r.url, 'http://x').searchParams;
    const meta = body.meta as Record<string, unknown> | undefined;
    // a list asked for by page is paged; "latest N" lists (limit only) are not
    if (Array.isArray(body.data) && query.has('page')) {
      for (const k of ['page', 'limit', 'total', 'totalPages']) {
        if (meta?.[k] === undefined) note('paging meta', route, `list with page/limit has no meta.${k}`);
      }
    }
    walk(body.data, route, '', 'data');
  } else {
    const error = body.error as Record<string, unknown> | undefined;
    if (body.success !== false || !error?.code || !error?.message || !error?.requestId) {
      note('error envelope', route, `HTTP ${r.status} without { success: false, error: { code, message, requestId } }`);
    }
  }
}

const byRule = new Map<string, Finding[]>();
for (const f of findings.values()) byRule.set(f.rule, [...(byRule.get(f.rule) ?? []), f]);
const md: string[] = [
  '# API contract audit (v1)',
  '',
  `Generated ${new Date().toISOString().slice(0, 10)} by \`scripts/audit-api-contracts.ts\` from ${recorded.length} real responses of ${routes.size} v1 routes recorded during the test suite. Legacy routes are not audited: they keep the PHP shapes on purpose. Tracker R-A1.`,
  '',
  '| Rule | Findings |',
  '| --- | --- |',
  ...['success envelope', 'error envelope', 'paging meta', 'money is a number', 'date or time in another format'].map(
    (rule) => `| ${rule} | ${byRule.get(rule)?.length ?? 0} |`,
  ),
  '',
  '## Date and time shapes in use',
  '',
  '| Shape | Fields (sample) |',
  '| --- | --- |',
  ...[...dateShapes.entries()].map(
    ([shape, fields]) =>
      `| \`${shape}\` | ${fields.size} — ${[...fields]
        .slice(0, 3)
        .map((f) => `\`${f}\``)
        .join(', ')} |`,
  ),
  '',
  'All date-times are India time without an offset (decision R-E3 open: ISO 8601 with `+05:30`).',
  '',
];
for (const [rule, list] of byRule) {
  md.push(`## ${rule}`, '', '| Route | Detail |', '| --- | --- |');
  for (const f of list.slice(0, 60)) md.push(`| \`${f.route}\` | ${f.detail.replace(/\|/g, '\\|')} |`);
  if (list.length > 60) md.push(`| … | ${list.length - 60} more |`);
  md.push('');
}
if (!byRule.size) md.push('No deviations found.', '');
writeFileSync(path.join(root, 'docs', 'API_CONTRACT_AUDIT.md'), md.join('\n'));
console.log(
  JSON.stringify({
    responses: recorded.length,
    routes: routes.size,
    findings: Object.fromEntries([...byRule].map(([k, v]) => [k, v.length])),
  }),
);
