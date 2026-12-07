/**
 * Support requests from shops and agents (owner, 2026-12-06).
 *
 * support_requests (PHP) only has a customer `user_id`. A request from a shop or an
 * agent is stored there with user_id 0 (no customer has id 0), and this side table
 * says who really sent it. Customer requests have no row here. support_requests
 * itself is not changed.
 */
export async function up(knex) {
    await knex.schema.createTable('api_support_senders', (t) => {
        t.engine('InnoDB');
        t.charset('utf8mb4');
        t.collate('utf8mb4_general_ci');
        t.integer('support_request_id').unsigned().notNullable().primary(); // support_requests.id
        t.string('sender_type', 10).notNullable(); // 'shop' | 'agent'
        t.integer('sender_id').unsigned().notNullable(); // api_shops.id | agents.id
        t.dateTime('created_at').notNullable();
        t.index(['sender_type', 'sender_id'], 'ix_api_support_sender');
    });
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_support_senders');
}
//# sourceMappingURL=20261206_000010_support_senders.js.map