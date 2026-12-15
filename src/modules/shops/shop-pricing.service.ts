import type { Knex } from 'knex';
import { money, type Money } from '../../common/money.js';
import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { withTransaction } from '../../db/transaction.js';
import type { Principal } from '../auth/tokens.service.js';
import { audit, invalidField } from '../admin/admin-common.js';

export type ShopPriceScope = 'region' | 'area' | 'shop';
export type ShopPriceGame = '1D' | '2D' | '3D' | '4D' | 'KUBERA';

export interface ShopPriceOverrideInput {
  scopeType: ShopPriceScope;
  scopeId: number;
  subCategoryId: number;
  gameType: ShopPriceGame;
  priceId: number;
  ticketPrice: string;
}

const tables: Record<ShopPriceScope, string> = {
  region: 'api_shop_regions',
  area: 'api_shop_areas',
  shop: 'api_shops',
};

async function validateScope(input: ShopPriceOverrideInput, trx: Knex.Transaction) {
  const scopeQuery = trx(`${tables[input.scopeType]} as scope`)
    .select('scope.id')
    .where('scope.id', input.scopeId)
    .where('scope.status', 1);
  if (input.scopeType === 'area') {
    scopeQuery.join('api_shop_regions as r', 'r.id', 'scope.region_id').where('r.status', 1);
  }
  if (!(await scopeQuery.first())) throw invalidField('scopeId', 'Select an existing, active location');

  const category = await trx('ticket_category').select('category').where('id', input.subCategoryId).first();
  const expectedCategory = input.gameType === 'KUBERA' ? '3' : '1';
  if (!category || String(category.category) !== expectedCategory) {
    throw invalidField('subCategoryId', 'The selected lottery does not match the game type');
  }

  if (input.gameType === '3D' || input.gameType === '4D') {
    const table = input.gameType === '3D' ? '3d_price_selections' : '4d_price_selections';
    const valid = await trx(`${table} as p`)
      .join('3d_lottery as l', 'l.id', 'p.lottery_id')
      .where('p.id', input.priceId)
      .where('l.category', String(input.subCategoryId))
      .where('l.agent_id', 0)
      .first('p.id');
    if (!valid) throw invalidField('priceId', 'Choose a tier from the admin price table for this lottery');
  } else if (input.priceId !== 0) {
    throw invalidField('priceId', 'This game does not use a tier price id');
  }
}

export async function resolveShopTicketPrice(
  shopId: number,
  subCategoryId: number,
  gameType: ShopPriceGame,
  priceId: number,
  basePrice: Money,
  executor: Knex | Knex.Transaction = db,
): Promise<Money> {
  const shop = await executor('api_shops').select('region_id', 'area_id').where('id', shopId).first();
  if (!shop) return basePrice;
  const rows = await executor('api_shop_price_overrides')
    .where({ sub_category_id: subCategoryId, game_type: gameType, price_id: priceId })
    .where((q) =>
      q
        .where({ scope_type: 'shop', scope_id: shopId })
        .orWhere({ scope_type: 'area', scope_id: shop.area_id })
        .orWhere({ scope_type: 'region', scope_id: shop.region_id }),
    )
    .orderByRaw("CASE scope_type WHEN 'shop' THEN 0 WHEN 'area' THEN 1 ELSE 2 END")
    .first();
  return rows ? money(String(rows.ticket_price)) : basePrice;
}

/**
 * Owner 2026-12-14: what a location price can be set for in one lottery — the admin default
 * ticket price of 1D, 2D (digit lotteries) or Kubera, and each 3D / 4D tier of the admin price
 * table with its name and price — so the admin picks a tier instead of typing its id.
 */
export async function listShopPriceTargets(subCategoryId: number) {
  const category = await db('ticket_category').select('category').where('id', subCategoryId).first();
  if (!category) throw invalidField('subCategoryId', 'Unknown lottery');
  if (String(category.category) === '3') {
    const kubera = await db('kubera_tickets')
      .where({ category: String(subCategoryId), agent_id: 0 })
      .orderBy('id')
      .first();
    return {
      kind: 'kubera' as const,
      games: [{ gameType: 'KUBERA', priceId: 0, name: 'Kubera', defaultPrice: kubera?.price_amount ?? null }],
    };
  }
  const table = await db('3d_lottery')
    .where({ category: String(subCategoryId), agent_id: 0 })
    .first();
  if (!table) return { kind: 'digits' as const, games: [] };
  const [three, four] = await Promise.all([
    db('3d_price_selections as p')
      .leftJoin('3d_4d_types as t', 't.id', 'p.type_id')
      .where({ 'p.lottery_id': String(table.id), 'p.agent_id': 0 })
      .orderBy('p.id')
      .select('p.id', 'p.ticket_price', db.raw("COALESCE(NULLIF(t.type_name, ''), p.type_name) AS name")),
    db('4d_price_selections as p')
      .leftJoin('3d_4d_types as t', 't.id', 'p.type_id')
      .where({ 'p.lottery_id': table.id, 'p.agent_id': 0 })
      .orderBy('p.id')
      .select('p.id', 'p.ticket_price', db.raw("COALESCE(NULLIF(t.type_name, ''), p.type_name) AS name")),
  ]);
  const tier = (gameType: '3D' | '4D') => (r: { id: number; ticket_price: string; name: string | null }) => ({
    gameType,
    priceId: Number(r.id),
    name: r.name?.trim() || `${gameType} tier #${r.id}`,
    defaultPrice: r.ticket_price,
  });
  return {
    kind: 'digits' as const,
    games: [
      { gameType: '1D', priceId: 0, name: '1D', defaultPrice: table['1D_price'] ?? null },
      { gameType: '2D', priceId: 0, name: '2D', defaultPrice: table['2D_price'] ?? null },
      ...(three as { id: number; ticket_price: string; name: string | null }[]).map(tier('3D')),
      ...(four as { id: number; ticket_price: string; name: string | null }[]).map(tier('4D')),
    ],
  };
}

