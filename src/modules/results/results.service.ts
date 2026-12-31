import { metrics, timed } from '../../observability/metrics.js';
import type { Knex } from 'knex';
import { AppError, notFound } from '../../common/errors.js';
import { legacyMoney, money, sum, type Money } from '../../common/money.js';
import { currentDateTime } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { commissionTotalsRepository } from '../../db/repositories/agents.repository.js';
import {
  digitResultsRepository,
  KUBERA_POSITIONS,
  kuberaResultsRepository,
  type KuberaNumbers,
} from '../../db/repositories/results.repository.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { digitLinesRepository, kuberaLinesRepository } from '../../db/repositories/tickets.repository.js';
import type {
  AgentCommisionRow,
  KuberaLotterygamesRow,
  LotterygamesRow,
  PriceSelections3dRow,
  PriceSelections4dRow,
} from '../../db/schema.generated.js';
import { withTransaction } from '../../db/transaction.js';
import { enforceResultSource } from './result-source.service.js';
import { notifyResultInBackground } from '../notifications/result-notifications.service.js';
import { resetShopLines, settleShopLines, type ShopSettlementSummary } from '../shops/shop-settlement.js';
import { logActivity } from '../../logging/activity.js';
import type { Principal } from '../auth/tokens.service.js';
import {
  planDigitSettlement,
  planKuberaSettlement,
  planStateSettlement,
  type SettlementPlan,
} from './settlement-engine.js';

/**
 * Declaring, correcting and deleting results, with payouts (plan Phase 6).
 *
 * Differences from PHP (see docs/PHP_VS_NODE_CHANGES.md):
 *  - a draw can have only one result (PHP inserted duplicates and paid again);
 *  - a result can only be declared once the draw time has passed;
 *  - correcting a result reverses the previous payout and pays the new one;
 *  - deleting a result reverses the payout (D7) — exact, from api_settlement_credits;
 *  - all of it runs in one transaction with users locked in id order.
 */

export type DrawKind = 'digits' | 'kubera';

export interface SettlementSummary {
  settlementId: number | null;
  totalWinnings: string;
  totalAgentCommission: string;
  winningLines: number;
  winningUsers: number;
  /** Plan P4 / S3: shop tickets paid from the same result (paid at the counter, no wallet). */
  shop?: ShopSettlementSummary;
}

export interface ReversalSummary {
  reversed: boolean;
  /** Set when nothing could be reversed (e.g. the payout was made by the PHP system). */
  reason?: string;
  totalWinnings?: string;
  usersAffected?: number;
  /** Users whose winnings balance became negative (they had already withdrawn). */
  negativeBalances?: { userId: number; amount: string }[];
}

const actorOf = (principal: Principal) => ({ type: principal.type, id: String(principal.id) });

// ---------------------------------------------------------------------------
// Applying and reversing a plan
// ---------------------------------------------------------------------------

async function lockUsers(trx: Knex.Transaction, userIds: number[]) {
  if (!userIds.length) return new Map<number, { agent_id: number | null }>();
  // Ascending id order = same lock order everywhere -> no deadlock between settlements.
  const rows = await trx('users')
    .select('id', 'agent_id')
    .whereIn(
      'id',
      [...userIds].sort((a, b) => a - b),
    )
    .orderBy('id')
    .forUpdate();
  return new Map(rows.map((r: { id: number; agent_id: number | null }) => [r.id, { agent_id: r.agent_id }]));
}

/** users.amount += delta per user, in one statement. */
async function addToWinnings(trx: Knex.Transaction, deltas: Map<number, Money>) {
  const entries = [...deltas.entries()].filter(([, delta]) => !delta.isZero());
  for (let i = 0; i < entries.length; i += 500) {
    const chunk = entries.slice(i, i + 500);
    const cases = chunk.map(() => 'WHEN ? THEN ?').join(' ');
    await trx('users')
      .whereIn(
        'id',
        chunk.map(([id]) => id),
      )
      .update({
        amount: trx.raw(
          `COALESCE(amount, 0) + CASE id ${cases} ELSE 0 END`,
          chunk.flatMap(([id, d]) => [id, d.toFixed(2)]),
        ),
      });
  }
}

