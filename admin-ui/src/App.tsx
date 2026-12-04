import { Skeleton } from 'antd';
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { RequireAccess, RequireAuth } from './auth/guards';
import { AppLayout } from './layout/AppLayout';
import { ALL_SCREENS } from './navigation/menu';
import { LoginPage } from './pages/LoginPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { NotFoundPage } from './pages/StatusPages';

/**
 * Screens load on first use (phase A9, performance): the sign-in page and the
 * layout are in the first download; each screen group is its own file, fetched
 * when someone opens it. A person only downloads the screens they actually use.
 */
function page<M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M & string) {
  const Lazy = lazy(async () => ({ default: (await load())[name] as ComponentType<Record<string, unknown>> }));
  return (props: Record<string, unknown> = {}) => (
    <Suspense
      fallback={
        <div className="panel-card" style={{ padding: 24 }}>
          <Skeleton active />
        </div>
      }
    >
      <Lazy {...props} />
    </Suspense>
  );
}

const games = () => import('./pages/games/screens');
const money = () => import('./pages/money/screens');
const reports = () => import('./pages/reports/ReportsPages');
const content = () => import('./pages/content/ContentPages');
const system = () => import('./pages/system/SystemPages');
const agents = () => import('./pages/agents/screens');
const agentPanel = () => import('./pages/agent/AgentPages');
const shops = () => import('./pages/shops/ShopsPages');
const approvals = () => import('./pages/approvals/ApprovalsPages');
const holdTickets = () => import('./pages/results/HoldTicketsPage');

const Dashboard = page(() => import('./pages/dashboard/DashboardPage'), 'DashboardPage');
const ChangePassword = page(() => import('./pages/ChangePasswordPage'), 'ChangePasswordPage');

/** Every screen of the menu; a screen missing here shows its placeholder. */
const PAGES: Record<string, ReactNode> = {
  // phase A5 — games, draws and results
  '/games/categories': page(games, 'BrandsPage')(),
  '/games/types': page(games, 'GameTypesPage')(),
  '/games/price-tables': page(games, 'PriceTablesPage')(),
  '/games/kubera-prices': page(games, 'KuberaPricesPage')(),
  '/draws/templates': page(games, 'DrawTemplatesPage')(),
  '/draws/digits': page(games, 'DrawsPage')({ kind: 'digits' }),
  '/draws/kubera': page(games, 'DrawsPage')({ kind: 'kubera' }),
  '/draws/result-sources': page(games, 'ResultSourcesPage')(),
  '/results/digits': page(games, 'ResultsPage')({ kind: 'digits' }),
  '/results/holds': page(holdTickets, 'HoldTicketsPage')(),
  '/results/kubera': page(games, 'ResultsPage')({ kind: 'kubera' }),
  // phase A6 — money
  '/money/deposits': page(money, 'DepositsPage')(),
  '/money/withdrawals': page(money, 'WithdrawalsPage')(),
  '/money/upi-accounts': page(money, 'UpiAccountsPage')(),
  '/money/transactions': page(money, 'TransactionsPage')(),
  '/money/approvals': page(money, 'ApprovalsPage')(),
  '/agents/payouts': page(agents, 'AgentPayoutsPage')(),
  // phase A7 — customers, agents, reports, content, system
  '/customers': page(() => import('./pages/customers/CustomersPage'), 'CustomersPage')(),
  '/agents': page(agents, 'AgentsPage')(),
  '/agents/commission': page(agents, 'CommissionReportPage')(),
  '/reports/tickets': page(reports, 'TicketsReportPage')(),
  '/reports/history': page(reports, 'HistoryReportPage')(),
  '/reports/payments': page(reports, 'PaymentsReportPage')(),
  '/reports/accounts': page(reports, 'AccountsReportPage')(),
  '/reports/game-wise': page(reports, 'GameWiseReportPage')(),
  '/reports/payback': page(() => import('./pages/reports/PaybackPages'), 'PaybackPage')(),
  '/reports/prize-review': page(() => import('./pages/reports/PaybackPages'), 'PrizeReviewPage')(),
  '/content/banners': page(content, 'BannersPage')(),
  '/content/notifications': page(content, 'NotificationsPage')(),
  '/content/support': page(content, 'SupportPage')(),
  '/system/staff': page(system, 'StaffPage')(),
  '/system/roles': page(system, 'RolesPage')(),
  '/system/audit-log': page(system, 'AuditLogPage')(),
  '/system/jobs': page(system, 'JobsPage')(),
  // plan P4 — shops
  '/shops': page(shops, 'ShopsPage')(),
  '/shops/sales': page(shops, 'ShopSalesPage')(),
  '/shops/regions': page(shops, 'ShopRegionsPage')(),
  '/shops/prices': page(shops, 'ShopPricingPage')(),
  // approvals, results and notifications plan
  '/shops/approvals': page(approvals, 'ShopApprovalsPage')(),
  '/reports/kubera-activity': page(approvals, 'KuberaActivityPage')(),
  '/results/notifications': page(approvals, 'ResultNotificationsPage')(),
  // phase A8 — agent panel
  '/agent/customers': page(agentPanel, 'MyCustomersPage')(),
  '/agent/tickets': page(agentPanel, 'MyTicketsPage')(),
  '/agent/buyers': page(agentPanel, 'MyBuyersPage')(),
  '/agent/shops': page(agentPanel, 'MyShopReportPage')(),
  '/agent/transactions': page(agentPanel, 'MyTransactionsPage')(),
  '/agent/prices': page(agentPanel, 'MyPricesPage')(),
  '/agent/commission': page(agentPanel, 'MyCommissionPage')(),
  '/agent/payouts': page(agentPanel, 'MyPayoutsPage')(),
};

/**
 * One route per screen of navigation/menu.ts, each guarded by the screen's
 * permission (the server checks again on every call).
 */
const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppLayout />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'account/password', element: <ChangePassword /> },
      ...ALL_SCREENS.map((screen) => ({
        path: screen.path.slice(1),
        element: (
          <RequireAccess access={screen.access}>
            {PAGES[screen.path] ?? <PlaceholderPage screen={screen} />}
          </RequireAccess>
        ),
      })),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