export async function listShopPriceOverrides() {
  const rows = (await db('api_shop_price_overrides as p')
    .leftJoin('ticket_category as c', 'c.id', 'p.sub_category_id')
    .select(
      'p.id',
      'p.scope_type as scopeType',
      'p.scope_id as scopeId',
      db.raw(
        "CASE p.scope_type WHEN 'shop' THEN (SELECT shop_name FROM api_shops WHERE id = p.scope_id) WHEN 'area' THEN (SELECT name FROM api_shop_areas WHERE id = p.scope_id) ELSE (SELECT name FROM api_shop_regions WHERE id = p.scope_id) END AS scopeName",
      ),
      'p.sub_category_id as subCategoryId',
      'c.sub_category as subCategoryName',
      'p.game_type as gameType',
      'p.price_id as priceId',
      // owner 2026-12-14: the tier's name, not only its id
      db.raw(
        "CASE p.game_type WHEN '3D' THEN (SELECT COALESCE(NULLIF(t.type_name, ''), s3.type_name) FROM 3d_price_selections s3 LEFT JOIN 3d_4d_types t ON t.id = s3.type_id WHERE s3.id = p.price_id) WHEN '4D' THEN (SELECT COALESCE(NULLIF(t.type_name, ''), s4.type_name) FROM 4d_price_selections s4 LEFT JOIN 3d_4d_types t ON t.id = s4.type_id WHERE s4.id = p.price_id) ELSE NULL END AS tierName",
      ),
      'p.ticket_price as ticketPrice',
      'p.updated_at as updatedAt',
    )
    .orderBy(['p.scope_type', 'p.scope_id', 'p.sub_category_id', 'p.game_type', 'p.price_id'])) as Record<
    string,
    unknown
  >[];
  const regionOfArea = new Map(
    ((await db('api_shop_areas').select('id', 'region_id')) as { id: number; region_id: number }[]).map((a) => [
      Number(a.id),
      Number(a.region_id),
    ]),
  );
  return rows.map((r) => ({
    ...r,
    id: Number(r.id),
    scopeId: Number(r.scopeId),
    priceId: Number(r.priceId),
    tierName: typeof r.tierName === 'string' ? r.tierName.trim() || null : null,
    // the region of an area price, so the edit form can show it
    regionId: r.scopeType === 'area' ? (regionOfArea.get(Number(r.scopeId)) ?? null) : null,
  }));
}

export async function saveShopPriceOverride(input: ShopPriceOverrideInput, actor: Principal) {
  return withTransaction(async (trx) => {
    await validateScope(input, trx);
    const key = {
      scope_type: input.scopeType,
      scope_id: input.scopeId,
      sub_category_id: input.subCategoryId,
      game_type: input.gameType,
      price_id: input.priceId,
    };
    const before = await trx('api_shop_price_overrides').where(key).forUpdate().first();
    const after = { ...key, ticket_price: input.ticketPrice, updated_at: currentDateTime() };
    if (before) await trx('api_shop_price_overrides').where('id', before.id).update(after);
    else await trx('api_shop_price_overrides').insert({ ...after, created_at: currentDateTime() });
    let id = before?.id as number | undefined;
    if (!id) id = Number((await trx('api_shop_price_overrides').where(key).first('id'))?.id);
    await audit(
      actor,
      before ? 'shop.price_override.update' : 'shop.price_override.create',
      { type: 'api_shop_price_overrides', id },
      { before, after },
      trx,
    );
    // owner 2026-12-14: the saved row, read back, so the screen shows what was stored
    const saved = await trx('api_shop_price_overrides').where('id', id).first();
    return {
      saved: true,
      id: Number(id),
      created: !before,
      ticketPrice: saved ? money(String(saved.ticket_price)).toFixed(2) : input.ticketPrice,
    };
  });
}

export async function deleteShopPriceOverride(id: number, actor: Principal) {
  await withTransaction(async (trx) => {
    const before = await trx('api_shop_price_overrides').where('id', id).forUpdate().first();
    if (!before) throw invalidField('id', 'Price override not found');
    await trx('api_shop_price_overrides').where('id', id).delete();
    await audit(actor, 'shop.price_override.delete', { type: 'api_shop_price_overrides', id }, { before }, trx);
  });
  return { id, deleted: true };
}