async function applyPlan(
  trx: Knex.Transaction,
  kind: DrawKind,
  drawId: number,
  resultValue: string,
  plan: SettlementPlan,
  actor: Principal,
): Promise<SettlementSummary> {
  // 1. ticket lines: reset the draw, then write the winners
  const lineAmounts = new Map([...plan.lineWinnings].map(([id, amount]) => [id, amount.toFixed(2)] as const));
  if (kind === 'digits') {
    await digitLinesRepository.resetWinningForDraw(drawId, trx);
    await digitLinesRepository.updateWinningAmounts(lineAmounts, trx);
  } else {
    await kuberaLinesRepository.resetWinningForDraw(drawId, trx);
    await kuberaLinesRepository.updateWinningAmounts(lineAmounts, trx);
  }
  const shop = await settleShopLines(trx, kind, drawId, resultValue);

  // 2. agent win commission per earned row (PHP update_agent_win_commission)
  for (const update of plan.winCommissionUpdates) {
    const where: Record<string, unknown> = {
      agent_id: update.agentId,
      ticket_id: drawId,
      user_id: update.userId,
      selected_position: update.position,
      number: update.number,
    };
    if (update.priceColumn) where[update.priceColumn] = update.priceId;
    await trx('agent_commission_earned')
      .where(where)
      .update({ win_commission: update.rate.toFixed(2) });
  }

  // 3. users' winnings balance (locked in id order)
  const credits = [...plan.credits.values()];
  await lockUsers(
    trx,
    credits.map((c) => c.userId),
  );
  await addToWinnings(trx, new Map(credits.map((c) => [c.userId, c.winnings.minus(c.commission)])));

  // 4. agents' running commission totals
  const byAgent = new Map<number, Money>();
  for (const c of credits) {
    if (c.agentId && c.commission.greaterThan(0))
      byAgent.set(c.agentId, (byAgent.get(c.agentId) ?? money(0)).plus(c.commission));
  }
  for (const agentId of [...byAgent.keys()].sort((a, b) => a - b)) {
    await commissionTotalsRepository.add(agentId, { commission: byAgent.get(agentId)!.toFixed(2) }, trx);
  }

  // 5. settlement record
  const totalWinnings = sum(credits.map((c) => c.winnings));
  const totalCommission = sum(credits.map((c) => c.commission));
  const [settlementId] = await trx('api_settlements').insert({
    draw_kind: kind,
    draw_id: drawId,
    result_value: resultValue,
    status: 'settled',
    total_winnings: totalWinnings.toFixed(2),
    total_agent_commission: totalCommission.toFixed(2),
    winning_lines: plan.lineWinnings.size,
    winning_users: credits.filter((c) => c.winnings.greaterThan(0)).length,
    settled_by_type: actorOf(actor).type,
    settled_by_id: actorOf(actor).id,
    settled_at: currentDateTime(),
  });
  if (credits.length) {
    await trx('api_settlement_credits').insert(
      credits.map((c) => ({
        settlement_id: settlementId,
        user_id: c.userId,
        agent_id: c.agentId || null,
        winnings: c.winnings.toFixed(2),
        agent_commission: c.commission.toFixed(2),
        net_credit: c.winnings.minus(c.commission).toFixed(2),
      })),
    );
  }

  return {
    settlementId: Number(settlementId),
    totalWinnings: totalWinnings.toFixed(2),
    totalAgentCommission: totalCommission.toFixed(2),
    winningLines: plan.lineWinnings.size,
    winningUsers: credits.filter((c) => c.winnings.greaterThan(0)).length,
    shop,
  };
}

