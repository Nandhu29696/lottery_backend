/**
 * APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md (decisions D12, D14, D15, D16).
 *
 * - api_account_approvals: customer and shop accounts — pending / approved / rejected, who
 *   decided and when. Customers who had an account before approvals started have no row
 *   and count as approved (D16).
 * - api_wallet_decisions: who accepted or rejected a deposit, and who completed or failed
 *   a withdrawal, and when (PHP keeps only the status).
 * - api_result_checks: the pre-check of a result; publishing needs a fresh, unused check
 *   of the same draw and number.
 * - api_settings: settings changed in the panel (the payback target: 70/30 or 60/40, D12).
 * - api_notification_recipients: who receives published results, by e-mail or WhatsApp
 *   (owner list, agents, shops, customers who opted in — D15).
 * - api_notification_sends: one row per message, with its status and the provider's answer.
 *
 * Existing PHP tables are not changed.
 */
export async function up(knex) {
    const utf8 = (table) => {
        table.engine('InnoDB');
        table.charset('utf8mb4');
        table.collate('utf8mb4_general_ci');
    };
    await knex.schema.createTable('api_account_approvals', (t) => {
        utf8(t);
        t.increments('id');
        t.string('subject_type', 10).notNullable(); // customer | shop
        t.integer('subject_id').unsigned().notNullable();
        t.string('status', 10).notNullable(); // pending | approved | rejected
        t.string('reason', 200).nullable();
        t.string('decided_by_type', 20).nullable();
        t.string('decided_by_id', 40).nullable();
        t.dateTime('decided_at').nullable();
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.unique(['subject_type', 'subject_id'], { indexName: 'uq_api_account_approval' });
        t.index(['status'], 'idx_api_account_approval_status');
    });
    await knex.schema.createTable('api_wallet_decisions', (t) => {
        utf8(t);
        t.increments('id');
        t.string('kind', 12).notNullable(); // deposit | withdrawal
        t.integer('request_id').unsigned().notNullable(); // recharge_request.id | transactions.id
        t.string('decision', 10).notNullable(); // accepted | rejected | completed | failed
        t.string('decided_by_type', 20).notNullable();
        t.string('decided_by_id', 40).notNullable();
        t.dateTime('decided_at').notNullable();
        t.string('note', 200).nullable();
        t.unique(['kind', 'request_id'], { indexName: 'uq_api_wallet_decision' });
    });
    await knex.schema.createTable('api_result_checks', (t) => {
        utf8(t);
        t.string('id', 36).primary(); // random id handed to the panel
        t.string('draw_kind', 10).notNullable();
        t.integer('draw_id').unsigned().notNullable();
        t.string('value', 64).notNullable();
        t.string('action', 10).notNullable(); // declare | correct
        t.integer('ticket_lines').unsigned().notNullable(); // customer + shop lines when checked
        t.text('summary_json').notNullable();
        t.string('created_by_type', 20).notNullable();
        t.string('created_by_id', 40).notNullable();
        t.dateTime('created_at').notNullable();
        t.dateTime('used_at').nullable();
        t.index(['draw_kind', 'draw_id'], 'idx_api_result_check_draw');
    });
    await knex.schema.createTable('api_settings', (t) => {
        utf8(t);
        t.string('key', 60).primary();
        t.string('value', 200).notNullable();
        t.string('updated_by_type', 20).nullable();
        t.string('updated_by_id', 40).nullable();
        t.dateTime('updated_at').notNullable().defaultTo(knex.fn.now());
    });
    await knex.schema.createTable('api_notification_recipients', (t) => {
        utf8(t);
        t.increments('id');
        t.string('channel', 10).notNullable(); // email | whatsapp
        t.string('kind', 10).notNullable(); // owner | agent | shop | customer
        t.integer('ref_id').unsigned().nullable(); // agents.id | api_shops.id | users.id
        t.string('address', 120).notNullable(); // e-mail address or mobile number
        t.string('name', 100).nullable();
        t.tinyint('active').notNullable().defaultTo(1);
        t.dateTime('opted_in_at').nullable(); // customers: when they agreed to receive results
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.unique(['channel', 'address'], { indexName: 'uq_api_notification_recipient' });
    });
    await knex.schema.createTable('api_notification_sends', (t) => {
        utf8(t);
        t.bigIncrements('id');
        t.string('draw_kind', 10).notNullable();
        t.integer('draw_id').unsigned().notNullable();
        t.string('channel', 10).notNullable();
        t.string('recipient_kind', 10).notNullable(); // owner | agent | shop | customer
        t.integer('recipient_id').unsigned().notNullable(); // recipients.id (owner, customer), agents.id, api_shops.id
        t.string('address', 120).notNullable();
        t.string('status', 10).notNullable(); // queued | sent | failed | skipped
        t.string('provider_message_id', 120).nullable();
        t.string('error', 300).nullable();
        t.integer('attempts').unsigned().notNullable().defaultTo(0);
        t.dateTime('created_at').notNullable();
        t.dateTime('sent_at').nullable();
        t.unique(['draw_kind', 'draw_id', 'channel', 'recipient_kind', 'recipient_id'], {
            indexName: 'uq_api_notification_send',
        });
        t.index(['status'], 'idx_api_notification_send_status');
    });
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_notification_sends');
    await knex.schema.dropTableIfExists('api_notification_recipients');
    await knex.schema.dropTableIfExists('api_settings');
    await knex.schema.dropTableIfExists('api_result_checks');
    await knex.schema.dropTableIfExists('api_wallet_decisions');
    await knex.schema.dropTableIfExists('api_account_approvals');
}
//# sourceMappingURL=20261201_000006_approvals_notifications.js.map