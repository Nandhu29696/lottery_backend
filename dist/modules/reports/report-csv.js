import { legacyMoney } from '../../common/money.js';
import { db } from '../../db/knex.js';
import { toCsv } from './reports.service.js';
const file = (title, header, rows) => ({
    fileName: `${title.replace(/[\\/:*?"<>|\r\n]+/g, '_')}.csv`,
    csv: toCsv([title], [header, ...rows]),
});
/** YYYY-MM-DD → DD-MM-YYYY (PHP DATE_FORMAT '%d-%m-%Y'). */
export function phpDate(value) {
    if (!value)
        return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : value;
}
/** HH:MM[:SS] → hh:mm AM/PM (PHP DATE_FORMAT '%h:%i %p'). */
export function phpTime(value) {
    if (!value)
        return '';
    const m = /^(\d{1,2}):(\d{2})/.exec(value);
    if (!m)
        return value;
    const hour = Number(m[1]);
    return `${String(hour % 12 || 12).padStart(2, '0')}:${m[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}
/** The agent / customer chosen in the filter, as PHP put it in the title ("All" when none). */
export async function filterLabel(filter) {
    if (filter.userId) {
        const user = (await db('users').where('id', filter.userId).first('user_name'));
        return user?.user_name?.trim() || `Customer ${filter.userId}`;
    }
    if (filter.agentId === 0)
        return 'Admin';
    if (filter.agentId) {
        const agent = (await db('agents').where('id', filter.agentId).first('name'));
        return agent?.name?.trim() || `Agent ${filter.agentId}`;
    }
    return 'All';
}
const figures = (f) => [f.count, f.sales, f.winnings, f.balance];
function sum(rows) {
    let count = 0;
    let sales = legacyMoney(0);
    let winnings = legacyMoney(0);
    for (const r of rows) {
        count += r.count;
        sales = sales.plus(legacyMoney(r.sales));
        winnings = winnings.plus(legacyMoney(r.winnings));
    }
    return { count, sales: sales.toFixed(2), winnings: winnings.toFixed(2), balance: sales.minus(winnings).toFixed(2) };
}
const parts = (list) => (list ?? []);
/** Name of a breakdown part: the game type and 3D / 4D tier (or 1D / 2D), or the Kubera position. */
const partCells = (game, p) => game === 'digits' ? [p.gameType ?? '', p.tierName ?? p.gameType ?? ''] : ['Kubera', p.position ?? ''];
/** PHP shop_tickets / shop_kubera_tickets ("Digits_Tickets_…" / "Kubera_Tickets_…"). */
export function ticketsCsv(game, label, filter, rows) {
    const digits = game === 'digits';
    return file(`${digits ? 'Digits' : 'Kubera'}_Tickets_${label}_${filter.from} to ${filter.to}`, [
        'S. No',
        'Sub Category',
        'Draw Date',
        'Game ID',
        'Start Time',
        'End Time',
        'Draw Time',
        'Selected Position',
        ...(digits ? ['Type Name'] : []),
        'Number',
        'Count',
        'Price',
        'Amount',
        'Winning Amount',
    ], rows.map((r, i) => [
        i + 1,
        r.category,
        phpDate(r.drawDate),
        r.drawId,
        phpTime(r.startTime),
        phpTime(r.endTime),
        phpTime(r.drawTime),
        r.position,
        // PHP: 1D / 2D, or the 3D / 4D type name
        ...(digits ? [r.tierName ?? r.gameType ?? ''] : []),
        r.number,
        r.count,
        // PHP: amount / count, "-" when nothing was counted
        r.count ? legacyMoney(r.sales).div(r.count).toFixed(2) : '-',
        r.sales,
        r.winnings,
    ]));
}
// ---------------------------------------------------------------- History
/** PHP shop_digit_history / shop_kubera_history ("Digit_History_…" / "Kubera_History_…"). */
export function historyCsv(game, label, filter, rows) {
    return file(`${game === 'digits' ? 'Digit' : 'Kubera'}_History_${label}_${filter.from} to ${filter.to}`, ['S. No', 'Agent Name', 'Total Count', 'Total Sales Amount', 'Total Winning Amount'], rows.map((r, i) => [i + 1, r.agentName, r.count, r.sales, r.winnings]));
}
/** Per customer the row names the customer (its agentName is the customer's agent); per agent, the agent. */
const groupName = (r) => r.userId !== undefined ? (r.customerName ?? `Customer ${r.userId}`) : (r.agentName ?? '');
/** PHP shop_payments ("Payments_<agent or user>_<from>_to_<to>"); Total Sales = sales of all games. */
export function paymentsCsv(label, filter, rows) {
    return file(`Payments_${label}_${filter.from}_to_${filter.to}`, ['S. No', 'Agent/User Name', 'Total Sales', 'Count', 'Sales Amount', 'Winning Amount', 'Balance'], rows.map((r, i) => [i + 1, groupName(r), r.allGamesSales, r.count, r.sales, r.winnings, r.balance]));
}
/** PHP shop_accounts ("Accounts_<from>_to_<to>"): each group, its parts, TOTAL, blank, GRAND TOTAL. */
export function accountsCsv(game, view, filter, rows) {
    const body = [];
    rows.forEach((r, i) => {
        body.push([i + 1, groupName(r), '', ...figures(r)]);
        const list = parts(r.breakdown);
        if (list.length) {
            for (const p of list)
                body.push(['', ...partCells(game, p), ...figures(p)]);
            body.push(['', 'TOTAL', '', ...figures(sum(list))]);
        }
        body.push([]);
    });
    body.push(['', 'GRAND TOTAL', '', ...figures(sum(rows))]);
    return file(`Accounts_${filter.from}_to_${filter.to}`, [
        'S. No',
        view === 'customer' ? 'User Name' : 'Agent Name',
        'Type Name',
        'Count',
        'Sales Amount',
        'Winning Amount',
        'Balance',
    ], body);
}
// ---------------------------------------------------------------- Bidding (results screens)
/** The lottery name of a draw (ticket_category.sub_category). */
export async function lotteryName(subCategoryId) {
    const row = (await db('ticket_category').where('id', subCategoryId).first('sub_category'));
    return row?.sub_category?.trim() || 'Unknown_Subcategory';
}
const biddingFileName = (lottery, drawDate, drawTime) => `bidding_${lottery.toLowerCase().replace(/ /g, '_')}_${drawDate}_${drawTime.replace(/:/g, '-')}.csv`;
/** PHP put a tab before dates, numbers and counts so Excel keeps them as typed ("05" stays "05"). */
const tab = (value) => `\t${value}`;
const byNumber = (a, b) => Number(a) - Number(b) || a.localeCompare(b);
/**
 * PHP download_bidding_csv: the lottery, draw date and time, then one board per 1D position
 * (A, B, C) and 2D position (AB, BC, AC) that has tickets, and one per 3D / 4D type, each
 * "Number, Count". Customer and shop tickets are counted together (as on the screen).
 */
export function digitBiddingCsv(lottery, draw, lines) {
    const out = [['Draw Date', tab(draw.drawDate)], ['Draw Time', phpTime(draw.drawTime)], []];
    const board = (title, heading, rows) => {
        if (!rows.size)
            return;
        out.push([title], ['Number', heading]);
        for (const n of [...rows.keys()].sort(byNumber))
            out.push([tab(n), tab(rows.get(n))]);
        out.push([]);
    };
    const add = (map, number, count) => map.set(number, (map.get(number) ?? 0) + count);
    for (const [len, positions] of [
        [1, ['A', 'B', 'C']],
        [2, ['AB', 'BC', 'AC']],
    ]) {
        for (const pos of positions) {
            const rows = new Map();
            for (const l of lines)
                if (l.number.length === len && l.position === pos)
                    add(rows, l.number, l.count);
            board(`${len}D - ${pos} Board`, 'Count', rows);
        }
    }
    for (const [len, game, positions] of [
        [3, '3D', 'ABC'],
        [4, '4D', 'ABCD'],
    ]) {
        const tiers = new Map();
        for (const l of lines) {
            if (l.number.length !== len)
                continue;
            const key = l.typeId ?? 0;
            const tier = tiers.get(key) ?? { name: l.typeName ?? 'UNKNOWN', rows: new Map() };
            add(tier.rows, l.number, l.count);
            tiers.set(key, tier);
        }
        for (const tier of tiers.values())
            board(`${game} - ${tier.name} (${positions})`, `${positions}-Count`, tier.rows);
    }
    return {
        fileName: biddingFileName(lottery, draw.drawDate, draw.drawTime),
        csv: toCsv(['Subcategory', lottery], out),
    };
}
/** PHP download_kubera_bidding_csv: the lottery, draw date and time, then S.No, Number, Selected Position, Count. */
export function kuberaBiddingCsv(lottery, draw, lines) {
    const sorted = [...lines].sort((a, b) => byNumber(a.number, b.number) || a.position.localeCompare(b.position));
    return {
        fileName: biddingFileName(lottery, draw.drawDate, draw.drawTime),
        csv: toCsv(['Subcategory', lottery], [
            ['Draw Date', draw.drawDate],
            ['Draw Time', phpTime(draw.drawTime)],
            [],
            ['Kubera'],
            ['S.No', 'Number', 'Selected Position', 'Count'],
            ...sorted.map((l, i) => [i + 1, l.number, l.position, l.count]),
        ]),
    };
}
/**
 * PHP game_wise_report ("Game_wise_report_…": one line per lottery and draw time) and,
 * with the breakdown, game_wise_accounts ("Game_wise_accounts_…": each line followed by
 * its Game Type / Type Name parts, TOTAL, blank, and GRAND TOTAL at the end).
 */
export function gameWiseCsv(game, label, filter, rows, breakdown) {
    const header = ['S. No', 'Sub Category', 'Draw Time', 'Count', 'Sales Amount', 'Winning Amount', 'Balance'];
    if (!breakdown) {
        return file(`Game_wise_report_${label}_${filter.from}_to_${filter.to}`, header, rows.map((r, i) => [i + 1, r.category, phpTime(r.drawTime), ...figures(r)]));
    }
    const body = [];
    rows.forEach((r, i) => {
        body.push([i + 1, r.category, phpTime(r.drawTime), ...figures(r)]);
        const list = parts(r.breakdown);
        if (list.length) {
            body.push(['', 'Game Type', 'Type Name', 'Count', 'Sales Amount', 'Winning Amount', 'Balance']);
            for (const p of list)
                body.push(['', ...partCells(game, p), ...figures(p)]);
            body.push(['', 'TOTAL', '', ...figures(sum(list))]);
        }
        body.push([]);
    });
    body.push(['', 'GRAND TOTAL', '', ...figures(sum(rows))]);
    return file(`Game_wise_accounts_${label}_${filter.from}_to_${filter.to}`, header, body);
}
//# sourceMappingURL=report-csv.js.map