async function reverseActiveSettlement(
  trx: Knex.Transaction,
  kind: DrawKind,
  drawId: number,
  actor: Principal,
): Promise<ReversalSummary> {
  const settlement = await trx('api_settlements')
    .where({ draw_kind: kind, draw_id: drawId, status: 'settled' })
    .orderBy('id', 'desc')
    .forUpdate()
    .first();

  // Lines are always reset (PHP did this too when deleting a result).
  if (kind === 'digits') await digitLinesRepository.resetWinningForDraw(drawId, trx);
  else await kuberaLinesRepository.resetWinningForDraw(drawId, trx);
  await resetShopLines(trx, kind, drawId);

  if (!settlement) {
    return {
      reversed: false,
      reason: 'No payout recorded by this system (settled by the PHP system or nothing was paid)',
    };
  }

  const credits: {
    user_id: number;
    agent_id: number | null;
    agent_commission: string;
    net_credit: string;
    winnings: string;
  }[] = await trx('api_settlement_credits').where('settlement_id', settlement.id);
  await lockUsers(
    trx,
    credits.map((c) => c.user_id),
  );
  await addToWinnings(trx, new Map(credits.map((c) => [c.user_id, money(c.net_credit).negated()])));

  const byAgent = new Map<number, Money>();
  for (const c of credits) {
    if (c.agent_id && money(c.agent_commission).greaterThan(0)) {
      byAgent.set(c.agent_id, (byAgent.get(c.agent_id) ?? money(0)).plus(c.agent_commission));
    }
  }
  for (const agentId of [...byAgent.keys()].sort((a, b) => a - b)) {
    await commissionTotalsRepository.add(agentId, { commission: byAgent.get(agentId)!.negated().toFixed(2) }, trx);
    await trx('agent_commission_earned').where({ agent_id: agentId, ticket_id: drawId }).update({ win_commission: 0 });
  }

  await trx('api_settlements')
    .where('id', settlement.id)
    .update({
      status: 'reversed',
      reversed_by_type: actorOf(actor).type,
      reversed_by_id: actorOf(actor).id,
      reversed_at: currentDateTime(),
    });

  const balances = credits.length
    ? await trx('users')
        .select('id', 'amount')
        .whereIn(
          'id',
          credits.map((c) => c.user_id),
        )
    : [];
  return {
    reversed: true,
    totalWinnings: settlement.total_winnings,
    usersAffected: credits.length,
    negativeBalances: balances
      .filter((b: { amount: string | null }) => legacyMoney(b.amount).isNegative())
      .map((b: { id: number; amount: string }) => ({ userId: b.id, amount: legacyMoney(b.amount).toFixed(2) })),
  };
}

// ---------------------------------------------------------------------------
// Building plans from the database
// ---------------------------------------------------------------------------

async function userAgentsOf(trx: Knex.Transaction, userIds: number[]) {
  if (!userIds.length) return new Map<number, number>();
  const rows = await trx('users')
    .select('id', 'agent_id')
    .whereIn('id', [...new Set(userIds)]);
  return new Map(rows.map((r: { id: number; agent_id: number | null }) => [r.id, r.agent_id ? Number(r.agent_id) : 0]));
}

