/**
 * Postman collection of the API changes of CUSTOMER_AGENT_SHOP_PLAN.md (P1–P4):
 * new endpoints and existing endpoints whose request, response or errors changed.
 * Built from the generated full collection (postman/chakra-api.postman_collection.json),
 * so it carries the same recorded examples, token scripts and variables.
 *
 *   npx tsx scripts/build-changes-collection.ts      (also run by npm run docs:api)
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface Item {
  name: string;
  request: { method: string; description?: string };
  [key: string]: unknown;
}
interface Folder {
  name: string;
  item: Item[];
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const full = JSON.parse(readFileSync(path.join(root, 'postman', 'chakra-api.postman_collection.json'), 'utf8')) as {
  info: Record<string, unknown>;
  variable: unknown[];
  item: Folder[];
};
const all = full.item.flatMap((f) => f.item.map((i) => ({ folder: f.name, item: i })));

/** Request name starts with "<METHOD> <path> —" (legacy paths shortened to /…legacy, /…shop-legacy). */
const pathOf = (i: Item) => i.name.split(' — ')[0]!.split(' ').slice(1).join(' ');
const methodOf = (i: Item) => i.name.split(' ')[0]!;

interface Section {
  name: string;
  description: string;
  match: (method: string, p: string, folder: string, item: Item) => boolean;
  note?: string;
}

const SECTIONS: Section[] = [
  {
    name: '0. Sign in first',
    description:
      'Run these first: staff login (admin, then agent) and the shop sign-in (set `shopMobile` and `shopDeviceId` of an ACTIVE shop). The scripts store the tokens.',
    match: (m, p) => p === '/api/v1/auth/staff/login' || p === '/api/v1/auth/shop/login',
  },
  {
    name: 'P1 — Agent: tickets and buyers (new)',
    description: 'Tickets bought by the agent’s customers and who bought. The agent id comes from the token.',
    match: (m, p) => /^\/api\/v1\/agent\/(tickets|buyers)/.test(p),
  },
  {
    name: 'P2 — Payback (new)',
    description: 'Payback target, prize-table review, actual payback and profit; the agent’s payback limit.',
    match: (m, p) => /\/payback\//.test(p),
  },
  {
    name: 'P3 — Result sources and random draw (new)',
    description:
      'Where each lottery’s result comes from (official draw or a server random draw, decision D6) and the recorded random draw.',
    match: (m, p) => /result-sources|\/result\/source$|\/result\/random-draw$/.test(p),
  },
  {
    name: 'P3 — Exposure per number (new)',
    description:
      'What each number of a draw would pay if it wins, against the cap. Since P4 it counts shop tickets too (`shopSalesSoFar`).',
    match: (m, p) => /\/exposure$/.test(p),
  },
  {
    name: 'P4 — Shop app, token API (new)',
    description: 'For a new shop app version. Bearer `shopToken` (shop sign-in in folder 0).',
    match: (m, p) => p.startsWith('/api/v1/shop/'),
  },
  {
    name: 'P4 — Admin: shops, regions, areas, shop sales (new)',
    description: 'Permissions `shops.view` / `shops.manage`; reports also `reports.finance`.',
    match: (m, p) => /^\/api\/v1\/admin\/(shops|shop-regions|shop-areas|shop-reports)/.test(p),
  },
  {
    name: 'P4 — Installed shop app, legacy routes (new)',
    description:
      'The 20 PHP routes of the installed Sri Chakra app at `/admin/auth/…`. Enabled by default; set `SHOP_LEGACY_ROUTES_ENABLED=false` to disable. No token: the app sends the shop id.',
    match: (m, p, folder) => folder.startsWith('Legacy shop app'),
  },
  {
    name: 'Review fixes (2026-11-26)',
    description: [
      'Changes after the API review (API_REVIEW_FOLLOWUP_PLAN.md F1, F2); the same requests are also in the folders above:',
      '- **Kubera draw offered to shops** (`GET /api/v1/shop/games` → `kubera`, legacy `get_kubera_active_games`): only a draw whose booking is still open (closes at end time, not draw time).',
      '- **Shop sale retry** (v1 `POST /api/v1/shop/sales/digits|kubera`, legacy `add_digit_bulk_tickets`, `add_kubera_bulk_tickets`): the same shop, draw, bill number and tickets again answers with the first receipt and writes nothing — v1 HTTP 200 with `replayed: true` (a new sale is 201); the shop app gets the same success body. The same bill number with other tickets is still refused (`BILL_ALREADY_SOLD`).',
    ].join('\n'),
    match: (m, p, folder) =>
      p === '/api/v1/shop/games' ||
      /^\/api\/v1\/shop\/sales\/(digits|kubera)$/.test(p) ||
      (folder.startsWith('Legacy shop app') &&
        /\/(get_kubera_active_games|add_digit_bulk_tickets|add_kubera_bulk_tickets)$/.test(p)),
  },
  {
    name: 'Approvals, result check, payback setting, Kubera activity, result messages (new, 2026-12-02)',
    description: [
      'APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md:',
      '- **Account approvals**: list, approve, reject; a customer’s history (`/me/history`, `/admin/customers/{id}/history`).',
      '- **Result pre-check**: `POST …/result/check` returns the payout and the `checkId` the publish needs.',
      '- **Payback setting**: `PUT /admin/payback/target` `{ targetPercent: 70 | 60 | null }`.',
      '- **Kubera buying and selling**: `GET /admin/reports/kubera-activity`.',
      '- **Result messages**: status, groups, owner list, messages sent, send, send again; customer WhatsApp opt-in.',
    ].join('\n'),
    match: (m, p) =>
      p === '/api/v1/admin/account-approvals' ||
      /^\/api\/v1\/admin\/customers\/:id\/(approve|reject|history)$/.test(p) ||
      p === '/api/v1/me/history' ||
      /\/result\/check$/.test(p) ||
      (p === '/api/v1/admin/payback/target' && m === 'PUT') ||
      p === '/api/v1/admin/reports/kubera-activity' ||
      p.startsWith('/api/v1/admin/notifications/') ||
      p === '/api/v1/me/notifications/whatsapp',
  },
  {
    name: 'Changed — existing endpoints',
    description: [
      'Existing endpoints whose request, response or errors changed:',
      '- **Declare / correct a result** (digits and Kubera): new body field `officialReference` (required for official-draw lotteries, else 422); random-draw lotteries accept only the drawn number (409 `RESULT_NOT_DRAWN` / `RESULT_NOT_FROM_DRAW`); the response `settlement` has a new `shop: { shopWinnings, shopWinningLines }`.',
      '- **Agent price edits**: new 422 `PAYBACK_ABOVE_TARGET`.',
      '- **Purchases** (v1 and legacy): new 409 `NUMBER_LIMIT_REACHED` with `ticketsStillAvailable` — only when `EXPOSURE_LIMIT_MODE=enforce` (default `report`: no change).',
      '- **Refresh / session**: accept shop tokens; a deactivated shop’s refresh token is refused (401).',
      '- **Permissions list**: new `shops.view`, `shops.manage`.',
      '- **Customer signup / OTP request** (commit 82f63e6, not a plan phase): the response also has the OTP as `code` when `API_RETURN_OTP=true` (test servers only; default off).',
      '- **Shop sales** (2026-11-26): a retry of the same bill answers with the first receipt (v1: HTTP 200, `replayed: true`).',
      '- **Declare / correct a result** (2026-12-02): needs `checkId` from `POST …/result/check` (`422 RESULT_CHECK_REQUIRED`, `409 RESULT_CHECK_STALE`).',
      '- **Customer sign-in, OTP, refresh, purchases, deposits, withdrawals** (2026-12-02): `403 ACCOUNT_PENDING` / `ACCOUNT_REJECTED` while `CUSTOMER_APPROVAL_REQUIRED` is on and the account is not approved.',
      '- **Admin deposits and withdrawals lists** (2026-12-02): new `creditedTo` / `paidTo`, `debitedFrom` and `decision` (who and when).',
      '- **Payback target** (2026-12-02): `GET /admin/payback/target` also returns `setting` (70/30 or 60/40).',
    ].join('\n'),
    match: (m, p) =>
      p === '/api/v1/auth/customer/signup' ||
      p === '/api/v1/auth/customer/otp/verify' ||
      p === '/api/v1/admin/deposits' ||
      p === '/api/v1/admin/withdrawals' ||
      (p === '/api/v1/admin/payback/target' && m === 'GET') ||
      ((p === '/api/v1/me/deposits' || p === '/api/v1/me/withdrawals') && m === 'GET') ||
      p === '/api/v1/auth/customer/otp' ||
      (/^\/api\/v1\/admin\/(kubera-)?draws\/:drawId\/result$/.test(p) && (m === 'POST' || m === 'PUT')) ||
      (/^\/api\/v1\/agent\/(price-tables|kubera-prices)\/:id$/.test(p) && (m === 'PUT' || m === 'PATCH')) ||
      (/^\/api\/v1\/orders\/(digits|kubera)$/.test(p) && m === 'POST') ||
      p === '/api/v1/auth/refresh' ||
      p === '/api/v1/auth/session' ||
      p === '/api/v1/admin/permissions',
  },
];

