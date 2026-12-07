/**
 * Staff permissions (ADMIN_PANEL_PLAN.md phase A1, ADMIN_ROLES_PLAN.md §4).
 *
 * The server checks permissions, never role names: every /api/v1/admin route has
 * a permission in `policy.ts`, and a person's permissions are the union of the
 * permissions of their roles (api_roles / api_role_permissions / api_staff_roles).
 * The `super_admin` role always has every permission, including ones added later.
 */
export const PERMISSIONS = [
    {
        key: 'dashboard.operations',
        group: 'Dashboard',
        description: 'Operations figures: customers, draws, results due, support',
    },
    {
        key: 'dashboard.finance',
        group: 'Dashboard',
        description: 'Money figures: sales, earnings, pending deposits and withdrawals',
    },
    { key: 'schedule.manage', group: 'Draws', description: 'Draw templates, digit draws and Kubera draws' },
    { key: 'results.view', group: 'Results', description: 'See declared results, payouts and winners' },
    {
        key: 'results.declare',
        group: 'Results',
        description: 'Declare a result (needs approval unless the person can approve)',
    },
    { key: 'results.correct', group: 'Results', description: 'Correct or delete a result (reverses payouts)' },
    { key: 'reports.bidding', group: 'Reports', description: 'Bidding per draw and its CSV' },
    { key: 'holds.manage', group: 'Reports', description: 'Hold tickets of a draw' },
    { key: 'reports.accounts', group: 'Reports', description: 'Customer digit / Kubera ticket reports and history' },
    { key: 'reports.finance', group: 'Reports', description: 'Payments and accounts reports (sales, winnings, balance)' },
    {
        key: 'catalogue.manage',
        group: 'Games and prices',
        description: 'Categories, game types, price tables, Kubera prices',
    },
    { key: 'customers.view', group: 'Customers', description: 'Customer list, details and CSV' },
    { key: 'customers.edit', group: 'Customers', description: 'Edit customer name, mobile and agent' },
    {
        key: 'customers.wallet',
        group: 'Customers',
        description: 'Change a customer wallet (needs approval unless the person can approve)',
    },
    { key: 'customers.delete', group: 'Customers', description: 'Delete a customer' },
    { key: 'transactions.view', group: 'Money', description: 'All wallet transactions' },
    { key: 'deposits.review', group: 'Money', description: 'Accept or reject deposits, view payment proofs' },
    { key: 'withdrawals.review', group: 'Money', description: 'Complete or fail withdrawals' },
    { key: 'payment_accounts.manage', group: 'Money', description: 'UPI accounts used for deposits' },
    {
        key: 'agents.view',
        group: 'Agents',
        description: 'Agents, their customers, commission rules and reports, payout history',
    },
    { key: 'agents.manage', group: 'Agents', description: 'Create, edit and delete agents; commission rules' },
    { key: 'agents.payout', group: 'Agents', description: 'Review agent commission withdrawals and pay out commission' },
    { key: 'shops.view', group: 'Shops', description: 'Shops, regions and areas; what each shop sold and owes' },
    {
        key: 'shops.manage',
        group: 'Shops',
        description: 'Register, edit, activate and deactivate shops; reset a shop device; regions and areas',
    },
    { key: 'engagement.manage', group: 'Content', description: 'Banners and notifications' },
    { key: 'support.manage', group: 'Content', description: 'Customer support requests' },
    { key: 'jobs.manage', group: 'System', description: 'Background jobs' },
    { key: 'staff.manage', group: 'System', description: 'Staff accounts, roles and permissions' },
    {
        key: 'approvals.decide',
        group: 'System',
        description: 'Approve or reject requests; own actions run without approval',
    },
    { key: 'audit.view', group: 'System', description: 'Audit log' },
];
export const ALL_PERMISSIONS = PERMISSIONS.map((p) => p.key);
export function isPermission(value) {
    return ALL_PERMISSIONS.includes(value);
}
/** Role keys created by the migration; they cannot be deleted. */
export const SYSTEM_ROLES = ['super_admin', 'manager', 'finance'];
/**
 * Default permissions seeded for the system roles (decisions of 2026-11-17).
 * Manager runs the games, finance moves money; result declarations by a manager
 * and wallet changes by finance wait for super admin approval.
 */
export const DEFAULT_ROLE_PERMISSIONS = {
    manager: [
        'dashboard.operations',
        'schedule.manage',
        'results.view',
        'results.declare',
        'reports.bidding',
        'holds.manage',
        'reports.accounts',
        'customers.view',
        'customers.edit',
        'agents.view',
        'engagement.manage',
        'support.manage',
    ],
    finance: [
        'dashboard.operations',
        'dashboard.finance',
        'reports.bidding',
        'reports.accounts',
        'reports.finance',
        'customers.view',
        'customers.wallet',
        'transactions.view',
        'deposits.review',
        'withdrawals.review',
        'payment_accounts.manage',
        'agents.view',
        'agents.payout',
        'audit.view',
    ],
};
/**
 * Admin rows without any role link keep today's meaning: admin.role 1 = super
 * admin; any other value = the PHP "admin" type, which sees the dashboard only.
 */
export const UNLINKED_ADMIN_PERMISSIONS = ['dashboard.operations'];
//# sourceMappingURL=permissions.js.map