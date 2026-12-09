import { randomUUID } from 'node:crypto';
import { AppError, notFound } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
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
import { previewShopLines } from '../shops/shop-settlement.js';
import { drawSource, precheckResultSource, valueOf } from './result-source.service.js';
import { assertCanDeclare, previewResult, type DrawKind } from './results.service.js';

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
  await precheckResultSource(kind, drawId, stored, officialReference);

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
