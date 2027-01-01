import type { Knex } from 'knex';
import { DateTime } from 'luxon';
import { AppError, notFound } from '../../common/errors.js';
import { legacyMoney, money, sum, type Money } from '../../common/money.js';
import { BUSINESS_ZONE, currentDateTime, today } from '../../common/time.js';
import { db } from '../../db/knex.js';
import type { KuberaLotterygamesRow, LotterygamesRow } from '../../db/schema.generated.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import { metrics } from '../../observability/metrics.js';
import { bookingWindow } from '../catalogue/digit-games.service.js';
import { kuberaBookingWindow } from '../catalogue/kubera-games.service.js';
import { assertWithinExposure } from '../exposure/exposure.service.js';
import { assertWithinNumberLimit } from '../limits/number-limits.service.js';
import { assertNumbersAllowed } from '../limits/number-rules.service.js';
import { digitUnitPrice, loadDigitPricing, type DigitType } from '../orders/digit-pricing.js';
import { loadKuberaPricing } from '../orders/kubera-pricing.js';
import { purchaseSlots } from '../orders/order.service.js';
import { requireActiveShop } from './shops.service.js';
import { resolveShopTicketPrice } from './shop-pricing.service.js';

/**
 * Plan P4 / S2 (CUSTOMER_AGENT_SHOP_PLAN.md §3): shop counters selling digit and Kubera
 * tickets to walk-in players, one bill at a time.
 *
 * Bill numbers keep PHP's format — YYMMDD + the shop's 3-character name + a 4-digit
 * serial per day (a separate series for digits and Kubera) — but are taken from an
 * atomic sequence row (the S0 import of old shop data must set today's sequences) and recorded as reserved, so two counters never get the same
 * number, and a number can be sold once.
 *
 * Every sale (fixes for SHOP_APP_COVERAGE.md SA-01…SA-06, BR-40):
 *  - the shop must be active at the moment of the sale, not only at sign-in;
 *  - the bill number must have been handed to this shop and not sold yet;
 *  - the draw must be open: digits until draw date + end time, Kubera by the date-aware
 *    window the customer app uses (PHP compared only the time of day);
 *  - every line is checked (game, position, digits, count) and priced by the server
 *    from the admin price tables; a line whose price differs from the server's is
 *    refused, so the app can never charge its own price;
 *  - the sale time is the server's clock (the app's clock is kept only for reference);
 *  - the per-number exposure limit (P3) counts shop and customer tickets together.
 *
 * Shops do not have wallets: a sale is paid in cash at the counter, so nothing is
 * debited and no customer ledger row is written. The shop's balance with the company
 * is sales − winnings (reports, S4).
 */

export type ShopGame = 'digits' | 'kubera';

export const MAX_LINES_PER_BILL = 1000;
export const MAX_COUNT_PER_LINE = 9999;

// ---------------------------------------------------------------------------
// Bill numbers
// ---------------------------------------------------------------------------

/** YYMMDD of the business day (IST). */
export const billDay = () => DateTime.fromISO(today(), { zone: BUSINESS_ZONE }).toFormat('yyMMdd');

/**
 * Hands out the next bill number of the shop for today and records it as reserved
 * (PHP generate_bill_no / generate_bill_no_kubera).
 */
export async function reserveBillNumber(shopId: number, game: ShopGame): Promise<string> {
  return withTransaction(
    async (trx) => {
      const shop = await requireActiveShop(shopId, trx);
      const day = today();
      const prefix = `${billDay()}${shop.unique_name.toUpperCase()}`;
      // one atomic statement: no read-then-lock, so parallel requests cannot deadlock or repeat a number
      await trx.raw(
        `INSERT INTO api_shop_bill_sequences (shop_id, game, day, last_serial) VALUES (?, ?, ?, LAST_INSERT_ID(1))
         ON DUPLICATE KEY UPDATE last_serial = LAST_INSERT_ID(last_serial + 1)`,
        [shopId, game, day],
      );
      const [[{ serial }]] = (await trx.raw('SELECT LAST_INSERT_ID() AS serial')) as [[{ serial: number }]];
      const billNo = `${prefix}${String(serial).padStart(4, '0')}`;
      await trx('api_shop_bills').insert({
        shop_id: shopId,
        game,
        bill_no: billNo,
        status: 'reserved',
        reserved_at: currentDateTime(),
      });
      return billNo;
    },
    { label: `shop.bill.${game}` },
  );
}

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

