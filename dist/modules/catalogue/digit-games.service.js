import { cache } from '../../common/cache.js';
import { DateTime } from 'luxon';
import { addDays, BUSINESS_ZONE, currentDateTime, currentTime, isTimeWithin, normalizeTime, today, } from '../../common/time.js';
import { env } from '../../config/env.js';
import { CATEGORY, categoriesRepository, pricesRepository } from '../../db/repositories/catalogue.repository.js';
import { digitDrawsRepository } from '../../db/repositories/schedule.repository.js';
async function loadCatalogue(agentId, day) {
    return cache.getOrLoad(`catalogue:digits:${agentId}:${day}`, env.CACHE_DEFAULT_TTL_SECONDS, async () => {
        const tables = await pricesRepository.listAllLotteryPrices(agentId);
        const subCategoryIds = [...new Set(tables.map((t) => Number(t.category)))].filter(Number.isFinite);
        const tableIds = tables.map((t) => t.id);
        const [draws, categories, threeD, fourD] = await Promise.all([
            digitDrawsRepository.listFromDate(subCategoryIds, day),
            Promise.all(subCategoryIds.map((id) => categoriesRepository.findById(id))),
            pricesRepository.list3dPrices(tableIds, agentId),
            pricesRepository.list4dPrices(tableIds, agentId),
        ]);
        const names = new Map(categories.filter((c) => c !== undefined).map((c) => [String(c.id), c.sub_category]));
        return { tables, draws, names, threeD, fourD };
    });
}
/** Per tier (type id), keep the first row, replaced by the agent's row — PHP "prefer agent record". */
function pickTiers(rows, agentId) {
    const byType = new Map();
    for (const row of rows) {
        if (!byType.has(row.type_id))
            byType.set(row.type_id, row);
        else if (row.agent_id === agentId)
            byType.set(row.type_id, row);
    }
    return [...byType.values()];
}
export async function listActiveDigitGames(agentId) {
    const day = today();
    const now = currentTime();
    const data = await loadCatalogue(agentId, day);
    // Last draw of today per sub-category (latest end_time), from ALL of today's draws.
    const lastToday = new Map();
    for (const draw of data.draws) {
        if (draw.draw_date !== day)
            continue;
        const current = lastToday.get(draw.sub_category);
        if (!current || normalizeTime(draw.end_time) > normalizeTime(current.end_time))
            lastToday.set(draw.sub_category, draw);
    }
    // Step 1: table × not-yet-drawn draws, ordered by draw_date, start_time (PHP ORDER BY).
    const candidates = data.tables
        .flatMap((table) => data.draws
        .filter((draw) => draw.sub_category === table.category &&
        (draw.draw_date > day || (draw.draw_date === day && normalizeTime(draw.draw_time) > now)))
        .map((draw) => ({ table, draw })))
        .sort((a, b) => a.draw.draw_date.localeCompare(b.draw.draw_date) ||
        normalizeTime(a.draw.start_time).localeCompare(normalizeTime(b.draw.start_time)) ||
        a.table.id - b.table.id ||
        a.draw.id - b.draw.id);
    // Steps 2-3: active filter and one game per sub-category.
    const chosen = new Map();
    for (const candidate of candidates) {
        const { table, draw } = candidate;
        let active = false;
        if (day < draw.draw_date) {
            const todayLast = lastToday.get(draw.sub_category);
            active = todayLast ? now > normalizeTime(todayLast.draw_time) : true;
        }
        else if (day === draw.draw_date) {
            active = isTimeWithin(now, draw.start_time, draw.draw_time);
        }
        if (!active)
            continue;
        const existing = chosen.get(table.category);
        if (!existing) {
            chosen.set(table.category, candidate);
        }
        else if (existing.table.agent_id === 0 && table.agent_id === agentId) {
            chosen.set(table.category, candidate);
        }
        else if (existing.table.agent_id === table.agent_id &&
            `${draw.draw_date} ${normalizeTime(draw.end_time)}` >
                `${existing.draw.draw_date} ${normalizeTime(existing.draw.end_time)}`) {
            chosen.set(table.category, candidate);
        }
    }
    // Step 4: prices of the chosen table.
    return [...chosen.values()].map(({ table, draw }) => toDigitGame(table, draw, data, agentId));
}
/** Games an agent can still book, paired with the best available price table. */
export async function listBookableDigitGames(agentId) {
    const day = today();
    const nowAt = currentDateTime();
    const data = await loadCatalogue(agentId, day);
    const tablesByCategory = new Map();
    for (const table of data.tables) {
        const existing = tablesByCategory.get(table.category);
        if (!existing || (existing.agent_id === 0 && table.agent_id === agentId)) {
            tablesByCategory.set(table.category, table);
        }
    }
    const chosen = new Map();
    for (const draw of data.draws) {
        if (String(draw.category) !== '1')
            continue;
        const table = tablesByCategory.get(draw.sub_category);
        if (!table)
            continue;
        const window = bookingWindow({ drawDate: draw.draw_date, startTime: draw.start_time, endTime: draw.end_time });
        if (nowAt < window.opensAt || nowAt >= window.closesAt)
            continue;
        const existing = chosen.get(draw.sub_category);
        if (!existing ||
            window.closesAt < existing.closesAt ||
            (window.closesAt === existing.closesAt && draw.id < existing.draw.id)) {
            chosen.set(draw.sub_category, { table, draw, closesAt: window.closesAt });
        }
    }
    return [...chosen.values()]
        .sort((a, b) => Number(a.draw.sub_category) - Number(b.draw.sub_category))
        .map(({ table, draw }) => toDigitGame(table, draw, data, agentId));
}
function toDigitGame(table, draw, data, agentId) {
    const categoryId = Number(table.category);
    const threeD = pickTiers(data.threeD.filter((p) => String(p.lottery_id) === String(table.id) && p.type_category_id === categoryId), agentId);
    const fourD = pickTiers(data.fourD.filter((p) => String(p.lottery_id) === String(table.id) && p.type_category_id === categoryId), agentId);
    return {
        drawId: draw.id,
        priceTableId: table.id,
        priceTableAgentId: table.agent_id,
        subCategoryId: table.category,
        name: data.names.get(table.category) ?? null,
        drawDate: draw.draw_date,
        startTime: draw.start_time,
        endTime: draw.end_time,
        drawTime: draw.draw_time,
        oneD: { ticketPrice: table['1D_price'], winAmount: table['1D_amount'] },
        twoD: { ticketPrice: table['2D_price'], winAmount: table['2D_amount'] },
        threeD: threeD.map((p) => ({
            priceId: p.id,
            name: p.type_label,
            ticketPrice: p.ticket_price,
            winAmounts: { C: p.win_amount_c, BC: p.win_amount_bc, ABC: p.win_amount_abc },
        })),
        fourD: fourD.map((p) => ({
            priceId: p.id,
            name: p.type_label,
            ticketPrice: p.ticket_price,
            winAmounts: { D: p.win_amount_d, CD: p.win_amount_cd, BCD: p.win_amount_bcd, ABCD: p.win_amount_abcd },
        })),
    };
}
/** True when the catalogue has any price table at all (distinguishes PHP's two "not found" messages). */
export async function hasDigitPriceTables(agentId) {
    return (await loadCatalogue(agentId, today())).tables.length > 0;
}
/** Whether any draw row matched step 1 (PHP: "No Digit Games found" when none). */
export async function hasUpcomingDigitDraws(agentId) {
    const day = today();
    const now = currentTime();
    const data = await loadCatalogue(agentId, day);
    const categories = new Set(data.tables.map((t) => t.category));
    return data.draws.some((d) => categories.has(d.sub_category) &&
        (d.draw_date > day || (d.draw_date === day && normalizeTime(d.draw_time) > now)));
}
/**
 * Draws offered for booking in a sub-category:
 *   (draw_date > today AND start_time < now) OR (draw_date = today AND end_time >= now)
 */
