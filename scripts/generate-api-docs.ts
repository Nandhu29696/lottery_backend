/**
 * Builds the API reference (docs/API_REFERENCE.md) and the Postman collection
 * (postman/chakra-api.postman_collection.json + environment) from:
 *   - the OpenAPI document of the /api/v1 routes (summaries, parameters, schemas),
 *   - the lists of PHP-compatible legacy routes (customer app and Sri Chakra shop app),
 *   - REAL request/response examples recorded while the test suite runs.
 *
 *   npm run docs:api        (runs the tests with the recorder, then this script)
 *
 * Personal data from the database copy (names, mobiles, bank/UPI details, e-mails,
 * tokens, OTPs) is replaced by placeholders before anything is written.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { db } from '../src/db/knex.js';
import { buildOpenApiDocument } from '../src/docs/openapi.js';
import { findPolicy } from '../src/modules/access/policy.js';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Schema = {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: unknown[];
  anyOf?: Schema[];
  oneOf?: Schema[];
  allOf?: Schema[];
  format?: string;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  default?: unknown;
  description?: string;
  example?: unknown;
};
interface Recorded {
  route: string | null;
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: Record<string, unknown>;
  files?: { field: string; name: string; type: string }[];
  status: number;
  contentType: string;
  response?: unknown;
}
interface Param {
  name: string;
  in: 'path' | 'query';
  required: boolean;
  schema: Schema;
  description?: string;
}
interface Endpoint {
  group: string;
  method: string;
  path: string; // express style, e.g. /api/v1/admin/draws/:drawId/result
  summary: string;
  description?: string;
  auth: 'none' | 'customer' | 'any' | 'admin' | 'superAdmin' | 'agent' | 'shop';
  params: Param[];
  bodySchema?: Schema;
  bodyKind?: 'json' | 'multipart' | 'form';
  idempotent: boolean;
  examples: Recorded[];
  legacy: boolean;
  /** Sri Chakra shop app route (SHOP_LEGACY_PREFIX) */
  shopLegacy?: boolean;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const examplesFile = process.argv[2];
if (!examplesFile) throw new Error('usage: tsx scripts/generate-api-docs.ts <examples.jsonl>');

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

createApp(); // registers every route in the OpenAPI registry
const openapi = buildOpenApiDocument() as unknown as {
  paths: Record<
    string,
    Record<
      string,
      {
        summary?: string;
        description?: string;
        tags?: string[];
        security?: unknown[];
        parameters?: Param[];
        requestBody?: { content: Record<string, { schema: Schema }> };
      }
    >
  >;
  components?: { schemas?: Record<string, Schema> };
};
const components = openapi.components?.schemas ?? {};
const recorded = readFileSync(examplesFile, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Recorded)
  .filter((r) => r.route);

const L = env.LEGACY_PREFIX;
const LEGACY: [string, string, string, 'form' | 'multipart' | 'query'][] = [
  [
    'Legacy app: auth',
    '/login',
    'Send a login OTP to an existing customer (the current app compares the returned OTP)',
    'form',
  ],
  ['Legacy app: auth', '/signup', 'Register a customer (optional referral code) and send an OTP', 'form'],
  ['Legacy app: catalogue', '/getBanners', 'Banners active today', 'form'],
  ['Legacy app: catalogue', '/getDigitGames', 'Digit games with prices and the draws on sale', 'form'],
  ['Legacy app: catalogue', '/get_digitgame_details', 'Draw times and prices of one digit game', 'form'],
  ['Legacy app: catalogue', '/get_kubera_active_games', 'The Kubera draw currently on sale with prices', 'form'],
  ['Legacy app: catalogue', '/getStateLotteryGame', 'State lottery games (product hidden in the app)', 'form'],
  ['Legacy app: catalogue', '/get_statelottery_details', 'Details of a state lottery game', 'form'],
  ['Legacy app: catalogue', '/get_upi_details', 'UPI account to pay a deposit to (rotates by time slot)', 'form'],
  ['Legacy app: catalogue', '/terms', 'Terms page (HTML)', 'query'],
  ['Legacy app: catalogue', '/privacy_policy_url', 'Privacy page (HTML)', 'query'],
  ['Legacy app: catalogue', '/legal_policy', 'Legal policy page (HTML)', 'query'],
  [
    'Legacy app: purchases',
    '/submitdigitsPrizeSelection_new',
    'Buy 1D/2D/3D/4D tickets (charges the total sent by the app, PHP behaviour)',
    'form',
  ],
  ['Legacy app: purchases', '/add_kubera_tickets', 'Buy Kubera tickets for one position', 'form'],
  [
    'Legacy app: purchases',
    '/submitstatePrizeSelection',
    'State lottery purchase — answers "not available" (D14)',
    'form',
  ],
  ['Legacy app: wallet', '/get_profile', 'Profile, wallet, winnings and withdrawal totals', 'form'],
  ['Legacy app: wallet', '/edit_profile', 'Change name and/or profile picture (multipart)', 'multipart'],
  ['Legacy app: wallet', '/get_transactions', 'Wallet transactions of the customer', 'form'],
  ['Legacy app: wallet', '/add_bankaccount', 'Add the bank account', 'form'],
  ['Legacy app: wallet', '/update_bankaccount', 'Update the bank account', 'form'],
  ['Legacy app: wallet', '/get_bank_details', 'The bank account', 'form'],
  ['Legacy app: wallet', '/recharge_request', 'Deposit request with payment proof (multipart)', 'multipart'],
  ['Legacy app: wallet', '/withdraw_request', 'Withdrawal request', 'form'],
  ['Legacy app: history', '/get_my_lotteries', 'Digit draws the customer played', 'form'],
  ['Legacy app: history', '/get_my_digits_lotteries_new', 'Ticket detail of one draw (screen 1)', 'form'],
  ['Legacy app: history', '/get_my_digits_lotteries_last', 'Ticket detail of one draw (screen 2)', 'form'],
  ['Legacy app: history', '/get_my_state_lotteries2', 'State lottery tickets', 'form'],
  ['Legacy app: history', '/get_kubera_current_tickets', 'Kubera tickets of the current draw', 'form'],
  ['Legacy app: history', '/get_kubera_all_tickets', 'All Kubera tickets', 'form'],
  ['Legacy app: history', '/get_kubera_winning_tickets', 'Winning Kubera tickets of today', 'form'],
  ['Legacy app: history', '/get_kubera_today_tickets', 'Kubera tickets of today', 'form'],
  ['Legacy app: history', '/get_draw_results_by_date', 'Digit and Kubera results of a date', 'form'],
  ['Legacy app: history', '/getResultHistory', 'Digit result history (PHP table, empty — 6.3)', 'form'],
  ['Legacy app: history', '/getStateLotteryResultHistory', 'State result history (PHP table, empty — 6.3)', 'form'],
  ['Legacy app: history', '/getNotification', 'Unread notifications', 'form'],
  ['Legacy app: history', '/get_notification_count', 'Number of unread notifications', 'form'],
  ['Legacy app: history', '/markNotificationsasread', 'Mark notifications read (the app sends GET ?user_id=)', 'query'],
  ['Legacy app: history', '/submit_support_request', 'Send a support message', 'form'],
];

