import { can, type Access, type Identity } from '../auth/identity';

/**
 * Every screen of the panel (ADMIN_PANEL_PLAN.md §2) with the permission(s) that
 * open it — the same permissions the server checks (src/modules/access/policy.ts).
 * The sidebar, the routes and the "No access" page are all built from this list.
 * `phase` = plan phase that builds the screen (shown until it exists).
 */

export interface Screen {
  path: string;
  title: string;
  access: Access;
  phase: string;
  /** what the screen will do (shown on the placeholder) */
  summary: string;
}

export interface MenuGroup {
  key: string;
  title: string;
  icon: IconName;
  screens: Screen[];
}

export type IconName =
  | 'dashboard'
  | 'games'
  | 'draws'
  | 'results'
  | 'money'
  | 'customers'
  | 'agents'
  | 'shops'
  | 'reports'
  | 'content'
  | 'system'
  | 'account';

const LOOKUP = ['catalogue.manage', 'schedule.manage', 'results.view', 'reports.bidding'];

export const ADMIN_MENU: MenuGroup[] = [
  {
    key: 'games',
    title: 'Games and prices',
    icon: 'games',
    screens: [
      {
        path: '/games/categories',
        title: 'Brands',
        access: ['catalogue.manage'],
        phase: 'A5',
        summary: 'Lottery brands (categories)',
      },
      {
        path: '/games/types',
        title: 'Game types',
        access: ['catalogue.manage'],
        phase: 'A5',
        summary: '3D / 4D game types (tiers)',
      },
      {
        path: '/games/price-tables',
        title: 'Ticket prices',
        access: ['catalogue.manage'],
        phase: 'A5',
        summary: '1D / 2D prices and 3D / 4D tiers',
      },
      {
        path: '/games/kubera-prices',
        title: 'Kubera prices',
        access: ['catalogue.manage'],
        phase: 'A5',
        summary: 'Kubera ticket and winning prices',
      },
      {
        path: '/games/ticket-limits',
        title: 'Ticket limits',
        access: ['catalogue.manage'],
        phase: 'A5',
        summary: 'Most tickets one number may sell in a draw',
      },
      {
        path: '/games/blocked-numbers',
        title: 'Blocked numbers',
        access: ['catalogue.manage'],
        phase: 'A5',
        summary: 'Numbers nobody can buy, or only the first people of a draw',
      },
    ],
  },
  {
    key: 'draws',
    title: 'Draws',
    icon: 'draws',
    screens: [
      {
        // Draw times (the daily schedule) is a tab of this screen (owner 2026-12-08)
        path: '/draws/digits',
        title: 'Digit draws',
        access: LOOKUP,
        phase: 'A5',
        summary: 'Digit draws with sales and result status, and the daily draw times',
      },
      { path: '/draws/kubera', title: 'Kubera draws', access: LOOKUP, phase: 'A5', summary: 'Kubera draws of a day' },
      {
        path: '/draws/result-sources',
        title: 'Result sources',
        access: ['catalogue.manage', 'results.view', 'results.declare'],
        phase: 'P3',
        summary: 'Official draw or server random draw, per lottery',
      },
    ],
  },
  {
    key: 'results',
    title: 'Results',
    icon: 'results',
    screens: [
      {
        path: '/results/digits',
        title: 'Digit results',
        access: ['results.view', 'results.declare'],
        phase: 'A5',
        summary: 'Bidding, holds and declaring digit results',
      },
      {
        path: '/results/holds',
        title: 'Hold tickets',
        access: ['reports.bidding', 'holds.manage'],
        phase: 'HOLD',
        summary: 'Kerala and Dear: tickets kept per number, holds per column, extra tickets',
      },
      {
        path: '/results/kubera',
        title: 'Kubera results',
        access: ['results.view', 'results.declare'],
        phase: 'A5',
        summary: 'Bidding and declaring Kubera results',
      },
      {
        path: '/results/notifications',
        title: 'Result messages',
        access: ['results.view', 'results.declare', 'engagement.manage'],
        phase: 'Approvals',
        summary: 'Results sent by e-mail and WhatsApp, with success or failure per message',
      },
    ],
  },
  {
    key: 'money',
    title: 'Money',
    icon: 'money',
    screens: [
      {
        path: '/money/deposits',
        title: 'Deposits',
        access: ['deposits.review'],
        phase: 'A6',
        summary: 'Accept or reject deposit requests',
      },
      {
        path: '/money/withdrawals',
        title: 'Withdrawals',
        access: ['withdrawals.review'],
        phase: 'A6',
        summary: 'Complete or fail withdrawal requests',
      },
      {
        path: '/money/upi-accounts',
        title: 'UPI accounts',
        access: ['payment_accounts.manage'],
        phase: 'A6',
        summary: 'UPI accounts customers pay into',
      },
      {
        path: '/money/transactions',
        title: 'Transactions',
        access: ['transactions.view'],
        phase: 'A6',
        summary: 'All wallet transactions',
      },
      {
        path: '/money/approvals',
        title: 'Approvals',
        access: 'any',
        phase: 'A6',
        summary: 'Requests waiting for super admin approval',
      },
    ],
  },
  {
    key: 'customers',
    title: 'Customers',
    icon: 'customers',
    screens: [
      {
        path: '/customers',
        title: 'Customers',
        access: ['customers.view'],
        phase: 'A7',
        summary: 'Customer list, details, edits and wallet changes',
      },
    ],
  },
  {
    key: 'agents',
    title: 'Agents',
    icon: 'agents',
    screens: [
      {
        path: '/agents',
        title: 'Agents',
        access: ['agents.view'],
        phase: 'A7',
        summary: 'Agents, their customers and commission rules',
      },
      {
        path: '/agents/commission',
        title: 'Commission report',
        access: ['agents.view'],
        phase: 'A7',
        summary: 'Commission earned per draw',
      },
      {
        path: '/agents/payouts',
        title: 'Payouts',
        access: ['agents.view', 'agents.payout'],
        phase: 'A7',
        summary: 'Commission payouts',
      },
    ],
  },
  {
    key: 'shops',
    title: 'Shops',
    icon: 'shops',
    screens: [
      {
        path: '/shops',
        title: 'Shops',
        access: ['shops.view', 'shops.manage', 'reports.finance'],
        phase: 'P4',
        summary: 'Shop counters: register, activate / deactivate, region and area, device',
      },
      {
        path: '/shops/sales',
        title: 'Shop sales',
        access: ['shops.view', 'reports.finance'],
        phase: 'P4',
        summary: 'Bills, tickets, sales, winnings and balance per shop, draw or day',
      },
      {
        path: '/shops/regions',
        title: 'Regions and areas',
        access: ['shops.view', 'shops.manage', 'reports.finance'],
        phase: 'P4',
        summary: 'Where shops are',
      },
      {
        path: '/shops/prices',
        title: 'Location prices',
        access: ['shops.manage'],
        phase: 'P4',
        summary: 'Ticket-price overrides by shop, area or region',
      },
      {
        path: '/shops/approvals',
        title: 'Shop approvals',
        access: ['shops.view', 'shops.manage'],
        phase: 'Approvals',
        summary: 'Registered shops waiting for activation; who activated each shop and when',
      },
    ],
  },
  {
    key: 'reports',
    title: 'Reports',
    icon: 'reports',
    screens: [
      {
        path: '/reports/tickets',
        title: 'Tickets',
        access: ['reports.accounts'],
        phase: 'A7',
        summary: 'Digit and Kubera tickets sold',
      },
      {
        path: '/reports/history',
        title: 'History',
        access: ['reports.accounts'],
        phase: 'A7',
        summary: 'Sales and winnings per agent',
      },
      {
        path: '/reports/payments',
        title: 'Payments',
        access: ['reports.finance'],
        phase: 'A7',
        summary: 'Sales, winnings and balance per agent or customer',
      },
      {
        path: '/reports/accounts',
        title: 'Accounts',
        access: ['reports.finance'],
        phase: 'A7',
        summary: 'Accounts with type / tier breakdown',
      },
      {
        path: '/reports/game-wise',
        title: 'Game-wise',
        access: ['reports.finance'],
        phase: 'A7',
        summary: 'Per lottery and draw time',
      },
      {
        path: '/reports/payback',
        title: 'Payback & profit',
        access: ['dashboard.finance', 'reports.finance'],
        phase: 'P2',
        summary: 'Winnings, agent commission and profit of declared draws against the target',
      },
      {
        path: '/reports/prize-review',
        title: 'Prize review',
        access: ['catalogue.manage', 'dashboard.finance', 'reports.finance'],
        phase: 'P2',
        summary: 'Payback of every prize table with prizes for the target',
      },
    ],
  },
  {
    key: 'content',
    title: 'Content',
    icon: 'content',
    screens: [
      {
        path: '/content/banners',
        title: 'Banners',
        access: ['engagement.manage'],
        phase: 'A7',
        summary: 'App banners',
      },
      {
        path: '/content/notifications',
        title: 'Notifications',
        access: ['engagement.manage'],
        phase: 'A7',
        summary: 'Messages to customers',
      },
      {
        path: '/content/support',
        title: 'Support',
        access: ['support.manage'],
        phase: 'A7',
        summary: 'Customer support requests',
      },
    ],
  },
  {
    key: 'system',
    title: 'System',
    icon: 'system',
    screens: [
      {
        path: '/system/staff',
        title: 'Staff',
        access: ['staff.manage'],
        phase: 'A7',
        summary: 'Staff accounts and their roles',
      },
      {
        path: '/system/roles',
        title: 'Roles',
        access: ['staff.manage'],
        phase: 'A7',
        summary: 'Roles and their permissions',
      },
      {
        path: '/system/audit-log',
        title: 'Audit log',
        access: ['audit.view'],
        phase: 'A7',
        summary: 'Who changed what',
      },
      {
        path: '/system/jobs',
        title: 'Background jobs',
        access: ['jobs.manage'],
        phase: 'A7',
        summary: 'Scheduled jobs and manual runs',
      },
    ],
  },
];

