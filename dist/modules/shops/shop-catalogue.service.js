import { notFound } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { addDays, currentDateTime, today } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { bookingWindow } from '../catalogue/digit-games.service.js';
import { kuberaBookingWindow } from '../catalogue/kubera-games.service.js';
import { loadDigitPricing } from '../orders/digit-pricing.js';
import { resolveShopTicketPrice } from './shop-pricing.service.js';
export async function listShopDigitDraws() {
    const day = today();
    const nowAt = currentDateTime();
    const subCategories = (await db('3d_lottery')
        .where('agent_id', 0)
        .distinct('category')
        .pluck('category'));
    if (!subCategories.length)
        return [];
    const draws = await db('lotterygames')
        .whereIn('sub_category', subCategories.map(String))
        .where('category', '1')
        .whereBetween('draw_date', [day, addDays(day, 1)]);
    const names = new Map((await db('ticket_category').whereIn('id', subCategories.map(Number)).select('id', 'sub_category')).map((c) => [String(c.id), c.sub_category]));
    const best = new Map();
    for (const draw of draws) {
        const window = bookingWindow({ drawDate: draw.draw_date, startTime: draw.start_time, endTime: draw.end_time });
        if (!(nowAt >= window.opensAt && nowAt < window.closesAt))
            continue;
        const current = best.get(String(draw.sub_category));
        if (!current ||
            window.closesAt < current.closesAt ||
            (window.closesAt === current.closesAt && draw.id < current.draw.id)) {
            best.set(String(draw.sub_category), {
                draw,
                lottery: names.get(String(draw.sub_category)) ?? null,
                closesAt: window.closesAt,
            });
        }
    }
    return [...best.values()].sort((a, b) => Number(a.draw.sub_category) - Number(b.draw.sub_category));
}
/** Prices and prizes of one digit draw for shops (PHP get_digitgame_details of the shop app). */
export async function shopDigitGameDetails(drawId, shopId) {
    const draw = await db('lotterygames').where('id', drawId).first();
    if (!draw || String(draw.category) !== '1')
        throw notFound('No valid games found');
    const pricing = await loadDigitPricing(String(draw.sub_category), 0);
    const table = pricing.adminTable;
    if (!table)
        throw notFound('No valid games found');
    const category = await db('ticket_category').where('id', Number(draw.sub_category)).first();
    const [oneD, twoD, threeD, fourD] = await Promise.all([
        resolveShopTicketPrice(shopId, Number(draw.sub_category), '1D', 0, legacyMoney(table['1D_price'])),
        resolveShopTicketPrice(shopId, Number(draw.sub_category), '2D', 0, legacyMoney(table['2D_price'])),
        Promise.all([...pricing.sellable3d.values()].map(async (r) => ({
            row: r,
            price: await resolveShopTicketPrice(shopId, Number(draw.sub_category), '3D', r.id, legacyMoney(r.ticket_price)),
        }))),
        Promise.all([...pricing.sellable4d.values()].map(async (r) => ({
            row: r,
            price: await resolveShopTicketPrice(shopId, Number(draw.sub_category), '4D', r.id, legacyMoney(r.ticket_price)),
        }))),
    ]);
    return {
        draw,
        lottery: category?.sub_category ?? null,
        oneD: { ticketPrice: oneD.toFixed(2), winAmount: String(table['1D_amount'] ?? '0') },
        twoD: { ticketPrice: twoD.toFixed(2), winAmount: String(table['2D_amount'] ?? '0') },
        threeD: threeD.map(({ row: r, price }) => ({
            priceId: r.id,
            name: r.type_name,
            ticketPrice: price.toFixed(2),
            winAmounts: {
                C: String(r.win_amount_c ?? '0'),
                BC: String(r.win_amount_bc ?? '0'),
                ABC: String(r.win_amount_abc ?? '0'),
            },
        })),
        fourD: fourD.map(({ row: r, price }) => ({
            priceId: r.id,
            name: r.type_name,
            ticketPrice: price.toFixed(2),
            winAmounts: {
                D: String(r.win_amount_d ?? '0'),
                CD: String(r.win_amount_cd ?? '0'),
                BCD: String(r.win_amount_bcd ?? '0'),
                ABCD: String(r.win_amount_abcd ?? '0'),
            },
        })),
    };
}
/**
 * The Kubera draw a shop can sell now: the one whose booking window is open (the same
 * window the sale checks) and that closes first. PHP's shop backend offered today's
 * draw until its END time (booking close); the customer rule (until the draw time)
 * would offer a draw for its last minutes that every sale then refuses.
 */
export async function findShopKuberaDraw(shopId) {
    const day = today();
    const nowAt = currentDateTime();
    const draws = await db('kubera_lotterygames').whereBetween('draw_date', [
        day,
        addDays(day, 1),
    ]);
    const open = draws
        .map((draw) => ({ draw, window: kuberaBookingWindow({ drawDate: draw.draw_date, endTime: draw.end_time }) }))
        .filter(({ window }) => nowAt >= window.opensAt && nowAt < window.closesAt)
        .sort((a, b) => a.window.closesAt.localeCompare(b.window.closesAt) || a.draw.id - b.draw.id);
    for (const { draw } of open) {
        const price = await db('kubera_tickets')
            .where({ category: String(draw.sub_category), agent_id: 0 })
            .orderBy('id')
            .first();
        if (price) {
            const priceAmount = await resolveShopTicketPrice(shopId, Number(draw.sub_category), 'KUBERA', 0, legacyMoney(price.price_amount));
            return { draw, priceAgentId: 0, priceAmount: priceAmount.toFixed(2), winAmount: price.win_amount };
        }
    }
    return null;
}
//# sourceMappingURL=shop-catalogue.service.js.map