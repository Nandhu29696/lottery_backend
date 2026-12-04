import type { Knex } from 'knex';
import { currentDateTime } from '../../common/time.js';

/**
 * HOLD_PLAN.md (owner answers 2026-12-04): default holds per lottery.
 *
 * - api_hold_defaults: for a lottery (ticket_category) and game (1D / 2D / 3D / 4D), how many
 *   tickets of each number the company keeps when the draw has no hold of its own. The first
 *   tickets sold on a number are held, later ones are extra (H5, "queue based first 10").
 * - Holds are used only on the lotteries listed here (H4: Kerala and Dear). Seeded with 10 for
 *   every game of those two lotteries, found by name (category 1).
 *
 * Only an api_* table is created; hold_bids and the PHP tables are not touched.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('api_hold_defaults', (t) => {
    t.engine('InnoDB');
    t.charset('utf8mb4');
    t.collate('utf8mb4_general_ci');
    t.increments('id');
    t.integer('sub_category_id').unsigned().notNullable(); // ticket_category.id
    t.string('game_type', 2).notNullable(); // 1D | 2D | 3D | 4D
    t.integer('hold_count').unsigned().notNullable();
    t.string('updated_by_type', 16).nullable();
    t.integer('updated_by_id').unsigned().nullable();
    t.dateTime('updated_at').notNullable();
    t.unique(['sub_category_id', 'game_type'], { indexName: 'uq_api_hold_default' });
  });

  const lotteries = (await knex('ticket_category').select('id', 'sub_category').where('category', '1')) as {
    id: number;
    sub_category: string;
  }[];
  const held = lotteries.filter((l) =>
    ['kerala lottery', 'dear lottery'].includes(l.sub_category.trim().toLowerCase()),
  );
  const now = currentDateTime();
  const rows = held.flatMap((l) =>
    ['1D', '2D', '3D', '4D'].map((game) => ({
      sub_category_id: l.id,
      game_type: game,
      hold_count: 10,
      updated_at: now,
    })),
  );
  if (rows.length) await knex('api_hold_defaults').insert(rows);
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('api_hold_defaults');
}
