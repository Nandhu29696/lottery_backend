/**
 * Tracker B0 (NODEJS_BACKEND_REST_API_PLAN.md Phase 0, CUTOVER_PLAN.md gate G5): parity baseline.
 * Sends the installed customer app's calls to the unchanged PHP API and to Node, both on
 * the SAME local copy of the database, and compares the answers.
 *
 *   npx tsx scripts/parity-replay.ts --php http://localhost:8080 --node http://localhost:4000
 *     [--php-prefix /chakra/admin/auth] [--node-prefix /chakra/admin/auth]
 *     [--inputs parity-inputs.json] [--out docs/PARITY_REPORT.md]
 *     [--url-map <PHP url prefix>=<Node url prefix>]   (repeatable; e.g. the uploads folder)
 *
 * PHP itself runs from backend-node/parity (docker compose, see parity/README.md).
 *
 * Safety:
 * - both addresses must be on this computer (localhost / 127.0.0.1): never staging or production;
 * - only calls that read data are sent. Calls that change data (orders, recharge, withdraw,
 *   profile, bank, sign-up, notifications read, support) and login (it sends an SMS OTP)
 *   are listed in the report as "not replayed";
 * - sample inputs come from the local copy named in .env.e2e (DB_HOST must be this computer),
 *   or from --inputs;
 * - the report masks personal data (names, mobile numbers, bank, UPI, e-mail, tokens).
 *
 * The shop app's old PHP API ran on the old shop system's own database, which is not in this
 * database, so shop routes are not compared here.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------------------
// The installed app's calls
// ---------------------------------------------------------------------------

export interface Inputs {
  userId: number;
  kuberaUserId: number;
  ticketId: number;
  date: string;
  digitSubCategoryId: number;
  stateSubCategoryId: number;
}

export interface ParityCase {
  path: string;
  /** read: sent to both; write / sms: listed only, never sent */
  kind: 'read' | 'write' | 'sms';
  fields?: (i: Inputs) => Record<string, string | number>;
  note?: string;
}

const user = (i: Inputs) => ({ user_id: i.userId });
const kuberaUser = (i: Inputs) => ({ user_id: i.kuberaUserId });

export const CASES: ParityCase[] = [
  { path: '/login', kind: 'sms', note: 'sends an OTP by SMS' },
  { path: '/signup', kind: 'write' },
  // catalogue
  { path: '/getBanners', kind: 'read' },
  { path: '/getDigitGames', kind: 'read', fields: user },
  { path: '/get_digitgame_details', kind: 'read', fields: (i) => ({ id: i.digitSubCategoryId, user_id: i.userId }) },
  { path: '/get_kubera_active_games', kind: 'read', fields: user },
  { path: '/getStateLotteryGame', kind: 'read' },
  { path: '/get_statelottery_details', kind: 'read', fields: (i) => ({ id: i.stateSubCategoryId }) },
  { path: '/get_upi_details', kind: 'read' },
  { path: '/terms', kind: 'read' },
  { path: '/legal_policy', kind: 'read' },
  { path: '/privacy_policy_url', kind: 'read' },
  // tickets, results, notifications
  { path: '/get_my_lotteries', kind: 'read', fields: user },
  {
    path: '/get_my_digits_lotteries_new',
    kind: 'read',
    fields: (i) => ({ user_id: i.userId, ticket_id: i.ticketId }),
  },
  {
    path: '/get_my_digits_lotteries_last',
    kind: 'read',
    fields: (i) => ({ user_id: i.userId, ticket_id: i.ticketId }),
  },
  { path: '/get_my_state_lotteries2', kind: 'read', fields: (i) => ({ user_id: i.userId, ticket_id: i.ticketId }) },
  { path: '/get_kubera_current_tickets', kind: 'read', fields: kuberaUser },
  { path: '/get_kubera_all_tickets', kind: 'read', fields: kuberaUser },
  { path: '/get_kubera_winning_tickets', kind: 'read', fields: kuberaUser },
  { path: '/get_kubera_today_tickets', kind: 'read', fields: kuberaUser },
  { path: '/get_draw_results_by_date', kind: 'read', fields: (i) => ({ date: i.date }) },
  { path: '/getResultHistory', kind: 'read', fields: (i) => ({ subcategory_id: i.digitSubCategoryId }) },
  {
    path: '/getStateLotteryResultHistory',
    kind: 'read',
    fields: (i) => ({ subcategory_id: i.stateSubCategoryId }),
  },
  { path: '/getNotification', kind: 'read', fields: user },
  { path: '/get_notification_count', kind: 'read', fields: user },
  { path: '/markNotificationsasread', kind: 'write' },
  { path: '/submit_support_request', kind: 'write' },
  // orders
  { path: '/submitdigitsPrizeSelection_new', kind: 'write' },
  { path: '/add_kubera_tickets', kind: 'write' },
  { path: '/submitstatePrizeSelection', kind: 'write' },
  // wallet and profile
  { path: '/get_profile', kind: 'read', fields: user },
  { path: '/edit_profile', kind: 'write' },
  { path: '/get_transactions', kind: 'read', fields: user },
  { path: '/add_bankaccount', kind: 'write' },
  { path: '/update_bankaccount', kind: 'write' },
  { path: '/get_bank_details', kind: 'read', fields: user },
  { path: '/recharge_request', kind: 'write' },
  { path: '/withdraw_request', kind: 'write' },
];

