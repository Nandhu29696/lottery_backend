import { AppError, notFound } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
const SOURCE = {
    digits: { lines: 'digits_prizeselection', drawKey: 'ticket_id', draws: 'lotterygames', results: 'draw_results' },
    kubera: {
        lines: 'kubera_prizeselection',
        drawKey: 'game_id',
        draws: 'kubera_lotterygames',
        results: 'kubera_draw_results',
    },
};
/** Digit lines store the unit price (amount × count); Kubera lines the line total. */
const LINE_SALES = { digits: 'd.amount * d.count', kubera: 'd.amount' };
/** Plan P4: shop tickets of the same draws (amount = line total). Counted with customer tickets. */
const SHOP_LINES = { digits: 'api_shop_digit_lines', kubera: 'api_shop_kubera_lines' };
async function shopSales(exec, kind, drawIds) {
    if (!drawIds.length)
        return { s: legacyMoney(0), n: 0 };
    const row = (await exec(SHOP_LINES[kind])
        .whereIn('draw_id', drawIds)
        .select(db.raw('COALESCE(SUM(amount), 0) AS s'), db.raw('COALESCE(SUM(count), 0) AS n'))
        .first());
    return { s: legacyMoney(row?.s), n: Number(row?.n ?? 0) };
}
export const selectionKey = (game, position, number) => `${game}|${position}|${number}`;
/** Top prizes the way settlement pays them: admin 1D / 2D / Kubera prizes, each tier's own ABC / ABCD prize. */
async function prizesFor(exec, kind, subCategory, ids3d, ids4d) {
    const prizes = {
        oneD: legacyMoney(0),
        twoD: legacyMoney(0),
        kubera: legacyMoney(0),
        tier3d: new Map(),
        tier4d: new Map(),
    };
    if (kind === 'kubera') {
        const row = await exec('kubera_tickets')
            .where({ category: String(subCategory), agent_id: 0 })
            .orderBy('id')
            .first();
        prizes.kubera = legacyMoney(row?.win_amount);
        return prizes;
    }
    const admin = await exec('3d_lottery')
        .where({ category: String(subCategory), agent_id: 0 })
        .orderBy('id')
        .first();
    prizes.oneD = legacyMoney(admin?.['1D_amount']);
    prizes.twoD = legacyMoney(admin?.['2D_amount']);
    const [rows3d, rows4d] = await Promise.all([
        ids3d.length ? exec('3d_price_selections').whereIn('id', ids3d).select('id', 'win_amount_abc') : [],
        ids4d.length ? exec('4d_price_selections').whereIn('id', ids4d).select('id', 'win_amount_abcd') : [],
    ]);
    for (const r of rows3d)
        prizes.tier3d.set(r.id, legacyMoney(r.win_amount_abc));
    for (const r of rows4d)
        prizes.tier4d.set(r.id, legacyMoney(r.win_amount_abcd));
    return prizes;
}
function topPrize(line, prizes) {
    switch (line.game) {
        case '1D':
            return prizes.oneD;
        case '2D':
            return prizes.twoD;
        case '3D':
            return prizes.tier3d.get(Number(line.priceId3d)) ?? legacyMoney(0);
        case '4D':
            return prizes.tier4d.get(Number(line.priceId4d)) ?? legacyMoney(0);
        default:
            return prizes.kubera;
    }
}
/** Lines of a draw, grouped by game, position, number (and tier for 3D / 4D). */
async function soldLines(exec, kind, drawId, keys) {
    const src = SOURCE[kind];
    const query = exec(`${src.lines} as d`)
        .where(`d.${src.drawKey}`, kind === 'digits' ? drawId : String(drawId))
        .select('d.selected_position as position', 'd.number', db.raw('SUM(d.count) AS count'))
        .groupBy('d.selected_position', 'd.number');
    if (kind === 'digits') {
        query
            .select('d.game_type as game', 'd.3d_id as id3', 'd.4d_id as id4')
            .groupBy('d.game_type', 'd.3d_id', 'd.4d_id');
    }
    const rows = (await query);
    const shopQuery = exec(`${SHOP_LINES[kind]} as d`)
        .where('d.draw_id', drawId)
        .select('d.position', 'd.number', db.raw('SUM(d.count) AS count'))
        .groupBy('d.position', 'd.number');
    if (kind === 'digits') {
        shopQuery
            .select('d.game_type as game', 'd.price_id_3d as id3', 'd.price_id_4d as id4')
            .groupBy('d.game_type', 'd.price_id_3d', 'd.price_id_4d');
    }
    rows.push(...(await shopQuery));
    return rows
        .map((r) => ({
        game: kind === 'kubera' ? 'KUBERA' : String(r.game),
        position: r.position,
        number: String(r.number),
        count: Number(r.count),
        priceId3d: r.id3 ?? null,
        priceId4d: r.id4 ?? null,
    }))
        .filter((l) => !keys || keys.has(selectionKey(l.game, l.position, l.number)));
}
/** Expected sales of a draw: the average of the lottery's recent declared draws (0 without history). */
async function expectedSales(exec, kind, subCategory, beforeDrawId) {
    const src = SOURCE[kind];
    const recent = (await exec(`${src.draws} as l`)
        .where('l.sub_category', String(subCategory))
        .where('l.id', '<>', beforeDrawId)
        .whereExists(exec(`${src.results} as r`).select(db.raw('1')).whereRaw('r.game_name = CAST(l.id AS CHAR)'))
        .orderBy('l.draw_date', 'desc')
        .orderBy('l.id', 'desc')
        .limit(env.EXPOSURE_HISTORY_DRAWS)
        .pluck('l.id'));
    if (!recent.length)
        return { average: legacyMoney(0), draws: 0 };
    const total = (await exec(`${src.lines} as d`)
        .whereIn(`d.${src.drawKey}`, kind === 'digits' ? recent : recent.map(String))
        .select(db.raw(`COALESCE(SUM(${LINE_SALES[kind]}), 0) AS s`))
        .first());
    const shop = await shopSales(exec, kind, recent);
    return { average: legacyMoney(total?.s).plus(shop.s).div(recent.length), draws: recent.length };
}
async function capFor(exec, kind, draw) {
    const expected = await expectedSales(exec, kind, draw.sub_category, draw.id);
    const share = expected.average.times(env.EXPOSURE_CAP_PERCENT).div(100);
    const floor = legacyMoney(env.EXPOSURE_CAP_MIN);
    return { cap: share.gt(floor) ? share : floor, expected };
}
/** Liability per selection of the given lines. */
function liabilities(lines, prizes) {
    const byKey = new Map();
    for (const line of lines) {
        const key = selectionKey(line.game, line.position, line.number);
        const prize = topPrize(line, prizes);
        const entry = byKey.get(key) ?? { line, count: 0, liability: legacyMoney(0), prize };
        entry.count += line.count;
        entry.liability = entry.liability.plus(prize.times(line.count));
        if (prize.gt(entry.prize))
            entry.prize = prize;
        byKey.set(key, entry);
    }
    return byKey;
}
/**
 * What a draw has sold so far, customers and shops (owner 2026-12-09, for the what-if
 * check): customer digit lines are price × tickets, Kubera and shop lines their total.
 */
