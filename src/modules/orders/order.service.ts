import { env } from '../../config/env.js';
import { metrics, registerPurchaseQueueReader } from '../../observability/metrics.js';
import { Semaphore } from '../../common/semaphore.js';
import type { Knex } from 'knex';
import { AppError, notFound } from '../../common/errors.js';
import { legacyMoney, money, sum, type Money } from '../../common/money.js';
import { currentDateTime, today } from '../../common/time.js';
import { agentCommissionsRepository, commissionTotalsRepository } from '../../db/repositories/agents.repository.js';
import { adminRepository, usersRepository } from '../../db/repositories/identity.repository.js';
import { digitLinesRepository, kuberaLinesRepository } from '../../db/repositories/tickets.repository.js';
import { TRANSACTION_TYPE, transactionsRepository } from '../../db/repositories/wallet.repository.js';
import type { KuberaLotterygamesRow, LotterygamesRow } from '../../db/schema.generated.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import { digitTicketCommission, type DigitPricing } from './digit-pricing.js';
import { assertWithinExposure } from '../exposure/exposure.service.js';
import { assertWithinNumberLimit } from '../limits/number-limits.service.js';
import { assertNumbersAllowed } from '../limits/number-rules.service.js';

/**
 * Purchase transactions (plan Phase 5, PERF-01/03/04).
 *
 * One DB transaction per order, always taking locks in the same order so two
 * purchases can never deadlock each other:
 *   1. the customer's `users` row (FOR UPDATE)         — wallet check + debit
 *   2. ticket lines, commission rows, ledger row          (inserts, no shared locks)
 *   3. the agent's `commission_earned` row               — running totals
 *   4. `admin.Earned_amount` (shared by every purchase)  — LAST, held for ~1 ms
 * Deadlocks / lock waits are retried by withTransaction.
 */

export interface OrderReceipt {
  transactionId: string;
  total: string;
  walletBefore: string;
  walletAfter: string;
  commission: string;
  lineCount: number;
  ticketCount: number;
}

async function debitWallet(trx: Knex.Transaction, userId: number, charge: Money) {
  const user = await usersRepository.lockForUpdate(trx, userId);
  if (!user) throw notFound('User not found');
  const wallet = legacyMoney(user.wallet);
  if (wallet.lessThan(charge)) {
    throw new AppError(409, 'INSUFFICIENT_BALANCE', 'Insufficient wallet balance', {
      required: charge.toFixed(2),
      available: wallet.toFixed(2),
    });
  }
  await trx('users')
    .where('id', userId)
    .update({ wallet: trx.raw('wallet - ?', [charge.toFixed(2)]) });
  return { before: wallet, after: wallet.minus(charge), agentId: user.agent_id ? Number(user.agent_id) : 0 };
}

// ---------------------------------------------------------------------------
// Digits
// ---------------------------------------------------------------------------

export interface DigitOrderLine {
  type: string;
  position: string;
  number: string;
  count: number;
  /** Stored in `digits_prizeselection.amount` (unit price, as PHP stores it). */
  amount: Money;
  priceId3d: number | null;
  priceId4d: number | null;
}