// ---------------------------------------------------------------------------
// Comparing answers
// ---------------------------------------------------------------------------

export interface Difference {
  path: string;
  kind: 'missing in Node' | 'extra in Node' | 'type' | 'value' | 'key order' | 'array length';
  php?: string;
  node?: string;
}

const PERSONAL = /mobile|phone|e?mail|name|account|ifsc|upi|address|aadha?r|pan_?no|token|otp|password|device/i;
const typeOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/** A value as shown in the report: personal fields hidden, long text cut. */
export function shown(key: string, value: unknown): string {
  if (value === undefined) return '—';
  if (PERSONAL.test(key) && value !== null && value !== '') return '<hidden>';
  const text = typeof value === 'string' ? JSON.stringify(value) : (JSON.stringify(value) ?? String(value));
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

/**
 * Differences between the PHP and the Node answer: keys missing or extra, key order,
 * JSON types (a "1" string is not a 1 number for the app), values and array lengths.
 * Arrays are compared item by item up to the shorter length.
 */
export function diffJson(php: unknown, node: unknown, at = '$', out: Difference[] = []): Difference[] {
  const key =
    at
      .split(/[.[\]]/)
      .filter(Boolean)
      .pop() ?? '';
  if (typeOf(php) !== typeOf(node)) {
    out.push({
      path: at,
      kind: 'type',
      php: `${typeOf(php)} ${shown(key, php)}`,
      node: `${typeOf(node)} ${shown(key, node)}`,
    });
    return out;
  }
  if (Array.isArray(php) && Array.isArray(node)) {
    if (php.length !== node.length)
      out.push({ path: at, kind: 'array length', php: String(php.length), node: String(node.length) });
    for (let i = 0; i < Math.min(php.length, node.length); i++) diffJson(php[i], node[i], `${at}[${i}]`, out);
    return out;
  }
  if (php && typeof php === 'object' && node && typeof node === 'object') {
    const a = php as Record<string, unknown>;
    const b = node as Record<string, unknown>;
    for (const k of Object.keys(a))
      if (!(k in b)) out.push({ path: `${at}.${k}`, kind: 'missing in Node', php: shown(k, a[k]) });
    for (const k of Object.keys(b))
      if (!(k in a)) out.push({ path: `${at}.${k}`, kind: 'extra in Node', node: shown(k, b[k]) });
    const shared = (keys: string[], other: Record<string, unknown>) => keys.filter((k) => k in other);
    const orderA = shared(Object.keys(a), b);
    const orderB = shared(Object.keys(b), a);
    if (orderA.join(',') !== orderB.join(',')) {
      out.push({ path: at, kind: 'key order', php: orderA.join(', '), node: orderB.join(', ') });
    }
    for (const k of orderA) diffJson(a[k], b[k], `${at}.${k}`, out);
    return out;
  }
  if (php !== node) out.push({ path: at, kind: 'value', php: shown(key, php), node: shown(key, node) });
  return out;
}

/** Rewrites URL prefixes in every string of a PHP answer (its links point to the PHP server). */
export function mapUrls(value: unknown, map: [string, string][]): unknown {
  if (!map.length) return value;
  if (typeof value === 'string') return map.reduce((v, [from, to]) => v.split(from).join(to), value);
  if (Array.isArray(value)) return value.map((v) => mapUrls(v, map));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapUrls(v, map)]));
  }
  return value;
}