async function planForDigitDraw(trx: Knex.Transaction, draw: LotterygamesRow, winningNumber: string) {
  const lines = await digitLinesRepository.listByDraw(draw.id, trx);
  const userAgents = await userAgentsOf(
    trx,
    lines.map((l) => l.user_id),
  );

  if (draw.category === '2') {
    return planStateSettlement(winningNumber, lines, new Set(userAgents.keys()));
  }

  // PHP: prizes from the ADMIN table; agent rules on the FIRST table of the sub-category.
  const adminTable = await trx('3d_lottery').where({ category: draw.sub_category, agent_id: 0 }).orderBy('id').first();
  const firstTable = await trx('3d_lottery').where('category', draw.sub_category).orderBy('id').first();
  const ids3d = [...new Set(lines.map((l) => l['3d_id']).filter((id): id is number => id !== null))];
  const ids4d = [...new Set(lines.map((l) => l['4d_id']).filter((id): id is number => id !== null))];
  const agents = [...new Set([...userAgents.values()].filter((id) => id > 0))];

  const [rows3d, rows4d, rules] = await Promise.all([
    ids3d.length ? trx<PriceSelections3dRow>('3d_price_selections').whereIn('id', ids3d) : [],
    ids4d.length ? trx<PriceSelections4dRow>('4d_price_selections').whereIn('id', ids4d) : [],
    agents.length && firstTable
      ? trx<AgentCommisionRow>('agent_commision')
          .whereIn('agent_id', agents)
          .where('lottery_id', firstTable.id)
          .orderBy('id')
      : [],
  ]);
  const agentRules = new Map<number, AgentCommisionRow[]>();
  for (const rule of rules) agentRules.set(rule.agent_id, [...(agentRules.get(rule.agent_id) ?? []), rule]);

  return planDigitSettlement({
    winningNumber,
    lines,
    amount1D: adminTable?.['1D_amount'],
    amount2D: adminTable?.['2D_amount'],
    prices3d: new Map(rows3d.map((r) => [r.id, r])),
    prices4d: new Map(rows4d.map((r) => [r.id, r])),
    userAgents,
    agentRules,
    payWinCommission1D2D: env.FIX_DIGIT_WIN_COMMISSION_1D2D,
  });
}

async function planForKuberaDraw(trx: Knex.Transaction, draw: KuberaLotterygamesRow, numbers: KuberaNumbers) {
  const lines = await kuberaLinesRepository.listByDraw(draw.id, trx);
  const userAgents = await userAgentsOf(
    trx,
    lines.map((l) => l.user_id),
  );
  const prize = await trx('kubera_tickets').where({ category: draw.sub_category, agent_id: 0 }).orderBy('id').first();
  const agents = [...new Set([...userAgents.values()].filter((id) => id > 0))];
  const agentWinCommission = new Map<number, Money>();
  for (const agentId of agents) {
    const rule = await trx('agent_commission_kubera').where('agent_id', agentId).orderBy('id').first();
    if (rule) agentWinCommission.set(agentId, legacyMoney(rule.win_commission));
  }
  return planKuberaSettlement({ numbers, lines, winAmount: prize?.win_amount, userAgents, agentWinCommission });
}

// ---------------------------------------------------------------------------
// Public operations
// ---------------------------------------------------------------------------

/**
 * A result is declared only after sales have closed (draw_date end_time) and the
 * draw time has passed (owner 2026-12-14: never before sales close).
 */
function assertDrawFinished(draw: { draw_date: string; end_time: string; draw_time: string }) {
  const date = String(draw.draw_date).slice(0, 10);
  const salesCloseAt = `${date} ${draw.end_time}`;
  const drawAt = `${date} ${draw.draw_time}`;
  if (currentDateTime() < salesCloseAt) {
    throw new AppError(409, 'SALES_OPEN', 'Results can only be declared after sales close', { salesCloseAt, drawAt });
  }
  if (currentDateTime() < drawAt) {
    throw new AppError(409, 'DRAW_NOT_FINISHED', 'Results can only be declared after the draw time', {
      drawAt,
      salesCloseAt,
    });
  }
}

const kuberaValue = (numbers: KuberaNumbers) => KUBERA_POSITIONS.map((p) => `${p}=${numbers[p]}`).join(',');

async function declareDigitResultUnmetered(
  drawId: number,
  winningNumber: string,
  actor: Principal,
  officialReference?: string,
) {
  const result = await withTransaction(
    async (trx) => {
      const draw = await trx<LotterygamesRow>('lotterygames').where('id', drawId).forUpdate().first();
      if (!draw) throw notFound('Draw not found');
      assertDrawFinished(draw);
      if (await digitResultsRepository.findByDraw(drawId, trx)) {
        throw new AppError(409, 'RESULT_EXISTS', 'A result is already declared for this draw; correct it instead');
      }
      // plan P3 / R5: official reference recorded, or only the number the server drew
      await enforceResultSource(trx, 'digits', draw, winningNumber, officialReference, actor);
      await digitResultsRepository.create(drawId, draw.draw_date, winningNumber, trx);
      const settlement = await applyPlan(
        trx,
        'digits',
        drawId,
        winningNumber,
        await planForDigitDraw(trx, draw, winningNumber),
        actor,
      );
      await auditRepository.record(
        {
          actorType: actor.type,
          actorId: actor.id,
          action: 'result.declare',
          entityType: 'lotterygames',
          entityId: drawId,
          after: { winningNumber, settlement },
        },
        trx,
      );
      return settlement;
    },
    { label: 'result.declare.digits' },
  );
  logActivity({
    action: 'result.declare',
    entity: { type: 'lotterygames', id: drawId },
    details: { winningNumber, ...result },
  });
  return result;
}

