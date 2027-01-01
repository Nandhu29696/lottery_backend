import type { Permission } from './permissions.js';

/**
 * Who may call each /api/v1/admin route: the caller needs ANY ONE of the listed
 * permissions (`'any'` = every signed-in admin-panel user, for their own data).
 * A route that is not listed here is refused for everyone except the super
 * admin (default deny); a test checks that every documented admin route is listed.
 * Finer rules inside a handler (approval needed, wallet vs. other fields) are in
 * the handlers themselves.
 */
export interface RoutePolicy {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string; // relative to /api/v1, with :params
  allow: readonly Permission[] | 'any';
}

const p = (method: RoutePolicy['method'], path: string, allow: RoutePolicy['allow']): RoutePolicy => ({
  method,
  path,
  allow,
});

/** Lists other screens need for their filters (categories, game types, draw lists). */
const LOOKUP: Permission[] = [
  'catalogue.manage',
  'schedule.manage',
  'results.view',
  'reports.bidding',
  'reports.accounts',
  'reports.finance',
];

export const ADMIN_ROUTE_POLICIES: readonly RoutePolicy[] = [
  // Dashboard and reports
  p('GET', '/admin/dashboard', ['dashboard.operations', 'dashboard.finance']),
  p('GET', '/admin/draws/:drawId/bidding', ['reports.bidding']),
  p('GET', '/admin/draws/:drawId/bidding.csv', ['reports.bidding']),
  p('GET', '/admin/kubera-draws/:drawId/bidding', ['reports.bidding']),
  p('PUT', '/admin/draws/:drawId/holds', ['holds.manage']),
  p('PUT', '/admin/draws/:drawId/holds/all', ['holds.manage']),
  p('PUT', '/admin/draws/:drawId/number-holds', ['holds.manage']),
  p('GET', '/admin/draws/:drawId/extra-tickets', ['reports.bidding', 'holds.manage']),
  p('GET', '/admin/draws/:drawId/extra-tickets.csv', ['reports.bidding', 'holds.manage']),
  p('GET', '/admin/draws/:drawId/check-winning', ['reports.bidding', 'holds.manage']),
  p('GET', '/admin/hold-tickets', ['reports.bidding', 'holds.manage']),
  p('GET', '/admin/draws/:drawId/hold-tickets.csv', ['reports.bidding', 'holds.manage']),

  // Results (declaring needs approval unless the caller can approve — see results.routes)
  p('GET', '/admin/draws/:drawId/result', ['results.view']),
  p('GET', '/admin/draws/:drawId/winners', ['results.view']),
  p('POST', '/admin/draws/:drawId/result', ['results.declare']),
  p('PUT', '/admin/draws/:drawId/result', ['results.correct']),
  p('DELETE', '/admin/draws/:drawId/result', ['results.correct']),
  p('GET', '/admin/kubera-draws/:drawId/result', ['results.view']),
  p('GET', '/admin/kubera-draws/:drawId/winners', ['results.view']),
  p('GET', '/admin/draws/:drawId/result/preview', ['results.view', 'results.declare']),
  p('GET', '/admin/kubera-draws/:drawId/result/preview', ['results.view', 'results.declare']),
  p('GET', '/admin/draws/:drawId/result/preview/winners', ['results.view']),
  p('GET', '/admin/kubera-draws/:drawId/result/preview/winners', ['results.view']),
  // Approvals plan §4: pre-check before publishing (declare or correct)
  p('POST', '/admin/draws/:drawId/result/check', ['results.declare', 'results.correct']),
  p('POST', '/admin/kubera-draws/:drawId/result/check', ['results.declare', 'results.correct']),
  p('POST', '/admin/kubera-draws/:drawId/result', ['results.declare']),
  p('PUT', '/admin/kubera-draws/:drawId/result', ['results.correct']),
  p('DELETE', '/admin/kubera-draws/:drawId/result', ['results.correct']),
  // Plan P3 / R5: result source per lottery (super admin sets it) and the server's random draw
  p('GET', '/admin/result-sources', ['results.view', 'results.declare', 'catalogue.manage']),
  p('PUT', '/admin/result-sources/:kind/:subCategoryId', ['catalogue.manage']),
  p('GET', '/admin/draws/:drawId/result/source', ['results.view', 'results.declare']),
  p('GET', '/admin/kubera-draws/:drawId/result/source', ['results.view', 'results.declare']),
  p('POST', '/admin/draws/:drawId/result/random-draw', ['results.declare']),
  p('POST', '/admin/kubera-draws/:drawId/result/random-draw', ['results.declare']),
  // Plan P3 / R3: exposure per number of a draw
  p('GET', '/admin/draws/:drawId/exposure', ['results.view', 'results.declare', 'reports.bidding', 'holds.manage']),
  p('GET', '/admin/kubera-draws/:drawId/exposure', [
    'results.view',
    'results.declare',
    'reports.bidding',
    'holds.manage',
  ]),

  // Deposits and withdrawals
  p('GET', '/admin/deposits', ['deposits.review']),
  p('PUT', '/admin/deposits/:id', ['deposits.review']),
  p('PATCH', '/admin/deposits/:id/expiry', ['deposits.review']),
  p('GET', '/admin/deposits/:id/proof', ['deposits.review']),
  p('GET', '/admin/withdrawals', ['withdrawals.review']),
  p('PUT', '/admin/withdrawals/:id', ['withdrawals.review']),

  // Games and prices
  p('GET', '/admin/categories', LOOKUP),
  p('POST', '/admin/categories', ['catalogue.manage']),
  p('PATCH', '/admin/categories/:id', ['catalogue.manage']),
  p('DELETE', '/admin/categories/:id', ['catalogue.manage']),
  p('GET', '/admin/game-types', LOOKUP),
  p('POST', '/admin/game-types', ['catalogue.manage']),
  p('PATCH', '/admin/game-types/:id', ['catalogue.manage']),
  p('DELETE', '/admin/game-types/:id', ['catalogue.manage']),
  p('GET', '/admin/number-limits', ['catalogue.manage']),
  p('PUT', '/admin/number-limits', ['catalogue.manage']),
  p('GET', '/admin/number-rules', ['catalogue.manage']),
  p('POST', '/admin/number-rules', ['catalogue.manage']),
  p('POST', '/admin/number-rules/remove', ['catalogue.manage']),
  p('GET', '/admin/price-tables', ['catalogue.manage']),
  p('GET', '/admin/price-tables/:id', ['catalogue.manage']),
  p('POST', '/admin/price-tables', ['catalogue.manage']),
  p('PUT', '/admin/price-tables/:id', ['catalogue.manage']),
  p('DELETE', '/admin/price-tables/:id', ['catalogue.manage']),
  p('GET', '/admin/kubera-prices', ['catalogue.manage']),
  p('POST', '/admin/kubera-prices', ['catalogue.manage']),
  p('PATCH', '/admin/kubera-prices/:id', ['catalogue.manage']),
  p('DELETE', '/admin/kubera-prices/:id', ['catalogue.manage']),

  // Draws
  p('GET', '/admin/draw-templates', ['schedule.manage']),
  p('POST', '/admin/draw-templates', ['schedule.manage']),
  p('PATCH', '/admin/draw-templates/:id', ['schedule.manage']),
  p('DELETE', '/admin/draw-templates/:id', ['schedule.manage']),
  p('GET', '/admin/draws', LOOKUP),
  p('POST', '/admin/draws', ['schedule.manage']),
  p('PATCH', '/admin/draws/:id', ['schedule.manage']),
  p('DELETE', '/admin/draws/:id', ['schedule.manage']),
  p('GET', '/admin/kubera-draws', LOOKUP),
  p('POST', '/admin/kubera-draws/generate', ['schedule.manage']),
  p('PATCH', '/admin/kubera-draws/:id', ['schedule.manage']),
  p('DELETE', '/admin/kubera-draws/:id', ['schedule.manage']),

  // Customers (PATCH: name/mobile/agent need customers.edit, wallet needs customers.wallet — checked in the handler)
  p('GET', '/admin/users', ['customers.view']),
  p('GET', '/admin/inactive-customers', ['customers.view']),
  p('GET', '/admin/users.csv', ['customers.view']),
  p('GET', '/admin/users/:id', ['customers.view']),
  p('PATCH', '/admin/users/:id', ['customers.edit', 'customers.wallet']),
  p('DELETE', '/admin/users/:id', ['customers.delete']),
  p('GET', '/admin/transactions', ['transactions.view']),

  // Agents
  p('GET', '/admin/agents', ['agents.view']),
  p('POST', '/admin/agents', ['agents.manage']),
  p('GET', '/admin/agents/:id', ['agents.view']),
  p('PATCH', '/admin/agents/:id', ['agents.manage']),
  p('DELETE', '/admin/agents/:id', ['agents.manage']),
  p('GET', '/admin/agents/:id/users', ['agents.view']),
  p('GET', '/admin/agents/:id/commissions', ['agents.view']),
  p('PUT', '/admin/agents/:id/commissions/digits/:subCategoryId', ['agents.manage']),
  p('DELETE', '/admin/agents/:id/commissions/digits/:subCategoryId', ['agents.manage']),
  p('PUT', '/admin/agents/:id/commissions/kubera/:subCategoryId', ['agents.manage']),
  p('DELETE', '/admin/agents/:id/commissions/kubera/:subCategoryId', ['agents.manage']),
  p('POST', '/admin/agents/:id/payouts', ['agents.payout']),
  p('GET', '/admin/agent-payouts', ['agents.view', 'agents.payout']),
  p('GET', '/admin/agent-withdrawals', ['agents.payout']),
  p('PUT', '/admin/agent-withdrawals/:id', ['agents.payout']),
  p('GET', '/admin/agent-commission-report', ['agents.view']),

  // Content and support
  p('GET', '/admin/banners', ['engagement.manage']),
  p('POST', '/admin/banners', ['engagement.manage']),
  p('PATCH', '/admin/banners/:id', ['engagement.manage']),
  p('DELETE', '/admin/banners/:id', ['engagement.manage']),
  p('GET', '/admin/notifications', ['engagement.manage']),
  p('POST', '/admin/notifications', ['engagement.manage']),
  p('PATCH', '/admin/notifications/:id', ['engagement.manage']),
  p('DELETE', '/admin/notifications/:id', ['engagement.manage']),
  p('GET', '/admin/support-requests', ['support.manage']),
  p('POST', '/admin/support-requests/mark-read', ['support.manage']),
  p('GET', '/admin/payment-accounts', ['payment_accounts.manage']),
  p('POST', '/admin/payment-accounts', ['payment_accounts.manage']),
  p('PATCH', '/admin/payment-accounts/:id', ['payment_accounts.manage']),
  p('PATCH', '/admin/payment-accounts/:id/enabled', ['payment_accounts.manage']),
  p('DELETE', '/admin/payment-accounts/:id', ['payment_accounts.manage']),

  // System
  p('GET', '/admin/jobs', ['jobs.manage']),
  p('POST', '/admin/jobs/:name/run', ['jobs.manage']),

  // Approvals: everyone sees and cancels their own requests; deciding needs approvals.decide
  p('GET', '/admin/approvals', 'any'),
  p('GET', '/admin/approvals/:id', 'any'),
  p('POST', '/admin/approvals/:id/cancel', 'any'),
  p('POST', '/admin/approvals/:id/approve', ['approvals.decide']),
  p('POST', '/admin/approvals/:id/reject', ['approvals.decide']),

  // Super admin "Sign-off" (hide all data): everyone reads the status; the handler lets only the super admin change it
  p('GET', '/admin/data-visibility', 'any'),
  p('PUT', '/admin/data-visibility', 'any'),

  // Account reports (PHP "Accounts" menu) and the old commission table — phase A2
  p('GET', '/admin/reports/digit-tickets', ['reports.accounts']),
  p('GET', '/admin/reports/kubera-tickets', ['reports.accounts']),
  p('GET', '/admin/reports/digit-ticket-lines', ['reports.accounts']),
  p('GET', '/admin/reports/kubera-ticket-lines', ['reports.accounts']),
  p('GET', '/admin/reports/digit-all-tickets', ['reports.accounts']),
  p('GET', '/admin/reports/kubera-all-tickets', ['reports.accounts']),
  p('GET', '/admin/reports/digit-draw-times', ['reports.accounts']),
  p('GET', '/admin/reports/kubera-draw-times', ['reports.accounts']),
  p('GET', '/admin/reports/digit-history', ['reports.accounts']),
  p('GET', '/admin/reports/kubera-history', ['reports.accounts']),
  p('GET', '/admin/reports/payments', ['reports.finance']),
  p('GET', '/admin/reports/accounts', ['reports.finance']),
  p('GET', '/admin/reports/game-wise', ['reports.finance']),
  p('GET', '/admin/commission-earned', ['agents.view']),
  // Plan P4: shops, regions and areas; what shops sold
  // the region and area reads are also answered without sign-in (shopLocationPublicRouter, for shop registration)
  p('GET', '/admin/shop-regions', ['shops.view', 'shops.manage', 'reports.finance']),
  p('GET', '/admin/shop-regions/:id', ['shops.view', 'shops.manage', 'reports.finance']),
  p('POST', '/admin/shop-regions', ['shops.manage']),
  p('PUT', '/admin/shop-regions/:id', ['shops.manage']),
  p('DELETE', '/admin/shop-regions/:id', ['shops.manage']),
  p('GET', '/admin/shop-areas', ['shops.view', 'shops.manage', 'reports.finance']),
  p('GET', '/admin/shop-areas/:id', ['shops.view', 'shops.manage', 'reports.finance']),
  p('POST', '/admin/shop-areas', ['shops.manage']),
  p('PUT', '/admin/shop-areas/:id', ['shops.manage']),
  p('DELETE', '/admin/shop-areas/:id', ['shops.manage']),
  p('GET', '/admin/shops', ['shops.view', 'shops.manage', 'reports.finance']),
  p('GET', '/admin/shop-agents', ['shops.view', 'shops.manage', 'reports.finance']),
  p('POST', '/admin/shops', ['shops.manage']),
  p('PATCH', '/admin/shops/:id', ['shops.manage']),
  p('PATCH', '/admin/shops/:id/agent', ['shops.manage']),
  p('DELETE', '/admin/shops/:id', ['shops.manage']),
  p('POST', '/admin/shops/:id/archive', ['shops.manage']),
  p('POST', '/admin/shops/:id/restore', ['shops.manage']),
  p('POST', '/admin/shops/:id/reset-device', ['shops.manage']),
  p('GET', '/admin/shop-price-overrides', ['shops.view', 'shops.manage', 'reports.finance']),
  p('GET', '/admin/shop-price-targets', ['shops.view', 'shops.manage', 'reports.finance']),
  p('PUT', '/admin/shop-price-overrides', ['shops.manage']),
  p('DELETE', '/admin/shop-price-overrides/:id', ['shops.manage']),
  p('GET', '/admin/shop-reports/summary', ['shops.view', 'reports.finance']),
  p('GET', '/admin/shop-reports/tickets', ['shops.view', 'reports.finance']),
  p('GET', '/admin/shop-reports/bills', ['shops.view', 'reports.finance']),
  // Approvals plan §2: account approvals (customers here; shops are activated on the Shops screen)
  p('GET', '/admin/account-approvals', ['shops.view', 'shops.manage']),
  p('GET', '/admin/customers/:id/history', ['customers.view', 'transactions.view']),
  // Approvals plan §6: Kubera buying (customers) and selling (shops) together
  p('GET', '/admin/reports/kubera-activity', ['reports.accounts', 'shops.view', 'reports.finance']),
  // Approvals plan §7: result notifications by e-mail and WhatsApp
  p('GET', '/admin/notifications/status', ['results.view', 'results.declare', 'engagement.manage']),
  p('PUT', '/admin/notifications/groups', ['engagement.manage']),
  p('GET', '/admin/notifications/recipients', ['results.view', 'engagement.manage']),
  p('POST', '/admin/notifications/recipients', ['engagement.manage']),
  p('DELETE', '/admin/notifications/recipients/:id', ['engagement.manage']),
  p('GET', '/admin/notifications/sends', ['results.view', 'results.declare', 'engagement.manage']),
  p('POST', '/admin/notifications/send', ['results.declare', 'engagement.manage']),
  p('POST', '/admin/notifications/sends/:id/retry', ['results.declare', 'engagement.manage']),
  // Plan P2: payback (prize tables are super-admin; the actual figures are finance)
  p('GET', '/admin/payback/target', ['catalogue.manage', 'dashboard.finance', 'reports.finance']),
  // Approvals plan §5 (D12): payback setting 70/30 or 60/40
  p('PUT', '/admin/payback/target', ['catalogue.manage']),
  p('GET', '/admin/payback/review', ['catalogue.manage', 'dashboard.finance', 'reports.finance']),
  p('GET', '/admin/payback/actual', ['dashboard.finance', 'reports.finance']),
  p('GET', '/admin/audit-log', ['audit.view']),

  // Staff, roles and permissions
  p('GET', '/admin/permissions', ['staff.manage']),
  p('GET', '/admin/roles', ['staff.manage']),
  p('POST', '/admin/roles', ['staff.manage']),
  p('PATCH', '/admin/roles/:id', ['staff.manage']),
  p('DELETE', '/admin/roles/:id', ['staff.manage']),
  p('GET', '/admin/staff', ['staff.manage']),
  p('POST', '/admin/staff', ['staff.manage']),
  p('GET', '/admin/staff/:id', ['staff.manage']),
  p('PATCH', '/admin/staff/:id', ['staff.manage']),
  p('POST', '/admin/staff/:id/reset-password', ['staff.manage']),
  p('PUT', '/admin/admins/:id/roles', ['staff.manage']),
];

interface CompiledPolicy extends RoutePolicy {
  regex: RegExp;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** '/admin/users/:id' -> /^\/admin\/users\/[^/]+$/i (Express routes are case-insensitive by default). */
function compile(path: string): RegExp {
  const pattern = path
    .split('/')
    .map((part) => (part.startsWith(':') ? '[^/]+' : escape(part)))
    .join('/');
  return new RegExp(`^${pattern}$`, 'i');
}

const compiled: CompiledPolicy[] = ADMIN_ROUTE_POLICIES.map((policy) => ({ ...policy, regex: compile(policy.path) }));

/** The policy of a request; `path` is relative to /api/v1 (e.g. '/admin/users/12'). HEAD counts as GET. */
export function findPolicy(method: string, path: string): RoutePolicy | undefined {
  const verb = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return compiled.find((policy) => policy.method === verb && policy.regex.test(clean));
}