export async function drawSalesSoFar(kind, drawId) {
    const src = SOURCE[kind];
    const sold = (await db(`${src.lines} as d`)
        .where(`d.${src.drawKey}`, kind === 'digits' ? drawId : String(drawId))
        .select(db.raw(`COALESCE(SUM(${LINE_SALES[kind]}), 0) AS s`), db.raw('COALESCE(SUM(d.count), 0) AS n'))
        .first());
    const shop = await shopSales(db, kind, [drawId]);
    const customers = legacyMoney(sold?.s);
    return { customers, shops: shop.s, total: customers.plus(shop.s), tickets: Number(sold?.n ?? 0) + shop.n };
}
/** The exposure report of one draw: cap, sales so far and the numbers that cost most. */
export async function drawExposure(kind, drawId, limit = 50) {
    const src = SOURCE[kind];
    const draw = await db(src.draws).where('id', drawId).first();
    if (!draw)
        throw notFound('Draw not found');
    const lines = await soldLines(db, kind, drawId);
    const prizes = await prizesFor(db, kind, draw.sub_category, [...new Set(lines.map((l) => Number(l.priceId3d)).filter(Boolean))], [...new Set(lines.map((l) => Number(l.priceId4d)).filter(Boolean))]);
    const { cap, expected } = await capFor(db, kind, draw);
    const sold = (await db(`${src.lines} as d`)
        .where(`d.${src.drawKey}`, kind === 'digits' ? drawId : String(drawId))
        .select(db.raw(`COALESCE(SUM(${LINE_SALES[kind]}), 0) AS s`), db.raw('COALESCE(SUM(d.count), 0) AS n'))
        .first());
    const shopSold = await shopSales(db, kind, [drawId]);
    const rows = [...liabilities(lines, prizes).values()]
        .sort((a, b) => Number(b.liability.minus(a.liability)))
        .map((e) => ({
        game: e.line.game,
        position: e.line.position,
        number: e.line.number,
        tickets: e.count,
        topPrize: e.prize.toFixed(2),
        liability: e.liability.toFixed(2),
        percentOfCap: cap.gt(0) ? Number(e.liability.div(cap).times(100).toFixed(1)) : null,
        overCap: e.liability.gt(cap),
    }));
    return {
        kind,
        drawId,
        mode: env.EXPOSURE_LIMIT_MODE,
        cap: cap.toFixed(2),
        capPercent: env.EXPOSURE_CAP_PERCENT,
        capMinimum: legacyMoney(env.EXPOSURE_CAP_MIN).toFixed(2),
        expectedSales: expected.average.toFixed(2),
        historyDraws: expected.draws,
        salesSoFar: legacyMoney(sold?.s).plus(shopSold.s).toFixed(2),
        ticketsSoFar: Number(sold?.n ?? 0) + shopSold.n,
        shopSalesSoFar: shopSold.s.toFixed(2),
        numbersOverCap: rows.filter((r) => r.overCap).length,
        rows: rows.slice(0, limit),
    };
}
/**
 * Purchase check (EXPOSURE_LIMIT_MODE=enforce), inside the purchase transaction: locks
 * the draw row so purchases of one draw are checked one after another, then refuses
 * the order when any of its numbers would go over the cap (nothing is sold or charged).
 */