async function correctDigitResultUnmetered(
  drawId: number,
  winningNumber: string,
  actor: Principal,
  officialReference?: string,
) {
  const result = await withTransaction(
    async (trx) => {
      const draw = await trx<LotterygamesRow>('lotterygames').where('id', drawId).forUpdate().first();
      if (!draw) throw notFound('Draw not found');
      const existing = await digitResultsRepository.findByDraw(drawId, trx);
      if (!existing) throw notFound('No result declared for this draw');
      const hasNodeSettlement = await trx('api_settlements')
        .where({ draw_kind: 'digits', draw_id: drawId, status: 'settled' })
        .first();
      if (!hasNodeSettlement) {
        throw new AppError(
          409,
          'LEGACY_SETTLEMENT',
          'This result was paid by the PHP system and cannot be corrected exactly',
        );
      }
      // plan P3 / R5: official reference recorded, or the number the server drew / a reason to change it
      await enforceResultSource(trx, 'digits', draw, winningNumber, officialReference, actor, 'correct');
      const reversal = await reverseActiveSettlement(trx, 'digits', drawId, actor);
      await digitResultsRepository.updateNumber(drawId, winningNumber, trx);
      const settlement = await applyPlan(
        trx,
        'digits',
        drawId,
        winningNumber,
        await planForDigitDraw(trx, draw, winningNumber),
        actor,
      );
      await auditRepository.record(
        {
          actorType: actor.type,
          actorId: actor.id,
          action: 'result.correct',
          entityType: 'lotterygames',
          entityId: drawId,
          before: { winningNumber: existing.winning_numbers },
          after: { winningNumber, reason: officialReference?.trim() || null, reversal, settlement },
        },
        trx,
      );
      return { previousNumber: existing.winning_numbers, reversal, settlement };
    },
    { label: 'result.correct.digits' },
  );
  logActivity({
    action: 'result.correct',
    entity: { type: 'lotterygames', id: drawId },
    details: { winningNumber, ...result },
  });
  return result;
}

async function deleteDigitResultUnmetered(drawId: number, actor: Principal) {
  const result = await withTransaction(
    async (trx) => {
      const draw = await trx<LotterygamesRow>('lotterygames').where('id', drawId).forUpdate().first();
      if (!draw) throw notFound('Draw not found');
      const existing = await digitResultsRepository.findByDraw(drawId, trx);
      if (!existing) throw notFound('No result declared for this draw');
      const reversal = await reverseActiveSettlement(trx, 'digits', drawId, actor);
      await digitResultsRepository.deleteByDraw(drawId, trx);
      await auditRepository.record(
        {
          actorType: actor.type,
          actorId: actor.id,
          action: 'result.delete',
          entityType: 'lotterygames',
          entityId: drawId,
          before: { winningNumber: existing.winning_numbers },
          after: { reversal },
        },
        trx,
      );
      return { deletedNumber: existing.winning_numbers, reversal };
    },
    { label: 'result.delete.digits' },
  );
  logActivity({ action: 'result.delete', entity: { type: 'lotterygames', id: drawId }, details: result });
  return result;
}

