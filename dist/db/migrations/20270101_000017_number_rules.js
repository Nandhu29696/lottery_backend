/**
 * Owner 2027-01-01: numbers staff stop from being sold (Blocked numbers screen), per digit lottery,
 * board (A B C | AB BC AC | ABC | ABCD) and number:
 * - max_buyers NULL: blocked, nobody can buy it;
 * - max_buyers n: once n people bought it for a draw, nobody can buy it for that draw any more.
 * A rule stays until staff remove it. Only an api_* table is created; the PHP tables are not touched.
 */
export async function up(knex) {
    await knex.schema.createTable('api_number_rules', (t) => {
        t.engine('InnoDB');
        t.charset('utf8mb4');
        t.collate('utf8mb4_general_ci');
        t.increments('id');
        t.integer('sub_category_id').unsigned().notNullable(); // ticket_category.id (a digit lottery)
        t.string('position', 4).notNullable();
        t.string('number', 4).notNullable();
        t.integer('max_buyers').unsigned().nullable();
        t.string('updated_by_type', 16).nullable();
        t.integer('updated_by_id').unsigned().nullable();
        t.dateTime('updated_at').notNullable();
        t.unique(['sub_category_id', 'position', 'number'], { indexName: 'uq_api_number_rule' });
    });
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_number_rules');
}
//# sourceMappingURL=20270101_000017_number_rules.js.map