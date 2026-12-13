/**
 * Owner 2026-12-13 (agent dashboard: "new customers this week / this month"): the PHP users table
 * has no sign-up date, so the date a customer signed up and the date they were linked to their
 * agent are recorded from now on in api_customer_joins:
 *
 * - signed_up_at: written when the customer signs up (app);
 * - agent_id / agent_linked_at: the agent and when the customer was linked to them (at sign-up
 *   with a referral code, or when an admin sets the customer's agent).
 *
 * Customers who joined before this table existed have no row (no date is made up); the day the
 * recording started is kept in api_settings (customer_joins_since) so the panel can say so.
 * Only api_* tables change; the PHP tables are not touched.
 */
const JOINS_SINCE_KEY = 'customer_joins_since';
export async function up(knex) {
    await knex.schema.createTable('api_customer_joins', (t) => {
        t.engine('InnoDB');
        t.charset('utf8mb4');
        t.collate('utf8mb4_general_ci');
        t.integer('user_id').unsigned().primary(); // users.id
        t.dateTime('signed_up_at').nullable();
        t.integer('agent_id').unsigned().nullable(); // agents.id
        t.dateTime('agent_linked_at').nullable();
        t.index(['agent_id', 'agent_linked_at'], 'idx_api_customer_joins_agent');
    });
    const now = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 19).replace('T', ' '); // IST
    const exists = await knex('api_settings').where('key', JOINS_SINCE_KEY).first();
    if (!exists)
        await knex('api_settings').insert({
            key: JOINS_SINCE_KEY,
            value: now.slice(0, 10),
            updated_by_type: 'system',
            updated_by_id: null,
            updated_at: now,
        });
}
export async function down(knex) {
    await knex('api_settings').where('key', JOINS_SINCE_KEY).delete();
    await knex.schema.dropTableIfExists('api_customer_joins');
}
//# sourceMappingURL=20261213_000016_customer_joins.js.map