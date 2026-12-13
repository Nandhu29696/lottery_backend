import { badRequest } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { pageMeta, toOffset } from '../../common/pagination.js';
import { shopAgents, shopTicketLines, shopTicketTotals } from '../shops/shop-reports.service.js';
import { customerTickets, lineMoney, } from './accounts-reports.service.js';
/** Deepest row the merged list reads (page × limit); narrower filters are needed beyond it. */
export const ALL_TICKETS_MAX_DEPTH = 10_000;
const text = (v) => (v === null || v === undefined ? null : String(v));
const fixed = (v) => legacyMoney(v).toFixed(2);
/** CSV downloads read at most this many rows of each part. */
export const ALL_TICKETS_CSV_ROWS = 50_000;
export async function allTickets(game, filter, page, withShops, status) {
    // page null = every row (CSV), up to ALL_TICKETS_CSV_ROWS of each part
    const { offset, limit } = page ? toOffset(page) : { offset: 0, limit: ALL_TICKETS_CSV_ROWS };
    const depth = offset + limit;
    if (page && depth > ALL_TICKETS_MAX_DEPTH) {
        throw badRequest(`Only the newest ${ALL_TICKETS_MAX_DEPTH} tickets can be paged here; narrow the dates or filters`);
    }
    const includeShops = withShops && !filter.userId && filter.agentId !== 0;
    const shopFilter = {
        from: filter.from,
        to: filter.to,
        game,
        agentId: filter.agentId || undefined,
        subCategoryId: filter.subCategoryId,
        drawId: filter.drawId,
        drawTime: filter.drawTime,
        status,
    };
    const [customers, shops, shopTotals] = await Promise.all([
        customerTickets(game, filter, page ? { page: 1, limit: depth } : null, status),
        includeShops ? shopTicketLines(shopFilter, 0, depth) : Promise.resolve({ total: 0, rows: [] }),
        includeShops ? shopTicketTotals(shopFilter) : Promise.resolve(null),
    ]);
    const agents = await shopAgents([...new Set(shops.rows.map((r) => Number(r.shopId)))]);
    const merged = [
        ...customers.rows.map((r) => ({
            key: `c-${r.id}`,
            source: 'customer',
            id: r.id,
            buyerName: r.customerName,
            buyerMobile: r.customerMobile,
            customerId: r.userId,
            shopCode: null,
            billNo: null,
            agentName: r.agentName,
            agentCode: r.agentCode,
            drawId: r.drawId,
            drawDate: r.drawDate ?? '',
            drawTime: r.drawTime ?? '',
            lottery: r.category,
            gameType: r.gameType,
            tierName: r.tierName ?? null,
            position: r.position,
            number: r.number,
            count: r.count,
            amount: r.amount,
            unitPrice: r.unitPrice,
            lineTotal: r.lineTotal,
            winnings: r.winnings,
            result: r.status,
            boughtAt: r.boughtAt,
        })),
        ...shops.rows.map((r) => {
            const agent = agents.get(Number(r.shopId));
            return {
                key: `s-${String(r.id)}`,
                source: 'shop',
                id: Number(r.id),
                buyerName: text(r.shopName),
                buyerMobile: text(r.shopMobile),
                customerId: null,
                shopCode: text(r.shopCode),
                billNo: text(r.billNo),
                agentName: agent?.name ?? null,
                agentCode: agent?.code ?? null,
                drawId: Number(r.drawId),
                drawDate: text(r.drawDate) ?? '',
                drawTime: text(r.drawTime) ?? '',
                lottery: text(r.lottery)?.trim() || null,
                gameType: text(r.gameType),
                tierName: null,
                position: String(r.position),
                number: String(r.number),
                count: Number(r.count),
                amount: fixed(r.amount),
                ...lineMoney('total', legacyMoney(r.amount), Number(r.count)),
                winnings: fixed(r.winnings),
                result: r.result === 'not_won' ? 'lost' : r.result,
                boughtAt: text(r.soldAt),
            };
        }),
    ];
    merged.sort((a, b) => (b.boughtAt ?? '').localeCompare(a.boughtAt ?? '') ||
        (a.source === b.source ? b.id - a.id : a.source === 'shop' ? -1 : 1));
    const sales = legacyMoney(customers.totals.sales).plus(shopTotals?.sales ?? 0);
    const winnings = legacyMoney(customers.totals.winnings).plus(shopTotals?.winnings ?? 0);
    const customerTotal = customers.meta?.total ?? customers.rows.length;
    const total = customerTotal + shops.total;
    return {
        rows: merged.slice(offset, depth),
        totals: {
            count: customers.totals.count + (shopTotals?.count ?? 0),
            sales: sales.toFixed(2),
            winnings: winnings.toFixed(2),
            balance: sales.minus(winnings).toFixed(2),
        },
        parts: {
            customers: customerTotal,
            shops: shops.total,
            shopsIncluded: includeShops,
        },
        meta: page ? pageMeta(page, total) : undefined,
    };
}
//# sourceMappingURL=all-tickets.service.js.map