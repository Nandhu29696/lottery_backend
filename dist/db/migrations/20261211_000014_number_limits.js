/**
 * Owner 2026-12-11 (client voice note: "for 1D, 2D, 3D, 4D, any number, we can take only 1000;
 * from the 1001st, don't accept it"): the most tickets one number may sell in one draw, per
 * lottery and game. Counted per position (1D A-5 and B-5 apart), 3D / 4D tiers together,
 * customer and shop tickets together. Checked only when NUMBER_LIMIT_MODE=enforce.
 *
 * Every digit lottery starts at 1000 for 1D, 2D, 3D and 4D (owner: "starts at 1000"); no row = no
 * limit. Only an api_* table is created; the PHP tables are not touched.
 */
export async function up(knex) {
    await knex.schema.createTable('api_number_limits', (t) => {
        t.engine('InnoDB');
        t.charset('utf8mb4');
        t.collate('utf8mb4_general_ci');
        t.increments('id');
        t.integer('sub_category_id').unsigned().notNullable(); // ticket_category.id (a digit lottery)
        t.string('game', 2).notNullable(); // 1D | 2D | 3D | 4D
        t.integer('max_tickets').unsigned().notNullable();
        t.string('updated_by_type', 16).nullable();
        t.integer('updated_by_id').unsigned().nullable();
        t.dateTime('updated_at').notNullable();
        t.unique(['sub_category_id', 'game'], { indexName: 'uq_api_number_limit' });
    });
    const lotteries = (await knex('ticket_category').where('category', '1').pluck('id'));
    const now = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 19).replace('T', ' '); // IST
    const rows = lotteries.flatMap((id) => ['1D', '2D', '3D', '4D'].map((game) => ({
        sub_category_id: id,
        game,
        max_tickets: 1000,
        updated_by_type: 'system',
        updated_by_id: null,
        updated_at: now,
    })));
    if (rows.length)
        await knex('api_number_limits').insert(rows);
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_number_limits');
}
//# sourceMappingURL=20261211_000014_number_limits.js.map