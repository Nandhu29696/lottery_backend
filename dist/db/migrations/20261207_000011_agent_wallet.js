/**
 * Agent commission withdrawals and payout bank details for the v1 agent panel.
 * The existing commission_earned and agent_payouts tables remain the balance
 * source and payout ledger.
 */
export async function up(knex) {
    const utf8 = (table) => {
        table.engine('InnoDB');
        table.charset('utf8mb4');
        table.collate('utf8mb4_general_ci');
    };
    await knex.schema.createTable('api_agent_bank_accounts', (t) => {
        utf8(t);
        t.increments('id');
        t.integer('agent_id').unsigned().notNullable().unique('uq_api_agent_bank_account');
        t.string('account_holder_name', 100).notNullable();
        t.string('account_number', 17).notNullable();
        t.string('ifsc', 11).notNullable();
        t.string('upi_id', 100).notNullable();
        t.string('email', 254).notNullable();
        t.dateTime('created_at').notNullable();
        t.dateTime('updated_at').notNullable();
    });
    await knex.schema.createTable('api_agent_withdrawal_requests', (t) => {
        utf8(t);
        t.increments('id');
        t.integer('agent_id').unsigned().notNullable();
        t.decimal('amount', 12, 2).notNullable();
        t.string('status', 10).notNullable(); // pending | paid | rejected
        t.dateTime('requested_at').notNullable();
        t.string('decided_by_type', 20).nullable();
        t.string('decided_by_id', 40).nullable();
        t.dateTime('decided_at').nullable();
        t.integer('payout_id').unsigned().nullable().unique('uq_api_agent_withdrawal_payout');
        t.string('note', 200).nullable();
        t.index(['agent_id', 'status', 'requested_at'], 'ix_api_agent_withdrawal_agent_status');
        t.index(['status', 'requested_at'], 'ix_api_agent_withdrawal_status');
    });
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_agent_withdrawal_requests');
    await knex.schema.dropTableIfExists('api_agent_bank_accounts');
}
//# sourceMappingURL=20261207_000011_agent_wallet.js.map