async function placeDigitOrderUnmetered(input: {
  userId: number;
  requiredAgentId?: number;
  actor?: { type: 'customer' | 'agent'; id: number };
  draw: LotterygamesRow;
  drawNo: string;
  lines: DigitOrderLine[];
  /** Amount debited from the wallet. */
  charge: Money;
  pricing: DigitPricing;
  label: string;
}): Promise<OrderReceipt> {
  const { userId, draw, lines, charge, pricing } = input;
  const now = currentDateTime();
  const day = today();

  const commissions = lines.map((line) =>
    pricing.agentId > 0
      ? digitTicketCommission(pricing, line.type, line.count, line.type === '3D' ? line.priceId3d : line.priceId4d)
      : money(0),
  );
  const commissionTotal = sum(commissions);

  const receipt = await withTransaction(
    async (trx) => {
      // owner 2027-01-01: numbers staff blocked, or limited to a number of people
      await assertNumbersAllowed(trx, draw, lines);
      // plan P3 / R3: no number may cost more than its cap (EXPOSURE_LIMIT_MODE=enforce)
      await assertWithinExposure(
        trx,
        'digits',
        draw,
        lines.map((l) => ({
          game: l.type,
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
        lines.map((l) => ({
          game: l.type,
          position: l.position,
          number: l.number,
          count: l.count,
          priceId3d: l.priceId3d,
          priceId4d: l.priceId4d,
        })),
      );
      const wallet = await debitWallet(trx, userId, charge);
      if (input.requiredAgentId !== undefined && wallet.agentId !== input.requiredAgentId) {
        throw notFound('Customer not found');
      }

      await digitLinesRepository.insertMany(
        lines.map((line) => ({
          user_id: userId,
          ticket_id: draw.id,
          draw_no: input.drawNo,
          game_type: line.type,
          selected_position: line.position,
          number: line.number,
          count: line.count,
          amount: line.amount.toFixed(2),
          '3d_id': line.priceId3d,
          '4d_id': line.priceId4d,
          created_at: now,
        })),
        trx,
      );

      if (pricing.agentId > 0) {
        await agentCommissionsRepository.insertEarned(
          lines.map((line, index) => ({
            agent_id: pricing.agentId,
            user_id: userId,
            ticket_id: draw.id,
            category: Number(draw.category),
            sub_category: Number(draw.sub_category),
            game_type: line.type,
            selected_position: line.position,
            number: Number(line.number),
            count: line.count,
            date: day,
            ticket_commission: commissions[index]!.toFixed(2),
            '3d_id': line.priceId3d === null ? '' : String(line.priceId3d),
            '4d_id': line.priceId4d === null ? '' : String(line.priceId4d),
          })),
          trx,
        );
      }

      const txn = await transactionsRepository.create(
        { userId, type: TRANSACTION_TYPE.TICKET_PURCHASE, amount: charge.toFixed(2), status: 'Completed' },
        trx,
      );

      if (pricing.agentId > 0 && commissionTotal.greaterThan(0)) {
        await commissionTotalsRepository.add(
          pricing.agentId,
          { sales: charge.toFixed(2), commission: commissionTotal.toFixed(2) },
          trx,
        );
      }
      await adminRepository.addEarnings(charge.toFixed(2), trx);

      return {
        transactionId: txn.transactionId,
        total: charge.toFixed(2),
        walletBefore: wallet.before.toFixed(2),
        walletAfter: wallet.after.toFixed(2),
        commission: commissionTotal.toFixed(2),
        lineCount: lines.length,
        ticketCount: lines.reduce((n, line) => n + line.count, 0),
      };
    },
    { label: input.label },
  );

  logActivity({
    action: 'ticket.purchase.digits',
    actor: input.actor ?? { type: 'customer', id: userId },
    entity: { type: 'lotterygames', id: draw.id },
    details: {
      transactionId: receipt.transactionId,
      total: receipt.total,
      lines: receipt.lineCount,
      tickets: receipt.ticketCount,
    },
  });
  return receipt;
}

// ---------------------------------------------------------------------------
// Kubera
// ---------------------------------------------------------------------------

export interface KuberaOrderLine {
  position: string;
  number: string;
  count: number;
  unitPrice: Money;
}

export interface KuberaPricing {
  agentId: number;
  /** agent price − admin price (PHP "extra"). */
  extra: Money;
  /** agent_commission_kubera.ticket_commission of the agent (first rule). */
  rate: Money;
}

async function placeKuberaOrderUnmetered(input: {
  userId: number;
  requiredAgentId?: number;
  actor?: { type: 'customer' | 'agent'; id: number };
  draw: KuberaLotterygamesRow;
  lines: KuberaOrderLine[];
  pricing: KuberaPricing;
  label: string;
}): Promise<OrderReceipt> {
  const { userId, draw, lines, pricing } = input;
  const now = currentDateTime();
  const lineTotals = lines.map((line) => line.unitPrice.times(line.count));
  const charge = sum(lineTotals);
  const commissions = lines.map((line) =>
    pricing.agentId > 0 ? money(line.count).times(pricing.rate.plus(pricing.extra)) : money(0),
  );
  const commissionTotal = sum(commissions);

  const receipt = await withTransaction(
    async (trx) => {
      // plan P3 / R3: no number may cost more than its cap (EXPOSURE_LIMIT_MODE=enforce)
      await assertWithinExposure(
        trx,
        'kubera',
        draw,
        lines.map((l) => ({ game: 'KUBERA', position: l.position, number: l.number, count: l.count })),
      );
      const wallet = await debitWallet(trx, userId, charge);
      if (input.requiredAgentId !== undefined && wallet.agentId !== input.requiredAgentId) {
        throw notFound('Customer not found');
      }

      await kuberaLinesRepository.insertMany(
        lines.map((line, index) => ({
          user_id: userId,
          game_id: String(draw.id),
          game_type: 'kubera',
          selected_position: line.position,
          number: line.number,
          count: line.count,
          amount: lineTotals[index]!.toFixed(2),
          created_at: now,
        })),
        trx,
      );

      if (pricing.agentId > 0) {
        await agentCommissionsRepository.insertEarned(
          lines.map((line, index) => ({
            agent_id: pricing.agentId,
            user_id: userId,
            ticket_id: draw.id,
            game_type: 'kubera',
            category: 3,
            selected_position: line.position,
            number: Number(line.number),
            count: line.count,
            ticket_commission: commissions[index]!.toFixed(2),
            date: today(),
          })),
          trx,
        );
      }

      const txn = await transactionsRepository.create(
        { userId, type: TRANSACTION_TYPE.TICKET_PURCHASE, amount: charge.toFixed(2), status: 'Completed' },
        trx,
      );

      if (pricing.agentId > 0 && commissionTotal.greaterThan(0)) {
        await commissionTotalsRepository.add(
          pricing.agentId,
          { sales: charge.toFixed(2), commission: commissionTotal.toFixed(2) },
          trx,
        );
      }
      await adminRepository.addEarnings(charge.toFixed(2), trx);

      return {
        transactionId: txn.transactionId,
        total: charge.toFixed(2),
        walletBefore: wallet.before.toFixed(2),
        walletAfter: wallet.after.toFixed(2),
        commission: commissionTotal.toFixed(2),
        lineCount: lines.length,
        ticketCount: lines.reduce((n, line) => n + line.count, 0),
      };
    },
    { label: input.label },
  );

  logActivity({
    action: 'ticket.purchase.kubera',
    actor: input.actor ?? { type: 'customer', id: userId },
    entity: { type: 'kubera_lotterygames', id: draw.id },
    details: { transactionId: receipt.transactionId, total: receipt.total, lines: receipt.lineCount },
  });
  return receipt;
}

// ---------------------------------------------------------------------------
// Metered entry points (chakra_purchases_total by game, surface and result)
// ---------------------------------------------------------------------------

/** Purchases waiting on the hot admin row must not take every DB connection (reads would starve). */
export const purchaseSlots = new Semaphore(
  env.DB_WRITE_CONCURRENCY ?? Math.max(1, Math.floor(env.DB_POOL_MAX / 2)),
  env.DB_WRITE_QUEUE_TIMEOUT_MS,
);
registerPurchaseQueueReader(() => purchaseSlots.stats);

async function metered<T>(game: string, label: string, work: () => Promise<T>): Promise<T> {
  const surface = label.startsWith('legacy') ? 'legacy' : 'v1';
  try {
    const result = await purchaseSlots.run(work);
    metrics.purchases.inc({ game, surface, result: 'success' });
    return result;
  } catch (error) {
    metrics.purchases.inc({ game, surface, result: (error as { code?: string }).code ?? 'error' });
    throw error;
  }
}

export function placeDigitOrder(input: Parameters<typeof placeDigitOrderUnmetered>[0]): Promise<OrderReceipt> {
  return metered('digits', input.label, () => placeDigitOrderUnmetered(input));
}

export function placeKuberaOrder(input: Parameters<typeof placeKuberaOrderUnmetered>[0]): Promise<OrderReceipt> {
  return metered('kubera', input.label, () => placeKuberaOrderUnmetered(input));
}
