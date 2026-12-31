import { randomUUID } from 'node:crypto';
import { AppError, notFound } from '../../common/errors.js';
import { legacyMoney, type Money } from '../../common/money.js';
import { currentDateTime, dateTimeIn } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import {
  digitResultsRepository,
  kuberaResultsRepository,
  type KuberaNumbers,
} from '../../db/repositories/results.repository.js';
import type { Principal } from '../auth/tokens.service.js';
import { drawSalesSoFar } from '../exposure/exposure.service.js';
import { planShopLines, previewShopLines } from '../shops/shop-settlement.js';
import { allTickets, type AllTicketRow } from '../reports/all-tickets.service.js';
import { drawSource, precheckResultSource, valueOf } from './result-source.service.js';
import { assertCanDeclare, previewLineWinnings, previewResult, type DrawKind } from './results.service.js';

/**
 * APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md §4 (R1): a result is published in two steps.
 *
 * 1. Check: every rule the publish will apply is run now (draw time passed, no result yet,
 *    result source and official reference or the recorded random number), and the payout
 *    is worked out for customers and shops. The answer has a check id.
 * 2. Publish: the declare / correct call sends that check id. It must be for the same draw,
 *    number and action, unused, at most RESULT_CHECK_VALID_MINUTES old, and no ticket may
 *    have been added since — otherwise the person checks again and sees the new figures.
 *
 * The check only shows and records; it never chooses or changes the number.
 */

export const RESULT_CHECK_VALID_MINUTES = 10;

export type CheckAction = 'declare' | 'correct';

async function ticketLines(kind: DrawKind, drawId: number) {
  const [customer, shop] = await Promise.all([
    kind === 'digits'
      ? db('digits_prizeselection').where('ticket_id', drawId).count({ n: '*' }).first()
      : db('kubera_prizeselection').where('game_id', String(drawId)).count({ n: '*' }).first(),
    db(kind === 'digits' ? 'api_shop_digit_lines' : 'api_shop_kubera_lines')
      .where('draw_id', drawId)
      .count({ n: '*' })
      .first(),
  ]);
  return Number(customer?.n ?? 0) + Number(shop?.n ?? 0);
}

/**
 * "What if this number wins" (owner 2026-12-08): the payout figures of a number at any
 * time, before the draw too. Read-only: nothing is recorded and no rule of the publish
 * is run (draw time, result source, official reference), so it can never be used to
 * declare — declaring still needs the check above.
 */
export async function whatIfResult(kind: DrawKind, drawId: number, value: string | KuberaNumbers) {
  const stored = valueOf(kind, value as string | Record<string, string>);
  const [payout, shop, lines, sold] = await Promise.all([
    previewResult(kind, drawId, value),
    previewShopLines(kind, drawId, kind === 'digits' ? (value as string) : stored, db),
    ticketLines(kind, drawId),
    drawSalesSoFar(kind, drawId),
  ]);
  const totalPayout = legacyMoney(payout.totalWinnings).plus(legacyMoney(shop.shopWinnings));
  return {
    ...payout,
    ticketLines: lines,
    shops: { totalWinnings: shop.shopWinnings, winningLines: shop.shopWinningLines, largestLine: shop.largestShopLine },
    totalPayout: totalPayout.toFixed(2),
    // owner 2026-12-09: the draw's sales so far and what share of them this number would pay
    sales: {
      customers: sold.customers.toFixed(2),
      shops: sold.shops.toFixed(2),
      total: sold.total.toFixed(2),
      tickets: sold.tickets,
    },
    payoutPercent: sold.total.gt(0) ? Number(totalPayout.div(sold.total).times(100).toFixed(1)) : null,
    leftAfterPayout: sold.total.minus(totalPayout).toFixed(2),
  };
}

/** One agent's share of a "who would win" list (agentName null = customers / shops without an agent). */
export interface WouldWinAgent {
  key: string;
  agentName: string | null;
  agentCode: string | null;
  customers: number;
  shops: number;
  lines: number;
  tickets: number;
  /** owner 2026-12-13: what was paid for these winning tickets */
  purchased: string;
  /** owner 2026-12-31: everything they bought in this draw, winning or not */
  drawPurchased: string;
  amount: string;
}

