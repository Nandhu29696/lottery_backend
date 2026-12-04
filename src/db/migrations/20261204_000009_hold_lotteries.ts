import type { Knex } from 'knex';
import { currentDateTime } from '../../common/time.js';

/**
 * HOLD_PLAN.md (owner, 2026-12-04): no default hold — the admin enters each hold.
 *
 * - api_hold_lotteries: the lotteries (ticket_category) that use holds (H4: Kerala and Dear),
 *   found by name (category 1).
 * - api_hold_defaults (migration 000008) is no longer read. It is left in place, not dropped:
 *   removing it is a separate, approved step.
 *
 * Only an api_* table is created; hold_bids and the PHP tables are not touched.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('api_hold_lotteries', (t) => {
    t.engine('InnoDB');
    t.charset('utf8mb4');
    t.collate('utf8mb4_general_ci');
    t.increments('id');
    t.integer('sub_category_id').unsigned().notNullable(); // ticket_category.id
    t.dateTime('created_at').notNullable();
    t.unique(['sub_category_id'], { indexName: 'uq_api_hold_lottery' });
  });

  const lotteries = (await knex('ticket_category').select('id', 'sub_category').where('category', '1')) as {
    id: number;
    sub_category: string;
  }[];
  const held = lotteries.filter((l) =>
    ['kerala lottery', 'dear lottery'].includes(l.sub_category.trim().toLowerCase()),
  );
  const now = currentDateTime();
  if (held.length)
    await knex('api_hold_lotteries').insert(held.map((l) => ({ sub_category_id: l.id, created_at: now })));
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('api_hold_lotteries');
}
