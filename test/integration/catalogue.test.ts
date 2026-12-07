import { createHash } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { cache } from '../../src/common/cache.js';
import { fixedClock, setClock } from '../../src/common/time.js';
import { env } from '../../src/config/env.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { castUnsigned } from '../../src/modules/catalogue/kubera-games.service.js';
import { resolveUploadPublicBaseUrl, stripTags, upiSlotFor } from '../../src/modules/content/content.service.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Catalogue / schedule / content against the imported dump, with the clock
 * frozen inside the dump's date range (draws exist up to 2026-10-31).
 * Expected values were derived by hand from the PHP rules and the dump data:
 *   sub-category 6 Kerala (draw 1712 on 10-30, 1721 on 10-31, window 15:15 -> 15:10 crosses midnight)
 *   sub-category 7 Dear   (1722 08:00-13:05, 1723 13:05-18:05, 1724 18:05-20:05)
 *   sub-category 8 Shurabi (1725 06:00-10:20, 1726 10:25-12:20, 1727, 1728, 1729)
 * Customer 9 has no agent; customer 26 belongs to agent 8 (own tables 9 and 10).
 */

const app = createApp();
const database = await pingDatabase();
const L = env.LEGACY_PREFIX;
let customerToken = '';
let agentCustomerToken = '';
let agentToken = '';
let agentRefreshHash = '';

const at = (time: string) => {
  setClock(fixedClock(time));
  cache.clear();
};
const post = (path: string, body: Record<string, unknown> = {}) =>
  request(app).post(`${L}${path}`).type('form').send(body);

afterEach(() => setClock(null));

describe('content helpers', () => {
  it('maps times to the PHP UPI slots', () => {
    expect(upiSlotFor('06:00:00')).toBe('06:00 AM - 09:00 AM');
    expect(upiSlotFor('18:30:00')).toBe('06:00 PM - 08:00 PM');
    expect(upiSlotFor('23:10:00')).toBe('10:00 PM - 02:00 AM');
    expect(upiSlotFor('01:59:00')).toBe('10:00 PM - 02:00 AM');
    expect(upiSlotFor('02:00:00')).toBe('02:00 AM - 06:00 AM');
  });

  it('casts decimals like MySQL CAST(... AS UNSIGNED)', () => {
    expect(castUnsigned('13.00')).toBe('13');
    expect(castUnsigned('13.50')).toBe('14');
    expect(castUnsigned('150.00')).toBe('150');
  });

  it('strips tags like PHP strip_tags (keeps text inside style)', () => {
    expect(stripTags('<style>p{}</style><p>Hi <b>there</b></p>')).toBe('p{}Hi there');
  });

  it('uses the public app host for production uploads when the upload host is localhost', () => {
    expect(resolveUploadPublicBaseUrl('http://localhost:4000/uploads', 'https://api.example.com', true)).toBe(
      'https://api.example.com/uploads',
    );
  });

  it('preserves explicit upload hosts and development localhost URLs', () => {
    expect(resolveUploadPublicBaseUrl('https://cdn.example.com/uploads', 'https://api.example.com', true)).toBe(
      'https://cdn.example.com/uploads',
    );
    expect(resolveUploadPublicBaseUrl('http://localhost:4000/uploads', 'http://localhost:4000', false)).toBe(
      'http://localhost:4000/uploads',
    );
  });
});