export async function listDigitDrawTimings(subCategoryId) {
    const day = today();
    const now = currentTime();
    const draws = await digitDrawsRepository.listFromDate([subCategoryId], day);
    return draws
        .filter((d) => (d.draw_date > day && normalizeTime(d.start_time) < now) ||
        (d.draw_date === day && normalizeTime(d.end_time) >= now))
        .sort((a, b) => a.id - b.id)
        .map((d) => ({
        drawId: d.id,
        category: d.category,
        drawDate: d.draw_date,
        startTime: d.start_time,
        endTime: d.end_time,
        drawTime: d.draw_time,
    }));
}
/**
 * When booking for a draw opens and closes (IST datetimes). Templates with
 * start_time >= end_time open the evening before the draw date (the cron
 * creates those draws for the next day).
 */
export function bookingWindow(draw) {
    const start = normalizeTime(draw.startTime);
    const end = normalizeTime(draw.endTime);
    const opensOn = start >= end ? addDays(draw.drawDate, -1) : draw.drawDate;
    return { opensAt: `${opensOn} ${start}`, closesAt: `${draw.drawDate} ${end}` };
}
export const DIGIT_CATEGORY = CATEGORY.DIGITS;
/** drawnNo used by the apps and stored on ticket lines: draw id + ddMMyyyy of `day` + start HHmm (PHP format). */
export function drawNumber(drawId, startTime, day) {
    const dmy = DateTime.fromISO(day, { zone: BUSINESS_ZONE }).toFormat('ddMMyyyy');
    return `${drawId}${dmy}${startTime.slice(0, 2)}${startTime.slice(3, 5)}`;
}
//# sourceMappingURL=digit-games.service.js.map