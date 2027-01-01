import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

/**
 * Plan P4 (CUSTOMER_AGENT_SHOP_PLAN.md §3): shops end to end — regions and areas,
 * registration and activation, bill numbers, selling digit and Kubera bills through the
 * shop app's compatibility routes, payment from the declared result, reports, and the
 * token-secured shop API. Everything happens on its own draws dated 2001-01-05 with a
 * frozen clock, so nothing appears in the live catalogue; all rows are removed afterwards.
 */
process.env.SHOP_LEGACY_ROUTES_ENABLED = 'true';
// the exact device check; the "update" mode (owner 2026-12-09) is switched on in its own test
process.env.SHOP_DEVICE_CHECK = 'strict';

const { createApp } = await import('../../src/app.js');
const { env } = await import('../../src/config/env.js');
const { db, pingDatabase } = await import('../../src/db/knex.js');
const { issueTokens } = await import('../../src/modules/auth/tokens.service.js');
const { fixedClock, setClock } = await import('../../src/common/time.js');
const { loadDigitPricing } = await import('../../src/modules/orders/digit-pricing.js');

const app = createApp();
const database = await pingDatabase();
const DAY = '2001-01-05';
const DAY2 = '2001-01-06'; // the token API sells on its own draws
const MOBILE = '6300000095';
const DEVICE = 'p4dev1';
const REGION = 'P4 Test Region';
const HISTORY_LEGACY_ID = 4_000_000_001; // far above any id of the old shop database
const t = { admin: '' };
const ids = { region: 0, area: 0, shop: 0, digits: 0, kubera: 0 };
const price = { oneD: '', twoD: '', tierId: 0, tierPrice: '', tierBc: '', prize1D: '', kubera: '', kuberaWin: '' };

const at = (time: string) => setClock(fixedClock(`${DAY} ${time}`));
const shopApi = (path: string, body: Record<string, unknown> = {}) =>
  request(app).post(`/admin/auth/${path}`).type('form').send(body);
const shopJson = (path: string, body: Record<string, unknown>) => request(app).post(`/admin/auth/${path}`).send(body);
const api = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, token = t.admin) =>
  request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

async function cleanup() {
  const shops = (await db('api_shops').where('mobile', MOBILE).pluck('id')) as number[];
  if (shops.length) {
    for (const table of [
      'api_shop_digit_lines',
      'api_shop_kubera_lines',
      'api_shop_bills',
      'api_shop_bill_sequences',
      'api_shop_history_lines',
    ]) {
      await db(table).whereIn('shop_id', shops).delete();
    }
    await db('api_shops').whereIn('id', shops).delete();
  }
  await db('api_shop_history_draws').where('legacy_id', HISTORY_LEGACY_ID).delete();
  const regions = (await db('api_shop_regions').where('name', REGION).pluck('id')) as number[];
  if (regions.length) {
    await db('api_shop_areas').whereIn('region_id', regions).delete();
    await db('api_shop_regions').whereIn('id', regions).delete();
  }
  const digit = (await db('lotterygames')
    .whereIn('draw_date', [DAY, DAY2])
    .where('sub_category', '7')
    .pluck('id')) as number[];
  const kubera = (await db('kubera_lotterygames')
    .whereIn('draw_date', [DAY, DAY2])
    .where('sub_category', '2')
    .pluck('id')) as number[];
  for (const [kind, list, results, table] of [
    ['digits', digit, 'draw_results', 'lotterygames'],
    ['kubera', kubera, 'kubera_draw_results', 'kubera_lotterygames'],
  ] as const) {
    if (!list.length) continue;
    await db('api_result_draws').where('draw_kind', kind).whereIn('draw_id', list).delete();
    await db(results).whereIn('game_name', list.map(String)).delete();
    const settlements = (await db('api_settlements')
      .where('draw_kind', kind)
      .whereIn('draw_id', list)
      .pluck('id')) as number[];
    if (settlements.length) {
      await db('api_settlement_credits').whereIn('settlement_id', settlements).delete();
      await db('api_settlements').whereIn('id', settlements).delete();
    }
    await db(table).whereIn('id', list).delete();
  }
}

