/**
 * Owner 2026-12-11 (client: "if we want to hold a particular number, how do we hold it"):
 * a hold for one number of a draw, position and 3D / 4D tier. It replaces the position hold
 * (hold_bids) for that number only; 0 = keep nothing (everything on the number is extra).
 * Removing the row goes back to the position hold.
 *
 * Only an api_* table is created; hold_bids and the PHP tables are not touched.
 */
export async function up(knex) {
    await knex.schema.createTable('api_hold_numbers', (t) => {
        t.engine('InnoDB');
        t.charset('utf8mb4');
        t.collate('utf8mb4_general_ci');
        t.increments('id');
        t.integer('draw_id').unsigned().notNullable(); // lotterygames.id
        t.string('position', 4).notNullable(); // A | B | C | AB | BC | AC | ABC | ABCD
        t.integer('type_id').unsigned().notNullable().defaultTo(0); // 3d_4d_types.id; 0 = 1D / 2D (no tier)
        t.string('number', 4).notNullable();
        t.integer('hold_count').unsigned().notNullable();
        t.string('updated_by_type', 16).nullable();
        t.integer('updated_by_id').unsigned().nullable();
        t.dateTime('updated_at').notNullable();
        t.unique(['draw_id', 'position', 'type_id', 'number'], { indexName: 'uq_api_hold_number' });
    });
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_hold_numbers');
}
//# sourceMappingURL=20261211_000013_hold_numbers.js.map