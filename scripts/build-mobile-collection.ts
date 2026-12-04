/**
 * Postman collection for the Android team: the requests behind docs/MOBILE_APP_CHANGES.docx,
 * in the same sections as that document. Built from the generated full collection
 * (postman/chakra-api.postman_collection.json), so it carries the same recorded examples,
 * token scripts and variables.
 *
 *   npx tsx scripts/build-mobile-collection.ts      (also run by npm run docs:api)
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
const pathOf = (i: Item) => i.name.split(' — ')[0]!.split(' ').slice(1).join(' ');
const methodOf = (i: Item) => i.name.split(' ')[0]!;

interface Section {
  name: string;
  description: string;
  match: (method: string, p: string, folder: string) => boolean;
}

const legacyShop = (folder: string, p: string, names: string[]) =>
  folder.startsWith('Legacy shop app') && names.some((n) => p.endsWith(`/${n}`));
const legacyCustomer = (folder: string, p: string, names: string[]) =>
  folder.startsWith('Legacy app') && names.some((n) => p.endsWith(`/${n}`));

const SECTIONS: Section[] = [
  {
    name: '0. Sign in first',
    description:
      'Customer: request the OTP, then verify it (OTP `000000` on test servers) — the token is stored. Shop: set `shopMobile` and `shopDeviceId` of an active shop, then sign in.',
    match: (m, p) =>
      p === '/api/v1/auth/customer/otp' || p === '/api/v1/auth/customer/otp/verify' || p === '/api/v1/auth/shop/login',
  },
  {
    name: '2.1 Customer — sign-up and login (no approval)',
    description: [
      '**Decision 2026-12-03: customers need no approval** (removed from the server 2026-12-04). Sign-up, OTP and login work as before; the app needs no approval screen and never gets `ACCOUNT_PENDING` / `ACCOUNT_REJECTED`.',
    ].join('\n'),
    match: (m, p, folder) =>
      p === '/api/v1/auth/customer/signup' ||
      p === '/api/v1/auth/customer/otp' ||
      p === '/api/v1/auth/customer/otp/verify' ||
      p === '/api/v1/auth/refresh' ||
      p === '/api/v1/auth/session' ||
      legacyCustomer(folder, p, ['login', 'signup']),
  },
  {
    name: '2.2 Customer — account history (new)',
    description:
      'Everything on the account, newest first: `?from=YYYY-MM-DD&to=YYYY-MM-DD` (default the last 90 days). Items: `at`, `kind` (account | deposit | withdrawal | transaction), `title`, `amount`, `status`, `reference`, `account`, `decidedBy`, `decidedAt`.',
    match: (m, p) => p === '/api/v1/me/history',
  },
  {
    name: '2.3 Customer — deposits and withdrawals (new fields)',
    description:
      'New fields, existing ones unchanged. Deposits: `paidTo` { id, name, upiId }, `decidedBy`, `decidedAt`. Withdrawals: `decidedBy`, `decidedAt`. Both null for requests decided in the old PHP panel or still pending.',
    match: (m, p) => (p === '/api/v1/me/deposits' || p === '/api/v1/me/withdrawals') && m === 'GET',
  },
  {
    name: '2.4 Customer — results on WhatsApp (new)',
    description:
      '`{ whatsappResults: true | false }`. Ask the customer before turning it on. Nothing is sent until the owner has set up WhatsApp on the server.',
    match: (m, p) => p === '/api/v1/me/notifications/whatsapp',
  },
  {
    name: '3.1 Shop — account report with the old shop system',
    description:
      'Same fields as before; old shop system sales are added into the same days and draws. Old tickets are not in today’s tickets or bill lookups.',
    match: (m, p, folder) => p === '/api/v1/shop/account-report' || legacyShop(folder, p, ['get_shop_account_report']),
  },
  {
    name: '3.2 Shop — v1 shop API (dates YYYY-MM-DD, times HH:mm:ss)',
    description:
      'For a new shop app version. Bearer `shopToken` (folder 0). Format dates and times for display in the app; the installed app’s legacy routes keep "hh:mm AM".',
    match: (m, p) => p.startsWith('/api/v1/shop/'),
  },
  {
    name: '3.3 Shop — region and area lists (no sign-in)',
    description:
      'Answer without a token (registration screen). The v1 lists include inactive regions and areas, such as "No region (old system)": show only rows with `status: 1`. The installed app’s `get_regions` / `get_areas` return active rows only.',
    match: (m, p, folder) =>
      (m === 'GET' && /^\/api\/v1\/admin\/shop-(regions|areas)(\/:id)?$/.test(p)) ||
      legacyShop(folder, p, ['get_regions', 'get_areas']),
  },
  {
    name: '3.4 Shop — registration needs admin approval; device id (4–64 characters)',
    description: [
      '**Decision 2026-12-03: a registered shop waits for the admin.** It cannot sign in or sell until an admin activates it: v1 sign-in `403 SHOP_INACTIVE` ("Shop Not Activated Yet"); installed app `shop_login` / `check_shop_status` answer `status "0"`.',
      'Sign-in and registration accept a device id of 4–64 characters (rule to be confirmed by the shop app team, R-E5). Send the id the shop registered with.',
    ].join('\n'),
    match: (m, p, folder) =>
      p === '/api/v1/auth/shop/login' || legacyShop(folder, p, ['shop_login', 'register_shop', 'check_shop_status']),
  },
  {
    name: '3.5 Shop — prices per region',
    description:
      'Prices can differ by region, area or shop. Take them from the draw, send the shown price as `unitPrice`; on `409 PRICE_CHANGED` reload the draw (`details[].serverPrice`).',
    match: (m, p, folder) =>
      p === '/api/v1/shop/games/digits/:drawId' ||
      /^\/api\/v1\/shop\/sales\/(digits|kubera)$/.test(p) ||
      legacyShop(folder, p, ['get_digitgame_details', 'add_digit_bulk_tickets']),
  },
];

const used = new Set<string>();
const folders = SECTIONS.map((section) => {
  const items = all
    .filter(({ folder, item }) => section.match(methodOf(item), pathOf(item), folder))
    .map(({ item }) => {
      used.add(item.name);
      return structuredClone(item); // a request may sit in more than one section
    });
  return { name: section.name, description: section.description, item: items };
});

const empty = folders.filter((f) => !f.item.length).map((f) => f.name);
if (empty.length) throw new Error(`no requests matched: ${empty.join(', ')}`);

const collection = {
  info: {
    ...full.info,
    _postman_id: randomUUID(),
    name: 'Chakrayudha Lottery API — mobile app changes',
    description: [
      'The requests behind `docs/MOBILE_APP_CHANGES.docx` (customer app and shop app), in the same sections. Installed apps need no update; the folders show what a new app version should handle.',
      '',
      'Use the same environment as the full collection (`postman/chakra-local.postman_environment.json`). Run folder **0. Sign in first**. Examples under each request are real responses recorded from the test suite.',
      '',
      'Generated by `npm run docs:api` from the full collection — do not edit by hand. Every endpoint: `postman/chakra-api.postman_collection.json`.',
      '',
      '⚠️ Use a local or staging database: write requests change data.',
    ].join('\n'),
  },
  variable: full.variable,
  item: folders,
};

writeFileSync(
  path.join(root, 'postman', 'chakra-api-mobile-changes.postman_collection.json'),
  `${JSON.stringify(collection, null, 2)}\n`,
);
console.log(
  JSON.stringify(
    {
      written: 'postman/chakra-api-mobile-changes.postman_collection.json',
      requests: used.size,
      folders: folders.map((f) => `${f.name}: ${f.item.length}`),
    },
    null,
    2,
  ),
);
