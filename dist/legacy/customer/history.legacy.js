import { Router } from 'express';
import { legacyMoney } from '../../common/money.js';
import { sendLegacy } from '../../common/response.js';
import { addDays, currentTime, normalizeTime, today } from '../../common/time.js';
import { env } from '../../config/env.js';
import { categoriesRepository } from '../../db/repositories/catalogue.repository.js';
import { notificationsRepository, supportRepository } from '../../db/repositories/engagement.repository.js';
import { historyRepository } from '../../db/repositories/history.repository.js';
import { usersRepository } from '../../db/repositories/identity.repository.js';
import { digitResultsRepository } from '../../db/repositories/results.repository.js';
import { digitLinesRepository } from '../../db/repositories/tickets.repository.js';
import { logActivity } from '../../logging/activity.js';
import { phpLooseEquals } from '../../modules/results/settlement-engine.js';
/**
 * PHP Auth controller: ticket history, results, notifications, support.
 * Responses reproduce PHP, including its display quirks (documented in
 * docs/PHP_VS_NODE_CHANGES.md §6). PHP printed whole floats as "13.0";
 * Node prints 13 — the same number for every JSON parser.
 */
export const legacyHistoryRouter = Router();
const field = (req, name) => {
    const value = req.body?.[name] ?? req.query[name];
    return value === undefined || value === null ? '' : String(value).trim();
};
const num = (value) => legacyMoney(value).toNumber();
/** PHP json_encode of an array that stayed empty is `[]`, otherwise an object keyed by position. */
const objectOrList = (map) => (Object.keys(map).length ? map : []);
async function loadTicket(req) {
    const userId = field(req, 'user_id');
    const ticketId = field(req, 'ticket_id');
    const lines = Number(userId) && Number(ticketId)
        ? await digitLinesRepository.listByUserAndDraw(Number(userId), Number(ticketId))
        : [];
    const result = lines.length ? await digitResultsRepository.findByDraw(Number(ticketId)) : undefined;
    return { userId, ticketId, lines, drawnNo: result?.winning_numbers ?? null };
}
// ---------------------------------------------------------------------------
// PHP get_my_lotteries
// ---------------------------------------------------------------------------
legacyHistoryRouter.all('/get_my_lotteries', async (req, res) => {
    const userId = Number(field(req, 'user_id'));
    if (!field(req, 'user_id'))
        return sendLegacy(res, { status: 0, message: 'User ID is required' });
    const draws = userId ? await historyRepository.myDigitDraws(userId) : [];
    if (!draws.length)
        return sendLegacy(res, []);
    sendLegacy(res, {
        status: 1,
        message: 'Success',
        data: draws.map((d) => {
            const { sub_category_name: subName, ticket_id: ticketId, ...game } = d;
            return {
                categoryName: game.category === '1' ? '3 Digit' : game.category === '2' ? 'State Lottery' : 'Unknown',
                category_id: game.category,
                subcategory_id: game.sub_category,
                subcategoryName: subName ?? 'Unknown',
                ticket_id: String(ticketId),
                game: Object.fromEntries(Object.entries(game).map(([k, v]) => [k, v === null ? null : String(v)])),
            };
        }),
    });
});
// ---------------------------------------------------------------------------
// PHP get_my_digits_lotteries_new (Volley) — 1D/2D/3D only, total = count x winning_amount
// ---------------------------------------------------------------------------
legacyHistoryRouter.all('/get_my_digits_lotteries_new', async (req, res) => {
    const { userId, lines, drawnNo } = await loadTicket(req);
    if (!lines.length)
        return sendLegacy(res, { status: false, message: 'No selections found' });
    const one = {};
    const two = {};
    const three = [];
    for (const l of lines) {
        const entry = { number: l.number, count: l.count, amount: num(l.amount), winning_amount: num(l.winning_amount) };
        if (l.game_type === '3D')
            three.push(entry);
        else if (l.game_type === '2D')
            (two[l.selected_position] ??= []).push(entry);
        else if (l.game_type === '1D')
            (one[l.selected_position] ??= []).push(entry);
    }
    const prizeSelections = { Numbers: { '1D': objectOrList(one), '2D': objectOrList(two), '3D': three } };
    if (drawnNo === null) {
        return sendLegacy(res, {
            userId,
            drawnNo: null,
            prizeSelections,
            result: { message: 'No draw result available yet.', '1D': null, '2D': null, '3D': null, grandTotal: 0 },
        });
    }
    const d = drawnNo.split('');
    const n = d.length;
    const targets1 = { A: d[n - 3] ?? '', B: d[n - 2] ?? '', C: d[n - 1] ?? '' };
    const targets2 = {
        AB: `${d[n - 3] ?? ''}${d[n - 2] ?? ''}`,
        BC: `${d[n - 2] ?? ''}${d[n - 1] ?? ''}`,
        AC: `${d[n - 3] ?? ''}${d[n - 1] ?? ''}`,
    };
    let grandTotal = 0;
    const section = (groups, targets) => {
        const out = {
            matchedNumbers: [],
            prizeCalculation: [],
            totalAmountWon: 0,
            position: null,
        };
        let positions = '';
        for (const [pos, entries] of Object.entries(groups)) {
            if (!(pos in targets))
                continue;
            for (const e of entries) {
                const matched = phpLooseEquals(e.number, targets[pos]);
                const total = matched ? e.count * e.winning_amount : 0; // PHP multiplies by count twice (display quirk)
                out.prizeCalculation.push({
                    number: e.number,
                    count: e.count,
                    ticket_amount: e.amount,
                    winning_amount: e.winning_amount,
                    total,
                    matched,
                });
                if (matched) {
                    out.matchedNumbers.push(e.number);
                    out.totalAmountWon += total;
                    grandTotal += total;
                    positions += pos;
                }
            }
        }
        out.position = positions || null;
        return out;
    };
    const r1 = section(one, targets1);
    const r2 = section(two, targets2);
    const last3 = `${d[n - 3] ?? ''}${d[n - 2] ?? ''}${d[n - 1] ?? ''}`;
    const r3 = { matchedNumbers: [], prizeCalculation: [], totalAmountWon: 0 };
    for (const e of three) {
        const matched = phpLooseEquals(e.number, last3);
        const total = matched ? e.count * e.winning_amount : 0;
        r3.prizeCalculation.push({
            number: e.number,
            count: e.count,
            ticket_amount: e.amount,
            winning_amount: e.winning_amount,
            total,
            matched,
        });
        if (matched) {
            r3.matchedNumbers.push(e.number);
            r3.totalAmountWon += total;
            grandTotal += total;
        }
    }
    sendLegacy(res, {
        userId,
        drawnNo,
        prizeSelections,
        result: {
            '1D': {
                matchedNumbers: r1.matchedNumbers,
                prizeCalculation: r1.prizeCalculation,
                totalAmountWon: r1.totalAmountWon,
                position: r1.position,
            },
            '2D': {
                matchedNumbers: r2.matchedNumbers,
                prizeCalculation: r2.prizeCalculation,
                totalAmountWon: r2.totalAmountWon,
                position: r2.position,
            },
            '3D': r3,
            grandTotal,
        },
    });
});
// ---------------------------------------------------------------------------
// PHP get_my_digits_lotteries_last (Retrofit) — 1D/2D/3D/4D with tier names
// ---------------------------------------------------------------------------
legacyHistoryRouter.all('/get_my_digits_lotteries_last', async (req, res) => {
    const { userId, lines, drawnNo } = await loadTicket(req);
    if (!lines.length)
        return sendLegacy(res, { status: false, message: 'No selections found' });
    const groups = {
        '1D': {},
        '2D': {},
        '3D': [],
        '4D': [],
    };
    for (const l of lines) {
        // PHP: amount / count (customer lines store the unit price, so this divides it again — display quirk)
        const entry = {
            number: l.number,
            count: l.count,
            price: l.count ? num(l.amount) / l.count : 0,
            winning_amount: num(l.winning_amount),
        };
        if (l.game_type === '1D' || l.game_type === '2D')
            (groups[l.game_type][l.selected_position] ??= []).push(entry);
        else if (l.game_type === '3D' || l.game_type === '4D')
            groups[l.game_type].push(entry);
    }
    const prizeSelections = {
        Numbers: {
            '1D': objectOrList(groups['1D']),
            '2D': objectOrList(groups['2D']),
            '3D': groups['3D'],
            '4D': groups['4D'],
        },
    };
    const empty = { matchedNumbers: [], prizeCalculation: [], totalAmountWon: 0 };
    if (drawnNo === null) {
        return sendLegacy(res, {
            userId,
            drawnNo: null,
            prizeSelections,
            result: {
                '1D': { ...empty, position: null },
                '2D': { ...empty, position: null },
                '3D': empty,
                '4D': empty,
                grandTotal: 0,
            },
        });
    }
    const [, A = '', B = '', C = ''] = drawnNo.split(''); // PHP uses characters 1..3 of the number
    let grandTotal = 0;
    const flat = (key, targets, label, onlyMatched) => {
        const out = {
            matchedNumbers: [],
            prizeCalculation: [],
            totalAmountWon: 0,
            position: null,
        };
        let positions = '';
        for (const [pos, entries] of Object.entries(groups[key])) {
            if (!(pos in targets))
                continue;
            for (const e of entries) {
                const matched = phpLooseEquals(e.number, targets[pos]);
                const total = matched ? e.winning_amount : 0;
                if (!onlyMatched || matched) {
                    out.prizeCalculation.push(key === '1D'
                        ? { number: e.number, count: e.count, price: e.price, [label]: e.winning_amount, matched, total }
                        : {
                            number: e.number,
                            count: e.count,
                            price: e.price,
                            [label]: e.winning_amount,
                            matched,
                            matchedPosition: pos,
                            total,
                        });
                }
                if (matched) {
                    out.matchedNumbers.push(e.number);
                    out.totalAmountWon += total;
                    grandTotal += total;
                    positions += pos;
                }
            }
        }
        out.position = positions || null;
        return out;
    };
    const tiered = (entries, tiers) => {
        const out = { matchedNumbers: [], prizeCalculation: [], totalAmountWon: 0 };
        for (const e of entries) {
            const tier = tiers.find(([, test]) => test(e.number))?.[0];
            if (!tier)
                continue;
            const total = e.count * e.winning_amount; // PHP multiplies by count twice (display quirk)
            out.matchedNumbers.push(e.number);
            out.prizeCalculation.push({
                number: e.number,
                count: e.count,
                price: e.price,
                winningAmount: e.winning_amount,
                matchedPosition: tier,
                total,
            });
            out.totalAmountWon += total;
            grandTotal += total;
        }
        return out;
    };
    const r1 = flat('1D', { A, B, C }, 'winning1D', false);
    const r2 = flat('2D', { AB: A + B, AC: A + C, BC: B + C }, 'winning2D', true);
    const eq = phpLooseEquals;
    const r3 = tiered(groups['3D'], [
        ['ABC', (x) => eq(x, drawnNo.slice(-3))],
        ['BC', (x) => eq(x.slice(-2), drawnNo.slice(-2))],
        ['C', (x) => eq(x.slice(-1), drawnNo.slice(-1))],
    ]);
    const r4 = tiered(groups['4D'], [
        ['ABCD', (x) => eq(x, drawnNo)],
        ['BCD', (x) => eq(x.slice(-3), drawnNo.slice(-3))],
        ['CD', (x) => eq(x.slice(-2), drawnNo.slice(-2))],
        ['D', (x) => eq(x.slice(-1), drawnNo.slice(-1))],
    ]);
    sendLegacy(res, {
        userId,
        drawnNo,
        prizeSelections,
        result: {
            '1D': {
                matchedNumbers: r1.matchedNumbers,
                prizeCalculation: r1.prizeCalculation,
                totalAmountWon: r1.totalAmountWon,
                position: r1.position,
            },
            '2D': {
                matchedNumbers: r2.matchedNumbers,
                prizeCalculation: r2.prizeCalculation,
                totalAmountWon: r2.totalAmountWon,
                position: r2.position,
            },
            '3D': r3,
            '4D': r4,
            grandTotal,
        },
    });
});
// ---------------------------------------------------------------------------
// PHP get_my_state_lotteries2 (state lottery, dormant)
// ---------------------------------------------------------------------------
legacyHistoryRouter.all('/get_my_state_lotteries2', async (req, res) => {
    const { userId, ticketId, lines, drawnNo } = await loadTicket(req);
    if (!lines.length)
        return sendLegacy(res, { status: false, message: 'No selections found' });
    const types = ['1D', '2D', '3D', '4D'];
    const selections = { '1D': {}, '2D': {}, '3D': {}, '4D': {} };
    for (const l of lines) {
        if (types.includes(l.selected_position)) {
            (selections[l.selected_position][l.number] ??= []).push(String(l.amount));
        }
    }
    const prizeSelections = {
        Numbers: Object.fromEntries(types.map((t) => [t, objectOrList(selections[t])])),
    };
    if (drawnNo === null) {
        return sendLegacy(res, {
            status: true,
            message: 'No draw result found yet',
            userId,
            ticketId,
            drawnNo: null,
            prizeSelections,
            result: null,
        });
    }
    let grandTotal = 0;
    const result = {};
    types.forEach((type, index) => {
        const out = { matchedNumbers: [], prizeCalculation: [], totalAmountWon: 0 };
        for (const [number, amounts] of Object.entries(selections[type])) {
            if (!phpLooseEquals(number, drawnNo.slice(-(index + 1))))
                continue;
            for (const amount of amounts) {
                const total = num(amount) * 2;
                out.matchedNumbers.push(number);
                out.prizeCalculation.push({ number, originalPrize: amount, multipliedPrize: total });
                out.totalAmountWon += total;
                grandTotal += total;
            }
        }
        result[type] = out;
    });
    result.grandTotal = grandTotal;
    sendLegacy(res, { status: true, userId, ticketId, drawnNo, prizeSelections, result });
});
// ---------------------------------------------------------------------------
// Kubera history (PHP get_kubera_*_tickets)
// ---------------------------------------------------------------------------
const groupByDate = (rows, status) => {
    const groups = new Map();
    for (const row of rows) {
        const shaped = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === null ? null : String(v)]));
        if (status)
            shaped.status = status;
        (groups.get(row.date) ?? groups.set(row.date, []).get(row.date)).push(shaped);
    }
    return [...groups].map(([date, data]) => ({ date, data }));
};
legacyHistoryRouter.all('/get_kubera_current_tickets', async (req, res) => {
    const userId = Number(field(req, 'user_id')) || 0;
    const now = currentTime();
    const day = today();
    const rollover = normalizeTime(env.KUBERA_ROLLOVER_TIME);
    // PHP: before 09:00 and after 19:40 it looks for a draw spanning 09:00-10:00, which never exists.
    const rows = now >= rollover
        ? await historyRepository.kuberaCurrent(userId, {
            date: addDays(day, 1),
            startMax: '09:00:00',
            endMin: '10:00:00',
        })
        : now <= '08:59:59'
            ? await historyRepository.kuberaCurrent(userId, { date: day, startMax: '09:00:00', endMin: '10:00:00' })
            : await historyRepository.kuberaCurrent(userId, { date: day, now });
    if (!rows.length)
        return sendLegacy(res, { status: false, message: 'No tickets Found!' });
    sendLegacy(res, {
        status: true,
        message: 'Kubera tickets fetched successfully!',
        results: groupByDate(rows, 'Pending'),
    });
});
legacyHistoryRouter.all('/get_kubera_all_tickets', async (req, res) => {
    const rows = await historyRepository.kuberaAll(Number(field(req, 'user_id')) || 0, today(), currentTime());
    if (!rows.length)
        return sendLegacy(res, { status: false, message: 'No tickets Found!' });
    sendLegacy(res, { status: true, message: 'Kubera tickets fetched successfully!', results: groupByDate(rows) });
});
legacyHistoryRouter.all('/get_kubera_winning_tickets', async (req, res) => {
    const rows = await historyRepository.kuberaWinning(Number(field(req, 'user_id')) || 0, today(), currentTime());
    if (!rows.length)
        return sendLegacy(res, { status: false, message: 'No winnig tickets Found!' });
    sendLegacy(res, { status: true, message: 'Kubera tickets fetched successfully!', results: groupByDate(rows, 'Won') });
});
legacyHistoryRouter.all('/get_kubera_today_tickets', async (req, res) => {
    const rows = await historyRepository.kuberaToday(Number(field(req, 'user_id')) || 0, today(), currentTime());
    if (!rows.length)
        return sendLegacy(res, { status: false, message: 'No tickets Found!' });
    const byDate = new Map();
    for (const row of rows) {
        const group = byDate.get(row.date) ??
            byDate.set(row.date, { date: row.date, total_count: 0, total_amount: 0, tickets: {} }).get(row.date);
        (group.tickets[`${row.game_start_time} - ${row.game_end_time}`] ??= []).push(row);
        group.total_count += num(row.total_count);
        group.total_amount += num(row.total_amount);
    }
    sendLegacy(res, { status: true, message: 'Kubera tickets fetched successfully!', results: [...byDate.values()] });
});
// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------
legacyHistoryRouter.all('/get_draw_results_by_date', async (req, res) => {
    const date = field(req, 'date');
    if (!date)
        return sendLegacy(res, { status: false, message: 'Date is required' });
    const rows = /^\d{4}-\d{2}-\d{2}$/.test(date) ? await digitResultsRepository.listByDate(date) : [];
    if (!rows.length)
        return sendLegacy(res, { status: false, message: 'No results found for the given date', data: [] });
    sendLegacy(res, { status: true, message: 'Results fetched successfully', data: rows });
});
for (const [path, table, withName] of [
    ['/getResultHistory', 'digits_game_result_history', false],
    ['/getStateLotteryResultHistory', 'state_lottery_result_history', true],
]) {
    legacyHistoryRouter.all(path, async (req, res) => {
        const id = field(req, 'subcategory_id');
        if (!id || id === '0')
            return sendLegacy(res, { status: '0', message: 'Subcategory ID is required' });
        const category = Number(id) ? await categoriesRepository.findById(Number(id)) : undefined;
        if (!category)
            return sendLegacy(res, { status: '0', message: 'Invalid subcategory ID' });
        // PHP reads tables that were never filled, so this is "No result history found" in practice.
        const rows = (await historyRepository.legacyResultHistory(table, id));
        if (!rows.length)
            return sendLegacy(res, { status: '0', message: 'No result history found' });
        sendLegacy(res, {
            status: '1',
            message: 'Result history fetched successfully',
            ...(withName ? { subcategory_name: category.sub_category } : {}),
            result_history_list: rows.map((r) => ({
                id: String(r.id),
                title: category.sub_category,
                time: r.time,
                firstPriceNo: r.firstPriceNo,
            })),
        });
    });
}
// ---------------------------------------------------------------------------
// Notifications and support
// ---------------------------------------------------------------------------
legacyHistoryRouter.all('/getNotification', async (req, res) => {
    const userId = Number(field(req, 'user_id'));
    if (!field(req, 'user_id'))
        return sendLegacy(res, { status: '0', message: 'User ID is required' });
    const rows = userId ? await notificationsRepository.listUnread(userId) : [];
    if (!rows.length)
        return sendLegacy(res, { status: '0', message: 'No  notifications found' });
    sendLegacy(res, {
        status: '1',
        message: 'Unread notifications retrieved successfully',
        // PHP had no ORDER BY (insertion order) and returned every column as a string.
        data: [...rows]
            .reverse()
            .map((n) => Object.fromEntries(Object.entries(n).map(([k, v]) => [k, v === null ? null : String(v)]))),
    });
});
legacyHistoryRouter.all('/get_notification_count', async (req, res) => {
    const userId = Number(field(req, 'user_id'));
    if (!field(req, 'user_id'))
        return sendLegacy(res, { status: '0', message: 'User ID is required' });
    sendLegacy(res, {
        status: '1',
        notification_count: String(userId ? await notificationsRepository.countUnread(userId) : 0),
    });
});
// The app calls this with GET ?user_id=…; PHP only read the POST body, so it never worked (fixed).
legacyHistoryRouter.all('/markNotificationsasread', async (req, res) => {
    const userId = Number(field(req, 'user_id'));
    if (!field(req, 'user_id'))
        return sendLegacy(res, { status: '0', message: 'User ID is required' });
    if (userId)
        await notificationsRepository.markAllRead(userId);
    sendLegacy(res, { status: '1', message: 'Notifications marked as read' });
});
legacyHistoryRouter.all('/submit_support_request', async (req, res) => {
    const userId = Number(field(req, 'user_id'));
    const message = field(req, 'message');
    if (!field(req, 'user_id') || !message)
        return sendLegacy(res, { status: '0', message: 'User ID and message are required' });
    if (!userId || !(await usersRepository.findById(userId)))
        return sendLegacy(res, { status: '0', message: 'User not found' });
    await supportRepository.create(userId, message.slice(0, 5000));
    logActivity({
        action: 'support.request',
        actor: { type: 'customer', id: userId },
        details: { length: message.length },
    });
    sendLegacy(res, { status: '1', message: 'Successfully Logged in' }); // PHP's success message, kept for the app
});
//# sourceMappingURL=history.legacy.js.map