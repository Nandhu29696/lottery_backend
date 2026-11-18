/**
 * Settlement records (Phase 6). PHP credited winnings without keeping any
 * record, so a deleted or corrected result could not be undone. Node stores
 * exactly what each settlement paid, which makes reversal exact (plan D7).
 */
export async function up(knex) {
    await knex.schema.createTable('api_settlements', (t) => {
        t.engine('InnoDB');
        t.charset('utf8mb4');
        t.collate('utf8mb4_general_ci');
        t.bigIncrements('id');
        t.string('draw_kind', 20).notNullable(); // digits | kubera
        t.integer('draw_id').unsigned().notNullable();
        t.string('result_value', 100).notNullable(); // "4123" or "A=3,B=6,…"
        t.string('status', 20).notNullable(); // settled | reversed
        t.decimal('total_winnings', 20, 2).notNullable().defaultTo(0);
        t.decimal('total_agent_commission', 20, 2).notNullable().defaultTo(0);
        t.integer('winning_lines').unsigned().notNullable().defaultTo(0);
        t.integer('winning_users').unsigned().notNullable().defaultTo(0);
        t.string('settled_by_type', 20).nullable();
        t.string('settled_by_id', 20).nullable();
        t.dateTime('settled_at').notNullable();
        t.string('reversed_by_type', 20).nullable();
        t.string('reversed_by_id', 20).nullable();
        t.dateTime('reversed_at').nullable();
        t.index(['draw_kind', 'draw_id', 'status'], 'idx_api_settlements_draw');
    });
    await knex.schema.createTable('api_settlement_credits', (t) => {
        t.engine('InnoDB');
        t.charset('utf8mb4');
        t.collate('utf8mb4_general_ci');
        t.bigIncrements('id');
        t.bigInteger('settlement_id').unsigned().notNullable();
        t.integer('user_id').notNullable();
        t.integer('agent_id').nullable();
        t.decimal('winnings', 20, 2).notNullable(); // gross prize
        t.decimal('agent_commission', 20, 2).notNullable().defaultTo(0); // deducted from the user, paid to the agent
        t.decimal('net_credit', 20, 2).notNullable(); // added to users.amount
        t.index(['settlement_id'], 'idx_api_settlement_credits_settlement');
        t.index(['user_id'], 'idx_api_settlement_credits_user');
    });
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_settlement_credits');
    await knex.schema.dropTableIfExists('api_settlements');
}
//# sourceMappingURL=20261106_000002_api_settlements.js.map