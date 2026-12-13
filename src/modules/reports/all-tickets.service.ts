import { badRequest } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { pageMeta, toOffset, type Pagination } from '../../common/pagination.js';
import { shopAgents, shopTicketLines, shopTicketTotals } from '../shops/shop-reports.service.js';
import {
  customerTickets,
  lineMoney,
  type Game,
  type ReportFilter,
  type TicketStatus,
} from './accounts-reports.service.js';

/**
 * Owner 2026-12-08: one list of every ticket of a game, customers and shops
 * together, newest first, each row saying where it came from.
 *
 * Customer lines and shop lines live in different tables, so the page is built
 * by reading the newest (page × limit) rows of each, merging them by the time
 * bought and keeping the asked page. Totals and the row count add both parts.
 *
 * Shop rows are left out when the filter is about customers only (a customer
 * id, or "Admin" = customers without an agent), or when the caller may not see
 * shops. An agent filter keeps the shops assigned to that agent.
 */
export type TicketSource = 'customer' | 'shop';

export interface AllTicketRow {
  key: string;
  source: TicketSource;
  id: number;
  buyerName: string | null;
  buyerMobile: string | null;
  customerId: number | null;
  shopCode: string | null;
  billNo: string | null;
  agentName: string | null;
  agentCode: string | null;
  drawId: number;
  drawDate: string;
  drawTime: string;
  lottery: string | null;
  gameType: string | null;
  tierName: string | null;
  position: string;
  number: string;
  count: number;
  amount: string;
  /** price of one ticket */
  unitPrice: string;
  /** what the line cost: tickets × price */
  lineTotal: string;
  winnings: string;
  result: 'won' | 'lost' | 'waiting';
  boughtAt: string | null;
}

/** Deepest row the merged list reads (page × limit); narrower filters are needed beyond it. */
export const ALL_TICKETS_MAX_DEPTH = 10_000;

const text = (v: unknown) => (v === null || v === undefined ? null : String(v));
const fixed = (v: unknown) => legacyMoney(v).toFixed(2);

/** CSV downloads read at most this many rows of each part. */
export const ALL_TICKETS_CSV_ROWS = 50_000;

export async function allTickets(
  game: Game,
  filter: ReportFilter,
  page: Pagination | null,
  withShops: boolean,
  status?: TicketStatus,
) {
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

  const merged: AllTicketRow[] = [
    ...customers.rows.map((r): AllTicketRow => ({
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
      tierName: (r as { tierName?: string | null }).tierName ?? null,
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
    ...shops.rows.map((r): AllTicketRow => {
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
        result: r.result === 'not_won' ? 'lost' : (r.result as 'won' | 'waiting'),
        boughtAt: text(r.soldAt),
      };
    }),
  ];
  merged.sort(
    (a, b) =>
      (b.boughtAt ?? '').localeCompare(a.boughtAt ?? '') ||
      (a.source === b.source ? b.id - a.id : a.source === 'shop' ? -1 : 1),
  );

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
