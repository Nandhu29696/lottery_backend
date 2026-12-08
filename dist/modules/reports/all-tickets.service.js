import { badRequest } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { pageMeta, toOffset } from '../../common/pagination.js';
import { shopAgents, shopTicketLines, shopTicketTotals } from '../shops/shop-reports.service.js';
import { customerTickets } from './accounts-reports.service.js';
/** Deepest row the merged list reads (page × limit); narrower filters are needed beyond it. */
export const ALL_TICKETS_MAX_DEPTH = 10_000;
const text = (v) => (v === null || v === undefined ? null : String(v));
const fixed = (v) => legacyMoney(v).toFixed(2);
export async function allTickets(game, filter, page, withShops) {
    const { offset, limit } = toOffset(page);
    const depth = offset + limit;
    if (depth > ALL_TICKETS_MAX_DEPTH) {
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
    };
    const [customers, shops, shopTotals] = await Promise.all([
        customerTickets(game, filter, { page: 1, limit: depth }),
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
    const total = (customers.meta?.total ?? 0) + shops.total;
    return {
        rows: merged.slice(offset, depth),
        totals: {
            count: customers.totals.count + (shopTotals?.count ?? 0),
            sales: sales.toFixed(2),
            winnings: winnings.toFixed(2),
            balance: sales.minus(winnings).toFixed(2),
        },
        parts: {
            customers: customers.meta?.total ?? 0,
            shops: shops.total,
            shopsIncluded: includeShops,
        },
        meta: pageMeta(page, total),
    };
}
//# sourceMappingURL=all-tickets.service.js.map