describe.skipIf(!database.ok)('catalogue and content', () => {
  beforeAll(async () => {
    customerToken = (await issueTokens({ type: 'customer', id: 9, role: 'customer' })).accessToken;
    agentCustomerToken = (await issueTokens({ type: 'customer', id: 26, role: 'customer' })).accessToken;
    const agentTokens = await issueTokens({ type: 'agent', id: 8, role: 'agent' });
    agentToken = agentTokens.accessToken;
    agentRefreshHash = createHash('sha256').update(agentTokens.refreshToken).digest('hex');
  });

  afterAll(async () => {
    if (agentRefreshHash) await db('api_refresh_tokens').where('token_hash', agentRefreshHash).delete();
    await db('api_refresh_tokens').where('subject_type', 'customer').whereIn('subject_id', ['9', '26']).delete();
    await db.destroy();
  });

  describe('legacy getDigitGames', () => {
    it('returns one active game per sub-category in PHP order (no agent)', async () => {
      at('2026-10-30 11:00:00');
      const res = await post('/getDigitGames', { user_id: 12 });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('1');
      expect(res.body.message).toBe('Digit Games Found');
      const list = res.body.digitgame_list;
      expect(list.map((g: { game_id: string }) => g.game_id)).toEqual(['1722', '1726', '1712']);
      expect(list[0]).toEqual({
        game_id: '1722',
        id: '7',
        sub_category_id: '7',
        name: 'Dear lottery',
        '1D': { ticket_price: '13', win_amount: '100' },
        '2D': { ticket_price: '13', win_amount: '1000' },
        '3D': [
          expect.objectContaining({ '3d_id': '9', name: '3D Diamond' }),
          expect.objectContaining({ '3d_id': '10', name: '3D Platinum' }),
        ],
        '4D': [expect.objectContaining({ '4d_id': '8', name: '4d Diamond' })],
      });
      expect(Object.keys(list[0]['3D'][0].winning_amounts)).toEqual(['C', 'BC', 'ABC']);
      expect(Object.keys(list[0]['4D'][0].winning_amounts)).toEqual(['D', 'CD', 'BCD', 'ABCD']);
    });

    it("uses the referring agent's tables and tiers when they exist", async () => {
      at('2026-10-30 11:00:00');
      const res = await post('/getDigitGames', { user_id: 26 });
      const byCategory = Object.fromEntries(
        res.body.digitgame_list.map((g: { sub_category_id: string }) => [g.sub_category_id, g]),
      );
      // Kerala: agent 8 table 9 (1D 14) with its single 3D tier 45 and 4D tier 26
      expect(byCategory['6']).toMatchObject({ game_id: '1712', id: '9', '1D': { ticket_price: '14' } });
      expect(byCategory['6']['3D'].map((t: { '3d_id': string }) => t['3d_id'])).toEqual(['45']);
      expect(byCategory['6']['4D'].map((t: { '4d_id': string }) => t['4d_id'])).toEqual(['26']);
      // Dear: agent table 10 (1D 15); Shurabi: no agent table -> admin table 8
      expect(byCategory['7']).toMatchObject({ id: '10', '1D': { ticket_price: '15' } });
      expect(byCategory['8']).toMatchObject({ id: '8', '1D': { ticket_price: '13' } });
    });

    it("shows tomorrow's draw only after today's last draw of that sub-category", async () => {
      at('2026-10-30 15:05:00');
      let list = (await post('/getDigitGames', { user_id: 12 })).body.digitgame_list;
      expect(list.find((g: { sub_category_id: string }) => g.sub_category_id === '6').game_id).toBe('1712');

      at('2026-10-30 16:00:00');
      list = (await post('/getDigitGames', { user_id: 12 })).body.digitgame_list;
      expect(list.map((g: { game_id: string }) => g.game_id)).toEqual(['1723', '1728', '1721']);
    });

    it('treats a missing user as "no agent", like PHP', async () => {
      at('2026-10-30 11:00:00');
      const res = await post('/getDigitGames');
      expect(res.body.digitgame_list.map((g: { id: string }) => g.id)).toEqual(['7', '8', '6']);
    });

    it('answers "No Digit Games found" when there are no upcoming draws', async () => {
      at('2027-01-01 10:00:00');
      expect((await post('/getDigitGames', { user_id: 12 })).body).toEqual({
        status: '0',
        message: 'No Digit Games found',
      });
    });
  });

  describe('legacy get_digitgame_details', () => {
    it('lists bookable timings with PHP formatting', async () => {
      at('2026-10-30 11:00:00');
      const res = await post('/get_digitgame_details', { id: 7 });
      expect(res.body).toEqual({
        status: '1',
        message: 'Successfully Retrieved',
        id: '1722',
        category: '3D and 4D',
        'Digits timings list': [
          {
            ticket_id: '1722',
            timeId: '1722',
            time: '12:55',
            start_time: '08:00',
            end_time: '13:05',
            date: '30-10-2026',
            drawnNo: '1722301020260800',
          },
          expect.objectContaining({ ticket_id: '1723' }),
          expect.objectContaining({ ticket_id: '1724' }),
        ],
      });
    });

    it("includes tomorrow's draw only once its booking has opened", async () => {
      at('2026-10-30 11:00:00');
      let timings = (await post('/get_digitgame_details', { id: 6 })).body['Digits timings list'];
      expect(timings.map((t: { ticket_id: string }) => t.ticket_id)).toEqual(['1712']);
      at('2026-10-30 16:00:00');
      timings = (await post('/get_digitgame_details', { id: 6 })).body['Digits timings list'];
      expect(timings.map((t: { ticket_id: string }) => t.ticket_id)).toEqual(['1721']);
    });

    it('validates the id like PHP', async () => {
      expect((await post('/get_digitgame_details')).body).toEqual({ status: '0', message: 'Game ID is required' });
      at('2026-10-30 11:00:00');
      expect((await post('/get_digitgame_details', { id: 999 })).body).toEqual({
        status: '0',
        message: 'No valid games found',
      });
    });
  });

  describe('legacy get_kubera_active_games', () => {
    it('returns the next draw today with admin prices cast to integers', async () => {
      at('2026-10-30 10:05:00');
      const res = await post('/get_kubera_active_games', { user_id: 12 });
      expect(res.body.status).toBe(true);
      expect(res.body.message).toBe('Kubera games fetched successfully!');
      expect(res.body.data).toHaveLength(1);
      expect(Object.keys(res.body.data[0])).toEqual([
        'id',
        'category',
        'sub_category',
        'draw_date',
        'draw_time',
        'start_time',
        'end_time',
        'created_at',
        'agent_id',
        'price_amount',
        'win_amount',
      ]);
      expect(res.body.data[0]).toMatchObject({
        id: '4518',
        category: '3',
        sub_category: '2',
        draw_time: '10:20:00',
        agent_id: '0',
        price_amount: '13',
        win_amount: '100',
      });
    });

    it("applies the agent's Kubera price", async () => {
      at('2026-10-30 10:05:00');
      const res = await post('/get_kubera_active_games', { user_id: 26 });
      expect(res.body.data[0]).toMatchObject({ id: '4518', agent_id: '8', price_amount: '14', win_amount: '150' });
    });

    it("switches to tomorrow's first draw after 19:40", async () => {
      at('2026-10-29 19:45:00');
      expect((await post('/get_kubera_active_games', { user_id: 12 })).body.data[0]).toMatchObject({
        id: '4517',
        draw_date: '2026-10-30',
        draw_time: '10:00:00',
      });
      at('2026-10-30 19:45:00');
      expect((await post('/get_kubera_active_games', { user_id: 12 })).body).toEqual({
        status: false,
        message: 'No games Found!',
      });
    });
  });

  describe('legacy state lottery, banners, UPI, pages', () => {
    it('answers the state lottery endpoints like PHP (product dormant)', async () => {
      at('2026-10-30 11:00:00');
      expect((await post('/getStateLotteryGame')).body).toEqual({
        status: '0',
        message: 'No State Lottery Game found',
      });
      expect((await post('/get_statelottery_details')).body).toEqual({ status: '0', message: 'Game ID is required' });
      expect((await post('/get_statelottery_details', { id: 999 })).body).toEqual({
        status: '0',
        message: 'Invalid Game ID',
      });
      const details = (await post('/get_statelottery_details', { id: 6 })).body;
      expect(details).toMatchObject({ status: '1', message: 'Successfully Retrieved', category: '1' });
      expect(details['State Lottery timings list']).toEqual([
        { ticket_id: '1712', timeId: '1712', time: '15:10:00', date: '30-10-2026', drawnNo: '1712301020261510' },
        { ticket_id: '1721', timeId: '1721', time: '15:10:00', date: '31-10-2026', drawnNo: '1721311020261510' },
      ]);
    });

    it('returns banners active today', async () => {
      at('2026-11-06 10:00:00');
      const res = await post('/getBanners');
      expect(res.body.status).toBe('1');
      expect(res.body.banner_list).toEqual(
        expect.arrayContaining([{ id: '3', bannerImage: expect.stringContaining('banners/download1.jpeg') }]),
      );
    });

    it('rotates UPI accounts by slot and falls back to any account', async () => {
      at('2026-10-30 18:30:00');
      const res = await request(app).get(`${L}/get_upi_details`);
      expect(res.body).toEqual({
        status: 'success',
        message: 'UPI details fetched successfully',
        current_slot: '06:00 PM - 08:00 PM',
        account_id: '6',
        name: 'sachin',
        upiId: 'greatkhali.123gk@okaxis',
        upi_qr_code: `${env.UPLOAD_PUBLIC_BASE_URL}/qr_image/adb00965214057f45fb2fae6a873b9ac.jpeg`,
      });
      at('2026-10-30 10:00:00');
      expect((await request(app).get(`${L}/get_upi_details`)).body).toMatchObject({
        current_slot: '09:00 AM - 12:00 PM',
        account_id: '6',
      });
    });

    it('serves the policy pages as HTML', async () => {
      for (const [path, title] of [
        ['/terms', 'Terms and Conditions'],
        ['/legal_policy', ''],
        ['/privacy_policy_url', ''],
      ] as const) {
        const res = await request(app).get(`${L}${path}`);
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toContain('text/html');
        expect(res.text).toContain('<html');
        if (title) expect(res.text).toContain(title);
      }
    });
  });

  describe('v1 catalogue', () => {
    const get = (path: string, token?: string) => {
      const req = request(app).get(`/api/v1${path}`);
      return token ? req.set('Authorization', `Bearer ${token}`) : req;
    };

    it('requires a token for game routes', async () => {
      expect((await get('/digit-games')).status).toBe(401);
      expect((await get('/kubera-games/active')).status).toBe(401);
    });

    it('lists categories publicly', async () => {
      const res = await get('/categories?category=digits');
      expect(res.body.data).toEqual([
        { id: 6, name: 'kerala lottery' },
        { id: 7, name: 'Dear lottery' },
        { id: 8, name: 'shurabi lottery' },
      ]);
      expect((await get('/categories?category=kubera')).body.data).toEqual([{ id: 2, name: 'Kubera Win Win' }]);
    });

    it('returns active games with booking windows and caller-specific prices', async () => {
      at('2026-10-30 11:00:00');
      const res = await get('/digit-games', agentCustomerToken);
      expect(res.status).toBe(200);
      const kerala = res.body.data.find((g: { subCategoryId: number }) => g.subCategoryId === 6);
      expect(kerala).toMatchObject({
        drawId: 1712,
        drawDate: '2026-10-30',
        drawTime: '15:10:00',
        // Template 15:15 -> 15:00 opens the evening before the draw date.
        booking: { opensAt: '2026-10-29 15:15:00', closesAt: '2026-10-30 15:00:00', open: true },
        prices: { oneD: { ticketPrice: '14', winAmount: '100' } },
      });
      expect(kerala.prices.threeD).toEqual([
        { priceId: 45, name: '3D Diamond', ticketPrice: expect.any(String), winAmounts: expect.any(Object) },
      ]);
    });

    it('shows booking-open games to agents but keeps the active-draw rule for customers', async () => {
      at('2026-10-30 13:00:00');
      const agentGames = (await get('/digit-games', agentToken)).body.data;
      const customerGames = (await get('/digit-games', customerToken)).body.data;
      expect(agentGames).not.toContainEqual(expect.objectContaining({ drawId: 1722 }));
      expect(customerGames).toContainEqual(expect.objectContaining({ drawId: 1722 }));
    });

    it('lists draw timings with booking state', async () => {
      at('2026-10-30 12:50:00');
      const res = await get('/digit-games/7/draws', customerToken);
      expect(res.body.data[0]).toEqual({
        drawId: 1722,
        drawDate: '2026-10-30',
        drawTime: '13:05:00',
        booking: { opensAt: '2026-10-30 08:00:00', closesAt: '2026-10-30 12:55:00', open: true },
      });
      // After booking closes (end_time) the timings list drops the draw, like PHP.
      at('2026-10-30 13:00:00');
      expect((await get('/digit-games/7/draws', customerToken)).body.data[0].drawId).toBe(1723);
    });

    it('keeps a closed draw in the games list until its draw time but marks booking closed', async () => {
      // PHP getDigitGames keeps a draw "active" until draw_time (13:05), although booking closed at 12:55.
      at('2026-10-30 13:00:00');
      const res = await get('/digit-games', customerToken);
      const dear = res.body.data.find((g: { subCategoryId: number }) => g.subCategoryId === 7);
      expect(dear).toMatchObject({ drawId: 1722, booking: { closesAt: '2026-10-30 12:55:00', open: false } });
    });

    it('returns the active Kubera draw or null', async () => {
      at('2026-10-30 10:05:00');
      const res = await get('/kubera-games/active', agentCustomerToken);
      expect(res.body.data).toMatchObject({
        drawId: 4518,
        subCategoryId: 2,
        // Kubera draws go on sale at 19:40 the evening before (when first shown), close at end_time.
        booking: { opensAt: '2026-10-29 19:40:00', closesAt: '2026-10-30 10:17:00', open: true },
        ticketPrice: '14.00',
        winAmount: '150.00',
      });
      expect(res.body.data.positions).toHaveLength(10);
      at('2026-10-30 19:45:00');
      expect((await get('/kubera-games/active', customerToken)).body.data).toBeNull();
    });

    it('serves state lottery data (empty) and 404 for unknown sub-categories', async () => {
      at('2026-10-30 11:00:00');
      expect((await get('/state-lotteries', customerToken)).body.data).toEqual([]);
      expect((await get('/state-lotteries/999/draws', customerToken)).status).toBe(404);
    });

    it('serves banners, pages and the customer payment account', async () => {
      at('2026-11-06 10:00:00');
      const banners = await get('/banners');
      expect(banners.body.data.length).toBeGreaterThan(0);
      expect(banners.body.data[0]).toEqual(
        expect.objectContaining({ id: expect.any(Number), imageUrl: expect.any(String) }),
      );
      const page = await get('/content/legal');
      expect(page.headers['content-type']).toContain('text/html');
      expect((await get('/content/unknown')).status).toBe(422);

      expect((await get('/payment-accounts/current')).status).toBe(401);
      const account = await get('/payment-accounts/current', customerToken);
      expect(account.body.data).toMatchObject({ accountId: 6, upiId: 'greatkhali.123gk@okaxis' });
    });
  });

  it('documents the catalogue routes in OpenAPI', async () => {
    const paths = Object.keys((await request(app).get('/docs/openapi.json')).body.paths);
    expect(paths).toEqual(
      expect.arrayContaining([
        '/api/v1/digit-games',
        '/api/v1/digit-games/{subCategoryId}/draws',
        '/api/v1/kubera-games/active',
        '/api/v1/banners',
        '/api/v1/payment-accounts/current',
      ]),
    );
  });
});