async function declareKuberaResultUnmetered(
  drawId: number,
  numbers: KuberaNumbers,
  actor: Principal,
  officialReference?: string,
) {
  const result = await withTransaction(
    async (trx) => {
      const draw = await trx<KuberaLotterygamesRow>('kubera_lotterygames').where('id', drawId).forUpdate().first();
      if (!draw) throw notFound('Draw not found');
      assertDrawFinished(draw);
      if (await kuberaResultsRepository.findByDraw(drawId, trx)) {
        throw new AppError(409, 'RESULT_EXISTS', 'A result is already declared for this draw; correct it instead');
      }
      // plan P3 / R5: official reference recorded, or only the number the server drew
      await enforceResultSource(trx, 'kubera', draw, kuberaValue(numbers), officialReference, actor);
      await kuberaResultsRepository.create(drawId, draw.draw_date, numbers, trx);
      const settlement = await applyPlan(
        trx,
        'kubera',
        drawId,
        kuberaValue(numbers),
        await planForKuberaDraw(trx, draw, numbers),
        actor,
      );
      await auditRepository.record(
        {
          actorType: actor.type,
          actorId: actor.id,
          action: 'result.declare',
          entityType: 'kubera_lotterygames',
          entityId: drawId,
          after: { numbers, settlement },
        },
        trx,
      );
      return settlement;
    },
    { label: 'result.declare.kubera' },
  );
  logActivity({
    action: 'result.declare',
    entity: { type: 'kubera_lotterygames', id: drawId },
    details: { ...numbers, ...result },
  });
  return result;
}

async function correctKuberaResultUnmetered(
  drawId: number,
  numbers: KuberaNumbers,
  actor: Principal,
  officialReference?: string,
) {
  const result = await withTransaction(
    async (trx) => {
      const draw = await trx<KuberaLotterygamesRow>('kubera_lotterygames').where('id', drawId).forUpdate().first();
      if (!draw) throw notFound('Draw not found');
      const existing = await kuberaResultsRepository.findByDraw(drawId, trx);
      if (!existing) throw notFound('No result declared for this draw');
      const hasNodeSettlement = await trx('api_settlements')
        .where({ draw_kind: 'kubera', draw_id: drawId, status: 'settled' })
        .first();
      if (!hasNodeSettlement) {
        throw new AppError(
          409,
          'LEGACY_SETTLEMENT',
          'This result was paid by the PHP system and cannot be corrected exactly',
        );
      }
      // plan P3 / R5: official reference recorded, or the number the server drew / a reason to change it
      await enforceResultSource(trx, 'kubera', draw, kuberaValue(numbers), officialReference, actor, 'correct');
      const reversal = await reverseActiveSettlement(trx, 'kubera', drawId, actor);
      await kuberaResultsRepository.updateNumbers(drawId, numbers, trx);
      const settlement = await applyPlan(
        trx,
        'kubera',
        drawId,
        kuberaValue(numbers),
        await planForKuberaDraw(trx, draw, numbers),
        actor,
      );
      await auditRepository.record(
        {
          actorType: actor.type,
          actorId: actor.id,
          action: 'result.correct',
          entityType: 'kubera_lotterygames',
          entityId: drawId,
          before: { numbers: existing },
          after: { numbers, reason: officialReference?.trim() || null, reversal, settlement },
        },
        trx,
      );
      return { reversal, settlement };
    },
    { label: 'result.correct.kubera' },
  );
  logActivity({ action: 'result.correct', entity: { type: 'kubera_lotterygames', id: drawId }, details: result });
  return result;
}

async function deleteKuberaResultUnmetered(drawId: number, actor: Principal) {
  const result = await withTransaction(
    async (trx) => {
      const draw = await trx<KuberaLotterygamesRow>('kubera_lotterygames').where('id', drawId).forUpdate().first();
      if (!draw) throw notFound('Draw not found');
      if (!(await kuberaResultsRepository.findByDraw(drawId, trx))) throw notFound('No result declared for this draw');
      const reversal = await reverseActiveSettlement(trx, 'kubera', drawId, actor);
      await kuberaResultsRepository.deleteByDraw(drawId, trx);
      await auditRepository.record(
        {
          actorType: actor.type,
          actorId: actor.id,
          action: 'result.delete',
          entityType: 'kubera_lotterygames',
          entityId: drawId,
          after: { reversal },
        },
        trx,
      );
      return { reversal };
    },
    { label: 'result.delete.kubera' },
  );
  logActivity({ action: 'result.delete', entity: { type: 'kubera_lotterygames', id: drawId }, details: result });
  return result;
}