export const isLocalUrl = (url: string) => {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

interface Answer {
  status: number;
  json?: unknown;
  text: string;
}

async function call(
  base: string,
  prefix: string,
  route: string,
  fields: Record<string, string | number>,
): Promise<Answer> {
  const body = new URLSearchParams(Object.entries(fields).map(([k, v]) => [k, String(v)]));
  const res = await fetch(`${base}${prefix}${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
    redirect: 'manual',
  });
  const text = await res.text();
  // PHP may print notices before the JSON: compare from the first { or [
  const start = text.search(/[[{]/);
  try {
    return { status: res.status, json: JSON.parse(start > 0 ? text.slice(start) : text), text };
  } catch {
    return { status: res.status, text };
  }
}

/** Sample inputs from the local copy named in .env.e2e (refuses any other host). */
async function inputsFromLocalCopy(root: string): Promise<Inputs> {
  const file = path.join(root, '.env.e2e');
  if (!existsSync(file)) throw new Error('Missing .env.e2e (local MySQL copy) — or pass --inputs <file.json>.');
  const { parse } = await import('dotenv');
  const local = parse(readFileSync(file));
  if (!['localhost', '127.0.0.1', '::1'].includes(local.DB_HOST ?? '')) {
    throw new Error('.env.e2e must point to this computer (DB_HOST localhost / 127.0.0.1).');
  }
  const mysql = (await import('mysql2/promise')).default;
  const c = await mysql.createConnection({
    host: local.DB_HOST,
    port: Number(local.DB_PORT ?? 3306),
    user: local.DB_USER,
    password: local.DB_PASSWORD ?? '',
    database: local.DB_NAME,
    dateStrings: true,
  });
  const one = async (sql: string) => ((await c.query(sql)) as unknown as [Record<string, unknown>[]])[0][0] ?? {};
  try {
    // the customer with the most digit tickets on a draw that has a result
    const t = await one(`SELECT d.user_id, d.ticket_id FROM digits_prizeselection d
      JOIN draw_results r ON r.game_name = CAST(d.ticket_id AS CHAR)
      GROUP BY d.user_id, d.ticket_id ORDER BY COUNT(*) DESC LIMIT 1`);
    const k = await one('SELECT user_id FROM kubera_prizeselection GROUP BY user_id ORDER BY COUNT(*) DESC LIMIT 1');
    const date = await one(
      'SELECT MAX(l.draw_date) AS d FROM lotterygames l JOIN draw_results r ON r.game_name = CAST(l.id AS CHAR)',
    );
    const digit = await one("SELECT id FROM ticket_category WHERE category = '1' ORDER BY id LIMIT 1");
    const state = await one("SELECT id FROM ticket_category WHERE category = '2' ORDER BY id LIMIT 1");
    return {
      userId: Number(t.user_id ?? 0),
      ticketId: Number(t.ticket_id ?? 0),
      kuberaUserId: Number(k.user_id ?? 0),
      date: String(date.d ?? ''),
      digitSubCategoryId: Number(digit.id ?? 0),
      stateSubCategoryId: Number(state.id ?? 0),
    };
  } finally {
    await c.end();
  }
}

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const php = arg('php');
  const node = arg('node');
  if (!php || !node) {
    console.error(
      'usage: npx tsx scripts/parity-replay.ts --php <url> --node <url> [--inputs file.json] [--out file.md]',
    );
    process.exit(2);
  }
  if (!isLocalUrl(php) || !isLocalUrl(node)) {
    console.error(
      'Both --php and --node must be on this computer (localhost / 127.0.0.1): never staging or production.',
    );
    process.exit(2);
  }
  const phpPrefix = arg('php-prefix', '/chakra/admin/auth')!;
  const nodePrefix = arg('node-prefix', '/chakra/admin/auth')!;
  const out = path.resolve(root, arg('out', 'docs/PARITY_REPORT.md')!);
  const inputsFile = arg('inputs');
  const urlMap = process.argv
    .flatMap((a, i) => (a === '--url-map' ? [process.argv[i + 1] ?? ''] : []))
    .map((m) => m.split('=') as [string, string])
    .filter(([from, to]) => from && to !== undefined);
  const inputs: Inputs = inputsFile
    ? (JSON.parse(readFileSync(path.resolve(inputsFile), 'utf8')) as Inputs)
    : await inputsFromLocalCopy(root);

  const rows: string[] = [];
  const details: string[] = [];
  const count = { same: 0, differs: 0, failed: 0, notSent: 0 };
  for (const c of CASES) {
    if (c.kind !== 'read') {
      count.notSent++;
      rows.push(`| \`${c.path}\` | not replayed (${c.kind === 'sms' ? 'sends an SMS' : 'changes data'}) | — |`);
      continue;
    }
    const fields = c.fields?.(inputs) ?? {};
    let a: Answer;
    let b: Answer;
    try {
      [a, b] = await Promise.all([call(php, phpPrefix, c.path, fields), call(node, nodePrefix, c.path, fields)]);
    } catch (e) {
      count.failed++;
      rows.push(`| \`${c.path}\` | **call failed**: ${(e as Error).message} | — |`);
      continue;
    }
    const diffs: Difference[] = [];
    if (a.status !== b.status)
      diffs.push({ path: 'HTTP status', kind: 'value', php: String(a.status), node: String(b.status) });
    if (a.json === undefined || b.json === undefined) {
      if (a.text.trim() !== b.text.trim()) {
        diffs.push({
          path: 'body',
          kind: 'value',
          php: a.json === undefined ? `not JSON (${a.text.length} bytes)` : 'JSON',
          node: b.json === undefined ? `not JSON (${b.text.length} bytes)` : 'JSON',
        });
      }
    } else {
      diffJson(mapUrls(a.json, urlMap), b.json, '$', diffs);
    }
    if (diffs.length === 0) {
      count.same++;
      rows.push(`| \`${c.path}\` | same | 0 |`);
    } else {
      count.differs++;
      rows.push(`| \`${c.path}\` | **differs** | ${diffs.length} |`);
      details.push(
        `### \`${c.path}\`\n\nSent: ${Object.keys(fields).join(', ') || 'no fields'}\n\n| Where | Difference | PHP | Node |\n| --- | --- | --- | --- |\n` +
          diffs
            .slice(0, 40)
            .map((d) => `| \`${d.path}\` | ${d.kind} | ${d.php ?? ''} | ${d.node ?? ''} |`)
            .join('\n') +
          (diffs.length > 40 ? `\n\n…and ${diffs.length - 40} more.` : ''),
      );
    }
  }

  const mapped = urlMap.length
    ? ` Links rewritten before comparing: ${urlMap.map(([from, to]) => `${from} → ${to}`).join(', ')}.`
    : '';
  const report = `# Parity report — installed customer app (tracker B0)

Generated by \`scripts/parity-replay.ts\` on ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.
PHP and Node read the same local copy of the database. Only calls that read data were sent.
Personal data is hidden.${mapped}

Same: ${count.same} · Differ: ${count.differs} · Call failed: ${count.failed} · Not replayed: ${count.notSent}

Each difference is either fixed in Node or explained in PHP_VS_NODE_CHANGES.md before sign-off (CUTOVER_PLAN.md gate G5).

| Call | Result | Differences |
| --- | --- | --- |
${rows.join('\n')}

## Differences

${details.join('\n\n') || 'None.'}
`;
  writeFileSync(out, report);
  console.log(
    `Same ${count.same}, differ ${count.differs}, failed ${count.failed}, not replayed ${count.notSent}. Report: ${out}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
