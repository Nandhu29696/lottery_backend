import { Router } from 'express';
import { legacyAuthRouter } from './legacy/customer/auth.legacy.js';
import { legacyCatalogueRouter } from './legacy/customer/catalogue.legacy.js';
import { legacyOrdersRouter } from './legacy/customer/orders.legacy.js';
import { legacyWalletRouter } from './legacy/customer/wallet.legacy.js';
import { legacyHistoryRouter } from './legacy/customer/history.legacy.js';
import { legacyErrorHandler } from './legacy/legacy-errors.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { catalogueRouter } from './modules/catalogue/catalogue.routes.js';
import { contentRouter } from './modules/content/content.routes.js';
import { ordersRouter } from './modules/orders/orders.routes.js';
import { resultsRouter } from './modules/results/results.routes.js';
import { walletRouter } from './modules/wallet/wallet.routes.js';
import { historyRouter } from './modules/history/history.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { agentSelfRouter } from './modules/admin/agent-self.routes.js';
import { agentsAdminRouter } from './modules/admin/agents-admin.routes.js';
import { catalogueAdminRouter } from './modules/admin/catalogue-admin.routes.js';
import { customersAdminRouter } from './modules/admin/customers-admin.routes.js';
import { engagementAdminRouter } from './modules/admin/engagement-admin.routes.js';
import { jobsAdminRouter } from './modules/admin/jobs-admin.routes.js';
import { scheduleAdminRouter } from './modules/admin/schedule-admin.routes.js';
import { adminGuard } from './modules/access/guard.js';
import { dataVisibilityRouter } from './modules/access/data-visibility.routes.js';
import { approvalsRouter } from './modules/access/approvals.routes.js';
import { staffAdminRouter } from './modules/access/staff.routes.js';
import { auditRouter } from './modules/access/audit.routes.js';
import { accountsReportsRouter } from './modules/reports/accounts-reports.routes.js';
import { paybackRouter } from './modules/payback/payback.routes.js';
import { resultSourceRouter } from './modules/results/result-source.routes.js';
import { exposureRouter } from './modules/exposure/exposure.routes.js';
import { shopAdminRouter, shopLocationPublicRouter } from './modules/shops/shop-admin.routes.js';
import { shopSelfRouter } from './modules/shops/shop-self.routes.js';
import { accountsRouter } from './modules/accounts/accounts.routes.js';
import { kuberaActivityRouter } from './modules/reports/kubera-activity.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { publicResultsRouter } from './modules/public-results/public-results.routes.js';
/** /api/v1 — versioned, token-secured API. Modules are added here phase by phase. */
export function createV1Router() {
    const router = Router();
    router.use('/auth', authRouter);
    router.use(shopLocationPublicRouter);
    // Owner 2026-12-25: results-only API of the public websites
    router.use(publicResultsRouter);
    // Phase A1: every /admin request is checked here (permissions of the caller's roles, policy.ts)
    router.use('/admin', ...adminGuard);
    router.use(catalogueRouter);
    router.use(contentRouter);
    router.use(ordersRouter);
    router.use(resultsRouter);
    router.use(walletRouter);
    router.use(historyRouter);
    router.use(reportsRouter);
    // Phase 9: management API (super admin) and agent self-service
    router.use(catalogueAdminRouter);
    router.use(scheduleAdminRouter);
    router.use(customersAdminRouter);
    router.use(agentsAdminRouter);
    router.use(engagementAdminRouter);
    router.use(agentSelfRouter);
    // Phase 10: scheduled jobs (status and manual runs; the schedule itself runs in src/worker.ts)
    router.use(jobsAdminRouter);
    // Phase A1: staff accounts, roles, permissions and super admin approvals
    router.use(staffAdminRouter);
    router.use(dataVisibilityRouter);
    router.use(approvalsRouter);
    // Phase A2: account reports (PHP "Accounts" menu), old commission table, audit log
    router.use(accountsReportsRouter);
    router.use(auditRouter);
    // Plan P2: payback target, prize-table review, actual payback and profit
    router.use(paybackRouter);
    // Plan P3: result source per lottery and the server's random draw
    router.use(resultSourceRouter);
    router.use(exposureRouter);
    // Plan P4: shops (admin screens and the token-secured shop API)
    router.use(shopAdminRouter);
    router.use(shopSelfRouter);
    // Approvals plan: account approvals
    router.use(accountsRouter);
    router.use(kuberaActivityRouter);
    router.use(notificationsRouter);
    return router;
}
/** Legacy PHP-compatible routes (mounted at LEGACY_PREFIX, e.g. /chakra/admin/auth). */
export function createLegacyRouter() {
    const router = Router();
    router.use(legacyAuthRouter);
    router.use(legacyCatalogueRouter);
    router.use(legacyOrdersRouter);
    router.use(legacyWalletRouter);
    router.use(legacyHistoryRouter);
    router.use(legacyErrorHandler);
    return router;
}
//# sourceMappingURL=routes.js.map