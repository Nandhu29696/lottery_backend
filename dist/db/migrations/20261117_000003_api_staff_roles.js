/**
 * Staff roles, permissions and approvals (ADMIN_PANEL_PLAN.md phase A1).
 *
 * Decisions of 2026-11-17: roles live in their own tables; manager and finance
 * staff are Node-only accounts (bcrypt) in api_staff_users; a person may hold
 * several roles; the legacy `admin` table and its rows are NOT changed — admin
 * rows are linked to roles through api_staff_roles (subject_type = 'admin').
 *
 * The permission lists below are a snapshot of DEFAULT_ROLE_PERMISSIONS at the
 * time of writing; later changes are made through the roles API, not here.
 */
export const MANAGER = [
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
];
export const FINANCE = [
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
];
export async function up(knex) {
    const utf8 = (table) => {
        table.engine('InnoDB');
        table.charset('utf8mb4');
        table.collate('utf8mb4_general_ci');
    };
    await knex.schema.createTable('api_roles', (t) => {
        utf8(t);
        t.increments('id');
        t.string('role_key', 50).notNullable().unique('uq_api_roles_key');
        t.string('name', 100).notNullable();
        t.string('description', 255).nullable();
        t.boolean('is_system').notNullable().defaultTo(false);
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.dateTime('updated_at').notNullable().defaultTo(knex.fn.now());
    });
    await knex.schema.createTable('api_role_permissions', (t) => {
        utf8(t);
        t.integer('role_id').unsigned().notNullable();
        t.string('permission', 60).notNullable();
        t.primary(['role_id', 'permission'], 'pk_api_role_permissions');
        t.foreign('role_id', 'fk_api_role_permissions_role').references('id').inTable('api_roles').onDelete('CASCADE');
    });
    await knex.schema.createTable('api_staff_users', (t) => {
        utf8(t);
        t.increments('id');
        t.string('username', 50).notNullable().unique('uq_api_staff_username');
        t.string('password_hash', 100).notNullable();
        t.string('name', 100).notNullable();
        t.string('mobile', 15).nullable();
        t.string('email', 150).nullable();
        t.string('status', 20).notNullable().defaultTo('active'); // active | disabled
        t.boolean('must_change_password').notNullable().defaultTo(true);
        t.dateTime('last_login_at').nullable();
        t.string('created_by_type', 20).nullable();
        t.string('created_by_id', 20).nullable();
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.dateTime('updated_at').notNullable().defaultTo(knex.fn.now());
    });
    await knex.schema.createTable('api_staff_roles', (t) => {
        utf8(t);
        t.string('subject_type', 20).notNullable(); // admin (legacy admin table) | staff (api_staff_users)
        t.integer('subject_id').unsigned().notNullable();
        t.integer('role_id').unsigned().notNullable();
        t.string('assigned_by_type', 20).nullable();
        t.string('assigned_by_id', 20).nullable();
        t.dateTime('assigned_at').notNullable().defaultTo(knex.fn.now());
        t.primary(['subject_type', 'subject_id', 'role_id'], 'pk_api_staff_roles');
        t.index(['role_id'], 'idx_api_staff_roles_role');
        t.foreign('role_id', 'fk_api_staff_roles_role').references('id').inTable('api_roles');
    });
    await knex.schema.createTable('api_approval_requests', (t) => {
        utf8(t);
        t.bigIncrements('id');
        t.string('type', 50).notNullable(); // result.declare.digits | result.declare.kubera | customer.wallet_adjust
        t.string('entity_type', 50).nullable();
        t.string('entity_id', 50).nullable();
        t.json('payload_json').notNullable();
        t.string('reason', 255).nullable();
        t.string('status', 20).notNullable().defaultTo('pending'); // pending | approved | rejected | cancelled
        // Set while pending so only one pending request exists per draw / customer; NULL once decided.
        t.string('pending_key', 100).nullable().unique('uq_api_approval_pending');
        t.string('requested_by_type', 20).notNullable();
        t.string('requested_by_id', 20).notNullable();
        t.dateTime('requested_at').notNullable().defaultTo(knex.fn.now());
        t.string('decided_by_type', 20).nullable();
        t.string('decided_by_id', 20).nullable();
        t.dateTime('decided_at').nullable();
        t.string('decision_note', 255).nullable();
        t.json('result_json').nullable();
        t.index(['status', 'requested_at'], 'idx_api_approval_status');
        t.index(['requested_by_type', 'requested_by_id'], 'idx_api_approval_requester');
    });
    const roles = [
        { role_key: 'super_admin', name: 'Super admin', description: 'Everything, including approvals and staff' },
        { role_key: 'manager', name: 'Manager', description: 'Runs the games: draws, results, customers, content' },
        { role_key: 'finance', name: 'Finance', description: 'Moves money: deposits, withdrawals, payouts, reports' },
    ];
    await knex('api_roles').insert(roles.map((r) => ({ ...r, is_system: true })));
    const ids = Object.fromEntries((await knex('api_roles').select('id', 'role_key')).map((r) => [r.role_key, r.id]));
    await knex('api_role_permissions').insert([
        ...MANAGER.map((permission) => ({ role_id: ids.manager, permission })),
        ...FINANCE.map((permission) => ({ role_id: ids.finance, permission })),
    ]);
    // Decision 2: the existing second admin account (admin.id 2, role 2) becomes Manager + Finance.
    // Read-only use of the legacy table; nothing in `admin` is changed.
    const second = await knex('admin').select('id').where({ id: 2, role: 2 }).first();
    if (second) {
        await knex('api_staff_roles').insert(['manager', 'finance'].map((key) => ({
            subject_type: 'admin',
            subject_id: 2,
            role_id: ids[key],
            assigned_by_type: 'system',
            assigned_by_id: 'migration',
        })));
    }
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_approval_requests');
    await knex.schema.dropTableIfExists('api_staff_roles');
    await knex.schema.dropTableIfExists('api_staff_users');
    await knex.schema.dropTableIfExists('api_role_permissions');
    await knex.schema.dropTableIfExists('api_roles');
}
//# sourceMappingURL=20261117_000003_api_staff_roles.js.map