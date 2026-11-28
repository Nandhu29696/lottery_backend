export async function up(knex) {
    const utf8 = (table) => {
        table.engine('InnoDB');
        table.charset('utf8mb4');
        table.collate('utf8mb4_general_ci');
    };
    await knex.schema.createTable('api_payment_account_settings', (t) => {
        utf8(t);
        t.integer('account_id').unsigned().primary();
        t.tinyint('enabled').notNullable().defaultTo(0);
        t.decimal('daily_limit', 12, 2).notNullable().defaultTo('100000.00');
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.dateTime('updated_at').nullable();
    });
    const accounts = (await knex('upi_details').select('id', 'time_slot').orderBy('id'));
    const enabledSlots = new Set();
    if (accounts.length) {
        await knex('api_payment_account_settings').insert(accounts.map((account) => {
            const enabled = !enabledSlots.has(account.time_slot);
            enabledSlots.add(account.time_slot);
            return { account_id: account.id, enabled: enabled ? 1 : 0 };
        }));
    }
    await knex.schema.createTable('api_deposit_request_settings', (t) => {
        utf8(t);
        t.integer('recharge_request_id').unsigned().primary();
        t.dateTime('expires_at').notNullable();
        t.string('updated_by_type', 20).nullable();
        t.string('updated_by_id', 50).nullable();
        t.dateTime('updated_at').nullable();
        t.index(['expires_at'], 'idx_api_deposit_expiry');
    });
    await knex.raw(`INSERT INTO api_deposit_request_settings (recharge_request_id, expires_at)
     SELECT id, DATE_ADD(created_at, INTERVAL 1 DAY) FROM recharge_request`);
    await knex.schema.createTable('api_deposit_transaction_ids', (t) => {
        utf8(t);
        t.integer('recharge_request_id').unsigned().primary();
        t.string('transaction_id', 255).notNullable().unique('uq_api_deposit_transaction_id');
    });
    await knex.raw(`INSERT INTO api_deposit_transaction_ids (recharge_request_id, transaction_id)
     SELECT MIN(id), transactionId FROM recharge_request
     WHERE transactionId IS NOT NULL AND transactionId <> ''
     GROUP BY transactionId`);
    await knex.schema.createTable('api_deposit_account_acceptances', (t) => {
        utf8(t);
        t.integer('recharge_request_id').unsigned().primary();
        t.integer('account_id').unsigned().notNullable();
        t.date('accepted_on').notNullable();
        t.decimal('amount', 12, 2).notNullable();
        t.index(['account_id', 'accepted_on'], 'idx_api_deposit_acceptance_account_day');
    });
    await knex.raw(`INSERT INTO api_deposit_account_acceptances (recharge_request_id, account_id, accepted_on, amount)
     SELECT id, account_id, DATE(created_at), amount FROM recharge_request WHERE status = 1`);
    await knex.schema.createTable('api_shop_agent_assignments', (t) => {
        utf8(t);
        t.integer('shop_id').unsigned().primary();
        t.integer('agent_id').unsigned().notNullable();
        t.string('assigned_by_type', 20).notNullable();
        t.string('assigned_by_id', 50).notNullable();
        t.dateTime('assigned_at').notNullable().defaultTo(knex.fn.now());
        t.index(['agent_id'], 'idx_api_shop_agent_agent');
    });
    await knex.schema.createTable('api_shop_price_overrides', (t) => {
        utf8(t);
        t.increments('id');
        t.string('scope_type', 10).notNullable();
        t.integer('scope_id').unsigned().notNullable();
        t.integer('sub_category_id').unsigned().notNullable();
        t.string('game_type', 8).notNullable();
        t.integer('price_id').unsigned().notNullable().defaultTo(0);
        t.decimal('ticket_price', 10, 2).notNullable();
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.dateTime('updated_at').nullable();
        t.unique(['scope_type', 'scope_id', 'sub_category_id', 'game_type', 'price_id'], {
            indexName: 'uq_api_shop_price_scope',
        });
        t.index(['sub_category_id', 'game_type'], 'idx_api_shop_price_game');
    });
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_shop_price_overrides');
    await knex.schema.dropTableIfExists('api_shop_agent_assignments');
    await knex.schema.dropTableIfExists('api_deposit_account_acceptances');
    await knex.schema.dropTableIfExists('api_deposit_transaction_ids');
    await knex.schema.dropTableIfExists('api_deposit_request_settings');
    await knex.schema.dropTableIfExists('api_payment_account_settings');
}
//# sourceMappingURL=20261127_000006_business_rules.js.map