/** Winning lines of a draw with the customer's name (paginated by the caller). */
/**
 * Phase A1: the checks of a declaration without declaring — used before a
 * declaration is queued for super admin approval, so a request that could never
 * succeed is refused at once with the same errors (the real declaration repeats
 * them under lock).
 */
export async function assertCanDeclare(kind: DrawKind, drawId: number): Promise<void> {
  const table = kind === 'digits' ? 'lotterygames' : 'kubera_lotterygames';
  const draw = await db(table).select('draw_date', 'end_time', 'draw_time').where('id', drawId).first();
  if (!draw) throw notFound('Draw not found');
  assertDrawFinished(draw);
  const existing =
    kind === 'digits'
      ? await digitResultsRepository.findByDraw(drawId)
      : await kuberaResultsRepository.findByDraw(drawId);
  if (existing) {
    throw new AppError(409, 'RESULT_EXISTS', 'A result is already declared for this draw; correct it instead');
  }
}

/**
 * Phase A5: what declaring this result WOULD pay — the same settlement plan as a
 * real declaration, computed read-only (nothing is written). Lets the panel show
 * "pays ₹X to N customers" before anyone confirms.
 */
export async function previewResult(kind: DrawKind, drawId: number, value: string | KuberaNumbers) {
  return db.transaction(async (trx) => {
    const draw =
      kind === 'digits'
        ? await trx<LotterygamesRow>('lotterygames').where('id', drawId).first()
        : await trx<KuberaLotterygamesRow>('kubera_lotterygames').where('id', drawId).first();
    if (!draw) throw notFound('Draw not found');
    const plan =
      kind === 'digits'
        ? await planForDigitDraw(trx, draw as LotterygamesRow, value as string)
        : await planForKuberaDraw(trx, draw as KuberaLotterygamesRow, value as KuberaNumbers);
    const credits = [...plan.credits.values()];
    const totalWinnings = sum(credits.map((c) => c.winnings));
    const totalCommission = sum(credits.map((c) => c.commission));
    const existing =
      kind === 'digits'
        ? await digitResultsRepository.findByDraw(drawId, trx)
        : await kuberaResultsRepository.findByDraw(drawId, trx);
    return {
      drawId,
      drawAt: `${draw.draw_date} ${draw.draw_time}`,
      drawFinished: currentDateTime() >= `${draw.draw_date} ${draw.draw_time}`,
      resultDeclared: Boolean(existing),
      totalWinnings: totalWinnings.toFixed(2),
      totalAgentCommission: totalCommission.toFixed(2),
      // what customers' winnings balances receive (agent win commission is deducted, as PHP does)
      netToCustomers: totalWinnings.minus(totalCommission).toFixed(2),
      winningLines: plan.lineWinnings.size,
      winningUsers: credits.filter((c) => c.winnings.greaterThan(0)).length,
      // approvals plan §4: the biggest single customer payout, as a sanity figure for the pre-check
      largestWin: credits.reduce((m, c) => (c.winnings.greaterThan(m) ? c.winnings : m), money(0)).toFixed(2),
    };
  });
}

/**
 * HOLD_PLAN.md (Check Winning): what each customer ticket line of a digit draw would win with
 * this number, by line id — the same settlement plan as a declaration, read-only.
 */
export async function previewDigitLineWinnings(drawId: number, winningNumber: string): Promise<Map<number, Money>> {
  return db.transaction(async (trx) => {
    const draw = await trx<LotterygamesRow>('lotterygames').where('id', drawId).first();
    if (!draw) throw notFound('Draw not found');
    return (await planForDigitDraw(trx, draw, winningNumber)).lineWinnings;
  });
}

