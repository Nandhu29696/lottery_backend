import type { Knex } from 'knex';

/**
 * Owner 2026-12-13 ("we have 3D Diamond, Platinum, Silver and 4D the same, but that option is
 * not there"): the ticket limit per number gets its own value per 3D / 4D tier. 123 in 3D Diamond
 * and 123 in 3D Platinum are counted and limited apart.
 *
 * - api_number_limits gets type_id (3d_4d_types.id; 0 = 1D / 2D, or a 3D / 4D limit shared by all
 *   tiers when a lottery has no tiers);
 * - each lottery's 3D / 4D limit is copied to every tier of that game, then the shared row is
 *   removed (so nothing changes in the numbers: every tier starts at the old value, e.g. 1000).
 *
 * Only api_number_limits (created by this app) changes; the PHP tables are not touched.
 * down() puts one shared row back per lottery and game (the lowest tier value).
 */

const is3D = (gameType: number | string) => Number(gameType) === 2; // 3d_4d_types.game_type: 2 = 3D, else 4D

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('api_number_limits', (t) => {
    t.integer('type_id').unsigned().notNullable().defaultTo(0).after('game');
  });
  await knex.schema.alterTable('api_number_limits', (t) => {
    t.unique(['sub_category_id', 'game', 'type_id'], { indexName: 'uq_api_number_limit_tier' });
  });
  await knex.schema.alterTable('api_number_limits', (t) => {
    t.dropUnique(['sub_category_id', 'game'], 'uq_api_number_limit');
  });

  const shared = (await knex('api_number_limits').whereIn('game', ['3D', '4D']).where('type_id', 0)) as {
    id: number;
    sub_category_id: number;
    game: string;
    max_tickets: number;
    updated_by_type: string | null;
    updated_by_id: number | null;
    updated_at: string;
  }[];
  const tiers = (await knex('3d_4d_types').select('id', 'category_id', 'game_type')) as {
    id: number;
    category_id: number | string;
    game_type: number | string;
  }[];
  for (const row of shared) {
    const own = tiers.filter(
      (t) => Number(t.category_id) === Number(row.sub_category_id) && (is3D(t.game_type) ? '3D' : '4D') === row.game,
    );
    if (!own.length) continue; // no tiers: the shared limit stays
    await knex('api_number_limits').insert(
      own.map((t) => ({
        sub_category_id: row.sub_category_id,
        game: row.game,
        type_id: Number(t.id),
        max_tickets: row.max_tickets,
        updated_by_type: row.updated_by_type,
        updated_by_id: row.updated_by_id,
        updated_at: row.updated_at,
      })),
    );
    await knex('api_number_limits').where('id', row.id).delete();
  }
}

export async function down(knex: Knex): Promise<void> {
  const rows = (await knex('api_number_limits').where('type_id', '>', 0)) as {
    sub_category_id: number;
    game: string;
    max_tickets: number;
    updated_at: string;
  }[];
  const lowest = new Map<string, { sub_category_id: number; game: string; max_tickets: number; updated_at: string }>();
  for (const r of rows) {
    const key = `${r.sub_category_id}|${r.game}`;
    const prev = lowest.get(key);
    if (!prev || Number(r.max_tickets) < Number(prev.max_tickets)) lowest.set(key, r);
  }
  await knex('api_number_limits').where('type_id', '>', 0).delete();
  for (const r of lowest.values()) {
    const exists = await knex('api_number_limits')
      .where({ sub_category_id: r.sub_category_id, game: r.game, type_id: 0 })
      .first();
    if (!exists)
      await knex('api_number_limits').insert({
        sub_category_id: r.sub_category_id,
        game: r.game,
        type_id: 0,
        max_tickets: r.max_tickets,
        updated_by_type: 'system',
        updated_by_id: null,
        updated_at: r.updated_at,
      });
  }
  await knex.schema.alterTable('api_number_limits', (t) => {
    t.unique(['sub_category_id', 'game'], { indexName: 'uq_api_number_limit' });
  });
  await knex.schema.alterTable('api_number_limits', (t) => {
    t.dropUnique(['sub_category_id', 'game', 'type_id'], 'uq_api_number_limit_tier');
    t.dropColumn('type_id');
  });
}
