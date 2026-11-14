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

/** /api/v1 — versioned, token-secured API. Modules are added here phase by phase. */
export function createV1Router(): Router {
  const router = Router();
  router.use('/auth', authRouter);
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
  return router;
}

/** Legacy PHP-compatible routes (mounted at LEGACY_PREFIX, e.g. /chakra/admin/auth). */
export function createLegacyRouter(): Router {
  const router = Router();
  router.use(legacyAuthRouter);
  router.use(legacyCatalogueRouter);
  router.use(legacyOrdersRouter);
  router.use(legacyWalletRouter);
  router.use(legacyHistoryRouter);
  router.use(legacyErrorHandler);
  return router;
}