describe.skipIf(!database.ok)('Plan P4: shops', () => {
  beforeAll(async () => {
    setClock(null);
    await cleanup();
    t.admin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    ids.digits = Number(
      (
        await db('lotterygames').insert({
          category: '1',
          sub_category: '7',
          draw_date: DAY,
          start_time: '08:00:00',
          end_time: '12:55:00',
          draw_time: '13:05:00',
          created_at: '2001-01-04 00:00:00',
        })
      )[0],
    );
    ids.kubera = Number(
      (
        await db('kubera_lotterygames').insert({
          category: '3',
          sub_category: '2',
          draw_date: DAY,
          start_time: '09:00:00',
          end_time: '10:17:00',
          draw_time: '10:20:00',
          created_at: '2001-01-04 00:00:00',
        })
      )[0],
    );
    const pricing = await loadDigitPricing('7', 0);
    const tier = [...pricing.sellable3d.values()][0]!;
    price.oneD = String(Number(pricing.adminTable!['1D_price']));
    price.twoD = String(Number(pricing.adminTable!['2D_price']));
    price.prize1D = pricing.adminTable!['1D_amount'];
    price.tierId = tier.id;
    price.tierPrice = String(Number(tier.ticket_price));
    price.tierBc = tier.win_amount_bc;
    const k = await db('kubera_tickets').where({ category: '2', agent_id: 0 }).orderBy('id').first();
    price.kubera = String(Number(k.price_amount));
    price.kuberaWin = k.win_amount;
  });

  afterEach(() => setClock(null));
  afterAll(async () => {
    setClock(null);
    await cleanup();
  });

  it('regions and areas are managed by the admin and listed to the app', async () => {
    expect((await request(app).get('/api/v1/admin/shop-regions')).status).toBe(200);
    expect((await request(app).get('/api/v1/admin/shop-areas')).status).toBe(200);
    expect((await request(app).post('/api/v1/admin/shop-regions').send({ name: REGION })).status).toBe(401);

    const region = await api('post', '/admin/shop-regions').send({ name: REGION });
    expect(region.status).toBe(201);
    ids.region = region.body.data.id;
    expect((await api('post', '/admin/shop-regions').send({ name: REGION })).body.error.code).toBe('DUPLICATE_NAME');
    const area = await api('post', '/admin/shop-areas').send({ name: 'P4 Area', regionId: ids.region });
    expect(area.status).toBe(201);
    ids.area = area.body.data.id;
    expect((await api('get', '/admin/shop-regions')).body.data).toContainEqual(
      expect.objectContaining({ id: ids.region, name: REGION, areas: 1 }),
    );
    expect((await request(app).get(`/api/v1/admin/shop-regions/${ids.region}`)).body.data).toMatchObject({
      id: ids.region,
      name: REGION,
    });
    expect((await request(app).get(`/api/v1/admin/shop-areas/${ids.area}`)).body.data).toMatchObject({
      id: ids.area,
      name: 'P4 Area',
      regionId: ids.region,
    });

    const regions = (await request(app).get('/admin/auth/get_regions')).body;
    expect(regions.status).toBe('1');
    expect(regions.data).toContainEqual({ id: String(ids.region), region_name: REGION });
    expect((await shopApi('get_areas', { region_id: ids.region })).body).toEqual({
      status: '1',
      message: 'Success',
      data: [{ id: String(ids.area), area_name: 'P4 Area' }],
    });
    expect((await shopApi('get_areas')).body).toMatchObject({ status: '0', message: 'Region ID is required' });
    // a region with areas cannot be deleted
    expect((await api('delete', `/admin/shop-regions/${ids.region}`)).status).toBe(409);
  });

  it('a shop registers from the app and cannot sign in or sell until the admin activates it', async () => {
    const reg = await shopApi('register_shop', {
      name: 'P4 Shop',
      mobile: MOBILE,
      unique_id: DEVICE,
      region_id: ids.region,
      area_id: ids.area,
      unique_name: 'zq9',
    });
    expect(reg.body).toMatchObject({
      status: '1',
      message: 'Successfully Registered',
      shop_name: 'P4 Shop',
      unique_name: 'ZQ9',
      region_name: REGION,
      area_name: 'P4 Area',
    });
    ids.shop = Number(reg.body.user_id);
    const again = await shopApi('register_shop', {
      name: 'X',
      mobile: MOBILE,
      unique_id: 'd',
      region_id: ids.region,
      area_id: ids.area,
      unique_name: 'AB1',
    });
    expect(again.body).toEqual({ status: '0', message: 'Mobile Number Already Exists' });

    expect((await shopApi('shop_login', { mobile: MOBILE, unique_id: DEVICE })).body).toEqual({
      status: '0',
      message: 'Shop Not Activated Yet',
    });
    expect((await shopApi('check_shop_status', { user_id: ids.shop })).body.status).toBe('0');
    expect((await shopApi('generate_bill_no', { user_id: ids.shop })).body).toEqual({
      status: '0',
      message: 'Shop Not Activated Yet',
    });

    const activate = await api('patch', `/admin/shops/${ids.shop}`).send({ status: 1 });
    expect(activate.body.data.action).toBe('shop.activate');
    const login = await shopApi('shop_login', { mobile: MOBILE, unique_id: DEVICE });
    expect(login.body).toMatchObject({
      status: '1',
      message: 'Successfully Login',
      user_id: String(ids.shop),
      area_name: 'P4 Area',
    });
    expect((await shopApi('shop_login', { mobile: MOBILE, unique_id: 'other1' })).body.message).toBe(
      'Login Failed. Invalid Mobile Number/Unique ID',
    );
    expect((await shopApi('check_shop_status', { user_id: ids.shop })).body).toEqual({
      status: '1',
      message: 'Shop Activated',
    });
    const list = await api('get', `/admin/shops?q=${MOBILE}`);
    expect(list.body.data[0]).toMatchObject({ id: ids.shop, uniqueName: 'ZQ9', regionName: REGION, status: 1 });
  });

  it('bill numbers follow the PHP format and are never handed out twice, even in parallel', async () => {
    at('09:30:00');
    const bills = await Promise.all(
      Array.from({ length: 6 }, () => shopApi('generate_bill_no', { user_id: ids.shop })),
    );
    const numbers = bills.map((b) => b.body.bill_no as string);
    expect(new Set(numbers).size).toBe(6);
    for (const n of numbers) expect(n).toMatch(/^010105ZQ90\d{3}$/);
    expect(numbers.map((n) => Number(n.slice(-4))).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    // Kubera has its own series
    expect((await shopApi('generate_bill_no_kubera', { user_id: ids.shop })).body.bill_no).toBe('010105ZQ90001');
  });

  it('sells a digit bill at the server prices and refuses a wrong price, a used bill, an unknown bill and an inactive shop', async () => {
    at('09:40:00');
    const games = await shopApi('get_digitgame_details', { id: ids.digits, user_id: ids.shop });
    expect(games.body.status).toBe('1');
    expect(games.body.game_details[0]).toMatchObject({
      game_id: String(ids.digits),
      '1D': { ticket_price: expect.any(String) },
    });
    expect(games.body.game_details[0]['3D']).toContainEqual(expect.objectContaining({ '3d_id': String(price.tierId) }));

    const bill = (await shopApi('generate_bill_no', { user_id: ids.shop })).body.bill_no as string;
    const tickets = {
      '1D': [{ number: '5', position: 'A', count: 2, amount: Number(price.oneD), id_3d_4d: null }],
      '2D': [{ number: '12', position: 'AB', count: 1, amount: Number(price.twoD), id_3d_4d: null }],
      '3D': [{ number: '312', position: 'ABC', count: 1, amount: Number(price.tierPrice), id_3d_4d: price.tierId }],
      '4D': null,
    };
    const sale = { userId: ids.shop, game_id: ids.digits, bill_no: bill, created_at: '1999-01-01 00:00:00', tickets };
    const total = 2 * Number(price.oneD) + Number(price.twoD) + Number(price.tierPrice);

    const wrongPrice = await shopJson('add_digit_bulk_tickets', {
      ...sale,
      tickets: { ...tickets, '1D': [{ ...tickets['1D'][0], amount: Number(price.oneD) + 1 }] },
    });
    expect(wrongPrice.body.status).toBe(0);
    expect(wrongPrice.body.message).toMatch(/Ticket price is/);

    const ok = await shopJson('add_digit_bulk_tickets', sale);
    expect(ok.body).toEqual({
      status: 1,
      message: 'Tickets Purchased Successfully',
      total_tickets: 4,
      grand_total: total,
    });
    const stored = await db('api_shop_bills').where({ game: 'digits', bill_no: bill }).first();
    expect(stored).toMatchObject({ status: 'sold', shop_id: ids.shop, draw_id: ids.digits, ticket_count: 4 });
    expect(String(stored.sold_at)).not.toContain('1999'); // server clock, not the app's
    expect(Number(stored.total)).toBe(total);

    // a retry of the same bill (e.g. after a timeout) answers like the first sale and writes nothing;
    // the same bill number with other tickets is refused
    const retries = await Promise.all([
      shopJson('add_digit_bulk_tickets', sale),
      shopJson('add_digit_bulk_tickets', sale),
    ]);
    for (const retry of retries) expect(retry.body).toEqual(ok.body);
    expect(Number((await db('api_shop_digit_lines').where('bill_id', stored.id).count({ n: '*' }).first())?.n)).toBe(3);
    expect(
      (
        await shopJson('add_digit_bulk_tickets', {
          ...sale,
          tickets: { ...tickets, '1D': [{ ...tickets['1D'][0], count: 3 }] },
        })
      ).body,
    ).toEqual({ status: 0, message: 'This bill number has already been used' });
    expect((await shopJson('add_digit_bulk_tickets', { ...sale, bill_no: '010105ZQ99999' })).body.message).toMatch(
      /Invalid bill number/,
    );
    const bad = await shopJson('add_digit_bulk_tickets', {
      ...sale,
      bill_no: (await shopApi('generate_bill_no', { user_id: ids.shop })).body.bill_no,
      tickets: { '1D': [{ number: '55', position: 'A', count: 1, amount: Number(price.oneD) }] },
    });
    expect(bad.body).toEqual({ status: 0, message: 'Invalid number length for 55' });

    await api('patch', `/admin/shops/${ids.shop}`).send({ status: 0, statusReason: 'test' });
    const inactive = await shopJson('add_digit_bulk_tickets', {
      ...sale,
      bill_no: bill.slice(0, -4) + '0001',
    });
    expect(inactive.body).toEqual({ status: 0, message: 'Shop Not Activated Yet' });
    await api('patch', `/admin/shops/${ids.shop}`).send({ status: 1 });
  });

  it('sells a Kubera bill; sales close at the draw’s end time', async () => {
    at('09:45:00');
    const active = await shopApi('get_kubera_active_games', { user_id: ids.shop });
    expect(active.body.status).toBe(true);
    const bill = (await shopApi('generate_bill_no_kubera', { user_id: ids.shop })).body.bill_no as string;
    const sale = {
      userId: ids.shop,
      game_id: ids.kubera,
      bill_no: bill,
      created_at: '2001-01-05 09:45:00',
      tickets: [
        { selected_position: 'A', number: '3', count: 4, amount: Number(price.kubera) },
        { selected_position: 'B', number: '7', count: 1, amount: Number(price.kubera) },
      ],
    };
    expect((await shopJson('add_kubera_bulk_tickets', sale)).body).toEqual({
      status: true,
      message: 'Tickets purchased successfully!',
      total_tickets: 5,
      grand_total: 5 * Number(price.kubera),
    });
    at('10:17:00');
    const late = await shopJson('add_kubera_bulk_tickets', {
      ...sale,
      bill_no: (await shopApi('generate_bill_no_kubera', { user_id: ids.shop })).body.bill_no,
    });
    expect(late.body).toEqual({ status: false, message: 'The game has ended / closed' });
    // booking closed, draw not yet made: the closed draw is no longer offered (PHP shop behaviour)
    at('10:18:00');
    expect((await shopApi('get_kubera_active_games', { user_id: ids.shop })).body).toEqual({
      status: false,
      message: 'No games Found!',
    });
  });

  it('shop tickets count in the exposure of the draw', async () => {
    const exposure = await api('get', `/admin/draws/${ids.digits}/exposure`);
    expect(exposure.body.data).toMatchObject({ ticketsSoFar: 4 });
    const kuberaExposure = await api('get', `/admin/kubera-draws/${ids.kubera}/exposure`);
    expect(kuberaExposure.body.data).toMatchObject({ ticketsSoFar: 5 });
    expect(exposure.body.data.rows).toContainEqual(
      expect.objectContaining({ game: '1D', position: 'A', number: '5', tickets: 2 }),
    );
  });

  // owner 2026-12-11: the ticket limit per number counts shop tickets and is checked on shop bills
  it('a number past its ticket limit is refused on a shop bill (NUMBER_LIMIT_MODE=enforce)', async () => {
    at('09:46:00');
    const where = { sub_category_id: 7, game: '1D' };
    const saved = await db('api_number_limits').where(where).first();
    const setLimit = (max: number) =>
      saved
        ? db('api_number_limits').where(where).update({ max_tickets: max })
        : db('api_number_limits').insert({ ...where, max_tickets: max, updated_at: '2001-01-05 09:46:00' });
    // 1D A 5 already has 2 shop tickets on this draw
    await setLimit(2);
    env.NUMBER_LIMIT_MODE = 'enforce';
    try {
      const bill = (await shopApi('generate_bill_no', { user_id: ids.shop })).body.bill_no as string;
      const refused = await shopJson('add_digit_bulk_tickets', {
        userId: ids.shop,
        game_id: ids.digits,
        bill_no: bill,
        created_at: '2001-01-05 09:46:00',
        tickets: { '1D': [{ number: '5', position: 'A', count: 1, amount: Number(price.oneD), id_3d_4d: null }] },
      });
      expect(refused.body.status).toBe(0);
      expect(refused.body.message).toBe('Cannot be purchased: 1D A 5 is sold out for this draw (limit 2)');
      expect(
        await db('api_shop_bills').where({ game: 'digits', bill_no: bill, status: 'sold' }).first(),
      ).toBeUndefined();
    } finally {
      env.NUMBER_LIMIT_MODE = 'off';
      if (saved) await db('api_number_limits').where(where).update({ max_tickets: saved.max_tickets });
      else await db('api_number_limits').where(where).delete();
    }
  });

  // owner 2027-01-01: blocked numbers also stop shop bills
  it('a blocked number is refused on a shop bill', async () => {
    at('09:46:00');
    const where = { sub_category_id: 7, position: 'A', number: '5' };
    await db('api_number_rules').where(where).delete();
    await db('api_number_rules').insert({ ...where, max_buyers: null, updated_at: '2001-01-05 09:46:00' });
    try {
      const refused = await shopJson('add_digit_bulk_tickets', {
        userId: ids.shop,
        game_id: ids.digits,
        bill_no: (await shopApi('generate_bill_no', { user_id: ids.shop })).body.bill_no,
        created_at: '2001-01-05 09:46:00',
        tickets: { '1D': [{ number: '5', position: 'A', count: 1, amount: Number(price.oneD), id_3d_4d: null }] },
      });
      expect(refused.body).toMatchObject({ status: 0, message: 'Cannot be purchased: 1D A 5 is blocked' });
    } finally {
      await db('api_number_rules').where(where).delete();
    }
  });

  it('declared results pay shop tickets with the admin prizes; corrections and deletions recompute them', async () => {
    at('10:30:00');
    const drawn = await api('post', `/admin/kubera-draws/${ids.kubera}/result/random-draw`);
    const numbers = Object.fromEntries(
      (drawn.body.data.value as string).split(',').map((p) => p.split('=') as [string, string]),
    );
    const kuberaDeclared = await api('post', `/admin/kubera-draws/${ids.kubera}/result`).send({ numbers });
    expect(kuberaDeclared.status).toBe(201);
    const kuberaWin =
      (numbers.A === '3' ? 4 : 0) * Number(price.kuberaWin) + (numbers.B === '7' ? 1 : 0) * Number(price.kuberaWin);
    expect(Number(kuberaDeclared.body.data.settlement.shop.shopWinnings)).toBe(kuberaWin);

    at('12:56:00');
    const closed = await shopJson('add_digit_bulk_tickets', {
      userId: ids.shop,
      game_id: ids.digits,
      bill_no: (await shopApi('generate_bill_no', { user_id: ids.shop })).body.bill_no,
      tickets: { '1D': [{ number: '1', position: 'A', count: 1, amount: Number(price.oneD) }] },
    });
    expect(closed.body).toEqual({ status: 0, message: 'The game has ended / closed' });

    at('13:10:00');
    const reference = 'Dear Lottery test draw 05-01-2001';
    const declared = await api('post', `/admin/draws/${ids.digits}/result`).send({
      winningNumber: '4512',
      officialReference: reference,
    });
    expect(declared.status).toBe(201);
    // 1D A 5 wins twice; 3D 312 matches the last two digits (12); 2D AB 12 loses (51)
    const expected = 2 * Number(price.prize1D) + Math.trunc(Number(price.tierBc));
    expect(declared.body.data.settlement.shop).toEqual({
      shopWinnings: expected.toFixed(2),
      shopWinningLines: Number(price.tierBc) > 0 ? 2 : 1,
    });

    const corrected = await api('put', `/admin/draws/${ids.digits}/result`).send({
      winningNumber: '0000',
      officialReference: reference,
    });
    expect(corrected.body.data.settlement.shop).toEqual({ shopWinnings: '0.00', shopWinningLines: 0 });
    await api('put', `/admin/draws/${ids.digits}/result`).send({ winningNumber: '4512', officialReference: reference });
    const lines = await db('api_shop_digit_lines').where('draw_id', ids.digits).sum({ w: 'winning_amount' }).first();
    expect(Number(lines?.w)).toBe(expected);
  });

  it('reports: the shop’s account report includes Kubera; the admin sees sales, winnings and balance per shop', async () => {
    at('13:30:00');
    const digitSales = 2 * Number(price.oneD) + Number(price.twoD) + Number(price.tierPrice);
    const kuberaSales = 5 * Number(price.kubera);
    const shopWin = await db('api_shop_digit_lines').where('shop_id', ids.shop).sum({ w: 'winning_amount' }).first();
    const kuberaWin = await db('api_shop_kubera_lines').where('shop_id', ids.shop).sum({ w: 'winning_amount' }).first();
    const winnings = Number(shopWin?.w) + Number(kuberaWin?.w);

    const report = await shopApi('get_shop_account_report', { user_id: ids.shop, from_date: DAY, to_date: DAY });
    expect(report.body.status).toBe(true);
    expect(report.body.data[0].games).toHaveLength(2);
    expect(report.body.overall_total).toEqual({
      sales: (digitSales + kuberaSales).toFixed(2),
      winning: winnings.toFixed(2),
      balance: (digitSales + kuberaSales - winnings).toFixed(2),
    });
    expect(
      (await shopApi('get_shop_account_report', { user_id: ids.shop, from_date: DAY, to_date: '2000-01-01' })).body
        .message,
    ).toBe('From date cannot be greater than To date');

    const today = await shopApi('get_digits_today_tickets', { user_id: ids.shop, sub_category: 7 });
    expect(today.body).toMatchObject({ status: 1, total_count: 4, draw_date: '05-01-2001' });
    expect(Object.keys(today.body.tickets)).toEqual(['08:00 AM - 01:05 PM']);
    const kubera = await shopApi('get_kubera_today_tickets', { user_id: ids.shop });
    expect(kubera.body.status).toBe(true);
    expect(kubera.body.results[0].total_count).toBe(5);
    expect(kubera.body.results[0].tickets['09:00 AM - 10:17 AM'][0].status).toMatch(/^(Won|Lost)$/);

    const summary = await api('get', `/admin/shop-reports/summary?from=${DAY}&to=${DAY}&shopId=${ids.shop}`);
    expect(summary.body.data.rows).toEqual([
      expect.objectContaining({
        shopId: ids.shop,
        game: 'all',
        bills: 2,
        tickets: 9,
        sales: (digitSales + kuberaSales).toFixed(2),
        winnings: winnings.toFixed(2),
        balance: (digitSales + kuberaSales - winnings).toFixed(2),
      }),
    ]);
    // tracker P4-X1: shop counter sales count in the payback dashboard of declared draws
    const payback = await api('get', `/admin/payback/actual?from=${DAY}&to=${DAY}&group=agent`);
    expect(payback.body.data.rows).toContainEqual(
      expect.objectContaining({
        key: 'shops',
        label: 'Shops (counter sales)',
        sales: (digitSales + kuberaSales).toFixed(2),
        winnings: winnings.toFixed(2),
        tickets: 9,
      }),
    );
    const byDraw = await api('get', `/admin/shop-reports/summary?from=${DAY}&to=${DAY}&shopId=${ids.shop}&group=draw`);
    expect(byDraw.body.data.rows).toHaveLength(2);
    const tickets = await api(
      'get',
      `/admin/shop-reports/tickets?from=${DAY}&to=${DAY}&shopId=${ids.shop}&game=digits`,
    );
    expect(tickets.body.meta.total).toBe(3);
    expect(tickets.body.data.find((r: { position: string }) => r.position === 'AB').result).toBe('not_won');
    const csv = await api(
      'get',
      `/admin/shop-reports/tickets?from=${DAY}&to=${DAY}&shopId=${ids.shop}&game=kubera&format=csv`,
    );
    expect(csv.headers['content-type']).toContain('text/csv');
    const bills = await api('get', `/admin/shop-reports/bills?from=${DAY}&to=${DAY}&shopId=${ids.shop}&status=sold`);
    expect(bills.body.meta.total).toBe(2);
  });

  it('all tickets (owner 2026-12-08): shop lines join customer lines, newest first, each with its source', async () => {
    const res = await api(
      'get',
      `/admin/reports/digit-all-tickets?from=${DAY}&to=${DAY}&drawId=${ids.digits}&limit=100`,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const rows = res.body.data.rows as {
      source: string;
      shopCode: string | null;
      billNo: string | null;
      boughtAt: string;
    }[];
    expect(res.body.data.parts).toMatchObject({ shops: 3, shopsIncluded: true });
    expect(res.body.meta.total).toBe(res.body.data.parts.customers + 3);
    const shopRows = rows.filter((r) => r.source === 'shop');
    expect(shopRows).toHaveLength(3);
    for (const r of shopRows) {
      expect(r.shopCode).toBeTruthy();
      expect(r.billNo).toBeTruthy();
      // shop lines keep the line total in amount (owner 2026-12-08: line total shown)
      const m = r as unknown as { count: number; amount: string; unitPrice: string; lineTotal: string };
      expect(m.lineTotal).toBe(m.amount);
      expect(m.unitPrice).toBe((Number(m.amount) / m.count).toFixed(2));
    }
    const times = rows.map((r) => r.boughtAt);
    expect([...times].sort().reverse()).toEqual(times);
    // a customer id filter is about customers only
    const oneCustomer = await api(
      'get',
      `/admin/reports/digit-all-tickets?from=${DAY}&to=${DAY}&drawId=${ids.digits}&userId=999999999`,
    );
    expect(oneCustomer.body.data.parts).toMatchObject({ shops: 0, shopsIncluded: false });
    expect(oneCustomer.body.meta.total).toBe(0);

    // result filter on shop lines (owner 2026-12-08): the not-won AB line, and won + lost + waiting = all
    const shopUrl = `/admin/shop-reports/tickets?from=${DAY}&to=${DAY}&shopId=${ids.shop}&game=digits`;
    const counts = await Promise.all(
      ['', '&status=won', '&status=lost', '&status=waiting'].map(
        async (s) => (await api('get', shopUrl + s)).body.meta.total as number,
      ),
    );
    expect(counts[1] + counts[2] + counts[3]).toBe(counts[0]);
    const lostLines = (await api('get', `${shopUrl}&status=lost`)).body.data as { position: string; result: string }[];
    expect(lostLines.map((l) => l.position)).toContain('AB');
    for (const l of lostLines) expect(l.result).toBe('not_won');

    // owner 2026-12-09: the result screen's winners say whose each winning ticket is
    const winners = await api('get', `/admin/draws/${ids.digits}/winners?limit=100`);
    expect(winners.status, JSON.stringify(winners.body)).toBe(200);
    const wonAll = await api(
      'get',
      `/admin/reports/digit-all-tickets?from=${DAY}&to=${DAY}&drawId=${ids.digits}&status=won&limit=100`,
    );
    expect(winners.body.meta.total).toBe(wonAll.body.meta.total);
    const winRows = winners.body.data.rows as { source: string; winnings: string; shopCode: string | null }[];
    expect(winRows.length).toBeGreaterThan(0);
    for (const r of winRows) {
      expect(Number(r.winnings)).toBeGreaterThan(0);
      if (r.source === 'shop') expect(r.shopCode).toBeTruthy();
    }
    const shopWins = (await api('get', `${shopUrl}&status=won`)).body.data as { drawId: number }[];
    expect(winRows.filter((r) => r.source === 'shop').length).toBe(
      shopWins.filter((l) => l.drawId === ids.digits).length,
    );
    expect((await api('get', '/admin/draws/999999999/winners')).status).toBe(404);
  });

  it('draw time filter (owner 2026-12-13): tickets of the draws at one time, customers and shops', async () => {
    const draw = await db('lotterygames').where('id', ids.digits).first('draw_time', 'sub_category');
    const hhmm = String(draw.draw_time).slice(0, 5);
    // the choices: every draw time of the day, with its lotteries
    const times = await api('get', `/admin/reports/digit-draw-times?from=${DAY}&to=${DAY}`);
    expect(times.status, JSON.stringify(times.body)).toBe(200);
    const choice = (times.body.data as { drawTime: string; lotteries: string[] }[]).find(
      (t) => t.drawTime === `${hhmm}:00`,
    );
    expect(choice?.lotteries.length).toBeGreaterThan(0);
    const byLottery = await api(
      'get',
      `/admin/reports/digit-draw-times?from=${DAY}&to=${DAY}&subCategoryId=${draw.sub_category}`,
    );
    expect(byLottery.body.data.map((t: { drawTime: string }) => t.drawTime)).toContain(`${hhmm}:00`);

    const all = `/admin/reports/digit-all-tickets?from=${DAY}&to=${DAY}&drawId=${ids.digits}&limit=100`;
    const whole = (await api('get', all)).body;
    const atTime = await api('get', `${all}&drawTime=${hhmm}`);
    expect(atTime.status, JSON.stringify(atTime.body)).toBe(200);
    expect(atTime.body.meta.total).toBe(whole.meta.total);
    expect(atTime.body.data.parts).toEqual(whole.data.parts);
    const other = hhmm === '00:01' ? '00:02' : '00:01';
    const none = (await api('get', `${all}&drawTime=${other}`)).body;
    expect(none.meta.total).toBe(0);
    expect(none.data.parts).toMatchObject({ customers: 0, shops: 0 });
    expect(none.data.totals).toMatchObject({ count: 0 });
    // per-number totals, the customers' list and the shops' list follow it too
    const perNumber = (await api('get', `/admin/reports/digit-tickets?from=${DAY}&to=${DAY}&drawTime=${other}`)).body;
    expect(perNumber.data.totals).toMatchObject({ count: 0 });
    const shopUrl = `/admin/shop-reports/tickets?from=${DAY}&to=${DAY}&shopId=${ids.shop}&game=digits`;
    const shopAll = (await api('get', shopUrl)).body.meta.total as number;
    const shopRows = (await api('get', `${shopUrl}&drawTime=${hhmm}`)).body.data as { drawTime: string }[];
    expect(shopRows.length).toBeGreaterThan(0);
    expect(shopRows.length).toBeLessThanOrEqual(shopAll);
    for (const r of shopRows) expect(String(r.drawTime).slice(0, 5)).toBe(hhmm);
    expect((await api('get', `${shopUrl}&drawTime=${other}`)).body.meta.total).toBe(0);
    // a wrong time is refused
    expect((await api('get', `${all}&drawTime=25:00`)).status).toBe(422);
  });

  it('reports: totals per area and region, a lottery filter and a game type / tier split (PHP Shop Payments / Accounts)', async () => {
    const base = `/admin/shop-reports/summary?from=${DAY}&to=${DAY}&shopId=${ids.shop}`;
    const [shop] = (await api('get', base)).body.data.rows;
    const area = await api('get', `${base}&group=area`);
    expect(area.status).toBe(200);
    expect(area.body.data.rows).toEqual([
      expect.objectContaining({ areaId: ids.area, regionName: REGION, sales: shop.sales, tickets: shop.tickets }),
    ]);
    const region = await api('get', `${base}&group=region`);
    expect(region.body.data.rows).toEqual([
      expect.objectContaining({ regionId: ids.region, regionName: REGION, sales: shop.sales, winnings: shop.winnings }),
    ]);

    // game-wise: one row per game type (3D / 4D per tier), adding up to the shop's totals
    const game = await api('get', `${base}&group=game`);
    const rows = game.body.data.rows as { gameType: string; sales: string; tickets: number; oldSystem: boolean }[];
    expect(rows.map((r) => r.gameType)).toContain('KUBERA');
    expect(rows.every((r) => !r.oldSystem)).toBe(true);
    expect(game.body.data.totals.sales).toBe(shop.sales);
    expect(game.body.data.totals.bills).toBe(shop.bills); // a bill with several game types counts once
    expect(rows.reduce((n, r) => n + r.tickets, 0)).toBe(shop.tickets);

    // lottery filter: only the digit draw's lottery, so no Kubera
    const draw = await db('lotterygames').where('id', ids.digits).first('sub_category');
    const lottery = await api('get', `${base}&group=game&subCategoryId=${draw.sub_category}`);
    expect(lottery.body.data.rows.map((r: { gameType: string }) => r.gameType)).not.toContain('KUBERA');
    const digitsOnly = await api('get', `${base}&game=digits`);
    expect(lottery.body.data.totals.sales).toBe(digitsOnly.body.data.totals.sales);
    const lines = await api(
      'get',
      `/admin/shop-reports/tickets?from=${DAY}&to=${DAY}&shopId=${ids.shop}&game=digits&subCategoryId=${draw.sub_category}`,
    );
    expect(lines.body.meta.total).toBe(3);

    // one draw: needs its game; split of that draw only
    expect((await api('get', `${base}&group=game&drawId=${ids.digits}`)).status).toBe(422);
    const oneDraw = await api('get', `${base}&group=game&game=digits&drawId=${ids.digits}`);
    expect(oneDraw.body.data.totals.sales).toBe(digitsOnly.body.data.totals.sales);

    const csv = await api('get', `${base}&group=game&format=csv`);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.split('\n')[0]).toContain('Tier');
  });

  it('reports include the old shop system’s imported tickets (P4-S0 history)', async () => {
    const live = await db('lotterygames').where('id', ids.digits).first('draw_time');
    const before = await shopApi('get_shop_account_report', { user_id: ids.shop, from_date: DAY, to_date: DAY });
    const summaryBefore = await api('get', `/admin/shop-reports/summary?from=${DAY}&to=${DAY}&shopId=${ids.shop}`);
    const HDAY = '2001-01-04';
    try {
      // one old draw at the same lottery, date and time as the live one, one Kubera draw the day before
      const [same] = await db('api_shop_history_draws').insert({
        kind: 'digits',
        legacy_id: HISTORY_LEGACY_ID,
        sub_category_id: 7,
        draw_date: DAY,
        draw_time: live.draw_time,
        result_value: '1234',
      });
      const [older] = await db('api_shop_history_draws').insert({
        kind: 'kubera',
        legacy_id: HISTORY_LEGACY_ID,
        sub_category_id: 2,
        draw_date: HDAY,
        draw_time: '10:15:00',
        result_value: null,
      });
      const line = { shop_id: ids.shop, position: 'A', number: '5', count: 2 };
      await db('api_shop_history_lines').insert([
        {
          ...line,
          kind: 'digits',
          legacy_id: HISTORY_LEGACY_ID,
          history_draw_id: same,
          bill_no: 'OLD1',
          game_type: '1D',
          amount: '26.00',
          winning_amount: '200.00',
        },
        {
          ...line,
          kind: 'kubera',
          legacy_id: HISTORY_LEGACY_ID,
          history_draw_id: older,
          bill_no: 'OLD2',
          game_type: 'kubera',
          amount: '13.00',
          winning_amount: '0.00',
        },
      ]);

      // shop account report (installed app): the old sale joins the live draw's row
      const report = await shopApi('get_shop_account_report', { user_id: ids.shop, from_date: DAY, to_date: DAY });
      expect(report.body.data[0].games).toHaveLength(before.body.data[0].games.length);
      expect(Number(report.body.overall_total.sales)).toBeCloseTo(Number(before.body.overall_total.sales) + 26, 2);
      expect(Number(report.body.overall_total.winning)).toBeCloseTo(Number(before.body.overall_total.winning) + 200, 2);
      const older1 = await shopApi('get_shop_account_report', { user_id: ids.shop, from_date: HDAY, to_date: HDAY });
      expect(older1.body.data).toEqual([
        expect.objectContaining({ date: HDAY, total_sales: '13.00', total_winning: '0.00' }),
      ]);

      // admin summary per shop and per draw
      const summary = await api('get', `/admin/shop-reports/summary?from=${DAY}&to=${DAY}&shopId=${ids.shop}`);
      const [was] = summaryBefore.body.data.rows;
      expect(summary.body.data.rows).toEqual([
        expect.objectContaining({
          bills: was.bills + 1,
          tickets: was.tickets + 2,
          sales: (Number(was.sales) + 26).toFixed(2),
          winnings: (Number(was.winnings) + 200).toFixed(2),
        }),
      ]);
      const byDraw = await api(
        'get',
        `/admin/shop-reports/summary?from=${DAY}&to=${DAY}&shopId=${ids.shop}&group=draw`,
      );
      expect(byDraw.body.data.rows).toHaveLength(3);
      expect(byDraw.body.data.rows).toContainEqual(
        expect.objectContaining({ history: true, drawId: null, historyDrawId: same, declared: true, sales: '26.00' }),
      );
      expect(byDraw.body.data.rows.filter((r: { history: boolean }) => !r.history)).toHaveLength(2);
    } finally {
      await db('api_shop_history_lines').where('legacy_id', HISTORY_LEGACY_ID).delete();
      await db('api_shop_history_draws').where('legacy_id', HISTORY_LEGACY_ID).delete();
    }
  });

  it('token API: sign-in with mobile and device id; only shops can use it', async () => {
    const login = await request(app).post('/api/v1/auth/shop/login').send({ mobile: MOBILE, deviceId: DEVICE });
    expect(login.status).toBe(200);
    const token = login.body.data.accessToken as string;
    expect((await api('get', '/shop/me', token)).body.data).toMatchObject({
      id: ids.shop,
      uniqueName: 'ZQ9',
      active: true,
    });
    expect((await api('get', `/shop/account-report?from=${DAY}&to=${DAY}`, token)).body.data.days).toHaveLength(1);
    expect((await api('post', '/shop/bills', token).send({ game: 'digits' })).status).toBe(201);
    expect((await api('get', '/shop/me')).status).toBe(403); // admin token
    expect((await api('get', '/admin/shops', token)).status).toBe(403); // shop token
    await api('patch', `/admin/shops/${ids.shop}`).send({ status: 0 });
    expect((await api('post', '/shop/bills', token).send({ game: 'digits' })).body.error.code).toBe('SHOP_INACTIVE');
    expect(
      (await request(app).post('/api/v1/auth/refresh').send({ refreshToken: login.body.data.refreshToken })).status,
    ).toBe(401);
  });

  it('token API sells on its own draws; the remaining app and admin routes answer', async () => {
    // a second shop registered by the admin, and the first one active again
    const second = await api('post', '/admin/shops').send({
      name: 'P4 Shop Two',
      mobile: '6300000096',
      deviceId: 'p4dev2',
      regionId: ids.region,
      areaId: ids.area,
      uniqueName: 'ZQ8',
      activate: true,
    });
    expect(second.status).toBe(201);
    await db('api_shops').where('id', second.body.data.id).delete();
    await api('patch', `/admin/shops/${ids.shop}`).send({ status: 1 });
    expect((await api('get', `/admin/shop-areas?regionId=${ids.region}`)).body.data).toHaveLength(1);
    const spare = await api('post', '/admin/shop-areas').send({ name: 'P4 Spare', regionId: ids.region });
    expect(
      (
        await api('put', `/admin/shop-areas/${spare.body.data.id}`).send({
          name: 'P4 Spare 2',
          regionId: ids.region,
          status: 0,
        })
      ).status,
    ).toBe(200);
    expect((await api('delete', `/admin/shop-areas/${spare.body.data.id}`)).status).toBe(204);
    const spareRegion = await api('post', '/admin/shop-regions').send({ name: `${REGION} spare` });
    expect(
      (await api('put', `/admin/shop-regions/${spareRegion.body.data.id}`).send({ name: `${REGION} spare`, status: 0 }))
        .status,
    ).toBe(200);
    expect((await api('delete', `/admin/shop-regions/${spareRegion.body.data.id}`)).status).toBe(204);

    const digitDraw = Number(
      (
        await db('lotterygames').insert({
          category: '1',
          sub_category: '7',
          draw_date: DAY2,
          start_time: '08:00:00',
          end_time: '12:55:00',
          draw_time: '13:05:00',
          created_at: '2001-01-05 00:00:00',
        })
      )[0],
    );
    const kuberaDraw = Number(
      (
        await db('kubera_lotterygames').insert({
          category: '3',
          sub_category: '2',
          draw_date: DAY2,
          start_time: '09:00:00',
          end_time: '10:17:00',
          draw_time: '10:20:00',
          created_at: '2001-01-05 00:00:00',
        })
      )[0],
    );
    setClock(fixedClock(`${DAY2} 09:50:00`));
    const token = (await request(app).post('/api/v1/auth/shop/login').send({ mobile: MOBILE, deviceId: DEVICE })).body
      .data.accessToken as string;
    const games = await api('get', '/shop/games', token);
    expect(games.body.data.digits).toContainEqual(expect.objectContaining({ drawId: digitDraw }));
    const details = (await api('get', `/shop/games/digits/${digitDraw}`, token)).body.data;
    expect(Number(details.oneD.ticketPrice)).toBe(Number(price.oneD));
    const digitBill = (await api('post', '/shop/bills', token).send({ game: 'digits' })).body.data.billNo as string;
    const digitSale = await api('post', '/shop/sales/digits', token).send({
      drawId: digitDraw,
      billNo: digitBill,
      lines: [{ game: '1D', position: 'A', number: '9', count: 2, unitPrice: price.oneD }],
    });
    expect(digitSale.status).toBe(201);
    expect(digitSale.body.data).toMatchObject({ billNo: digitBill, ticketCount: 2 });
    const retry = await api('post', '/shop/sales/digits', token).send({
      drawId: digitDraw,
      billNo: digitBill,
      lines: [{ game: '1D', position: 'A', number: '9', count: 2, unitPrice: price.oneD }],
    });
    expect(retry.status).toBe(200);
    expect(retry.body.data).toEqual({ ...digitSale.body.data, replayed: true });
    const kuberaBill = (await api('post', '/shop/bills', token).send({ game: 'kubera' })).body.data.billNo as string;
    const kuberaSale = await api('post', '/shop/sales/kubera', token).send({
      drawId: kuberaDraw,
      billNo: kuberaBill,
      lines: [{ position: 'C', number: '1', count: 1 }],
    });
    expect(kuberaSale.status).toBe(201);
    expect((await api('get', '/shop/tickets/today?game=digits&subCategory=7', token)).body.data).toHaveLength(1);
    expect((await api('get', '/shop/tickets/today?game=kubera', token)).body.data).toHaveLength(1);

    // the remaining shop-app routes
    const list = await shopApi('getDigitGames', { user_id: ids.shop });
    expect(list.body.status).toBe('1');
    expect(list.body.digits_list).toContainEqual(
      expect.objectContaining({ ticket_id: String(digitDraw), date: '06-01-2001' }),
    );
    expect((await request(app).get('/admin/auth/get_digits_sub_category')).body.status).toBe(1);
    expect((await shopApi('get_draw_results_by_date', { date: DAY })).body.status).toBe(true);
    expect((await shopApi('get_draw_results_kubera_by_date', { date: DAY })).body.status).toBe(true);
    expect((await shopJson('add_digit_tickets', { userId: ids.shop })).body.status).toBe(0);
    expect((await shopJson('add_kubera_tickets', { userId: ids.shop })).body.status).toBe(false);
  });

  it('delete (owner 2026-12-08): a shop with sales is refused; a shop that never sold is removed with its settings', async () => {
    const refused = await api('delete', `/admin/shops/${ids.shop}`);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('SHOP_HAS_SALES');
    // option A: the message names what blocks the delete and what to do instead
    expect(refused.body.error.message).toMatch(/cannot be deleted because it has sales: .*\d+ (bill|ticket)/);
    expect(refused.body.error.message).toMatch(/Archive the shop/);
    expect(await db('api_shops').where('id', ids.shop).first()).toBeTruthy();

    const mobile = '6300000096';
    await db('api_shops').where('mobile', mobile).delete();
    const [unused] = await db('api_shops').insert({
      shop_name: 'P4 Unused Shop',
      mobile,
      unique_name: 'Z9Q',
      device_id: 'p4dev-unused',
      region_id: ids.region,
      area_id: ids.area,
      status: 0,
    });
    try {
      await db('api_shop_price_overrides').insert({
        scope_type: 'shop',
        scope_id: unused,
        sub_category_id: 7,
        game_type: '1D',
        price_id: 0,
        ticket_price: '1.00',
      });
      const removed = await api('delete', `/admin/shops/${unused}`);
      expect(removed.status).toBe(200);
      expect(removed.body.data).toEqual({ id: Number(unused), deleted: true });
      expect(await db('api_shops').where('id', unused).first()).toBeUndefined();
      expect(
        await db('api_shop_price_overrides').where({ scope_type: 'shop', scope_id: unused }).first(),
      ).toBeUndefined();
      const audit = await db('api_audit_log')
        .where({ action: 'shop.delete', entity_id: String(unused) })
        .first();
      expect(audit).toBeTruthy();
      expect((await api('delete', `/admin/shops/${unused}`)).status).toBe(404);
    } finally {
      await db('api_shop_price_overrides').where({ scope_type: 'shop', scope_id: unused }).delete();
      await db('api_shops').where('id', unused).delete();
    }
  });

  it('archive (owner 2026-12-08, option C): hidden from lists, signed out and kept in reports; restore brings it back', async () => {
    const before = await db('api_shops').where('id', ids.shop).first();
    const listed = async (query: string) =>
      ((await api('get', `/admin/shops?limit=100&q=ZQ9${query}`)).body.data as { id: number }[]).map((r) => r.id);
    try {
      await api('patch', `/admin/shops/${ids.shop}`).send({ status: 1 });
      const archived = await api('post', `/admin/shops/${ids.shop}/archive`).send({ reason: 'Closed' });
      expect(archived.status).toBe(200);
      expect(archived.body.data).toMatchObject({ id: ids.shop, archived: true, status: 0 });
      expect((await api('post', `/admin/shops/${ids.shop}/archive`).send({})).body.error.code).toBe(
        'SHOP_ALREADY_ARCHIVED',
      );

      expect(await listed('')).not.toContain(ids.shop);
      expect(await listed('&archived=only')).toContain(ids.shop);
      expect(await listed('&archived=all')).toContain(ids.shop);
      expect(
        (await request(app).post('/api/v1/auth/shop/login').send({ mobile: MOBILE, deviceId: DEVICE })).status,
      ).toBe(403);
      const activate = await api('patch', `/admin/shops/${ids.shop}`).send({ status: 1 });
      expect(activate.status).toBe(409);
      expect(activate.body.error.code).toBe('SHOP_ARCHIVED');
      // its sales stay in the shop reports
      const report = await api(
        'get',
        `/admin/shop-reports/tickets?from=${DAY}&to=${DAY}&shopId=${ids.shop}&game=digits`,
      );
      expect(report.status).toBe(200);
      expect(report.body.data.length).toBeGreaterThan(0);

      const restored = await api('post', `/admin/shops/${ids.shop}/restore`);
      expect(restored.status).toBe(200);
      expect(restored.body.data).toMatchObject({ archived: false, archivedAt: null, status: 0 });
      expect(await listed('')).toContain(ids.shop);
      expect((await api('post', `/admin/shops/${ids.shop}/restore`)).body.error.code).toBe('SHOP_NOT_ARCHIVED');
      expect((await api('patch', `/admin/shops/${ids.shop}`).send({ status: 1 })).status).toBe(200);

      const actions = (await db('api_audit_log')
        .where({ entity_type: 'api_shops', entity_id: String(ids.shop) })
        .whereIn('action', ['shop.archive', 'shop.restore'])
        .pluck('action')) as string[];
      expect(actions).toEqual(expect.arrayContaining(['shop.archive', 'shop.restore']));
    } finally {
      await db('api_shops').where('id', ids.shop).update({
        archived_at: null,
        archived_by_type: null,
        archived_by_id: null,
        status: before.status,
        status_reason: before.status_reason,
      });
    }
  });

  it('device (owner 2026-12-08, option 1): an old-app shop sets its device on its first sign-in; reset lets the next sign-in set it', async () => {
    const mobile = '6300000097';
    const login = (deviceId: string) => request(app).post('/api/v1/auth/shop/login').send({ mobile, deviceId });
    await db('api_shops').where('mobile', mobile).delete();
    const [oldShop] = await db('api_shops').insert({
      legacy_id: 990097,
      shop_name: 'P4 Old App Shop',
      mobile,
      unique_name: 'Z8Q',
      device_id: 'old-app-device',
      region_id: ids.region,
      area_id: ids.area,
      status: 0,
    });
    try {
      const listed = async () =>
        ((await api('get', '/admin/shops?q=Z8Q')).body.data as { id: number; deviceOpen: boolean }[]).find(
          (r) => r.id === Number(oldShop),
        );
      expect((await listed())?.deviceOpen).toBe(true);
      // not active: refused, and the device stays open
      expect((await login('new-phone-1')).status).toBe(401);
      expect((await db('api_shops').where('id', oldShop).first()).device_id).toBe('old-app-device');

      await db('api_shops').where('id', oldShop).update({ status: 1 });
      expect((await login('new-phone-1')).status).toBe(200);
      expect((await db('api_shops').where('id', oldShop).first()).device_id).toBe('new-phone-1');
      expect((await listed())?.deviceOpen).toBe(false);
      // from now on the normal check applies
      expect((await login('someone-else')).status).toBe(401);
      expect((await login('new-phone-1')).status).toBe(200);
      expect(
        await db('api_audit_log')
          .where({ action: 'shop.device.bind', entity_id: String(oldShop) })
          .first(),
      ).toBeTruthy();

      // a shop registered in the new app keeps the strict check
      expect(
        (await request(app).post('/api/v1/auth/shop/login').send({ mobile: MOBILE, deviceId: 'other-phone' })).status,
      ).toBe(401);

      // admin reset: signed out, the next sign-in (also the old-style form route) sets the device
      const first = await login('new-phone-1');
      const reset = await api('post', `/admin/shops/${oldShop}/reset-device`);
      expect(reset.status).toBe(200);
      expect(reset.body.data).toEqual({ id: Number(oldShop), deviceOpen: true });
      expect((await listed())?.deviceOpen).toBe(true);
      expect(
        (await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first.body.data.refreshToken })).status,
      ).toBe(401);
      expect((await shopApi('shop_login', { mobile, unique_id: 'new-phone-2' })).body.status).toBe('1');
      expect((await db('api_shops').where('id', oldShop).first()).device_id).toBe('new-phone-2');
      expect((await login('new-phone-1')).status).toBe(401);
      expect((await api('post', '/admin/shops/999999999/reset-device')).status).toBe(404);
    } finally {
      await db('api_refresh_tokens')
        .where({ subject_type: 'shop', subject_id: String(oldShop) })
        .delete();
      await db('api_shops').where('id', oldShop).delete();
    }
  });

  it('device check "update" (owner 2026-12-09): every sign-in of an active shop saves the phone; inactive shops are refused', async () => {
    const mobile = '6300000098';
    const login = (deviceId: string) => request(app).post('/api/v1/auth/shop/login').send({ mobile, deviceId });
    await db('api_shops').where('mobile', mobile).delete();
    const [shop] = await db('api_shops').insert({
      shop_name: 'P4 Update Device Shop',
      mobile,
      unique_name: 'Z7Q',
      device_id: 'phone-a',
      region_id: ids.region,
      area_id: ids.area,
      status: 0,
      last_login_at: '2026-12-01 10:00:00',
    });
    const device = async () => (await db('api_shops').where('id', shop).first()).device_id as string;
    env.SHOP_DEVICE_CHECK = 'update';
    try {
      expect((await api('get', '/admin/shops?q=Z7Q')).body.meta.deviceCheck).toBe('update');
      const inactive = await login('phone-b');
      expect(inactive.status).toBe(403);
      expect(inactive.body.error.code).toBe('SHOP_INACTIVE');
      expect(await device()).toBe('phone-a');

      await db('api_shops').where('id', shop).update({ status: 1 });
      expect((await login('phone-b')).status).toBe(200);
      expect(await device()).toBe('phone-b');
      expect((await login('phone-c')).status).toBe(200);
      expect(await device()).toBe('phone-c');
      expect((await shopApi('shop_login', { mobile, unique_id: 'phone-d' })).body.status).toBe('1');
      expect(await device()).toBe('phone-d');
      expect((await login('xy')).status).toBe(422); // too short to be a device id
      const saved = await db('api_audit_log')
        .where({ action: 'shop.device.bind', entity_id: String(shop) })
        .count({ n: '*' })
        .first();
      expect(Number(saved?.n)).toBe(3);

      // back to strict (the hot fix): only the saved phone
      env.SHOP_DEVICE_CHECK = 'strict';
      expect((await api('get', '/admin/shops?q=Z7Q')).body.meta.deviceCheck).toBe('strict');
      expect((await login('phone-e')).status).toBe(401);
      expect((await login('phone-d')).status).toBe(200);
    } finally {
      env.SHOP_DEVICE_CHECK = 'strict';
      await db('api_refresh_tokens')
        .where({ subject_type: 'shop', subject_id: String(shop) })
        .delete();
      await db('api_shops').where('id', shop).delete();
    }
  });
});