export interface ShopDigitLineInput {
  game: string; // 1D | 2D | 3D | 4D
  position: string;
  number: string;
  count: number;
  /** Price per ticket shown by the app; must equal the server's price. */
  unitPrice?: Money | null;
  priceId?: number | null; // 3D / 4D tier (3d_price_selections.id / 4d_price_selections.id)
}

export interface ShopKuberaLineInput {
  position: string;
  number: string;
  count: number;
  unitPrice?: Money | null;
}

const POSITIONS: Record<string, string[]> = {
  '1D': ['A', 'B', 'C'],
  '2D': ['AB', 'BC', 'AC'],
  '3D': ['ABC'],
  '4D': ['ABCD'],
};
const isDigitType = (value: string): value is DigitType => Object.prototype.hasOwnProperty.call(POSITIONS, value);
const KUBERA_POSITIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

const lineError = (index: number, message: string) =>
  new AppError(422, 'INVALID_TICKET', message, [{ path: `lines.${index}`, message }]);

function checkCount(count: number, index: number) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT_PER_LINE) {
    throw lineError(index, `Count must be a whole number from 1 to ${MAX_COUNT_PER_LINE}`);
  }
}

function checkLineCount(n: number) {
  if (!n) throw new AppError(422, 'INVALID_TICKET', 'No tickets in the bill');
  if (n > MAX_LINES_PER_BILL) {
    throw new AppError(422, 'INVALID_TICKET', `A bill can have at most ${MAX_LINES_PER_BILL} lines`);
  }
}

const priceChanged = (index: number, server: Money) =>
  new AppError(409, 'PRICE_CHANGED', `Ticket price is ₹${server.toFixed(2)}; refresh the game and try again`, [
    { path: `lines.${index}`, message: `Ticket price is ₹${server.toFixed(2)}`, serverPrice: server.toFixed(2) },
  ]);

function assertOpen(window: { opensAt: string; closesAt: string }) {
  const nowAt = currentDateTime();
  if (nowAt >= window.closesAt) throw new AppError(409, 'BOOKING_CLOSED', 'The game has ended / closed');
  if (nowAt < window.opensAt) throw new AppError(409, 'BOOKING_NOT_OPEN', 'Booking for this game has not opened yet');
}

// ---------------------------------------------------------------------------
// Bill handling inside the sale transaction
// ---------------------------------------------------------------------------

/** The lines of a sale in a fixed order, to recognise a retry of the same bill. */
const digitSignature = (
  lines: { game: string; position: string; number: string; count: number; priceId?: number | null }[],
) =>
  lines
    .map((l) => `${l.game}|${l.position}|${l.number}|${l.count}|${l.priceId ?? ''}`)
    .sort()
    .join(';');
const kuberaSignature = (lines: { position: string; number: string; count: number }[]) =>
  lines
    .map((l) => `KUBERA|${l.position}|${l.number}|${l.count}|`)
    .sort()
    .join(';');

/**
 * Retry safety: a bill already sold by this shop, for this draw, with exactly these lines
 * is a retry of the same sale (for example after a timeout). It answers with the first
 * receipt (`replayed: true`) and writes nothing. Any other request with a sold bill
 * number is refused (BILL_ALREADY_SOLD).
 */
