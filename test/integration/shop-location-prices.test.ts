import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Owner 2026-12-14: location (region / area / shop) ticket prices are saved, validated,
 * read back with the tier name, and changed in place. Uses its own region and area,
 * removed afterwards with every price set on them.
 */
const { createApp } = await import('../../src/app.js');
const { db, pingDatabase } = await import('../../src/db/knex.js');
const { issueTokens } = await import('../../src/modules/auth/tokens.service.js');

const app = createApp();
const database = await pingDatabase();
const REGION = 'LP Test Region';
const t = { admin: '' };
const ids = { region: 0, area: 0, inactiveArea: 0, lottery: 0, tier4d: 0 };

const api = (method: 'get' | 'put' | 'delete', url: string) =>
  request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${t.admin}`);

async function cleanup() {
  const regions = (await db('api_shop_regions').where('name', REGION).pluck('id')) as number[];
  if (!regions.length) return;
  const areas = (await db('api_shop_areas').whereIn('region_id', regions).pluck('id')) as number[];
  await db('api_shop_price_overrides')
    .where((q) => q.where('scope_type', 'region').whereIn('scope_id', regions))
    .orWhere((q) => q.where('scope_type', 'area').whereIn('scope_id', areas.length ? areas : [0]))
    .delete();
  await db('api_shop_areas').whereIn('region_id', regions).delete();
  await db('api_shop_regions').whereIn('id', regions).delete();
}

describe.skipIf(!database.ok)('location ticket prices', () => {
  beforeAll(async () => {
    await cleanup();
    t.admin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    ids.region = Number((await db('api_shop_regions').insert({ name: REGION, status: 1 }))[0]);
    ids.area = Number((await db('api_shop_areas').insert({ name: 'LP Area', region_id: ids.region, status: 1 }))[0]);
    ids.inactiveArea = Number(
      (await db('api_shop_areas').insert({ name: 'LP Closed', region_id: ids.region, status: 0 }))[0],
    );
    // a digit lottery with an admin price table that has a 4D tier
    const tier = await db('4d_price_selections as p')
      .join('3d_lottery as l', 'l.id', 'p.lottery_id')
      .where('l.agent_id', 0)
      .where('p.agent_id', 0)
      .select('p.id', 'l.category')
      .first();
    ids.tier4d = Number(tier.id);
    ids.lottery = Number(tier.category);
  });

  afterAll(async () => {
    await cleanup();
  });

  it('lists what a price can be set for: 1D, 2D and each 3D / 4D tier with its name and default', async () => {
    const res = await api('get', `/admin/shop-price-targets?subCategoryId=${ids.lottery}`);
    expect(res.status).toBe(200);
    const games = res.body.data.games as { gameType: string; priceId: number; name: string }[];
    expect(games.slice(0, 2).map((g) => g.gameType)).toEqual(['1D', '2D']);
    expect(games).toContainEqual(
      expect.objectContaining({ gameType: '4D', priceId: ids.tier4d, name: expect.any(String) }),
    );
    expect((await api('get', '/admin/shop-price-targets?subCategoryId=999999')).status).toBe(422);
  });

  it('saves, reads back with the tier name, updates in place and refuses bad input clearly', async () => {
    const body = {
      scopeType: 'area',
      scopeId: ids.area,
      subCategoryId: ids.lottery,
      gameType: '4D',
      priceId: ids.tier4d,
      ticketPrice: '22.5',
    };
    const created = await api('put', '/admin/shop-price-overrides').send(body);
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    expect(created.body.data).toMatchObject({ saved: true, created: true, ticketPrice: '22.50' });

    const listed = (await api('get', '/admin/shop-price-overrides')).body.data.find(
      (r: { id: number }) => r.id === created.body.data.id,
    );
    expect(listed).toMatchObject({
      scopeType: 'area',
      scopeId: ids.area,
      regionId: ids.region,
      gameType: '4D',
      priceId: ids.tier4d,
      tierName: expect.any(String),
      ticketPrice: '22.50',
    });

    const updated = await api('put', '/admin/shop-price-overrides').send({ ...body, ticketPrice: '25' });
    expect(updated.body.data).toMatchObject({ id: created.body.data.id, created: false, ticketPrice: '25.00' });
    const audit = await db('api_audit_log')
      .where({ action: 'shop.price_override.update', entity_id: String(created.body.data.id) })
      .first();
    expect(audit).toBeTruthy();

    // 1D on the region: no tier
    const oneD = await api('put', '/admin/shop-price-overrides').send({
      scopeType: 'region',
      scopeId: ids.region,
      subCategoryId: ids.lottery,
      gameType: '1D',
      priceId: 0,
      ticketPrice: '11',
    });
    expect(oneD.status).toBe(200);

    const refused = async (patch: Record<string, unknown>, path: string) => {
      const res = await api('put', '/admin/shop-price-overrides').send({ ...body, ...patch });
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(res.body.error.details[0].path).toBe(path);
    };
    await refused({ scopeId: ids.inactiveArea }, 'scopeId');
    await refused({ priceId: 0 }, 'priceId');
    await refused({ gameType: '1D', priceId: ids.tier4d }, 'priceId');
    await refused({ gameType: 'KUBERA', priceId: 0 }, 'subCategoryId');
    await refused({ ticketPrice: '0' }, 'ticketPrice');
    await refused({ ticketPrice: '1.234' }, 'ticketPrice');

    const removed = await api('delete', `/admin/shop-price-overrides/${created.body.data.id}`);
    expect(removed.status).toBe(200);
    expect(await db('api_shop_price_overrides').where('id', created.body.data.id).first()).toBeUndefined();
  });
});
