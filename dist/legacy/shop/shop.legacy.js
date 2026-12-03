import { Router } from 'express';
import { DateTime } from 'luxon';
import { AppError } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { sendLegacy } from '../../common/response.js';
import { normalizeTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { digitResultsRepository } from '../../db/repositories/results.repository.js';
import { loginLimiter, purchaseLimiter } from '../../middleware/rate-limit.js';
import { castUnsigned } from '../../modules/catalogue/kubera-games.service.js';
import { findShopKuberaDraw, listShopDigitDraws, shopDigitGameDetails, } from '../../modules/shops/shop-catalogue.service.js';
import { shopAccountReport, todayDigitTickets, todayKuberaTickets } from '../../modules/shops/shop-reports.service.js';
import { appPrice, reserveBillNumber, sellDigitBill, sellKuberaBill } from '../../modules/shops/shop-sales.service.js';
import { findShop, listAreas, listRegions, registerShop, shopLogin, SHOP_STATUS, } from '../../modules/shops/shops.service.js';
import { legacyErrorHandler, legacyFailureShape } from '../legacy-errors.js';
/**
 * Plan P4 / S5: the 20 endpoints the installed Sri Chakra shop app calls (PHP
 * admin/application/controllers/Auth.php of the shop platform), with the request and
 * response shapes the app parses (SRI_CHAKRA-ANDROID-PROJECT-DOC/ANDROID_API_DOCUMENTATION.md).
 * Mounted at SHOP_LEGACY_PREFIX (default /admin/auth) when SHOP_LEGACY_ROUTES_ENABLED is on.
 *
 * Like PHP, the app sends no token: requests carry the shop id (`user_id` / `userId`).
 * What changes behind the same shapes (CUSTOMER_AGENT_SHOP_PLAN.md §3):
 *  - every sale checks that the shop is active, that the bill number was handed to this
 *    shop and is unused, that the draw is still open (Kubera by date and time) and that
 *    each line is valid; the server prices every line from the admin price tables and
 *    refuses a line whose price differs from the app's;
 *  - bill numbers are unique (taken under a lock);
 *  - the sale time is the server's clock;
 *  - the account report includes Kubera sales and winnings.
 */
export const legacyShopRouter = Router();
const body = (req) => ({
    ...req.query,
    ...(req.body ?? {}),
});
const text = (req, name) => {
    const v = body(req)[name];
    return v === undefined || v === null ? '' : String(v).trim();
};
const idOf = (req, ...names) => {
    for (const name of names) {
        const n = Number(body(req)[name]);
        if (Number.isInteger(n) && n > 0)
            return n;
    }
    return null;
};
const str = (v) => (v === null || v === undefined ? null : String(v));
const hm = (time) => normalizeTime(time).slice(0, 5);
const dmy = (date) => DateTime.fromISO(date).toFormat('dd-MM-yyyy');
const statusFalse = legacyFailureShape((message) => ({ status: false, message }));
const statusZeroInt = legacyFailureShape((message) => ({ status: 0, message }));
/** PHP: messages for a missing or inactive shop. */
async function shopOr(id, fail) {
    if (!id) {
        fail('User ID is required');
        return null;
    }
    const shop = await findShop(id);
    if (!shop) {
        fail('User does not exist');
        return null;
    }
    return shop;
}
const loginBody = (shop, message) => ({
    status: '1',
    message,
    user_id: String(shop.id),
    shop_name: shop.shop_name,
    mobile: shop.mobile,
    unique_name: shop.unique_name,
    region_id: String(shop.region_id),
    region_name: shop.region_name,
    area_id: String(shop.area_id),
    area_name: shop.area_name,
});
// 1. shop_login (form: mobile, unique_id)
legacyShopRouter.all('/shop_login', loginLimiter, async (req, res) => {
    const mobile = text(req, 'mobile');
    const deviceId = text(req, 'unique_id');
    if (!mobile || !deviceId)
        return sendLegacy(res, { status: '0', message: 'Mobile Number/Unique ID is required' });
    sendLegacy(res, loginBody(await shopLogin(mobile, deviceId), 'Successfully Login'));
});
// 2. register_shop (form: name, mobile, unique_id, region_id, area_id, unique_name)
legacyShopRouter.all('/register_shop', loginLimiter, async (req, res) => {
    const input = {
        name: text(req, 'name'),
        mobile: text(req, 'mobile'),
        deviceId: text(req, 'unique_id'),
        regionId: Number(text(req, 'region_id')),
        areaId: Number(text(req, 'area_id')),
        uniqueName: text(req, 'unique_name'),
    };
    if (!input.name || !input.mobile || !input.deviceId || !input.regionId || !input.areaId || !input.uniqueName) {
        return sendLegacy(res, { status: '0', message: 'Missing required fields' });
    }
    if (input.name.length > 50)
        return sendLegacy(res, { status: '0', message: 'Shop name is too long' });
    const shop = await registerShop(input);
    sendLegacy(res, {
        status: '1',
        message: 'Successfully Registered',
        user_id: String(shop.id),
        shop_name: shop.shopName,
        mobile: shop.mobile,
        unique_name: shop.uniqueName,
        region_id: String(shop.regionId),
        region_name: shop.regionName,
        area_id: String(shop.areaId),
        area_name: shop.areaName,
    });
});
// 3. get_regions
legacyShopRouter.all('/get_regions', async (_req, res) => {
    const regions = await listRegions(true);
    if (!regions.length)
        return sendLegacy(res, { status: '0', message: 'No regions found', data: [] });
    sendLegacy(res, {
        status: '1',
        message: 'Success',
        data: regions.map((r) => ({ id: String(r.id), region_name: r.name })),
    });
});
// 4. get_areas (form: region_id)
legacyShopRouter.all('/get_areas', async (req, res) => {
    const regionId = idOf(req, 'region_id');
    if (!regionId)
        return sendLegacy(res, { status: '0', message: 'Region ID is required', data: [] });
    const areas = await listAreas(regionId, true);
    if (!areas.length)
        return sendLegacy(res, { status: '0', message: 'No areas found', data: [] });
    sendLegacy(res, {
        status: '1',
        message: 'Success',
        data: areas.map((a) => ({ id: String(a.id), area_name: a.name })),
    });
});
// 5. getDigitGames (form: user_id)
legacyShopRouter.all('/getDigitGames', async (req, res) => {
    const fail = (message) => sendLegacy(res, { status: '0', message });
    const shop = await shopOr(idOf(req, 'user_id'), fail);
    if (!shop)
        return;
    const draws = await listShopDigitDraws();
    if (!draws.length)
        return fail('No Digit Games found');
    sendLegacy(res, {
        status: '1',
        message: 'Successfully Retrieved',
        digits_list: draws.map(({ draw, lottery }) => ({
            ticket_id: String(draw.id),
            sub_category_id: String(draw.sub_category),
            category_name: lottery,
            time: hm(draw.end_time),
            start_time: hm(draw.start_time),
            end_time: hm(draw.draw_time),
            date: dmy(draw.draw_date),
            region_id: String(shop.region_id),
        })),
    });
});
// 6. get_kubera_active_games (form: user_id)
legacyShopRouter.all('/get_kubera_active_games', statusFalse, async (req, res) => {
    const fail = (message) => sendLegacy(res, { status: false, message });
    const shop = await shopOr(idOf(req, 'user_id'), (m) => fail(m === 'User does not exist' ? 'User not found' : m));
    if (!shop)
        return;
    const game = await findShopKuberaDraw(shop.id);
    if (!game)
        return fail('No games Found!');
    const d = game.draw;
    sendLegacy(res, {
        status: true,
        message: 'Kubera games fetched successfully!',
        data: [
            {
                id: str(d.id),
                category: str(d.category),
                sub_category: str(d.sub_category),
                draw_date: str(d.draw_date),
                draw_time: str(d.draw_time),
                start_time: str(d.start_time),
                end_time: str(d.end_time),
                created_at: str(d.created_at),
                price_amount: castUnsigned(game.priceAmount),
                win_amount: castUnsigned(game.winAmount),
            },
        ],
    });
});
// 7. get_digitgame_details (form: id = draw id, user_id)
legacyShopRouter.all('/get_digitgame_details', async (req, res) => {
    const drawId = idOf(req, 'id');
    const shopId = idOf(req, 'user_id');
    if (!drawId || !shopId)
        return sendLegacy(res, { status: '0', message: 'Game ID or User ID is required' });
    const g = await shopDigitGameDetails(drawId, shopId);
    sendLegacy(res, {
        status: '1',
        message: 'Successfully Retrieved',
        game_details: [
            {
                game_id: String(g.draw.id),
                sub_category_id: String(g.draw.sub_category),
                category_name: g.lottery,
                '1D': { ticket_price: g.oneD.ticketPrice, win_amount: g.oneD.winAmount },
                '2D': { ticket_price: g.twoD.ticketPrice, win_amount: g.twoD.winAmount },
                '3D': g.threeD.map((t) => ({
                    '3d_id': String(t.priceId),
                    name: t.name,
                    ticket_price: t.ticketPrice,
                    winning_amounts: t.winAmounts,
                })),
                '4D': g.fourD.map((t) => ({
                    '4d_id': String(t.priceId),
                    name: t.name,
                    ticket_price: t.ticketPrice,
                    winning_amounts: t.winAmounts,
                })),
            },
        ],
    });
});
// 8 / 10. single-ticket sales: declared in the app but never called; bulk sales replace them
legacyShopRouter.all('/add_digit_tickets', (_req, res) => sendLegacy(res, { status: 0, message: 'Use add_digit_bulk_tickets with a bill number' }));
legacyShopRouter.all('/add_kubera_tickets', (_req, res) => sendLegacy(res, { status: false, message: 'Use add_kubera_bulk_tickets with a bill number' }));
// 9. add_digit_bulk_tickets (JSON: userId, game_id, bill_no, created_at, tickets{1D,2D,3D,4D})
legacyShopRouter.all('/add_digit_bulk_tickets', statusZeroInt, purchaseLimiter, async (req, res) => {
    const data = body(req);
    const shopId = idOf(req, 'userId');
    const drawId = idOf(req, 'game_id');
    const groups = data.tickets;
    if (!shopId || !drawId || !groups || typeof groups !== 'object') {
        return sendLegacy(res, { status: 0, message: 'Invalid input' });
    }
    if (!text(req, 'bill_no'))
        throw new AppError(409, 'BILL_UNKNOWN', 'Bill number is required');
    const lines = Object.entries(groups).flatMap(([game, items]) => Array.isArray(items)
        ? items.map((item) => ({
            game,
            position: String(item?.position ?? '').trim(),
            number: String(item?.number ?? '').trim(),
            count: Number(item?.count),
            unitPrice: appPrice(item?.amount),
            priceId: item?.id_3d_4d === undefined || item?.id_3d_4d === null ? null : Number(item.id_3d_4d),
        }))
        : []);
    const receipt = await sellDigitBill({
        shopId,
        drawId,
        billNo: text(req, 'bill_no'),
        lines,
        deviceTime: text(req, 'created_at') || null,
    });
    sendLegacy(res, {
        status: 1,
        message: 'Tickets Purchased Successfully',
        total_tickets: receipt.ticketCount,
        grand_total: Number(receipt.total),
    });
});
// 11. add_kubera_bulk_tickets (JSON: userId, game_id, bill_no, created_at, tickets[])
legacyShopRouter.all('/add_kubera_bulk_tickets', statusFalse, purchaseLimiter, async (req, res) => {
    const data = body(req);
    const shopId = idOf(req, 'userId');
    const drawId = idOf(req, 'game_id');
    if (!shopId || !drawId || !Array.isArray(data.tickets) || !data.tickets.length) {
        return sendLegacy(res, { status: false, message: 'Invalid input' });
    }
    if (!text(req, 'bill_no'))
        throw new AppError(409, 'BILL_UNKNOWN', 'Bill number is required');
    const receipt = await sellKuberaBill({
        shopId,
        drawId,
        billNo: text(req, 'bill_no'),
        lines: data.tickets.map((t) => ({
            position: String(t?.selected_position ?? '').trim(),
            number: String(t?.number ?? '').trim(),
            count: Number(t?.count),
            unitPrice: appPrice(t?.amount),
        })),
        deviceTime: text(req, 'created_at') || null,
    });
    sendLegacy(res, {
        status: true,
        message: 'Tickets purchased successfully!',
        total_tickets: receipt.ticketCount,
        grand_total: Number(receipt.total),
    });
});
// 12. check_shop_status (form: user_id) — the app logs out on status "0"
legacyShopRouter.all('/check_shop_status', async (req, res) => {
    const fail = (message) => sendLegacy(res, { status: '0', message });
    const shop = await shopOr(idOf(req, 'user_id'), fail);
    if (!shop)
        return;
    if (shop.status !== SHOP_STATUS.ACTIVE)
        return fail('Shop Not Activated Yet');
    sendLegacy(res, { status: '1', message: 'Shop Activated' });
});
// 13 / 14. generate_bill_no, generate_bill_no_kubera (form: user_id)
for (const [path, game] of [
    ['/generate_bill_no', 'digits'],
    ['/generate_bill_no_kubera', 'kubera'],
]) {
    legacyShopRouter.all(path, async (req, res) => {
        const shopId = idOf(req, 'user_id');
        if (!shopId)
            return sendLegacy(res, { status: '0', message: 'User does not exist' });
        const billNo = await reserveBillNumber(shopId, game);
        sendLegacy(res, { status: '1', message: 'Bill no fetched successfully!', bill_no: billNo });
    });
}
// 15. get_shop_account_report (form: user_id, from_date, to_date) — Kubera included
legacyShopRouter.all('/get_shop_account_report', statusFalse, async (req, res) => {
    const fail = (message, extra = {}) => sendLegacy(res, { status: false, message, ...extra });
    const shopId = idOf(req, 'user_id');
    const from = text(req, 'from_date');
    const to = text(req, 'to_date');
    if (!shopId)
        return fail('User ID is required');
    if (!from || !to)
        return fail('From date and To date are required');
    const valid = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && DateTime.fromISO(d).isValid;
    if (!valid(from) || !valid(to))
        return fail('Invalid date format. Use YYYY-MM-DD');
    if (from > to)
        return fail('From date cannot be greater than To date');
    if (DateTime.fromISO(to).diff(DateTime.fromISO(from), 'days').days > 366)
        return fail('The period can be at most 366 days');
    const report = await shopAccountReport(shopId, from, to);
    if (!report.days.length) {
        return fail('No records found', { data: [], overall_total: { sales: '0.00', winning: '0.00', balance: '0.00' } });
    }
    sendLegacy(res, {
        status: true,
        message: 'Shop account report fetched successfully',
        data: report.days.map((d) => ({
            date: d.date,
            games: d.games.map((g) => ({
                category_name: g.categoryName,
                sub_category: g.subCategory,
                // the shop app shows PHP's "hh:mm AM"
                draw_time: DateTime.fromFormat(g.drawTime, 'HH:mm:ss').toFormat('hh:mm a').toUpperCase(),
                sales: g.sales,
                winning: g.winning,
                balance: g.balance,
            })),
            total_sales: d.totalSales,
            total_winning: d.totalWinning,
            balance: d.balance,
        })),
        overall_total: { sales: report.total.sales, winning: report.total.winning, balance: report.total.balance },
    });
});
// 16. get_draw_results_by_date (form: date)
legacyShopRouter.all('/get_draw_results_by_date', async (req, res) => {
    const date = text(req, 'date');
    if (!date)
        return sendLegacy(res, { status: false, message: 'Date is required' });
    const rows = /^\d{4}-\d{2}-\d{2}$/.test(date) ? await digitResultsRepository.listByDate(date) : [];
    if (!rows.length)
        return sendLegacy(res, { status: false, message: 'No results found for the given date', data: [] });
    sendLegacy(res, { status: true, message: 'Results fetched successfully', data: rows });
});
// 17. get_draw_results_kubera_by_date (form: date)
legacyShopRouter.all('/get_draw_results_kubera_by_date', async (req, res) => {
    const date = text(req, 'date');
    if (!date)
        return sendLegacy(res, { status: false, message: 'Date is required' });
    const positions = 'abcdefghij'.split('');
    const rows = /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? (await db('kubera_lotterygames as klg')
            .leftJoin('ticket_category as tc', db.raw('tc.id = klg.sub_category'))
            .leftJoin('kubera_draw_results as kdr', db.raw('kdr.game_name = CAST(klg.id AS CHAR)'))
            .where('klg.draw_date', date)
            .orderBy('klg.draw_time', 'asc')
            .select('tc.sub_category as name', 'klg.draw_time as time', 'klg.draw_date as date', 'kdr.id', 'kdr.game_name', 'kdr.draw_date', ...positions.map((p) => `kdr.winning_numbers_${p}`)))
        : [];
    if (!rows.length)
        return sendLegacy(res, { status: false, message: 'No results found for the given date', data: [] });
    sendLegacy(res, {
        status: true,
        message: 'Kubera Results fetched successfully',
        data: rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, str(v)]))),
    });
});
// 18. get_digits_sub_category
legacyShopRouter.all('/get_digits_sub_category', async (_req, res) => {
    const rows = (await db('ticket_category').where('category', 1).select('id', 'sub_category'));
    if (!rows.length)
        return sendLegacy(res, { status: false, message: 'No sub categories found' });
    sendLegacy(res, {
        status: 1,
        message: 'Sub categories fetched successfully!',
        sub_categories: rows.map((r) => ({ id: String(r.id), sub_category: r.sub_category })),
    });
});
// 19. get_digits_today_tickets (form: user_id, sub_category)
legacyShopRouter.all('/get_digits_today_tickets', statusFalse, async (req, res) => {
    const shopId = idOf(req, 'user_id');
    const subCategory = idOf(req, 'sub_category');
    const { day, rows } = shopId && subCategory ? await todayDigitTickets(shopId, subCategory) : { day: '', rows: [] };
    if (!rows.length)
        return sendLegacy(res, { status: false, message: 'No tickets found' });
    const tickets = {};
    let count = 0;
    let amount = legacyMoney(0);
    let winning = legacyMoney(0);
    for (const r of rows) {
        const key = `${r.start} - ${r.end}`;
        (tickets[key] ??= []).push({
            game_id: String(r.game_id),
            start_time: r.start,
            end_time: r.end,
            selected_position: String(r.position),
            number: String(r.number),
            '3d_id': str(r.price_id_3d),
            '4d_id': str(r.price_id_4d),
            total_count: String(Number(r.total_count)),
            total_amount: legacyMoney(r.total_amount).toFixed(2),
            total_winning: legacyMoney(r.total_winning).toFixed(2),
        });
        count += Number(r.total_count);
        amount = amount.plus(legacyMoney(r.total_amount));
        winning = winning.plus(legacyMoney(r.total_winning));
    }
    sendLegacy(res, {
        status: 1,
        message: 'Tickets fetched sucessfully',
        user_id: String(shopId),
        draw_date: dmy(day),
        sub_category: str(rows[0].sub_category),
        total_count: count,
        // the app reads these as Int
        total_amount: Math.round(amount.toNumber()),
        total_winning: Math.round(winning.toNumber()),
        tickets,
    });
});
// 20. get_kubera_today_tickets (form: user_id)
legacyShopRouter.all('/get_kubera_today_tickets', statusFalse, async (req, res) => {
    const shopId = idOf(req, 'user_id');
    const rows = shopId ? await todayKuberaTickets(shopId) : [];
    if (!rows.length)
        return sendLegacy(res, { status: false, message: 'No tickets found' });
    const byDate = new Map();
    for (const r of rows) {
        const group = byDate.get(r.date) ?? {
            date: r.date,
            total_count: 0,
            total_amount: 0,
            total_winning: 0,
            tickets: {},
        };
        (group.tickets[`${r.game_start_time} - ${r.game_end_time}`] ??= []).push(r);
        group.total_count += Number(r.total_count);
        group.total_amount += Number(r.total_amount);
        group.total_winning += Number(r.total_winning);
        byDate.set(r.date, group);
    }
    sendLegacy(res, {
        status: true,
        message: 'Kubera tickets fetched successfully!',
        results: [...byDate.values()].map((g) => ({
            ...g,
            total_amount: Math.round(g.total_amount),
            total_winning: Math.round(g.total_winning),
        })),
    });
});
legacyShopRouter.use(legacyErrorHandler);
//# sourceMappingURL=shop.legacy.js.map