async function replayOf(
  exec: Knex | Knex.Transaction,
  game: ShopGame,
  input: { shopId: number; drawId: number; billNo: string },
  signature: string,
): Promise<ShopReceipt | null> {
  const bill = await exec('api_shop_bills').where({ game, bill_no: input.billNo }).first();
  if (!bill || bill.shop_id !== input.shopId || bill.status !== 'sold' || bill.draw_id !== input.drawId) return null;
  const stored =
    game === 'digits'
      ? digitSignature(
          (
            (await exec('api_shop_digit_lines')
              .where('bill_id', bill.id)
              .select('game_type', 'position', 'number', 'count', 'price_id_3d', 'price_id_4d')) as {
              game_type: string;
              position: string;
              number: string;
              count: number;
              price_id_3d: number | null;
              price_id_4d: number | null;
            }[]
          ).map((l) => ({
            game: l.game_type,
            position: l.position,
            number: l.number,
            count: l.count,
            priceId: l.price_id_3d ?? l.price_id_4d,
          })),
        )
      : kuberaSignature(
          (await exec('api_shop_kubera_lines').where('bill_id', bill.id).select('position', 'number', 'count')) as {
            position: string;
            number: string;
            count: number;
          }[],
        );
  if (stored !== signature) return null;
  return {
    billNo: input.billNo,
    drawId: input.drawId,
    total: legacyMoney(bill.total).toFixed(2),
    lineCount: Number(bill.line_count),
    ticketCount: Number(bill.ticket_count),
    soldAt: String(bill.sold_at),
    replayed: true,
  };
}

async function takeBill(
  trx: Knex.Transaction,
  game: ShopGame,
  input: { shopId: number; drawId: number; billNo: string },
  signature: string,
): Promise<{ id: number } | { replay: ShopReceipt }> {
  const bill = await trx('api_shop_bills').where({ game, bill_no: input.billNo }).forUpdate().first();
  if (!bill || bill.shop_id !== input.shopId) {
    throw new AppError(409, 'BILL_UNKNOWN', 'Invalid bill number; generate a new bill and try again');
  }
  if (bill.status !== 'reserved') {
    // a parallel copy of the same request finished first
    const replay = await replayOf(trx, game, input, signature);
    if (replay) return { replay };
    throw new AppError(409, 'BILL_ALREADY_SOLD', 'This bill number has already been used', {
      billNo: input.billNo,
      total: legacyMoney(bill.total).toFixed(2),
      soldAt: bill.sold_at,
    });
  }
  return { id: bill.id as number };
}

const deviceTime = (value?: string | null) =>
  value && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) && DateTime.fromSQL(value).isValid ? value : null;

export interface ShopReceipt {
  billNo: string;
  drawId: number;
  total: string;
  lineCount: number;
  ticketCount: number;
  soldAt: string;
  /** true when this answers a retry of a bill that was already sold (nothing written) */
  replayed?: boolean;
}