export async function assertWithinExposure(trx, kind, draw, newLines) {
    if (env.EXPOSURE_LIMIT_MODE !== 'enforce' || !newLines.length)
        return;
    await trx(SOURCE[kind].draws).where('id', draw.id).forUpdate().first();
    const keys = new Set(newLines.map((l) => selectionKey(l.game, l.position, l.number)));
    const existing = await soldLines(trx, kind, draw.id, keys);
    const all = [...existing, ...newLines];
    const prizes = await prizesFor(trx, kind, draw.sub_category, [...new Set(all.map((l) => Number(l.priceId3d)).filter(Boolean))], [...new Set(all.map((l) => Number(l.priceId4d)).filter(Boolean))]);
    const { cap } = await capFor(trx, kind, draw);
    const before = liabilities(existing, prizes);
    const after = liabilities(all, prizes);
    const over = [...after.entries()]
        .filter(([, e]) => e.liability.gt(cap))
        .map(([key, e]) => {
        const already = before.get(key)?.liability ?? legacyMoney(0);
        const room = cap.minus(already);
        const more = e.prize.gt(0) && room.gt(0) ? Math.floor(Number(room.div(e.prize))) : 0;
        return {
            game: e.line.game,
            position: e.line.position,
            number: e.line.number,
            ticketsStillAvailable: more,
            message: `${e.line.game} ${e.line.position} ${e.line.number}: ${more ? `only ${more} more ticket${more === 1 ? '' : 's'} can be sold for this draw` : 'sold out for this draw'}`,
        };
    });
    if (over.length) {
        throw new AppError(409, 'NUMBER_LIMIT_REACHED', over.length === 1 ? over[0].message : `${over.length} numbers have reached their limit for this draw`, over);
    }
}
//# sourceMappingURL=exposure.service.js.map