const used = new Set<Item>();
const folders = SECTIONS.map((section) => {
  const items = all
    .filter(({ folder, item }) => section.match(methodOf(item), pathOf(item), folder, item))
    .map(({ item }) => item);
  items.forEach((i) => used.add(i));
  return { name: section.name, description: section.description, item: items };
});

const empty = folders.filter((f) => !f.item.length).map((f) => f.name);
if (empty.length) throw new Error(`no requests matched: ${empty.join(', ')}`);

const collection = {
  info: {
    ...full.info,
    _postman_id: randomUUID(),
    name: 'Chakrayudha Lottery API — changes P1–P4',
    description: [
      'Only the API changes of CUSTOMER_AGENT_SHOP_PLAN.md: P1 agent tickets and buyers, P2 payback, P3 result sources / random draw / exposure, P4 shops — plus the existing endpoints that changed (last folder).',
      '',
      'Use the same environment as the full collection (`postman/chakra-local.postman_environment.json`). Run folder **0. Sign in first**. Examples under each request are real responses recorded from the test suite.',
      '',
      'Generated by `npm run docs:api` from the full collection — do not edit by hand. Full list of every endpoint: `postman/chakra-api.postman_collection.json`, `docs/API_REFERENCE.md`.',
      '',
      '⚠️ Use a local or staging database: write requests change data.',
    ].join('\n'),
  },
  variable: full.variable,
  item: folders,
};

writeFileSync(
  path.join(root, 'postman', 'chakra-api-changes-p1-p4.postman_collection.json'),
  `${JSON.stringify(collection, null, 2)}\n`,
);
console.log(
  JSON.stringify(
    {
      written: 'postman/chakra-api-changes-p1-p4.postman_collection.json',
      requests: used.size,
      folders: folders.map((f) => `${f.name}: ${f.item.length}`),
    },
    null,
    2,
  ),
);
