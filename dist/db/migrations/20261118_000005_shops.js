/**
 * Shops in the customer database (CUSTOMER_AGENT_SHOP_PLAN.md plan P4, decision D1).
 *
 * The Sri Chakra shop app sold from its own PHP backend and database. Here shops get
 * their own tables next to the customer tables, and they sell on the SAME draws
 * (lotterygames / kubera_lotterygames) and are paid from the SAME results.
 *
 * - api_shop_regions / api_shop_areas: where a shop is (PHP `region`, `area`).
 * - api_shops: one row per shop counter (PHP `shops`): mobile + device id for the app
 *   (D4), status 0 = not activated / deactivated, 1 = active.
 * - api_shop_bill_sequences: the next bill serial per shop, game and day, taken under
 *   a row lock so two counters can never get the same bill number (PHP read the last
 *   number and added one, so parallel calls got the same number).
 * - api_shop_bills: every bill number handed out (reserved) and, once sold, its total.
 *   (game, bill_no) is unique, so a bill can be sold once.
 * - api_shop_digit_lines / api_shop_kubera_lines: the tickets on each bill, priced by
 *   the server, with the server's clock, and their winnings once the result is declared.
 *
 * `legacy_id` columns keep the PHP ids when the old shop data is imported (S0, needs the
 * u726773703_lottery export). Existing PHP tables are not changed.
 */
export async function up(knex) {
    const utf8 = (table) => {
        table.engine('InnoDB');
        table.charset('utf8mb4');
        table.collate('utf8mb4_general_ci');
    };
    await knex.schema.createTable('api_shop_regions', (t) => {
        utf8(t);
        t.increments('id');
        t.integer('legacy_id').unsigned().nullable().unique('uq_api_shop_region_legacy');
        t.string('name', 100).notNullable().unique('uq_api_shop_region_name');
        t.tinyint('status').notNullable().defaultTo(1);
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.dateTime('updated_at').nullable();
    });
    await knex.schema.createTable('api_shop_areas', (t) => {
        utf8(t);
        t.increments('id');
        t.integer('legacy_id').unsigned().nullable().unique('uq_api_shop_area_legacy');
        t.integer('region_id').unsigned().notNullable();
        t.string('name', 100).notNullable();
        t.tinyint('status').notNullable().defaultTo(1);
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.dateTime('updated_at').nullable();
        t.unique(['region_id', 'name'], { indexName: 'uq_api_shop_area_name' });
    });
    await knex.schema.createTable('api_shops', (t) => {
        utf8(t);
        t.increments('id');
        t.integer('legacy_id').unsigned().nullable().unique('uq_api_shop_legacy');
        t.string('shop_name', 50).notNullable();
        t.string('mobile', 10).notNullable().unique('uq_api_shop_mobile');
        t.string('unique_name', 3).notNullable().unique('uq_api_shop_unique_name');
        t.string('device_id', 64).notNullable();
        t.integer('region_id').unsigned().notNullable();
        t.integer('area_id').unsigned().notNullable();
        t.tinyint('status').notNullable().defaultTo(0); // 0 not active, 1 active
        t.string('status_reason', 200).nullable();
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.dateTime('updated_at').nullable();
        t.dateTime('last_login_at').nullable();
        t.index(['region_id', 'area_id'], 'idx_api_shop_area');
    });
    await knex.schema.createTable('api_shop_bill_sequences', (t) => {
        utf8(t);
        t.integer('shop_id').unsigned().notNullable();
        t.string('game', 10).notNullable(); // digits | kubera
        t.date('day').notNullable();
        t.integer('last_serial').unsigned().notNullable().defaultTo(0);
        t.primary(['shop_id', 'game', 'day']);
    });
    await knex.schema.createTable('api_shop_bills', (t) => {
        utf8(t);
        t.bigIncrements('id');
        t.integer('shop_id').unsigned().notNullable();
        t.string('game', 10).notNullable(); // digits | kubera
        t.string('bill_no', 32).notNullable();
        t.string('status', 10).notNullable().defaultTo('reserved'); // reserved | sold
        t.integer('draw_id').unsigned().nullable();
        t.decimal('total', 12, 2).notNullable().defaultTo(0);
        t.integer('line_count').unsigned().notNullable().defaultTo(0);
        t.integer('ticket_count').unsigned().notNullable().defaultTo(0);
        t.dateTime('device_time').nullable(); // the app's clock, kept for reference only
        t.dateTime('reserved_at').notNullable().defaultTo(knex.fn.now());
        t.dateTime('sold_at').nullable();
        t.unique(['game', 'bill_no'], { indexName: 'uq_api_shop_bill' });
        t.index(['shop_id', 'sold_at'], 'idx_api_shop_bill_shop');
        t.index(['game', 'draw_id'], 'idx_api_shop_bill_draw');
    });
    await knex.schema.createTable('api_shop_digit_lines', (t) => {
        utf8(t);
        t.bigIncrements('id');
        t.bigInteger('bill_id').unsigned().notNullable();
        t.integer('shop_id').unsigned().notNullable();
        t.integer('draw_id').unsigned().notNullable(); // lotterygames.id
        t.string('game_type', 2).notNullable(); // 1D | 2D | 3D | 4D
        t.string('position', 4).notNullable(); // A B C | AB BC AC | ABC | ABCD
        t.string('number', 4).notNullable();
        t.integer('count').unsigned().notNullable();
        t.decimal('unit_price', 10, 2).notNullable();
        t.decimal('amount', 12, 2).notNullable(); // count × unit_price
        t.integer('price_id_3d').unsigned().nullable(); // 3d_price_selections.id
        t.integer('price_id_4d').unsigned().nullable(); // 4d_price_selections.id
        t.decimal('winning_amount', 12, 2).notNullable().defaultTo(0);
        t.dateTime('created_at').notNullable();
        t.index(['draw_id'], 'idx_api_shop_digit_draw');
        t.index(['shop_id', 'draw_id'], 'idx_api_shop_digit_shop');
        t.index(['bill_id'], 'idx_api_shop_digit_bill');
    });
    await knex.schema.createTable('api_shop_kubera_lines', (t) => {
        utf8(t);
        t.bigIncrements('id');
        t.bigInteger('bill_id').unsigned().notNullable();
        t.integer('shop_id').unsigned().notNullable();
        t.integer('draw_id').unsigned().notNullable(); // kubera_lotterygames.id
        t.string('position', 1).notNullable(); // A–J
        t.string('number', 1).notNullable();
        t.integer('count').unsigned().notNullable();
        t.decimal('unit_price', 10, 2).notNullable();
        t.decimal('amount', 12, 2).notNullable();
        t.decimal('winning_amount', 12, 2).notNullable().defaultTo(0);
        t.dateTime('created_at').notNullable();
        t.index(['draw_id'], 'idx_api_shop_kubera_draw');
        t.index(['shop_id', 'draw_id'], 'idx_api_shop_kubera_shop');
        t.index(['bill_id'], 'idx_api_shop_kubera_bill');
    });
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_shop_kubera_lines');
    await knex.schema.dropTableIfExists('api_shop_digit_lines');
    await knex.schema.dropTableIfExists('api_shop_bills');
    await knex.schema.dropTableIfExists('api_shop_bill_sequences');
    await knex.schema.dropTableIfExists('api_shops');
    await knex.schema.dropTableIfExists('api_shop_areas');
    await knex.schema.dropTableIfExists('api_shop_regions');
}
//# sourceMappingURL=20261118_000005_shops.js.map