/**
 * Owner 2026-12-12 ("who would win"): what each customer ticket line of a digit or Kubera
 * draw would win with this result, by line id — the same settlement plan as a declaration,
 * read-only (nothing is written).
 */
export async function previewLineWinnings(
  kind: DrawKind,
  drawId: number,
  value: string | KuberaNumbers,
): Promise<Map<number, Money>> {
  return db.transaction(async (trx) => {
    if (kind === 'digits') {
      const draw = await trx<LotterygamesRow>('lotterygames').where('id', drawId).first();
      if (!draw) throw notFound('Draw not found');
      return (await planForDigitDraw(trx, draw, value as string)).lineWinnings;
    }
    const draw = await trx<KuberaLotterygamesRow>('kubera_lotterygames').where('id', drawId).first();
    if (!draw) throw notFound('Draw not found');
    return (await planForKuberaDraw(trx, draw, value as KuberaNumbers)).lineWinnings;
  });
}

export function listWinners(kind: DrawKind, drawId: number, offset: number, limit: number) {
  const table = kind === 'digits' ? 'digits_prizeselection as l' : 'kubera_prizeselection as l';
  const drawColumn = kind === 'digits' ? 'l.ticket_id' : 'l.game_id';
  const base = () =>
    db(table)
      .where(drawColumn, kind === 'digits' ? drawId : String(drawId))
      .where('l.winning_amount', '>', 0);
  return Promise.all([
    base()
      .leftJoin('users as u', 'u.id', 'l.user_id')
      .select(
        'l.id',
        'l.user_id',
        'u.user_name',
        'l.game_type',
        'l.selected_position',
        'l.number',
        'l.count',
        'l.amount',
        'l.winning_amount',
      )
      .orderBy('l.winning_amount', 'desc')
      .orderBy('l.id')
      .offset(offset)
      .limit(limit),
    base().count({ n: '*' }).first(),
  ]);
}

// ---------------------------------------------------------------------------
// Metered entry points (chakra_settlement_duration_seconds)
// ---------------------------------------------------------------------------

const settle = metrics.settlementDuration;
export const declareDigitResult = (
  drawId: number,
  winningNumber: string,
  actor: Principal,
  officialReference?: string,
) =>
  timed(settle, { game: 'digits', action: 'declare' }, async () => {
    const settlement = await declareDigitResultUnmetered(drawId, winningNumber, actor, officialReference);
    // approvals plan §7: send the published result (never delays or fails the declaration)
    notifyResultInBackground('digits', drawId);
    return settlement;
  });
export const correctDigitResult = (
  drawId: number,
  winningNumber: string,
  actor: Principal,
  officialReference?: string,
) =>
  timed(settle, { game: 'digits', action: 'correct' }, () =>
    correctDigitResultUnmetered(drawId, winningNumber, actor, officialReference),
  );
export const deleteDigitResult = (drawId: number, actor: Principal) =>
  timed(settle, { game: 'digits', action: 'delete' }, () => deleteDigitResultUnmetered(drawId, actor));
export const declareKuberaResult = (
  drawId: number,
  numbers: KuberaNumbers,
  actor: Principal,
  officialReference?: string,
) =>
  timed(settle, { game: 'kubera', action: 'declare' }, async () => {
    const settlement = await declareKuberaResultUnmetered(drawId, numbers, actor, officialReference);
    notifyResultInBackground('kubera', drawId);
    return settlement;
  });
export const correctKuberaResult = (
  drawId: number,
  numbers: KuberaNumbers,
  actor: Principal,
  officialReference?: string,
) =>
  timed(settle, { game: 'kubera', action: 'correct' }, () =>
    correctKuberaResultUnmetered(drawId, numbers, actor, officialReference),
  );
export const deleteKuberaResult = (drawId: number, actor: Principal) =>
  timed(settle, { game: 'kubera', action: 'delete' }, () => deleteKuberaResultUnmetered(drawId, actor));
