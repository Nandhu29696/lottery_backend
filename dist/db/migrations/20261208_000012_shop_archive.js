/**
 * Archived shops (owner 2026-12-08, shop delete option C).
 *
 * A shop with sales cannot be deleted, because its bills, tickets and old-system
 * history must stay in the reports. Archiving hides it from the shop list, the shop
 * dropdowns and the agent's shop list, and keeps it signed out; it can be restored.
 * Three empty columns are added to api_shops; no existing row or column changes.
 * Rollback: the down step drops the three columns (archived shops become plain
 * inactive shops again).
 */
export async function up(knex) {
    await knex.schema.alterTable('api_shops', (t) => {
        t.dateTime('archived_at').nullable();
        t.string('archived_by_type', 20).nullable();
        t.string('archived_by_id', 40).nullable();
    });
}
export async function down(knex) {
    await knex.schema.alterTable('api_shops', (t) => {
        t.dropColumn('archived_by_id');
        t.dropColumn('archived_by_type');
        t.dropColumn('archived_at');
    });
}
//# sourceMappingURL=20261208_000012_shop_archive.js.map