/** One shop's share of a "who would win" list. */
export interface WouldWinShop {
  key: string;
  shopCode: string | null;
  shopName: string | null;
  agentName: string | null;
  agentCode: string | null;
  lines: number;
  tickets: number;
  /** owner 2026-12-13: what was paid for these winning tickets */
  purchased: string;
  /** owner 2026-12-31: everything they bought in this draw, winning or not */
  drawPurchased: string;
  amount: string;
}

/** One customer's share of a "who would win" list. */
export interface WouldWinCustomer {
  key: string;
  customerId: number | null;
  name: string | null;
  mobile: string | null;
  agentName: string | null;
  agentCode: string | null;
  lines: number;
  tickets: number;
  purchased: string;
  drawPurchased: string;
  amount: string;
}

const agentKey = (r: AllTicketRow) => r.agentCode ?? r.agentName ?? '';
const shopKey = (r: AllTicketRow) => String(r.shopCode ?? r.buyerName ?? r.key);
const customerKey = (r: AllTicketRow) => String(r.customerId ?? r.buyerMobile ?? r.key);

const dayOf = (v: unknown) => {
  if (v instanceof Date) {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return String(v).slice(0, 10);
};

/**
 * Owner 2026-12-12 ("if we are checking preview results — which agents and shops get a chance
 * to win"): who WOULD win if this number won — every winning ticket line (customer with the
 * agent, or shop with code, bill and agent), totals per agent and per shop. Read-only, at any
 * time (before the draw too); the same settlement plans as a declaration. Shop tickets are
 * included only for staff who may see shops, as in the winners list.
 */
export async function whoWouldWin(kind: DrawKind, drawId: number, value: string | KuberaNumbers, withShops: boolean) {
  const draw = (await db(kind === 'digits' ? 'lotterygames' : 'kubera_lotterygames')
    .where('id', drawId)
    .first('draw_date')) as { draw_date: unknown } | undefined;
  if (!draw) throw notFound('Draw not found');
  const day = dayOf(draw.draw_date);
  const stored = valueOf(kind, value as string | Record<string, string>);
  const [customerWins, shopWins, tickets] = await Promise.all([
    previewLineWinnings(kind, drawId, value),
    withShops ? planShopLines(db, kind, drawId, kind === 'digits' ? (value as string) : stored) : new Map(),
    allTickets(kind, { from: day, to: day, drawId }, null, withShops),
  ]);
  // line ids may come back as text (BIGINT columns): match them as numbers
  const byId = (m: Map<unknown, Money>) => new Map([...m].map(([id, v]) => [Number(id), v] as const));
  const wins = { customer: byId(customerWins), shop: byId(shopWins) };
  const rows: AllTicketRow[] = [];
  // owner 2026-12-31: what each agent, shop and customer bought in the whole draw
  const bought = {
    agent: new Map<string, Money>(),
    shop: new Map<string, Money>(),
    customer: new Map<string, Money>(),
  };
  const addTo = (m: Map<string, Money>, key: string, r: AllTicketRow) =>
    m.set(key, (m.get(key) ?? legacyMoney(0)).plus(legacyMoney(r.lineTotal)));
  const boughtBy = (m: Map<string, Money>, key: string) => (m.get(key) ?? legacyMoney(0)).toFixed(2);
  for (const r of tickets.rows) {
    addTo(bought.agent, agentKey(r), r);
    if (r.source === 'shop') addTo(bought.shop, shopKey(r), r);
    else addTo(bought.customer, customerKey(r), r);
    const win = wins[r.source].get(Number(r.id));
    if (win && legacyMoney(win).gt(0)) rows.push({ ...r, winnings: legacyMoney(win).toFixed(2), result: 'won' });
  }
  rows.sort((a, b) => legacyMoney(b.winnings).comparedTo(legacyMoney(a.winnings)) || a.key.localeCompare(b.key));

  const agents = new Map<
    string,
    WouldWinAgent & { people: Set<string>; shopSet: Set<string>; total: Money; paid: Money }
  >();
  const shops = new Map<string, WouldWinShop & { total: Money; paid: Money }>();
  const customers = new Map<string, WouldWinCustomer & { total: Money; paid: Money }>();
  for (const r of rows) {
    const key = agentKey(r);
    const a = agents.get(key) ?? {
      key: key || 'none',
      agentName: r.agentName,
      agentCode: r.agentCode,
      customers: 0,
      shops: 0,
      lines: 0,
      tickets: 0,
      purchased: '0.00',
      drawPurchased: boughtBy(bought.agent, key),
      amount: '0.00',
      people: new Set<string>(),
      shopSet: new Set<string>(),
      total: legacyMoney(0),
      paid: legacyMoney(0),
    };
    a.lines += 1;
    a.tickets += r.count;
    a.total = a.total.plus(legacyMoney(r.winnings));
    a.paid = a.paid.plus(legacyMoney(r.lineTotal));
    if (r.source === 'customer') a.people.add(String(r.customerId ?? r.buyerMobile ?? r.key));
    else a.shopSet.add(String(r.shopCode ?? r.key));
    agents.set(key, a);
    if (r.source === 'shop') {
      const sk = shopKey(r);
      const sh = shops.get(sk) ?? {
        key: sk,
        shopCode: r.shopCode,
        shopName: r.buyerName,
        agentName: r.agentName,
        agentCode: r.agentCode,
        lines: 0,
        tickets: 0,
        purchased: '0.00',
        drawPurchased: boughtBy(bought.shop, sk),
        amount: '0.00',
        total: legacyMoney(0),
        paid: legacyMoney(0),
      };
      sh.lines += 1;
      sh.tickets += r.count;
      sh.total = sh.total.plus(legacyMoney(r.winnings));
      sh.paid = sh.paid.plus(legacyMoney(r.lineTotal));
      shops.set(sk, sh);
    } else {
      const ck = customerKey(r);
      const c = customers.get(ck) ?? {
        key: ck,
        customerId: r.customerId,
        name: r.buyerName,
        mobile: r.buyerMobile,
        agentName: r.agentName,
        agentCode: r.agentCode,
        lines: 0,
        tickets: 0,
        purchased: '0.00',
        drawPurchased: boughtBy(bought.customer, ck),
        amount: '0.00',
        total: legacyMoney(0),
        paid: legacyMoney(0),
      };
      c.lines += 1;
      c.tickets += r.count;
      c.total = c.total.plus(legacyMoney(r.winnings));
      c.paid = c.paid.plus(legacyMoney(r.lineTotal));
      customers.set(ck, c);
    }
  }
  const byAmount = (a: { total: Money }, b: { total: Money }) => b.total.comparedTo(a.total);
  const byAgent: WouldWinAgent[] = [...agents.values()]
    .sort(byAmount)
    .map(({ people, shopSet, total, paid, ...a }) => ({
      ...a,
      customers: people.size,
      shops: shopSet.size,
      purchased: paid.toFixed(2),
      amount: total.toFixed(2),
    }));
  const byShop: WouldWinShop[] = [...shops.values()].sort(byAmount).map(({ total, paid, ...sh }) => ({
    ...sh,
    purchased: paid.toFixed(2),
    amount: total.toFixed(2),
  }));
  const byCustomer: WouldWinCustomer[] = [...customers.values()].sort(byAmount).map(({ total, paid, ...c }) => ({
    ...c,
    purchased: paid.toFixed(2),
    amount: total.toFixed(2),
  }));
  const drawPaidOf = (list: { drawPurchased: string }[]) =>
    list.reduce((m, x) => m.plus(legacyMoney(x.drawPurchased)), legacyMoney(0)).toFixed(2);
  const customerRows = rows.filter((r) => r.source === 'customer');
  const shopRows = rows.filter((r) => r.source === 'shop');
  const amountOf = (list: AllTicketRow[]) =>
    list.reduce((m, r) => m.plus(legacyMoney(r.winnings)), legacyMoney(0)).toFixed(2);
  const paidOf = (list: AllTicketRow[]) =>
    list.reduce((m, r) => m.plus(legacyMoney(r.lineTotal)), legacyMoney(0)).toFixed(2);
  return {
    drawId,
    value: stored,
    shopsIncluded: withShops,
    customers: {
      lines: customerRows.length,
      people: new Set(customerRows.map((r) => String(r.customerId ?? r.key))).size,
      purchased: paidOf(customerRows),
      drawPurchased: drawPaidOf(byCustomer),
      amount: amountOf(customerRows),
    },
    shops: {
      lines: shopRows.length,
      shops: byShop.length,
      purchased: paidOf(shopRows),
      drawPurchased: drawPaidOf(byShop),
      amount: amountOf(shopRows),
    },
    byAgent,
    byCustomer,
    byShop,
    rows,
  };
}

export async function checkResult(
  kind: DrawKind,
  drawId: number,
  value: string | KuberaNumbers,
  action: CheckAction,
  actor: Principal,
  officialReference?: string,
) {
  const stored = valueOf(kind, value as string | Record<string, string>);
  if (action === 'declare') {
    await assertCanDeclare(kind, drawId);
  } else {
    const existing =
      kind === 'digits'
        ? await digitResultsRepository.findByDraw(drawId)
        : await kuberaResultsRepository.findByDraw(drawId);
    if (!existing) throw notFound('No result declared for this draw');
  }
  await precheckResultSource(kind, drawId, stored, officialReference, action === 'correct' ? actor : undefined);

  const [payout, shop, source, lines] = await Promise.all([
    previewResult(kind, drawId, value),
    previewShopLines(kind, drawId, kind === 'digits' ? (value as string) : stored, db),
    drawSource(kind, drawId),
    ticketLines(kind, drawId),
  ]);
  const summary = {
    drawId,
    drawAt: payout.drawAt,
    action,
    value: stored,
    source: source.source,
    officialReference: officialReference?.trim() || null,
    ticketLines: lines,
    customers: {
      totalWinnings: payout.totalWinnings,
      agentCommission: payout.totalAgentCommission,
      netToCustomers: payout.netToCustomers,
      winningLines: payout.winningLines,
      winningCustomers: payout.winningUsers,
      largestWin: payout.largestWin,
    },
    shops: { totalWinnings: shop.shopWinnings, winningLines: shop.shopWinningLines, largestLine: shop.largestShopLine },
    totalPayout: legacyMoney(payout.totalWinnings).plus(legacyMoney(shop.shopWinnings)).toFixed(2),
  };
  const id = randomUUID();
  await db('api_result_checks').insert({
    id,
    draw_kind: kind,
    draw_id: drawId,
    value: stored,
    action,
    ticket_lines: lines,
    summary_json: JSON.stringify(summary),
    created_by_type: actor.type,
    created_by_id: String(actor.id),
    created_at: currentDateTime(),
  });
  return { checkId: id, validUntil: dateTimeIn(RESULT_CHECK_VALID_MINUTES * 60), ...summary };
}

const stale = (message: string) => new AppError(409, 'RESULT_CHECK_STALE', message);

/**
 * Publish step: takes the check (once) or refuses. Returns a function that gives the
 * check back if the publish then fails, so the person can retry with it.
 */
export async function takeResultCheck(
  kind: DrawKind,
  drawId: number,
  value: string | KuberaNumbers,
  action: CheckAction,
  checkId: string | undefined,
): Promise<() => Promise<void>> {
  if (!env.RESULT_PRECHECK_REQUIRED) return async () => {};
  if (!checkId) {
    throw new AppError(422, 'RESULT_CHECK_REQUIRED', 'Check the result before publishing it', [
      { path: 'checkId', message: 'Run the check first and send its checkId' },
    ]);
  }
  const check = await db('api_result_checks').where('id', checkId).first();
  const stored = valueOf(kind, value as string | Record<string, string>);
  if (!check || check.draw_kind !== kind || Number(check.draw_id) !== drawId || check.action !== action) {
    throw stale('This check is for another draw or action; check again');
  }
  if (check.value !== stored) throw stale('The number differs from the one checked; check again');
  if (String(check.created_at) < dateTimeIn(-RESULT_CHECK_VALID_MINUTES * 60)) {
    throw stale(`The check is older than ${RESULT_CHECK_VALID_MINUTES} minutes; check again`);
  }
  if (Number(check.ticket_lines) !== (await ticketLines(kind, drawId))) {
    throw stale('Tickets changed since the check; check again to see the new payout');
  }
  const taken = await db('api_result_checks')
    .where('id', checkId)
    .whereNull('used_at')
    .update({ used_at: currentDateTime() });
  if (!taken) throw stale('This check was already used; check again');
  return async () => {
    await db('api_result_checks').where('id', checkId).update({ used_at: null });
  };
}
