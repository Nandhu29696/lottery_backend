/**
 * Result source per lottery and the recorded draw of every result
 * (CUSTOMER_AGENT_SHOP_PLAN.md plan P3 / R5, decision D6).
 *
 * - api_result_sources: whether a lottery's result comes from its OFFICIAL draw
 *   (state lotteries: the declared number must carry the official draw reference)
 *   or from a RANDOM draw made by this server (house games). A lottery without a row
 *   uses the default: digit lotteries official, Kubera random.
 * - api_result_draws: one row per draw — the random number drawn by the server
 *   (drawn once; deleting a result does not allow a new draw), or the official
 *   number with its reference. Declarations must match it.
 *
 * Existing PHP tables are not changed.
 */
export async function up(knex) {
    const utf8 = (table) => {
        table.engine('InnoDB');
        table.charset('utf8mb4');
        table.collate('utf8mb4_general_ci');
    };
    await knex.schema.createTable('api_result_sources', (t) => {
        utf8(t);
        t.increments('id');
        t.string('draw_kind', 10).notNullable(); // digits | kubera
        t.integer('sub_category_id').unsigned().notNullable();
        t.string('source', 10).notNullable(); // official | random
        t.string('official_name', 100).nullable(); // e.g. "Kerala State Lottery"
        t.string('official_url', 255).nullable(); // where the official result is published
        t.string('updated_by_type', 20).nullable();
        t.string('updated_by_id', 20).nullable();
        t.dateTime('updated_at').notNullable().defaultTo(knex.fn.now());
        t.unique(['draw_kind', 'sub_category_id'], { indexName: 'uq_api_result_source' });
    });
    await knex.schema.createTable('api_result_draws', (t) => {
        utf8(t);
        t.bigIncrements('id');
        t.string('draw_kind', 10).notNullable();
        t.integer('draw_id').unsigned().notNullable();
        t.integer('sub_category_id').unsigned().notNullable();
        t.string('method', 10).notNullable(); // official | random
        t.string('value', 64).notNullable(); // "1234" or "A=1,B=2,…,J=0"
        t.string('official_reference', 200).nullable();
        t.string('rng', 40).nullable(); // random draws: the generator used
        t.string('created_by_type', 20).notNullable();
        t.string('created_by_id', 20).notNullable();
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.dateTime('updated_at').nullable();
        t.unique(['draw_kind', 'draw_id'], { indexName: 'uq_api_result_draw' });
    });
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_result_draws');
    await knex.schema.dropTableIfExists('api_result_sources');
}
//# sourceMappingURL=20261118_000004_result_sources.js.map