async function metered<T>(game: ShopGame, work: () => Promise<T>): Promise<T> {
  try {
    const result = await purchaseSlots.run(work);
    metrics.purchases.inc({ game, surface: 'shop', result: 'success' });
    return result;
  } catch (error) {
    metrics.purchases.inc({ game, surface: 'shop', result: (error as { code?: string }).code ?? 'error' });
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Digits
// ---------------------------------------------------------------------------

export async function sellDigitBill(input: {
  shopId: number;
  drawId: number;
  billNo: string;
  lines: ShopDigitLineInput[];
  deviceTime?: string | null;
}): Promise<ShopReceipt> {
  checkLineCount(input.lines.length);
  await requireActiveShop(input.shopId);
  const draw = await db<LotterygamesRow>('lotterygames').where('id', input.drawId).first();
  if (!draw || String(draw.category) !== '1') throw notFound('Game not found');
  // a retry of a bill already sold answers with its receipt, even after booking closed
  const signature = digitSignature(
    input.lines.map((l) => ({ ...l, priceId: l.game === '3D' || l.game === '4D' ? (l.priceId ?? null) : null })),
  );
  const earlier = await replayOf(db, 'digits', input, signature);
  if (earlier) return earlier;
  assertOpen(bookingWindow({ drawDate: draw.draw_date, startTime: draw.start_time, endTime: draw.end_time }));

  const pricing = await loadDigitPricing(String(draw.sub_category), 0);
  const priced = await Promise.all(
    input.lines.map(async (line, index) => {
      if (!isDigitType(line.game)) throw lineError(index, `Unknown game type ${line.game}`);
      const positions = POSITIONS[line.game]!;
      if (!positions.includes(line.position))
        throw lineError(index, `Position ${line.position} is not valid for ${line.game}`);
      if (!/^\d+$/.test(line.number)) throw lineError(index, 'Number must contain only digits');
      if (line.number.length !== line.position.length)
        throw lineError(index, `Invalid number length for ${line.number}`);
      checkCount(line.count, index);
      const tier = line.game === '3D' || line.game === '4D' ? (line.priceId ?? null) : null;
      if ((line.game === '3D' || line.game === '4D') && tier === null)
        throw lineError(index, `${line.game} needs a price type`);
      const basePrice = digitUnitPrice(pricing, line.game, tier);
      const unit = basePrice
        ? await resolveShopTicketPrice(input.shopId, Number(draw.sub_category), line.game, tier ?? 0, basePrice)
        : null;
      if (!unit || !unit.greaterThan(0)) throw lineError(index, `${line.game} is not on sale for this game`);
      if (line.unitPrice && !line.unitPrice.equals(unit)) throw priceChanged(index, unit);
      return {
        ...line,
        priceId3d: line.game === '3D' ? tier : null,
        priceId4d: line.game === '4D' ? tier : null,
        unit,
        amount: unit.times(line.count),
      };
    }),
  );
  const total = sum(priced.map((l) => l.amount));
  const tickets = priced.reduce((n, l) => n + l.count, 0);

  const receipt = await metered('digits', () =>
    withTransaction(
      async (trx) => {
        const bill = await takeBill(trx, 'digits', input, signature);
        if ('replay' in bill) return bill.replay;
        await requireActiveShop(input.shopId, trx, true);
        // owner 2027-01-01: numbers staff blocked, or limited to a number of people
        await assertNumbersAllowed(trx, draw, priced);
        await assertWithinExposure(
          trx,
          'digits',
          draw,
          priced.map((l) => ({
            game: l.game,
            position: l.position,
            number: l.number,
            count: l.count,
            priceId3d: l.priceId3d,
            priceId4d: l.priceId4d,
          })),
        );
        // owner 2026-12-11: the most tickets one number may sell in a draw (NUMBER_LIMIT_MODE=enforce)
        await assertWithinNumberLimit(
          trx,
          draw,
          priced.map((l) => ({
            game: l.game,
            position: l.position,
            number: l.number,
            count: l.count,
            priceId3d: l.priceId3d,
            priceId4d: l.priceId4d,
          })),
        );
        const soldAt = currentDateTime();
        for (let i = 0; i < priced.length; i += 500) {
          await trx('api_shop_digit_lines').insert(
            priced.slice(i, i + 500).map((l) => ({
              bill_id: bill.id,
              shop_id: input.shopId,
              draw_id: draw.id,
              game_type: l.game,
              position: l.position,
              number: l.number,
              count: l.count,
              unit_price: l.unit.toFixed(2),
              amount: l.amount.toFixed(2),
              price_id_3d: l.priceId3d,
              price_id_4d: l.priceId4d,
              winning_amount: '0.00',
              created_at: soldAt,
            })),
          );
        }
        await trx('api_shop_bills')
          .where('id', bill.id)
          .update({
            status: 'sold',
            draw_id: draw.id,
            total: total.toFixed(2),
            line_count: priced.length,
            ticket_count: tickets,
            device_time: deviceTime(input.deviceTime),
            sold_at: soldAt,
          });
        return {
          billNo: input.billNo,
          drawId: draw.id,
          total: total.toFixed(2),
          lineCount: priced.length,
          ticketCount: tickets,
          soldAt,
        };
      },
      { label: 'shop.sale.digits' },
    ),
  );
  logActivity({
    action: 'shop.sale.digits',
    actor: { type: 'shop', id: input.shopId },
    entity: { type: 'lotterygames', id: draw.id },
    details: {
      billNo: receipt.billNo,
      total: receipt.total,
      lines: receipt.lineCount,
      tickets: receipt.ticketCount,
      replayed: Boolean(receipt.replayed),
    },
  });
  return receipt;
}

// ---------------------------------------------------------------------------
// Kubera
// ---------------------------------------------------------------------------

export async function sellKuberaBill(input: {
  shopId: number;
  drawId: number;
  billNo: string;
  lines: ShopKuberaLineInput[];
  deviceTime?: string | null;
}): Promise<ShopReceipt> {
  checkLineCount(input.lines.length);
  await requireActiveShop(input.shopId);
  const draw = await db<KuberaLotterygamesRow>('kubera_lotterygames').where('id', input.drawId).first();
  if (!draw) throw notFound('No Game Found');
  const signature = kuberaSignature(input.lines);
  const earlier = await replayOf(db, 'kubera', input, signature);
  if (earlier) return earlier;
  assertOpen(kuberaBookingWindow({ drawDate: draw.draw_date, endTime: draw.end_time }));

  const { unitPrice: basePrice } = await loadKuberaPricing(String(draw.sub_category), 0);
  const unitPrice = basePrice
    ? await resolveShopTicketPrice(input.shopId, Number(draw.sub_category), 'KUBERA', 0, basePrice)
    : null;
  if (!unitPrice || !unitPrice.greaterThan(0))
    throw new AppError(409, 'NOT_ON_SALE', 'Kubera is not on sale for this game');
  const priced = input.lines.map((line, index) => {
    if (!KUBERA_POSITIONS.includes(line.position))
      throw lineError(index, `Position ${line.position} is not valid for Kubera`);
    if (!/^\d$/.test(line.number)) throw lineError(index, `Number ${line.number} must be one digit`);
    checkCount(line.count, index);
    if (line.unitPrice && !line.unitPrice.equals(unitPrice)) throw priceChanged(index, unitPrice);
    return { ...line, amount: unitPrice.times(line.count) };
  });
  const total = sum(priced.map((l) => l.amount));
  const tickets = priced.reduce((n, l) => n + l.count, 0);

  const receipt = await metered('kubera', () =>
    withTransaction(
      async (trx) => {
        const bill = await takeBill(trx, 'kubera', input, signature);
        if ('replay' in bill) return bill.replay;
        await requireActiveShop(input.shopId, trx, true);
        await assertWithinExposure(
          trx,
          'kubera',
          draw,
          priced.map((l) => ({ game: 'KUBERA', position: l.position, number: l.number, count: l.count })),
        );
        const soldAt = currentDateTime();
        for (let i = 0; i < priced.length; i += 500) {
          await trx('api_shop_kubera_lines').insert(
            priced.slice(i, i + 500).map((l) => ({
              bill_id: bill.id,
              shop_id: input.shopId,
              draw_id: draw.id,
              position: l.position,
              number: l.number,
              count: l.count,
              unit_price: unitPrice.toFixed(2),
              amount: l.amount.toFixed(2),
              winning_amount: '0.00',
              created_at: soldAt,
            })),
          );
        }
        await trx('api_shop_bills')
          .where('id', bill.id)
          .update({
            status: 'sold',
            draw_id: draw.id,
            total: total.toFixed(2),
            line_count: priced.length,
            ticket_count: tickets,
            device_time: deviceTime(input.deviceTime),
            sold_at: soldAt,
          });
        return {
          billNo: input.billNo,
          drawId: draw.id,
          total: total.toFixed(2),
          lineCount: priced.length,
          ticketCount: tickets,
          soldAt,
        };
      },
      { label: 'shop.sale.kubera' },
    ),
  );
  logActivity({
    action: 'shop.sale.kubera',
    actor: { type: 'shop', id: input.shopId },
    entity: { type: 'kubera_lotterygames', id: draw.id },
    details: {
      billNo: receipt.billNo,
      total: receipt.total,
      lines: receipt.lineCount,
      tickets: receipt.ticketCount,
      replayed: Boolean(receipt.replayed),
    },
  });
  return receipt;
}

/** A unit price sent by an app (an Int in the shop app), or null when it sent none. */
export const appPrice = (value: unknown): Money | null =>
  value === undefined || value === null || value === '' ? null : money(legacyMoney(value));