export const AGENT_MENU: MenuGroup[] = [
  {
    key: 'agent',
    title: 'My business',
    icon: 'agents',
    screens: [
      {
        path: '/agent/customers',
        title: 'My customers',
        access: 'agent',
        phase: 'A8',
        summary: 'Customers who joined with my referral code',
      },
      {
        path: '/agent/tickets',
        title: 'Tickets',
        access: 'agent',
        phase: 'P1',
        summary: 'Every ticket my customers bought',
      },
      {
        path: '/agent/buyers',
        title: 'Buyers',
        access: 'agent',
        phase: 'P1',
        summary: 'Who bought, how many tickets and for how much',
      },
      {
        path: '/agent/shops',
        title: 'My shops',
        access: 'agent',
        phase: 'P4',
        summary: 'Reports for shops assigned to me',
      },
      {
        path: '/agent/transactions',
        title: 'Transactions',
        access: 'agent',
        phase: 'A8',
        summary: "My customers' wallet transactions",
      },
      {
        path: '/agent/prices',
        title: 'My prices',
        access: 'agent',
        phase: 'A8',
        summary: 'My digit and Kubera prices',
      },
      {
        path: '/agent/commission',
        title: 'Commission',
        access: 'agent',
        phase: 'A8',
        summary: 'My commission rules and earnings',
      },
      { path: '/agent/payouts', title: 'Payouts', access: 'agent', phase: 'A8', summary: 'Payouts I received' },
    ],
  },
];

export const DASHBOARD: Screen = {
  path: '/',
  title: 'Dashboard',
  access: 'any',
  phase: 'A4',
  summary: 'Figures and work queues of my role',
};

export const ACCOUNT: Screen = {
  path: '/account/password',
  title: 'Change password',
  access: 'any',
  phase: 'A3',
  summary: 'Choose a new password',
};

/** Every screen, for the router (agent and admin screens never share a path). */
export const ALL_SCREENS: Screen[] = [...ADMIN_MENU, ...AGENT_MENU].flatMap((g) => g.screens);

/** The menu of the signed-in person: only groups and screens they may open. */
export function menuFor(identity: Identity | null): MenuGroup[] {
  const groups = identity?.type === 'agent' ? AGENT_MENU : ADMIN_MENU;
  return groups
    .map((group) => ({ ...group, screens: group.screens.filter((screen) => can(identity, screen.access)) }))
    .filter((group) => group.screens.length > 0);
}

export function screenFor(path: string): Screen | undefined {
  return [DASHBOARD, ACCOUNT, ...ALL_SCREENS].find((s) => s.path === path);
}