/** Plan P4: the installed Sri Chakra shop app (served when SHOP_LEGACY_ROUTES_ENABLED). */
const S = env.SHOP_LEGACY_PREFIX;
const SHOP_LEGACY: [string, string, string, 'form' | 'json' | 'query'][] = [
  [
    'Legacy shop app: account',
    '/shop_login',
    'Shop sign-in with mobile + device id (`unique_id`); refused while not activated',
    'form',
  ],
  [
    'Legacy shop app: account',
    '/register_shop',
    'Register a shop (name, mobile, device id, region, area, 3-character code); waits for activation',
    'form',
  ],
  ['Legacy shop app: account', '/get_regions', 'Active regions', 'query'],
  ['Legacy shop app: account', '/get_areas', 'Active areas of a region', 'form'],
  [
    'Legacy shop app: account',
    '/check_shop_status',
    'Is the shop active (`status "0"` makes the app sign out)',
    'form',
  ],
  ['Legacy shop app: catalogue', '/getDigitGames', 'Digit draws on sale now, one per lottery', 'form'],
  [
    'Legacy shop app: catalogue',
    '/get_digitgame_details',
    'Prices and prizes of a digit draw (1D, 2D, 3D / 4D tiers)',
    'form',
  ],
  ['Legacy shop app: catalogue', '/get_kubera_active_games', 'The Kubera draw on sale with price and prize', 'form'],
  ['Legacy shop app: catalogue', '/get_digits_sub_category', 'Digit lotteries (report tabs)', 'query'],
  [
    'Legacy shop app: sales',
    '/generate_bill_no',
    'Take the next digit bill number (unique, reserved for this shop)',
    'form',
  ],
  ['Legacy shop app: sales', '/generate_bill_no_kubera', 'Take the next Kubera bill number', 'form'],
  [
    'Legacy shop app: sales',
    '/add_digit_bulk_tickets',
    'Sell a digit bill: server prices, reserved bill number, open draw, active shop (JSON)',
    'json',
  ],
  ['Legacy shop app: sales', '/add_kubera_bulk_tickets', 'Sell a Kubera bill (JSON)', 'json'],
  [
    'Legacy shop app: sales',
    '/add_digit_tickets',
    'Single digit sale: not used by the app; answers "use the bulk endpoint"',
    'json',
  ],
  [
    'Legacy shop app: sales',
    '/add_kubera_tickets',
    'Single Kubera sale: not used by the app; answers "use the bulk endpoint"',
    'json',
  ],
  ['Legacy shop app: reports', '/get_digits_today_tickets', 'Digit tickets of the shop today, by draw time', 'form'],
  [
    'Legacy shop app: reports',
    '/get_kubera_today_tickets',
    'Kubera tickets of the shop today, with Won / Lost / Pending',
    'form',
  ],
  [
    'Legacy shop app: reports',
    '/get_shop_account_report',
    'Sales, winnings and balance per day and draw (digits and Kubera)',
    'form',
  ],
  ['Legacy shop app: reports', '/get_draw_results_by_date', 'Digit results of a date', 'form'],
  ['Legacy shop app: reports', '/get_draw_results_kubera_by_date', 'Kubera results of a date', 'form'],
];

// ---------------------------------------------------------------------------
// Personal data → placeholders
// ---------------------------------------------------------------------------

const PLACEHOLDER: [RegExp, Json][] = [
  [/^(mobile|mobileNo|mobile_number|phone|customerMobile|mobileno)$/i, '9876543210'],
  [
    /^(user_name|name|customerName|agentName|payerName|name_in_book|accountHolderName|agent_name|customer_name|username)$/i,
    'Sample Name',
  ],
  [/email/i, 'user@example.com'],
  [/^(upi|upiId|upi_id|upi_address)$/i, 'sample@okaxis'],
  [/^acc(ount)?[_ ]?(no|num|number)$/i, '000011112222'],
  [/^(ifsc|ifsc_code|ifscCode)$/i, 'SBIN0001234'],
  [/^(accessToken|refreshToken|token|access_token|refresh_token)$/i, '<token>'],
  [/^otp$/i, '123456'],
  [/password/i, '••••••'],
];
function scrub(value: unknown, key = ''): Json {
  if (key) {
    // OTP returned as `code` when API_RETURN_OTP=true (error codes are words, so they stay)
    if (key === 'code' && typeof value === 'string' && /^\d{4,8}$/.test(value)) return '123456';
    const rule = PLACEHOLDER.find(([re]) => re.test(key));
    if (rule && value !== null && value !== undefined && typeof value !== 'object') {
      if (/^name$/i.test(key) && typeof value === 'string' && !/\s|[a-z]/i.test(value)) return value as Json;
      return rule[1];
    }
  }
  if (Array.isArray(value)) return value.map((v) => scrub(v));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, k)]));
  }
  if (typeof value === 'string')
    return value.replace(/\b[6-9]\d{9}\b/g, '9876543210').replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<token>');
  return (value ?? null) as Json;
}
const scrubUrl = (url: string) => url.replace(/\b[6-9]\d{9}\b/g, '9876543210');

