/**
 * Tracker P4-S0 (PENDING_WORK_PLAN.md §2): the old shop system's data.
 *
 * - api_shop_history_draws / api_shop_history_lines: the old shop system had its own
 *   draws, which mostly do not exist in this database, so its tickets are kept as history
 *   with each draw's lottery, date, times and result copied in. History is never settled
 *   again and never counts in live selling or the exposure limit.
 *
 * Only api_* tables are created; the PHP tables are not touched.
 */
export async function up(knex) {
    const utf8 = (table) => {
        table.engine('InnoDB');
        table.charset('utf8mb4');
        table.collate('utf8mb4_general_ci');
    };
    await knex.schema.createTable('api_shop_history_draws', (t) => {
        utf8(t);
        t.increments('id');
        t.string('kind', 10).notNullable(); // digits | kubera
        t.integer('legacy_id').unsigned().notNullable(); // id in the old shop database
        t.integer('sub_category_id').unsigned().notNullable();
        t.date('draw_date').notNullable();
        t.time('start_time').nullable();
        t.time('end_time').nullable();
        t.time('draw_time').nullable();
        t.string('result_value', 64).nullable(); // "1234" or "A=1,B=2,…,J=0"; null = no result kept
        t.integer('customer_draw_id').unsigned().nullable(); // same lottery, date and time in this database, if any
        t.unique(['kind', 'legacy_id'], { indexName: 'uq_api_shop_history_draw' });
        t.index(['draw_date'], 'idx_api_shop_history_draw_date');
    });
    await knex.schema.createTable('api_shop_history_lines', (t) => {
        utf8(t);
        t.bigIncrements('id');
        t.string('kind', 10).notNullable();
        t.integer('legacy_id').unsigned().notNullable(); // line id in the old shop database
        t.integer('shop_id').unsigned().notNullable(); // api_shops.id
        t.integer('history_draw_id').unsigned().notNullable(); // api_shop_history_draws.id
        t.string('bill_no', 32).nullable();
        t.string('game_type', 10).notNullable(); // 1D | 2D | 3D | 4D | kubera
        t.string('position', 4).notNullable();
        t.string('number', 10).notNullable();
        t.integer('count').unsigned().notNullable();
        t.decimal('amount', 12, 2).notNullable(); // line total, as the old system stored it
        t.decimal('winning_amount', 12, 2).notNullable().defaultTo(0);
        t.integer('legacy_price_id').unsigned().nullable(); // 3d_id / 4d_id of the old system
        t.dateTime('created_at').nullable();
        t.unique(['kind', 'legacy_id'], { indexName: 'uq_api_shop_history_line' });
        t.index(['shop_id', 'history_draw_id'], 'idx_api_shop_history_shop');
        t.index(['history_draw_id'], 'idx_api_shop_history_draw');
    });
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_shop_history_lines');
    await knex.schema.dropTableIfExists('api_shop_history_draws');
}
//# sourceMappingURL=20261203_000007_shop_history.js.map