/** Long lists are shortened to 2 entries so examples stay readable. */
function shorten(value: Json): { value: Json; shortened: boolean } {
  let shortened = false;
  const walk = (v: Json): Json => {
    if (Array.isArray(v)) {
      if (v.length > 2) shortened = true;
      return v.slice(0, 2).map(walk);
    }
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { value: walk(value), shortened };
}

// ---------------------------------------------------------------------------
// Schemas → example values and field tables
// ---------------------------------------------------------------------------

const resolve = (s: Schema | undefined): Schema | undefined => {
  if (!s) return s;
  if (s.$ref) return resolve(components[s.$ref.split('/').pop()!]);
  if (s.allOf?.length) {
    return s.allOf.map(resolve).reduce<Schema>(
      (acc, part) => ({
        ...acc,
        ...part,
        properties: { ...acc.properties, ...part?.properties },
        required: [...(acc.required ?? []), ...(part?.required ?? [])],
      }),
      {},
    );
  }
  return s;
};
const typeOf = (s: Schema): string => {
  const r = resolve(s) ?? {};
  if (r.anyOf || r.oneOf)
    return (r.anyOf ?? r.oneOf)!
      .map((x) => typeOf(x))
      .filter((t) => t !== 'null')
      .join(' | ');
  if (r.enum) return 'enum';
  const t = Array.isArray(r.type) ? r.type.filter((x) => x !== 'null').join(' | ') : r.type;
  if (t === 'array') return `${typeOf(r.items ?? {})}[]`;
  return t ?? 'any';
};
function exampleOf(s: Schema | undefined, name = ''): Json {
  const r = resolve(s);
  if (!r) return null;
  if (r.example !== undefined) return r.example as Json;
  if (r.default !== undefined) return r.default as Json;
  if (r.enum?.length) return r.enum[0] as Json;
  if (r.anyOf || r.oneOf)
    return exampleOf(
      (r.anyOf ?? r.oneOf)!.find((x) => resolve(x)?.type !== 'null'),
      name,
    );
  const t = Array.isArray(r.type) ? r.type.find((x) => x !== 'null') : r.type;
  if (t === 'object' || r.properties) {
    return Object.fromEntries(Object.entries(r.properties ?? {}).map(([k, v]) => [k, exampleOf(v, k)]));
  }
  if (t === 'array') return [exampleOf(r.items, name)];
  if (t === 'integer' || t === 'number') return r.minimum !== undefined && r.minimum > 0 ? r.minimum : 1;
  if (t === 'boolean') return true;
  if (r.format === 'binary') return '<file>';
  if (r.format === 'email' || /email/i.test(name)) return 'user@example.com';
  if (/date/i.test(name)) return '2026-11-07';
  if (/time/i.test(name)) return '10:00';
  if (/mobile|phone/i.test(name)) return '9876543210';
  if (/amount|price|total|com/i.test(name)) return '100';
  return 'string';
}
function rules(s: Schema): string {
  const r = resolve(s) ?? {};
  const parts: string[] = [];
  if (r.enum) parts.push(`one of ${r.enum.map((e) => `\`${String(e)}\``).join(', ')}`);
  if (r.anyOf || r.oneOf) {
    const inner = (r.anyOf ?? r.oneOf)!.map((x) => resolve(x)).find((x) => x?.type !== 'null');
    if (inner?.enum) parts.push(`one of ${inner.enum.map((e) => `\`${String(e)}\``).join(', ')}`);
  }
  if (r.minimum !== undefined) parts.push(`min ${r.minimum}`);
  if (r.maximum !== undefined) parts.push(`max ${r.maximum}`);
  if (r.minLength !== undefined) parts.push(`min length ${r.minLength}`);
  if (r.maxLength !== undefined) parts.push(`max length ${r.maxLength}`);
  if (r.minItems !== undefined) parts.push(`min ${r.minItems} items`);
  if (r.maxItems !== undefined) parts.push(`max ${r.maxItems} items`);
  if (r.pattern) parts.push(`pattern \`${r.pattern}\``);
  if (r.format && r.format !== 'binary') parts.push(r.format);
  if (r.default !== undefined) parts.push(`default \`${JSON.stringify(r.default)}\``);
  if (r.description) parts.push(r.description);
  return parts.join('; ');
}
function fieldRows(s: Schema | undefined, prefix = ''): string[] {
  const r = resolve(s);
  if (!r?.properties) return [];
  const rows: string[] = [];
  for (const [name, child] of Object.entries(r.properties)) {
    const full = `${prefix}${name}`;
    const required = r.required?.includes(name) ? 'yes' : 'no';
    rows.push(
      `| \`${full}\` | ${typeOf(child).replace(/\|/g, '\\|')} | ${required} | ${rules(child).replace(/\|/g, '\\|') || '—'} |`,
    );
    const c = resolve(child);
    const nested = c?.type === 'array' ? resolve(c.items) : c;
    if (nested?.properties) rows.push(...fieldRows(nested, `${full}${c?.type === 'array' ? '[]' : ''}.`));
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Endpoint catalogue
// ---------------------------------------------------------------------------

const toExpress = (p: string) => p.replace(/\{(\w+)\}/g, ':$1');
const examplesFor = (method: string, route: string, legacy: boolean) =>
  recorded.filter((r) => r.route === route && (legacy || r.method === method.toUpperCase()));

function authFor(p: string, secured: boolean): Endpoint['auth'] {
  if (!secured) return 'none';
  if (p === '/api/v1/auth/shop/login') return 'none';
  if (p.startsWith('/api/v1/shop/')) return 'shop';
  if (p.startsWith('/api/v1/agent/')) return 'agent';
  if (p.startsWith('/api/v1/admin/')) return 'admin';
  if (/^\/api\/v1\/(me|orders|payment-accounts)/.test(p)) return 'customer';
  return 'any';
}

const endpoints: Endpoint[] = [];
for (const [oaPath, ops] of Object.entries(openapi.paths)) {
  for (const [method, op] of Object.entries(ops)) {
    const p = toExpress(oaPath);
    const content = op.requestBody?.content ?? {};
    const kind = content['multipart/form-data'] ? 'multipart' : content['application/json'] ? 'json' : undefined;
    endpoints.push({
      group: op.tags?.[0] ?? 'Other',
      method: method.toUpperCase(),
      path: p,
      summary: op.summary ?? '',
      description: op.description,
      auth: authFor(p, Boolean(op.security?.length)),
      params: (op.parameters ?? []) as Param[],
      bodySchema: kind ? (content['multipart/form-data'] ?? content['application/json'])!.schema : undefined,
      bodyKind: kind,
      idempotent: false,
      examples: examplesFor(method, p, false),
      legacy: false,
    });
  }
}
// Phase A1: admin routes are allowed by permission (src/modules/access/policy.ts), not by admin type
for (const e of endpoints) {
  e.idempotent =
    e.examples.some((x) => x.headers['idempotency-key']) ||
    (/\/orders\/|\/me\/withdrawals$|\/payouts$/.test(e.path) && e.method === 'POST');
}
for (const [group, name, summary, kind] of LEGACY) {
  const route = `${L}${name}`;
  const examples = examplesFor('POST', route, true);
  endpoints.push({
    group,
    method: kind === 'query' ? 'GET' : 'POST',
    path: route,
    summary,
    auth: 'none',
    params: [],
    bodyKind: kind === 'query' ? undefined : kind === 'multipart' ? 'multipart' : 'form',
    idempotent: false,
    examples,
    legacy: true,
  });
}
for (const [group, name, summary, kind] of SHOP_LEGACY) {
  const route = `${S}${name}`;
  endpoints.push({
    group,
    method: kind === 'query' ? 'GET' : 'POST',
    path: route,
    summary,
    auth: 'none',
    params: [],
    bodyKind: kind === 'query' ? undefined : kind,
    idempotent: false,
    examples: examplesFor('POST', route, true),
    legacy: true,
    shopLegacy: true,
  });
}
const systemRoutes: Endpoint[] = [
  {
    group: 'System',
    method: 'GET',
    path: '/health',
    summary: 'Liveness (process is up)',
    auth: 'none',
    params: [],
    idempotent: false,
    examples: [],
    legacy: false,
  },
  {
    group: 'System',
    method: 'GET',
    path: '/ready',
    summary: 'Readiness (database reachable)',
    auth: 'none',
    params: [],
    idempotent: false,
    examples: [],
    legacy: false,
  },
  {
    group: 'System',
    method: 'GET',
    path: '/metrics',
    summary: 'Prometheus metrics (Bearer METRICS_TOKEN, or loopback only)',
    auth: 'none',
    params: [],
    idempotent: false,
    examples: [],
    legacy: false,
  },
];
// /health and /ready are already in the OpenAPI document: add only what is missing
for (const route of systemRoutes) {
  const existing = endpoints.find((e) => e.method === route.method && e.path === route.path);
  if (existing) existing.group = 'System';
  else endpoints.push(route);
}

for (const e of endpoints) if (e.group === 'System') e.examples = examplesFor(e.method, e.path, false);

/** Legacy routes always answer HTTP 200: success or failure is the PHP `status` field of the body. */
const legacySuccess = (x: Recorded) => {
  const status = (x.response as { status?: unknown } | null)?.status;
  return status === 1 || status === '1' || status === true || status === 'success';
};
const best = (e: Endpoint) => {
  const ok = e.examples.filter((x) => x.status < 300);
  const succeeded = e.legacy ? ok.filter(legacySuccess) : ok;
  const pool = succeeded.length ? succeeded : ok;
  const withBody = pool.filter((x) => x.body || x.files);
  return (e.method === 'GET' ? pool : withBody.length ? withBody : pool)[0];
};
const failure = (e: Endpoint) =>
  e.examples.find((x) => x.status === 422) ??
  e.examples.find((x) => x.status === 409) ??
  e.examples.find((x) => x.status >= 400 && x.status < 500 && x.status !== 429) ??
  (e.legacy
    ? e.examples.find((x) => x.status < 300 && !legacySuccess(x) && x.contentType.includes('json'))
    : undefined);

// ---------------------------------------------------------------------------
// Postman collection (v2.1)
// ---------------------------------------------------------------------------

const TOKEN_VAR: Record<Endpoint['auth'], string | null> = {
  none: null,
  customer: 'customerToken',
  any: 'customerToken',
  admin: 'adminToken',
  superAdmin: 'adminToken',
  agent: 'agentToken',
  shop: 'shopToken',
};
const AUTH_TEXT: Record<Endpoint['auth'], string> = {
  none: 'None',
  customer: 'Bearer token of a **customer**',
  any: 'Bearer token (customer, agent or admin)',
  admin: 'Bearer token of an **admin-panel user** (admin or staff)',
  superAdmin: 'Bearer token of the **super admin**',
  agent: 'Bearer token of an **agent**',
  shop: 'Bearer token of a **shop** (`POST /api/v1/auth/shop/login`)',
};

/** Auth line of an endpoint; admin routes name the permission(s) of their policy. */
function authText(e: Endpoint): string {
  if (e.auth !== 'admin' && e.auth !== 'superAdmin') return AUTH_TEXT[e.auth];
  const policy = findPolicy(e.method, e.path.replace(/^\/api\/v1/, ''));
  if (!policy) return `${AUTH_TEXT.admin} — super admin only (no policy)`;
  if (policy.allow === 'any') return `${AUTH_TEXT.admin} — any admin-panel user (own data; approvers see all)`;
  const list = policy.allow.map((p) => `\`${p}\``).join(' or ');
  return `${AUTH_TEXT.admin} with permission ${list}`;
}

// ---------------------------------------------------------------------------
// Path variables of READ requests -> collection variables with defaults taken
// from rows that exist when the collection is generated (ids only). Write
// requests keep the temporary ids recorded by the tests, so running them by
// accident hits a row that no longer exists instead of real data.
// ---------------------------------------------------------------------------

const firstId = async (sql: string): Promise<string> => {
  const [rows] = (await db.raw(sql)) as [Record<string, unknown>[]];
  const value = rows[0] ? Object.values(rows[0])[0] : undefined;
  return value === undefined || value === null ? '1' : String(value);
};
const demoAgent = await firstId(
  'SELECT a.id FROM agents a WHERE EXISTS (SELECT 1 FROM kubera_tickets k WHERE k.agent_id = a.id) AND EXISTS (SELECT 1 FROM 3d_lottery t WHERE t.agent_id = a.id) ORDER BY a.id LIMIT 1',
);
const demoCustomer = await firstId(
  'SELECT d.user_id FROM digits_prizeselection d JOIN users u ON u.id = d.user_id ORDER BY d.id DESC LIMIT 1',
);
const PATH_VARS: {
  prefix: string;
  param: string;
  variable: string;
  value: Promise<string> | string;
  description: string;
}[] = [
  {
    prefix: '/api/v1/admin/agents/',
    param: 'id',
    variable: 'agentId',
    value: demoAgent,
    description: 'An agent id (admin routes)',
  },
  {
    prefix: '/api/v1/admin/users/',
    param: 'id',
    variable: 'userId',
    value: demoCustomer,
    description: 'A customer id (admin routes)',
  },
  {
    prefix: '/api/v1/admin/price-tables/',
    param: 'id',
    variable: 'priceTableId',
    value: firstId('SELECT id FROM 3d_lottery WHERE agent_id = 0 ORDER BY id LIMIT 1'),
    description: 'An admin digit price table',
  },
  {
    prefix: '/api/v1/admin/draws/',
    param: 'drawId',
    variable: 'drawId',
    value: firstId('SELECT CAST(game_name AS UNSIGNED) FROM draw_results ORDER BY id DESC LIMIT 1'),
    description: 'A digit draw (lotterygames.id) with a declared result',
  },
  {
    prefix: '/api/v1/admin/kubera-draws/',
    param: 'drawId',
    variable: 'kuberaDrawId',
    value: firstId('SELECT CAST(game_name AS UNSIGNED) FROM kubera_draw_results ORDER BY id DESC LIMIT 1'),
    description: 'A Kubera draw with a declared result',
  },
  {
    prefix: '/api/v1/admin/deposits/',
    param: 'id',
    variable: 'depositId',
    value: firstId("SELECT id FROM recharge_request WHERE payment_proof <> '' ORDER BY id DESC LIMIT 1"),
    description: 'A deposit request with a payment proof',
  },
  {
    prefix: '/api/v1/agent/price-tables/',
    param: 'id',
    variable: 'agentPriceTableId',
    value: firstId('SELECT id FROM 3d_lottery WHERE agent_id = ' + Number(demoAgent) + ' ORDER BY id LIMIT 1'),
    description: 'A price table of the agent you logged in as',
  },
  {
    prefix: '/api/v1/me/tickets/digits/',
    param: 'drawId',
    variable: 'myDrawId',
    value: firstId(
      'SELECT ticket_id FROM digits_prizeselection WHERE user_id = ' +
        Number(demoCustomer) +
        ' ORDER BY id DESC LIMIT 1',
    ),
    description: 'A draw the logged-in customer bought tickets in',
  },
  {
    prefix: '/api/v1/digit-games/',
    param: 'subCategoryId',
    variable: 'subCategoryId',
    value: '7',
    description: 'A digit game (ticket_category id, e.g. 7 = Dear lottery)',
  },
];
const pathVarValues = new Map<string, { value: string; description: string }>();
for (const v of PATH_VARS) pathVarValues.set(v.variable, { value: await v.value, description: v.description });
const pathVariableFor = (e: Endpoint, param: string) =>
  e.method === 'GET' ? PATH_VARS.find((v) => v.param === param && e.path.startsWith(v.prefix))?.variable : undefined;

function urlParts(e: Endpoint, example?: Recorded) {
  const exampleUrl = example ? scrubUrl(example.url) : undefined;
  const [examplePath, exampleQuery] = (exampleUrl ?? '').split('?');
  const templateSegs = e.path.split('/').filter(Boolean);
  const exampleSegs = (examplePath ?? '').split('/').filter(Boolean);
  const variables = templateSegs
    .map((seg, i) => {
      if (!seg.startsWith(':')) return null;
      const variable = pathVariableFor(e, seg.slice(1));
      return { key: seg.slice(1), value: variable ? `{{${variable}}}` : (exampleSegs[i] ?? '1') };
    })
    .filter((v): v is { key: string; value: string } => Boolean(v));
  const queryFromExample = exampleQuery
    ? [...new URLSearchParams(exampleQuery).entries()].map(([key, value]) => ({ key, value }))
    : [];
  const declared = e.params.filter((p) => p.in === 'query');
  const query = [
    ...queryFromExample.map((q) => ({ ...q, description: declared.find((d) => d.name === q.key)?.description })),
    ...declared
      .filter((d) => !queryFromExample.some((q) => q.key === d.name))
      .map((d) => ({
        key: d.name,
        value: String(exampleOf(d.schema, d.name)),
        disabled: true,
        description: rules(d.schema),
      })),
  ];
  const raw = `{{baseUrl}}${e.path}${
    query.length
      ? `?${query
          .filter((q) => !('disabled' in q))
          .map((q) => `${q.key}=${q.value}`)
          .join('&')}`
      : ''
  }`;
  return {
    raw: raw.replace(/\?$/, ''),
    host: ['{{baseUrl}}'],
    path: templateSegs,
    variable: variables.length ? variables : undefined,
    query: query.length ? query : undefined,
  };
}

function postmanBody(e: Endpoint, example?: Recorded) {
  if (!e.bodyKind) return undefined;
  const body = example?.body
    ? (scrub(example.body) as Record<string, Json>)
    : ((exampleOf(e.bodySchema) as Record<string, Json> | null) ?? {});
  if (e.bodyKind === 'json') {
    return { mode: 'raw', raw: JSON.stringify(body, null, 2), options: { raw: { language: 'json' } } };
  }
  if (e.bodyKind === 'form') {
    return {
      mode: 'urlencoded',
      urlencoded: Object.entries(body).map(([key, value]) => ({
        key,
        value: typeof value === 'string' ? value : JSON.stringify(value),
      })),
    };
  }
  const files = example?.files ?? [];
  const fields = Object.entries(body).filter(([, v]) => v !== '<file>');
  const fileFields = files.length
    ? files.map((f) => f.field)
    : Object.entries(body)
        .filter(([, v]) => v === '<file>')
        .map(([k]) => k);
  return {
    mode: 'formdata',
    formdata: [
      ...fields.map(([key, value]) => ({
        key,
        value: typeof value === 'string' ? value : JSON.stringify(value),
        type: 'text',
      })),
      ...fileFields.map((key) => ({
        key,
        type: 'file',
        src: [] as string[],
        description: 'Choose an image (jpg, png, gif, webp; proofs also pdf), max 5 MB',
      })),
    ],
  };
}

function headersFor(e: Endpoint) {
  const h: { key: string; value: string; description?: string }[] = [];
  if (e.bodyKind === 'json') h.push({ key: 'Content-Type', value: 'application/json' });
  if (e.idempotent)
    h.push({
      key: 'Idempotency-Key',
      value: '{{$guid}}',
      description: 'New UUID per user action; reuse it only to retry the same request',
    });
  return h;
}

function testScript(e: Endpoint, example?: Recorded): string[] {
  const expected = example?.status ?? (e.method === 'POST' && !e.legacy ? 201 : 200);
  const statusCheck = e.path.endsWith('/proof')
    ? `pm.test('HTTP 200 (404 when the proof file is not on this server)', function () { pm.expect([200, 404]).to.include(pm.response.code); });`
    : `pm.test('HTTP ${expected}', function () { pm.response.to.have.status(${expected}); });`;
  const lines = [
    statusCheck,
    `pm.test('answers within 2 s', function () { pm.expect(pm.response.responseTime).to.be.below(2000); });`,
  ];
  if (!e.legacy && e.path.startsWith('/api/v1') && (example?.contentType ?? 'application/json').includes('json')) {
    lines.push(`pm.test('success envelope', function () { pm.expect(pm.response.json().success).to.eql(true); });`);
  }
  if (e.legacy && e.bodyKind !== undefined) {
    lines.push(`pm.test('PHP-style JSON body', function () { pm.expect(pm.response.json()).to.be.an('object'); });`);
  }
  if (e.path === '/api/v1/auth/staff/login') {
    lines.push(
      `const d = pm.response.json().data;`,
      `if (d && d.staff.type === 'admin') { pm.collectionVariables.set('adminToken', d.accessToken); }`,
      `if (d && d.staff.type === 'agent') { pm.collectionVariables.set('agentToken', d.accessToken); }`,
      `if (d) { pm.collectionVariables.set('refreshToken', d.refreshToken); }`,
    );
  }
  if (e.path === '/api/v1/auth/customer/otp/verify') {
    lines.push(
      `const d = pm.response.json().data;`,
      `if (d) { pm.collectionVariables.set('customerToken', d.accessToken); pm.collectionVariables.set('refreshToken', d.refreshToken); pm.collectionVariables.set('customerId', d.user.id); }`,
    );
  }
  if (e.path === '/api/v1/auth/shop/login') {
    lines.push(
      `const d = pm.response.json().data;`,
      `if (d) { pm.collectionVariables.set('shopToken', d.accessToken); pm.collectionVariables.set('shopId', String(d.shop.id)); }`,
    );
  }
  if (e.path === `${S}/shop_login` || e.path === `${S}/register_shop`) {
    lines.push(
      `const b = pm.response.json();`,
      `if (b.user_id) { pm.collectionVariables.set('shopId', String(b.user_id)); }`,
    );
  }
  if (e.path === '/api/v1/auth/refresh') {
    lines.push(
      `const d = pm.response.json().data;`,
      `if (d) { pm.collectionVariables.set('refreshToken', d.refreshToken); }`,
    );
  }
  if (e.path === `${L}/login` || e.path === `${L}/signup`) {
    lines.push(
      `const b = pm.response.json();`,
      `if (b.otp) { pm.collectionVariables.set('otp', String(b.otp)); }`,
      `if (b.user_id || b.userId) { pm.collectionVariables.set('customerId', String(b.user_id || b.userId)); }`,
    );
  }
  return lines;
}

function postmanResponse(e: Endpoint, example: Recorded, name: string) {
  const isJson = example.contentType.includes('json');
  return {
    name,
    originalRequest: {
      method: e.method,
      header: headersFor(e),
      url: urlParts(e, example),
      body: postmanBody(e, example),
    },
    status: String(example.status),
    code: example.status,
    _postman_previewlanguage: isJson ? 'json' : 'text',
    header: [{ key: 'Content-Type', value: example.contentType || 'application/json' }],
    body: isJson
      ? JSON.stringify(shorten(scrub(example.response)).value, null, 2)
      : String(scrub(String(example.response ?? ''))),
  };
}

const groupOrder = (g: string) =>
  g === 'Auth'
    ? 0
    : g.startsWith('Catalogue') || g === 'Content'
      ? 1
      : g.startsWith('Legacy shop')
        ? 9.5
        : g.startsWith('Legacy')
          ? 9
          : g === 'System'
            ? 10
            : g.startsWith('Admin')
              ? 5
              : g === 'Agent'
                ? 6
                : 3;
const groups = [...new Set(endpoints.map((e) => e.group))].sort(
  (a, b) => groupOrder(a) - groupOrder(b) || a.localeCompare(b),
);

const collection = {
  info: {
    _postman_id: randomUUID(),
    name: 'Chakrayudha Lottery API (Node.js)',
    description: [
      'All endpoints of the Node.js backend: `/api/v1` (token-secured), the PHP-compatible legacy routes the current customer Android app calls, and the legacy routes of the Sri Chakra shop app (enabled by default; set `SHOP_LEGACY_ROUTES_ENABLED=false` to disable).',
      '',
      '**Start here:** set `baseUrl` (and the login variables), then run **Auth → Staff login** (admin), **Auth → Staff login (agent)** and **Auth → Request OTP / Verify OTP** (customer) and **Shop app → Shop sign-in** (an active shop: `shopMobile` + `shopDeviceId`). The test scripts store the tokens in collection variables.',
      '',
      'Examples under each request are real responses recorded from the test suite (personal data replaced). Generated by `npm run docs:api` — do not edit by hand. Full reference: `docs/API_REFERENCE.md`.',
      '',
      '⚠️ Use a local or staging database: write requests (purchases, deposits, admin changes) change data.',
    ].join('\n'),
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:4000' },
    { key: 'adminUsername', value: 'superadmin' },
    { key: 'adminPassword', value: '' },
    { key: 'agentUsername', value: '' },
    { key: 'agentPassword', value: '' },
    { key: 'customerMobile', value: '9876543210' },
    {
      key: 'otp',
      value: '',
      description: 'Filled by legacy login/signup; for v1 use the SMS code (or OTP_DEV_BYPASS_CODE locally)',
    },
    { key: 'customerId', value: '' },
    { key: 'shopMobile', value: '', description: 'Mobile of an ACTIVE shop (Shops screen of the panel)' },
    {
      key: 'shopDeviceId',
      value: '',
      description: 'Device id of the shop (the app sends the first 6 characters of the Android id)',
    },
    { key: 'shopId', value: '', description: 'Filled by shop sign-in (v1 or legacy)' },
    { key: 'adminToken', value: '' },
    { key: 'agentToken', value: '' },
    { key: 'customerToken', value: '' },
    { key: 'shopToken', value: '' },
    { key: 'refreshToken', value: '' },
    { key: 'metricsToken', value: '' },
    ...[...pathVarValues.entries()].map(([key, v]) => ({ key, value: v.value, description: v.description })),
  ],
  item: groups.map((group) => ({
    name: group,
    item: endpoints
      .filter((e) => e.group === group)
      .map((e) => {
        const ok = best(e);
        const bad = failure(e);
        const tokenVar = TOKEN_VAR[e.auth];
        let request: Record<string, unknown> = {
          method: e.method,
          header: headersFor(e),
          url: urlParts(e, ok ?? bad),
          body: postmanBody(e, ok ?? bad),
          auth: tokenVar
            ? { type: 'bearer', bearer: [{ key: 'token', value: `{{${tokenVar}}}`, type: 'string' }] }
            : { type: 'noauth' },
          description: `${e.summary}${e.description ? `\n\n${e.description}` : ''}\n\n**Auth:** ${authText(e)}`,
        };
        // Login requests use the collection variables instead of recorded test values
        if (e.path === '/api/v1/auth/staff/login') {
          request = {
            ...request,
            body: {
              mode: 'raw',
              raw: JSON.stringify({ username: '{{adminUsername}}', password: '{{adminPassword}}' }, null, 2),
              options: { raw: { language: 'json' } },
            },
          };
        }
        if (e.path === '/api/v1/auth/customer/otp') {
          request = {
            ...request,
            body: {
              mode: 'raw',
              raw: JSON.stringify({ mobile: '{{customerMobile}}' }, null, 2),
              options: { raw: { language: 'json' } },
            },
          };
        }
        if (e.path === '/api/v1/auth/customer/otp/verify') {
          request = {
            ...request,
            body: {
              mode: 'raw',
              raw: JSON.stringify({ mobile: '{{customerMobile}}', otp: '{{otp}}' }, null, 2),
              options: { raw: { language: 'json' } },
            },
          };
        }
        if (e.path === '/api/v1/auth/shop/login') {
          request = {
            ...request,
            body: {
              mode: 'raw',
              raw: JSON.stringify({ mobile: '{{shopMobile}}', deviceId: '{{shopDeviceId}}' }, null, 2),
              options: { raw: { language: 'json' } },
            },
          };
        }
        if (e.path === '/metrics')
          request = {
            ...request,
            auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{metricsToken}}', type: 'string' }] },
          };
        const items = [
          {
            name: `${e.method} ${e.shopLegacy ? e.path.replace(S, '/…shop-legacy') : e.path.replace(L, '/…legacy')} — ${e.summary}`.slice(
              0,
              120,
            ),
            request,
            response: [
              ...(ok ? [postmanResponse(e, ok, `${ok.status} success`)] : []),
              ...(bad ? [postmanResponse(e, bad, `${bad.status} error`)] : []),
            ],
            event: [{ listen: 'test', script: { type: 'text/javascript', exec: testScript(e, ok) } }],
          },
        ];
        // a second login request for the agent, so both tokens can be stored
        if (e.path === '/api/v1/auth/staff/login') {
          items.push({
            ...items[0]!,
            name: 'POST /api/v1/auth/staff/login — Staff login (agent)',
            request: {
              ...request,
              body: {
                mode: 'raw',
                raw: JSON.stringify({ username: '{{agentUsername}}', password: '{{agentPassword}}' }, null, 2),
                options: { raw: { language: 'json' } },
              },
            },
          });
        }
        return items;
      })
      .flat(),
  })),
};

const environment = {
  id: randomUUID(),
  name: 'Chakrayudha local',
  values: collection.variable.map((v) => ({
    key: v.key,
    value: v.value,
    type: /Password|Token/.test(v.key) ? 'secret' : 'default',
    enabled: true,
  })),
  _postman_variable_scope: 'environment',
};

// ---------------------------------------------------------------------------
// Markdown reference
// ---------------------------------------------------------------------------

const anchor = (e: Endpoint) =>
  `${e.method}-${e.path}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const codeBlock = (lang: string, text: string) => `\`\`\`${lang}\n${text}\n\`\`\``;
const md: string[] = [];
md.push(
  '# API reference — Chakrayudha Lottery (Node.js backend)',
  '',
  `Generated ${new Date().toISOString().slice(0, 10)} by \`npm run docs:api\` from the code (OpenAPI), the legacy route list and **real request/response examples recorded while the test suite runs**. Personal data in the examples is replaced by placeholders. Do not edit by hand — regenerate. Postman: \`postman/chakra-api.postman_collection.json\` (+ \`postman/chakra-local.postman_environment.json\`).`,
  '',
  '## Conventions',
  '',
  '| | |',
  '| --- | --- |',
  '| Base URL | `http://localhost:4000` locally; production URL set at deployment |',
  `| v1 API | \`/api/v1/…\` — JSON in, JSON out |`,
  `| Legacy API | \`${L}/…\` — the routes the current Android app calls, same request fields and response bodies as PHP; form fields (\`application/x-www-form-urlencoded\` or multipart); always HTTP 200 with \`status\` in the body (except 5xx) |`,
  '| Authentication (v1) | `Authorization: Bearer <accessToken>`. Customers: `POST /api/v1/auth/customer/otp` → `POST /api/v1/auth/customer/otp/verify`. Admins, staff (manager, finance) and agents: `POST /api/v1/auth/staff/login` — the response lists the `roles` and `permissions` of the caller. Access tokens last 15 min; renew with `POST /api/v1/auth/refresh` (refresh tokens are single-use, 30 days). Exception: `GET /api/v1/admin/shop-regions[/{id}]` and `GET /api/v1/admin/shop-areas[/{id}]` are public read-only routes; changes still require authentication. |',
  '| Authentication (legacy) | None — the app sends `user_id` (PHP behaviour, see security review) |',
  `| Shop app legacy API | \`${S}/…\` — routes of the installed Sri Chakra shop app (plan P4): PHP request fields and response bodies; form fields, except the bulk sales which are JSON; always HTTP 200 with \`status\` in the body. **Enabled by default** (set \`SHOP_LEGACY_ROUTES_ENABLED=false\` to disable; the app sends no token, only the shop id) |`,
  '| Authentication (shops, v1) | `POST /api/v1/auth/shop/login` `{ mobile, deviceId }` (active shops only) → Bearer tokens for `/api/v1/shop/…`; the shop id always comes from the token |',
  '| Success (v1) | `{ "success": true, "data": …, "meta": { "page", "limit", "total", "totalPages" } }` (`meta` on paginated lists) |',
  '| Error (v1) | `{ "success": false, "error": { "code", "message", "details", "requestId" } }` with HTTP 400/401/403/404/409/422/429/503 |',
  '| Pagination | `?page=1&limit=20` (max 100) |',
  '| Idempotency | Money-moving POSTs need `Idempotency-Key: <uuid>` (new per user action). A retry with the same key returns the first answer (`Idempotent-Replayed: true`) |',
  '| Rate limits | Per IP (all routes), OTP, login, purchases and deposits/withdrawals per customer → `429` + `Retry-After` |',
  '| Busy | `503 SERVICE_BUSY` + `Retry-After` when the server is overloaded — safe to retry |',
  '| Money | Decimal strings with 2 decimals, e.g. `"1250.00"`; times are IST |',
  '| Request id | Every response has `X-Request-Id`; quote it when reporting a problem |',
  '| Admin permissions | Each `/api/v1/admin` route needs one of the permissions shown under Auth; the permissions of a person are the sum of their roles (`GET /api/v1/auth/session`) |',
  '| Approvals | A result declaration or wallet change by someone without `approvals.decide` is not done at once: HTTP `202` with `{ approvalRequired: true, approval }`; it runs when a super admin approves it (`/api/v1/admin/approvals`) |',
  '',
  '### Common error codes',
  '',
  '| HTTP | Code | Meaning |',
  '| --- | --- | --- |',
  '| 400 | `BAD_REQUEST`, `IDEMPOTENCY_KEY_REQUIRED` | Malformed request / missing Idempotency-Key |',
  '| 401 | `UNAUTHORIZED`, `TOKEN_EXPIRED`, `ACCOUNT_INACTIVE` | No or invalid token — log in or refresh; account disabled |',
  '| 403 | `FORBIDDEN` | Your roles do not include the permission this endpoint needs |',
  '| 404 | `NOT_FOUND` | Unknown id |',
  '| 409 | e.g. `INSUFFICIENT_BALANCE`, `BOOKING_CLOSED`, `RESULT_EXISTS`, `APPROVAL_PENDING`, `ALREADY_DECIDED`, `*_IN_USE`, `*_EXISTS` | Business rule refused the action |',
  '| 413 | `FILE_TOO_LARGE` | Upload above 5 MB |',
  '| 422 | `VALIDATION_FAILED` (`details`: field + message), `INVALID_FILE` | Input not valid |',
  '| 429 | `RATE_LIMITED`, `OTP_RATE_LIMITED`, `LOGIN_RATE_LIMITED`, `PURCHASE_RATE_LIMITED`, `WALLET_RATE_LIMITED` | Too many requests |',
  '| 503 | `SERVICE_BUSY` | Overloaded; retry after `Retry-After` seconds |',
  '',
  '## Contents',
  '',
);
for (const g of groups) {
  md.push(`- **${g}**`);
  for (const e of endpoints.filter((x) => x.group === g))
    md.push(`  - [\`${e.method} ${e.path}\`](#${anchor(e)}) — ${e.summary}`);
}
md.push('');

for (const g of groups) {
  md.push(`## ${g}`, '');
  for (const e of endpoints.filter((x) => x.group === g)) {
    const ok = best(e);
    const bad = failure(e);
    md.push(
      `<a id="${anchor(e)}"></a>`,
      `### ${e.method} \`${e.path}\``,
      '',
      e.summary + (e.description ? `\n\n${e.description}` : ''),
      '',
    );
    md.push('| | |', '| --- | --- |', `| Endpoint | \`${e.method} {baseUrl}${e.path}\` |`, `| Auth | ${authText(e)} |`);
    const headers = [
      ...(TOKEN_VAR[e.auth] ? ['`Authorization: Bearer <token>`'] : []),
      ...(e.bodyKind === 'json' ? ['`Content-Type: application/json`'] : []),
      ...(e.bodyKind === 'form' ? ['`Content-Type: application/x-www-form-urlencoded` (multipart also accepted)'] : []),
      ...(e.bodyKind === 'multipart' ? ['`Content-Type: multipart/form-data`'] : []),
      ...(e.idempotent ? ['`Idempotency-Key: <uuid>` (required)'] : []),
    ];
    md.push(`| Headers | ${headers.length ? headers.join('<br>') : '—'} |`, '');

    const pathParams = e.path
      .split('/')
      .filter((s) => s.startsWith(':'))
      .map((s) => s.slice(1));
    if (pathParams.length) {
      md.push('**Path parameters**', '', '| Name | Type | Description |', '| --- | --- | --- |');
      for (const name of pathParams) {
        const p = e.params.find((x) => x.in === 'path' && x.name === name);
        md.push(`| \`${name}\` | ${p ? typeOf(p.schema) : 'integer'} | ${p ? rules(p.schema) || 'id' : 'id'} |`);
      }
      md.push('');
    }
    const query = e.params.filter((p) => p.in === 'query');
    if (query.length) {
      md.push('**Query parameters**', '', '| Name | Type | Required | Rules |', '| --- | --- | --- | --- |');
      for (const q of query)
        md.push(
          `| \`${q.name}\` | ${typeOf(q.schema)} | ${q.required ? 'yes' : 'no'} | ${(rules(q.schema) || q.description || '—').replace(/\|/g, '\\|')} |`,
        );
      md.push('');
    }

    if (e.bodyKind) {
      md.push(
        `**Request body** (${e.bodyKind === 'json' ? 'JSON' : e.bodyKind === 'form' ? 'form fields' : 'multipart form'})`,
        '',
      );
      const rows = fieldRows(e.bodySchema);
      if (rows.length) md.push('| Field | Type | Required | Rules |', '| --- | --- | --- | --- |', ...rows, '');
      const sample = (ok ?? bad)?.body ? scrub((ok ?? bad)!.body) : exampleOf(e.bodySchema);
      const files = (ok ?? bad)?.files;
      if (sample && Object.keys(sample as object).length) {
        md.push(
          e.bodyKind === 'json' ? 'Example:' : 'Example fields:',
          '',
          codeBlock('json', JSON.stringify(sample, null, 2)),
          '',
        );
      }
      if (files?.length) md.push(`Files: ${files.map((f) => `\`${f.field}\` (${f.type})`).join(', ')}`, '');
    }

    const show = (label: string, x: Recorded) => {
      md.push(`**${label} — HTTP ${x.status}**${x.method !== e.method ? ` (recorded with ${x.method})` : ''}`, '');
      if (x.url.includes('?')) md.push(`Request: \`${x.method} ${scrubUrl(x.url)}\``, '');
      if (x.contentType.includes('json')) {
        const { value, shortened } = shorten(scrub(x.response));
        md.push(codeBlock('json', JSON.stringify(value, null, 2)));
        if (shortened) md.push('', '_Lists shortened to 2 entries._');
      } else if (x.contentType) {
        md.push(
          `\`${x.contentType}\``,
          '',
          codeBlock(
            '',
            String(scrub(String(x.response ?? ''))).slice(0, 400) +
              (String(scrub(String(x.response ?? ''))).length > 400 ? '\n…' : ''),
          ),
        );
      }
      md.push('');
    };
    if (ok) show('Response', ok);
    else
      md.push(
        '**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.',
        '',
      );
    if (bad) show('Error example', bad);
    md.push('---', '');
  }
}

// ---------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------

mkdirSync(path.join(root, 'postman'), { recursive: true });
writeFileSync(
  path.join(root, 'postman', 'chakra-api.postman_collection.json'),
  `${JSON.stringify(collection, null, 2)}\n`,
);
writeFileSync(
  path.join(root, 'postman', 'chakra-local.postman_environment.json'),
  `${JSON.stringify(environment, null, 2)}\n`,
);
writeFileSync(path.join(root, 'docs', 'API_REFERENCE.md'), `${md.join('\n')}\n`);

const withExample = endpoints.filter((e) => best(e)).length;
const missing = endpoints.filter((e) => !best(e)).map((e) => `${e.method} ${e.path}`);
console.log(
  JSON.stringify({ endpoints: endpoints.length, withRecordedSuccess: withExample, withoutExample: missing }, null, 2),
);
await db.destroy();
process.exit(0);
