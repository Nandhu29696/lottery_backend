import { randomBytes } from 'node:crypto';
import type { Knex } from 'knex';
import { conflict, notFound } from '../../common/errors.js';
import { legacyMoney, money, sum, type Money } from '../../common/money.js';
import { currentDateTime, currentTime, today } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { refreshTokensRepository } from '../../db/repositories/auth.repository.js';
import type {
  AgentCommisionRow,
  AgentCommissionKuberaRow,
  AgentsRow,
  Lottery3dRow,
  PriceSelections3dRow,
  PriceSelections4dRow,
} from '../../db/schema.generated.js';
import { withTransaction } from '../../db/transaction.js';
import { hashBcrypt } from '../auth/passwords.js';
import { digitPriceMargin, digitPricePair, loadDigitPricing, type DigitPricing } from '../orders/digit-pricing.js';
import { loadKuberaPricing } from '../orders/kubera-pricing.js';
import type { Principal } from '../auth/tokens.service.js';
import { audit, duplicate, inUse, invalidField } from './admin-common.js';
import { copyAdminPriceTables, requireCategory } from './catalogue-admin.service.js';

/**
 * Agent management (PHP AgentController, AdminController::commission_earned,
 * Agent::commission_earned_history / payout_history).
 */

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

const agentView = (
  a: AgentsRow,
  extra: { customers?: number; totalSales?: string | null; commissionBalance?: string | null } = {},
) => ({
  id: a.id,
  name: a.name,
  phone: a.phone,
  email: a.email,
  username: a.username,
  referralCode: a.referral_code,
  status: a.status ?? 'active',
  createdAt: a.created_at,
  customers: extra.customers ?? 0,
  totalSales: legacyMoney(extra.totalSales).toFixed(2),
  commissionBalance: legacyMoney(extra.commissionBalance).toFixed(2),
});

/** All agents with customer counts and commission totals (two grouped queries, no N+1). */
export async function listAgents(agentId?: number) {
  // newest first (owner 2026-12-08: every dated list shows the latest on top)
  const query = db<AgentsRow>('agents').orderBy([
    { column: 'created_at', order: 'desc' },
    { column: 'id', order: 'desc' },
  ]);
  if (agentId) query.where('id', agentId);
  const agents = await query;
  if (!agents.length) return [];
  const ids = agents.map((a) => a.id);
  const [customers, totals] = await Promise.all([
    db('users').select('agent_id').count({ n: '*' }).whereIn('agent_id', ids).groupBy('agent_id'),
    db('commission_earned')
      .select('agent_id')
      .sum({ sales: 'total_sales', commission: 'commission_earned' })
      .whereIn('agent_id', ids)
      .groupBy('agent_id'),
  ]);
  const customerCount = new Map((customers as { agent_id: number; n: string }[]).map((r) => [r.agent_id, Number(r.n)]));
  const totalsBy = new Map(
    (totals as { agent_id: number; sales: string; commission: string }[]).map((r) => [r.agent_id, r]),
  );
  return agents.map((a) =>
    agentView(a, {
      customers: customerCount.get(a.id),
      totalSales: totalsBy.get(a.id)?.sales,
      commissionBalance: totalsBy.get(a.id)?.commission,
    }),
  );
}

export async function getAgent(id: number) {
  const [agent] = await listAgents(id);
  if (!agent) throw notFound('Agent not found');
  return agent;
}

/** PHP password_hash() format ($2y$); bcryptjs output is the same algorithm. */
export async function phpPasswordHash(password: string): Promise<string> {
  return (await hashBcrypt(password, env.BCRYPT_ROUNDS)).replace(/^\$2[ab]\$/, '$2y$');
}

async function assertUnique(
  trx: Knex.Transaction,
  fields: { phone?: string; email?: string; username?: string; referral_code?: string },
  exceptId?: number,
) {
  const labels = {
    phone: 'Phone Number',
    email: 'Email',
    username: 'Username',
    referral_code: 'Referral Code',
  } as const;
  const paths = { phone: 'phone', email: 'email', username: 'username', referral_code: 'referralCode' } as const;
  for (const [column, value] of Object.entries(fields) as [keyof typeof labels, string | undefined][]) {
    if (value === undefined) continue;
    const query = trx('agents').where(column, value);
    if (exceptId) query.whereNot('id', exceptId);
    if (await query.first()) throw duplicate('AGENT_EXISTS', `${labels[column]} already exists.`, paths[column]);
    // Phase A1: one login form serves admins, staff and agents — a username must be unique across them.
    if (column === 'username' && (await trx('api_staff_users').where('username', value).first())) {
      throw duplicate('AGENT_EXISTS', `${labels[column]} already exists.`, paths[column]);
    }
  }
}

export interface AgentCreate {
  name: string;
  phone: string;
  email: string;
  username: string;
  password: string;
  status: 'active' | 'inactive';
  referralCode?: string;
}

/** PHP add_agent: unique phone/email/username/referral code, bcrypt password, copy of the admin price tables. */
export async function createAgent(input: AgentCreate, actor: Principal) {
  const passwordHash = await phpPasswordHash(input.password);
  const id = await withTransaction(async (trx) => {
    await trx.raw('SELECT id FROM agents ORDER BY id DESC LIMIT 1 FOR UPDATE'); // serialise concurrent creates
    let referral = input.referralCode?.trim().toUpperCase();
    await assertUnique(trx, {
      phone: input.phone,
      email: input.email,
      username: input.username,
      referral_code: referral,
    });
    while (!referral) {
      const candidate = randomBytes(4).toString('hex').toUpperCase(); // PHP: 8 upper-case hex characters
      if (!(await trx('agents').where('referral_code', candidate).first())) referral = candidate;
    }
    const [agentId] = await trx('agents').insert({
      name: input.name,
      phone: input.phone,
      email: input.email,
      username: input.username,
      password: passwordHash,
      status: input.status,
      referral_code: referral,
      created_at: currentDateTime(),
    });
    const copied = await copyAdminPriceTables(Number(agentId), trx);
    await audit(
      actor,
      'admin.agent.create',
      { type: 'agents', id: Number(agentId) },
      { after: { name: input.name, username: input.username, referralCode: referral, priceTablesCopied: copied } },
      trx,
    );
    return Number(agentId);
  });
  return getAgent(id);
}

export interface AgentUpdate {
  name?: string;
  email?: string;
  status?: 'active' | 'inactive';
  password?: string;
}

/** PHP edit_agent: name, email, status and optionally the password. Deactivation ends the agent's sessions. */
export async function updateAgent(id: number, input: AgentUpdate, actor: Principal) {
  const passwordHash = input.password ? await phpPasswordHash(input.password) : undefined;
  await withTransaction(async (trx) => {
    const before = await trx<AgentsRow>('agents').where('id', id).forUpdate().first();
    if (!before) throw notFound('Agent not found');
    if (input.email && input.email !== before.email) await assertUnique(trx, { email: input.email }, id);
    const changes: Partial<AgentsRow> = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.email !== undefined) changes.email = input.email;
    if (input.status !== undefined) changes.status = input.status;
    if (passwordHash) changes.password = passwordHash;
    if (!Object.keys(changes).length) return;
    await trx('agents').where('id', id).update(changes);
    if (input.status === 'inactive' || passwordHash) {
      await refreshTokensRepository.revokeAllForSubject('agent', String(id), currentDateTime(), trx);
    }
    const { password: _old, ...safeBefore } = before;
    await audit(
      actor,
      'admin.agent.update',
      { type: 'agents', id },
      { before: safeBefore, after: { ...input, password: passwordHash ? '(changed)' : undefined } },
      trx,
    );
  });
  return getAgent(id);
}

/**
 * PHP delete_agent: customers are moved to "no agent" (agent_id 0) and the agent is deleted.
 * Node refuses while the agent still has unpaid commission (it would disappear).
 */
export async function deleteAgent(id: number, actor: Principal) {
  return withTransaction(async (trx) => {
    const agent = await trx<AgentsRow>('agents').where('id', id).forUpdate().first();
    if (!agent) throw notFound('Agent not found');
    const totals = await trx('commission_earned').where('agent_id', id).sum({ balance: 'commission_earned' }).first();
    const balance = legacyMoney((totals as { balance?: string } | undefined)?.balance);
    if (balance.gt(0)) {
      throw inUse('AGENT_HAS_BALANCE', 'Pay out the agent commission before deleting the agent', {
        commissionBalance: balance.toFixed(2),
      });
    }
    const moved = await trx('users').where('agent_id', id).update({ agent_id: 0 });
    await trx('agents').where('id', id).delete();
    await refreshTokensRepository.revokeAllForSubject('agent', String(id), currentDateTime(), trx);
    const { password: _pw, ...safe } = agent;
    await audit(
      actor,
      'admin.agent.delete',
      { type: 'agents', id },
      { before: safe, after: { customersMoved: moved } },
      trx,
    );
    return { id, deleted: true, customersMoved: moved };
  });
}

// ---------------------------------------------------------------------------
// Commission rules (agent_commision for digits, agent_commission_kubera)
// ---------------------------------------------------------------------------

export interface DigitCommissionInput {
  com1d: string;
  com2d: string;
  winCom1d: string;
  winCom2d: string;
  tiers3d: { priceSelectionId: number; ticketCom: string; winAbcCom: number; winBcCom: number; winCCom: number }[];
  tiers4d: {
    priceSelectionId: number;
    ticketCom: string;
    winAbcdCom: number;
    winBcdCom: number;
    winCdCom: number;
    winDCom: number;
  }[];
}

async function requireAgent(id: number, trx?: Knex.Transaction): Promise<AgentsRow> {
  const agent = await (trx ?? db)<AgentsRow>('agents').where('id', id).first();
  if (!agent) throw notFound('Agent not found');
  return agent;
}

/** Digit and Kubera commission rules of an agent, grouped per sub-category. */
export async function getCommissions(agentId: number) {
  await requireAgent(agentId);
  const [rules, kubera, adminTables, agentTables] = await Promise.all([
    db<AgentCommisionRow>('agent_commision').where('agent_id', agentId).orderBy('id'),
    db<AgentCommissionKuberaRow>('agent_commission_kubera').where('agent_id', agentId).orderBy('id'),
    db<Lottery3dRow>('3d_lottery').where('agent_id', 0),
    db<Lottery3dRow>('3d_lottery').where('agent_id', agentId),
  ]);
  const agentTableIds = agentTables.map((t) => t.id);
  const [tiers3d, tiers4d] = agentTableIds.length
    ? await Promise.all([
        db<PriceSelections3dRow>('3d_price_selections').whereIn('lottery_id', agentTableIds.map(String)),
        db<PriceSelections4dRow>('4d_price_selections').whereIn('lottery_id', agentTableIds),
      ])
    : [[], []];
  const label3d = new Map(tiers3d.map((t) => [t.id, t.type_name]));
  const label4d = new Map(tiers4d.map((t) => [t.id, t.type_name]));
  // The purchase code reads rules by the admin price-table id; the PHP panel saved the sub-category id.
  const subCategoryOf = (lotteryId: number) =>
    Number(adminTables.find((t) => t.id === lotteryId)?.category ?? lotteryId);

  const groups = new Map<number, AgentCommisionRow[]>();
  for (const rule of rules) groups.set(rule.lottery_id, [...(groups.get(rule.lottery_id) ?? []), rule]);
  return {
    digits: [...groups.entries()].map(([lotteryId, rows]) => ({
      subCategoryId: subCategoryOf(lotteryId),
      lotteryId,
      com1d: rows[0]!['1d_com'],
      com2d: rows[0]!['2d_com'],
      winCom1d: rows[0]!['1d_win_com'],
      winCom2d: rows[0]!['2d_win_com'],
      tiers3d: rows
        .filter((r) => r['3d_price_selection_id'] > 0)
        .map((r) => ({
          ruleId: r.id,
          priceSelectionId: r['3d_price_selection_id'],
          label: label3d.get(r['3d_price_selection_id']) ?? null,
          ticketCom: r['3d_com'],
          winAbcCom: r.win_amount_abc_com,
          winBcCom: r.win_amount_bc_com,
          winCCom: r.win_amount_c_com,
        })),
      tiers4d: rows
        .filter((r) => r['4d_price_selection_id'] > 0)
        .map((r) => ({
          ruleId: r.id,
          priceSelectionId: r['4d_price_selection_id'],
          label: label4d.get(r['4d_price_selection_id']) ?? null,
          ticketCom: r['4d_com'],
          winAbcdCom: r.win_amount_abcd_com,
          winBcdCom: r.win_amount_bcd_com,
          winCdCom: r.win_amount_cd_com,
          winDCom: r.win_amount_d_com,
        })),
    })),
    kubera: kubera.map((k) => ({
      id: k.id,
      subCategoryId: k.category_id,
      ticketCommission: k.ticket_commission,
      winCommission: k.win_commission,
      createdAt: k.created_at,
    })),
  };
}

/**
 * PHP store_agent_commission / update_agent_commission, as one "replace" call:
 * the agent's rules for the sub-category are rewritten in one transaction.
 * Rows carry `lottery_id` = the admin price-table id — the value the purchase and
 * settlement code look up (the PHP panel stored the sub-category id, which only
 * works while both ids happen to be equal).
 */
export async function setDigitCommission(
  agentId: number,
  subCategoryId: number,
  input: DigitCommissionInput,
  actor: Principal,
) {
  await withTransaction(async (trx) => {
    await requireAgent(agentId, trx);
    await requireCategory(subCategoryId, 'digits', 'subCategoryId', trx);
    const [adminTable, agentTable] = await Promise.all([
      trx<Lottery3dRow>('3d_lottery')
        .where({ category: String(subCategoryId), agent_id: 0 })
        .first(),
      trx<Lottery3dRow>('3d_lottery')
        .where({ category: String(subCategoryId), agent_id: agentId })
        .first(),
    ]);
    if (!adminTable) throw invalidField('subCategoryId', 'The sub-category has no admin price table');
    if (!agentTable) throw inUse('AGENT_PRICES_MISSING', 'Add agent ticket price first.');

    const [own3d, own4d] = await Promise.all([
      trx('3d_price_selections')
        .select('id')
        .where({ lottery_id: String(agentTable.id), agent_id: agentId }),
      trx('4d_price_selections').select('id').where({ lottery_id: agentTable.id, agent_id: agentId }),
    ]);
    const ids3d = new Set((own3d as { id: number }[]).map((r) => r.id));
    const ids4d = new Set((own4d as { id: number }[]).map((r) => r.id));
    input.tiers3d.forEach((t, i) => {
      if (!ids3d.has(t.priceSelectionId))
        throw invalidField(`tiers3d.${i}.priceSelectionId`, "Not one of the agent's 3D tiers");
    });
    input.tiers4d.forEach((t, i) => {
      if (!ids4d.has(t.priceSelectionId))
        throw invalidField(`tiers4d.${i}.priceSelectionId`, "Not one of the agent's 4D tiers");
    });

    const lotteryKeys = [...new Set([adminTable.id, subCategoryId])];
    const before = await trx('agent_commision')
      .where('agent_id', agentId)
      .whereIn('lottery_id', lotteryKeys)
      .forUpdate();
    await trx('agent_commision').where('agent_id', agentId).whereIn('lottery_id', lotteryKeys).delete();

    const base = {
      agent_id: agentId,
      lottery_id: adminTable.id,
      '1d_com': input.com1d,
      '2d_com': input.com2d,
      '1d_win_com': input.winCom1d,
      '2d_win_com': input.winCom2d,
      '3d_price_selection_id': 0,
      '4d_price_selection_id': 0,
      '3d_com': '',
      '4d_com': '',
      win_amount_c_com: 0,
      win_amount_abc_com: 0,
      win_amount_bc_com: 0,
      win_amount_abcd_com: 0,
      win_amount_bcd_com: 0,
      win_amount_cd_com: 0,
      win_amount_d_com: 0,
      created_at: today(),
    };
    const rows = [
      ...input.tiers3d.map((t) => ({
        ...base,
        '3d_price_selection_id': t.priceSelectionId,
        '3d_com': t.ticketCom,
        win_amount_abc_com: t.winAbcCom,
        win_amount_bc_com: t.winBcCom,
        win_amount_c_com: t.winCCom,
      })),
      ...input.tiers4d.map((t) => ({
        ...base,
        '4d_price_selection_id': t.priceSelectionId,
        '4d_com': t.ticketCom,
        win_amount_abcd_com: t.winAbcdCom,
        win_amount_bcd_com: t.winBcdCom,
        win_amount_cd_com: t.winCdCom,
        win_amount_d_com: t.winDCom,
      })),
    ];
    // 1D/2D commission alone still needs a row (PHP saved nothing without 3D/4D tiers).
    await trx('agent_commision').insert(rows.length ? rows : [base]);
    await audit(
      actor,
      'admin.agent_commission.set',
      { type: 'agent_commision', id: `${agentId}:${subCategoryId}` },
      { before, after: input },
      trx,
    );
  });
  return getCommissions(agentId);
}

export async function deleteDigitCommission(agentId: number, subCategoryId: number, actor: Principal) {
  return withTransaction(async (trx) => {
    await requireAgent(agentId, trx);
    const adminTable = await trx<Lottery3dRow>('3d_lottery')
      .where({ category: String(subCategoryId), agent_id: 0 })
      .first();
    const lotteryKeys = [...new Set([adminTable?.id ?? subCategoryId, subCategoryId])];
    const before = await trx('agent_commision')
      .where('agent_id', agentId)
      .whereIn('lottery_id', lotteryKeys)
      .forUpdate();
    if (!before.length) throw notFound('No commission rules for this sub-category');
    await trx('agent_commision').where('agent_id', agentId).whereIn('lottery_id', lotteryKeys).delete();
    await audit(
      actor,
      'admin.agent_commission.delete',
      { type: 'agent_commision', id: `${agentId}:${subCategoryId}` },
      { before },
      trx,
    );
    return { agentId, subCategoryId, deleted: before.length };
  });
}

/** PHP store/update_agent_commission_kubera — one rule per agent and Kubera sub-category. */
export async function setKuberaCommission(
  agentId: number,
  subCategoryId: number,
  input: { ticketCommission: string; winCommission: string },
  actor: Principal,
) {
  await withTransaction(async (trx) => {
    await requireAgent(agentId, trx);
    await requireCategory(subCategoryId, 'kubera', 'subCategoryId', trx);
    const before = await trx<AgentCommissionKuberaRow>('agent_commission_kubera')
      .where({ agent_id: agentId, category_id: subCategoryId })
      .forUpdate()
      .first();
    const values = { ticket_commission: input.ticketCommission, win_commission: input.winCommission };
    if (before) await trx('agent_commission_kubera').where('id', before.id).update(values);
    else await trx('agent_commission_kubera').insert({ agent_id: agentId, category_id: subCategoryId, ...values });
    await audit(
      actor,
      'admin.agent_commission_kubera.set',
      { type: 'agent_commission_kubera', id: `${agentId}:${subCategoryId}` },
      { before, after: values },
      trx,
    );
  });
  return getCommissions(agentId);
}

export async function deleteKuberaCommission(agentId: number, subCategoryId: number, actor: Principal) {
  return withTransaction(async (trx) => {
    const before = await trx('agent_commission_kubera')
      .where({ agent_id: agentId, category_id: subCategoryId })
      .forUpdate();
    if (!before.length) throw notFound('No Kubera commission rule for this sub-category');
    await trx('agent_commission_kubera').where({ agent_id: agentId, category_id: subCategoryId }).delete();
    await audit(
      actor,
      'admin.agent_commission_kubera.delete',
      { type: 'agent_commission_kubera', id: `${agentId}:${subCategoryId}` },
      { before },
      trx,
    );
    return { agentId, subCategoryId, deleted: before.length };
  });
}

// ---------------------------------------------------------------------------
// Payouts (PHP add_payout) and reports
// ---------------------------------------------------------------------------

/**
 * Pays commission out to an agent: the commission row is locked, the amount
 * must be positive and covered by the balance (PHP compared without a lock and
 * accepted any amount, including negative ones).
 */
export async function payAgent(agentId: number, amount: string, actor: Principal) {
  return withTransaction(async (trx) => {
    return payAgentInTransaction(agentId, amount, actor, trx);
  });
}

async function payAgentInTransaction(
  agentId: number,
  amount: string,
  actor: Principal,
  trx: Knex.Transaction,
  approvedRequestId?: number,
) {
  await requireAgent(agentId, trx);
  const rows = (await trx('commission_earned')
    .select('id', 'commission_earned')
    .where('agent_id', agentId)
    .orderBy('id')
    .forUpdate()) as { id: number; commission_earned: string | null }[];
  const balance = sum(rows.map((row) => legacyMoney(row.commission_earned).toFixed(2)));
  const pendingQuery = trx('api_agent_withdrawal_requests')
    .where({ agent_id: agentId, status: 'pending' })
    .sum({ amount: 'amount' });
  if (approvedRequestId !== undefined) pendingQuery.whereNot('id', approvedRequestId);
  const pending = (await pendingQuery.first()) as { amount?: string } | undefined;
  const available = balance.minus(legacyMoney(pending?.amount));
  const value = money(amount);
  if (!rows.length || available.lt(value)) {
    throw inUse('INSUFFICIENT_BALANCE', 'Insufficient Balance!', {
      required: value.toFixed(2),
      available: available.toFixed(2),
    });
  }

  const payout = { agent_id: agentId, date: today(), time: currentTime(), payout_amount: value.toFixed(2) };
  const [id] = await trx('agent_payouts').insert(payout);
  let remainder = value;
  for (const row of rows) {
    if (!remainder.greaterThan(0)) break;
    const rowBalance = legacyMoney(row.commission_earned);
    const deduction = rowBalance.lessThan(remainder) ? rowBalance : remainder;
    if (!deduction.greaterThan(0)) continue;
    await trx('commission_earned')
      .where('id', row.id)
      .update({ commission_earned: trx.raw('commission_earned - ?', [deduction.toFixed(2)]) });
    remainder = remainder.minus(deduction);
  }
  const after = { id: Number(id), ...payout, balanceAfter: balance.minus(value).toFixed(2) };
  await audit(
    actor,
    'admin.agent.payout',
    { type: 'agent_payouts', id: after.id },
    { before: { balance: balance.toFixed(2) }, after },
    trx,
  );
  return after;
}

export async function decideAgentWithdrawal(
  id: number,
  decision: 'approve' | 'reject',
  actor: Principal,
  note?: string,
) {
  return withTransaction(async (trx) => {
    const request = await trx('api_agent_withdrawal_requests').where('id', id).forUpdate().first();
    if (!request) throw notFound('Agent withdrawal request not found');
    if (request.status !== 'pending') {
      throw conflict('WITHDRAWAL_ALREADY_DECIDED', 'This agent withdrawal request has already been decided');
    }

    const payout =
      decision === 'approve'
        ? await payAgentInTransaction(Number(request.agent_id), String(request.amount), actor, trx, Number(request.id))
        : null;
    const status = decision === 'approve' ? 'paid' : 'rejected';
    const decidedAt = currentDateTime();
    await trx('api_agent_withdrawal_requests')
      .where('id', id)
      .update({
        status,
        decided_by_type: actor.type,
        decided_by_id: String(actor.id),
        decided_at: decidedAt,
        payout_id: payout?.id ?? null,
        note: note ?? null,
      });
    const result = {
      id,
      agentId: Number(request.agent_id),
      amount: legacyMoney(request.amount).toFixed(2),
      status,
      decidedAt,
      payoutId: payout?.id ?? null,
      note: note ?? null,
    };
    await audit(
      actor,
      `admin.agent.withdrawal.${decision}`,
      { type: 'api_agent_withdrawal_requests', id },
      { before: { status: request.status }, after: result },
      trx,
    );
    return result;
  });
}

/** PHP get_payouts($start, $end, $agent). */
export async function listPayouts(filter: { from?: string; to?: string; agentId?: number }) {
  const query = db('agent_payouts as p')
    .leftJoin('agents as a', 'a.id', 'p.agent_id')
    .select('p.id', 'p.agent_id', 'p.date', 'p.time', 'p.payout_amount', 'a.name as agent_name')
    .orderBy([
      { column: 'p.date', order: 'desc' },
      { column: 'p.id', order: 'desc' },
    ]);
  if (filter.from) query.where('p.date', '>=', filter.from);
  if (filter.to) query.where('p.date', '<=', filter.to);
  if (filter.agentId) query.where('p.agent_id', filter.agentId);
  const rows = (await query) as {
    id: number;
    agent_id: number;
    date: string;
    time: string;
    payout_amount: string;
    agent_name: string | null;
  }[];
  return {
    payouts: rows.map((p) => ({
      id: p.id,
      agentId: p.agent_id,
      agentName: p.agent_name,
      date: p.date,
      time: p.time,
      amount: legacyMoney(p.payout_amount).toFixed(2),
    })),
    total: sum(rows.map((p) => p.payout_amount)).toFixed(2),
  };
}

export interface CommissionReportFilter {
  kind: 'digits' | 'kubera';
  agentId?: number;
  subCategoryId?: number;
  drawId?: number;
  from: string;
  to: string;
}

/**
 * PHP get_earned_history / Agent::commission_earned_history: commission per draw,
 * position (and 3D/4D tier) for a date range, with totals. Same SQL as PHP
 * (win commission = count × per-ticket win commission).
 */
const NEWEST_DRAW_FIRST = 'MAX(dg.draw_date) DESC, MAX(dg.draw_time) DESC, ace.ticket_id DESC';

export async function commissionReport(filter: CommissionReportFilter) {
  const digits = filter.kind === 'digits';
  const query = db('agent_commission_earned as ace')
    .leftJoin(`${digits ? 'lotterygames' : 'kubera_lotterygames'} as dg`, 'dg.id', 'ace.ticket_id')
    .leftJoin('agents as ag', 'ag.id', 'ace.agent_id')
    .where('ace.category', digits ? 1 : 3)
    .where('ace.date', '>=', filter.from)
    .where('ace.date', '<=', filter.to);
  if (filter.agentId) query.where('ace.agent_id', filter.agentId);
  if (filter.subCategoryId) query.where('ace.sub_category', filter.subCategoryId);
  if (filter.drawId) query.where('ace.ticket_id', filter.drawId);

  const totals = db.raw(
    'SUM(ace.count) AS total_sales, SUM(ace.ticket_commission) AS ticket_commission, SUM(ace.count * ace.win_commission) AS win_commission',
  );
  let rows: Record<string, string | number | null>[];
  // Grouped per agent (owner 2026-12-10: one line per agent, with our price and the agent's price).
  if (digits) {
    const typeName = "CASE WHEN ace.`3d_id` > 0 THEN t3.type_name WHEN ace.`4d_id` > 0 THEN t4.type_name ELSE '' END";
    rows = await query
      .leftJoin('ticket_category as tc', 'tc.id', 'ace.sub_category')
      .leftJoin('3d_price_selections as t3', 't3.id', 'ace.3d_id')
      .leftJoin('4d_price_selections as t4', 't4.id', 'ace.4d_id')
      .select(
        'ace.game_type',
        'ace.sub_category',
        'tc.sub_category as sub_category_name',
        'ace.ticket_id',
        'ace.selected_position',
        'ace.agent_id',
        'ag.name as agent_name',
        'ace.3d_id as price_3d_id',
        'ace.4d_id as price_4d_id',
        db.raw(`${typeName} AS type_name`),
        totals,
      )
      .groupBy(
        'ace.game_type',
        'ace.sub_category',
        'tc.sub_category',
        'ace.ticket_id',
        'ace.selected_position',
        'ace.agent_id',
        'ag.name',
        'ace.3d_id',
        'ace.4d_id',
        db.raw(typeName),
      )
      .orderByRaw(NEWEST_DRAW_FIRST)
      .orderBy([{ column: 'ace.game_type' }, { column: 'ace.selected_position' }]);
  } else {
    rows = await query
      .select(
        'ace.sub_category',
        'ace.ticket_id',
        'ace.selected_position',
        'ace.agent_id',
        'ag.name as agent_name',
        totals,
      )
      .groupBy('ace.sub_category', 'ace.ticket_id', 'ace.selected_position', 'ace.agent_id', 'ag.name')
      .orderByRaw(NEWEST_DRAW_FIRST)
      .orderBy('ace.selected_position');
  }

  // Price margin per ticket from today's price tables (owner 2026-12-10: split using current
  // prices; a price changed after the sale makes the split approximate, the total stays exact).
  // ours = our (admin) price, agent = the agent's price; margin per ticket = agent − ours, the same
  // rule as the ticket commission at sale time. ours is null when we have no matching price row.
  type Prices = { ours: Money | null; agent: Money | null; margin: Money };
  const digitPricings = new Map<string, Promise<DigitPricing>>();
  const kuberaPrices = new Map<string, Promise<Prices>>();
  const pricesPerTicket = (r: Record<string, string | number | null>): Promise<Prices> => {
    const key = `${r.sub_category}:${r.agent_id}`;
    if (!digits) {
      if (!kuberaPrices.has(key))
        kuberaPrices.set(
          key,
          loadKuberaPricing(String(r.sub_category), Number(r.agent_id)).then((p) => ({
            ours: p.unitPrice ? p.unitPrice.minus(p.extra) : null,
            agent: p.unitPrice,
            margin: p.extra,
          })),
        );
      return kuberaPrices.get(key)!;
    }
    if (!digitPricings.has(key)) digitPricings.set(key, loadDigitPricing(String(r.sub_category), Number(r.agent_id)));
    const type = String(r.game_type);
    const priceId =
      type === '3D' ? Number(r.price_3d_id) || null : type === '4D' ? Number(r.price_4d_id) || null : null;
    return digitPricings
      .get(key)!
      .then((p) => ({ ...digitPricePair(p, type, priceId), margin: digitPriceMargin(p, type, priceId) }));
  };

  const merged = new Map<
    string,
    {
      drawId: number;
      subCategoryId: number;
      subCategoryName: string | null;
      agentId: number;
      agentName: string | null;
      ourPrice: Money | null;
      agentPrice: Money | null;
      gameType: string;
      tier: string | null;
      position: string;
      tickets: number;
      ticketCommission: Money;
      priceMargin: Money;
      winCommission: Money;
    }
  >();
  for (const r of rows) {
    const tier = digits ? (r.type_name as string) || 'Normal' : null;
    const gameType = (r.game_type as string | undefined) ?? 'Kubera';
    const key = [r.ticket_id, r.sub_category, r.agent_id, gameType, tier, r.selected_position].join('|');
    const tickets = Number(r.total_sales ?? 0);
    const prices = await pricesPerTicket(r);
    const margin = money(tickets).times(prices.margin);
    const line = merged.get(key);
    if (line) {
      line.tickets += tickets;
      line.ticketCommission = line.ticketCommission.plus(legacyMoney(r.ticket_commission));
      line.priceMargin = line.priceMargin.plus(margin);
      line.winCommission = line.winCommission.plus(legacyMoney(r.win_commission));
    } else {
      merged.set(key, {
        drawId: Number(r.ticket_id),
        subCategoryId: Number(r.sub_category),
        subCategoryName: (r.sub_category_name as string | undefined) ?? null,
        agentId: Number(r.agent_id),
        agentName: (r.agent_name as string | null) ?? null,
        ourPrice: prices.ours,
        agentPrice: prices.agent,
        gameType,
        tier,
        position: r.selected_position as string,
        tickets,
        ticketCommission: legacyMoney(r.ticket_commission),
        priceMargin: margin,
        winCommission: legacyMoney(r.win_commission),
      });
    }
  }
  const lines = [...merged.values()].map((l) => ({
    drawId: l.drawId,
    subCategoryId: l.subCategoryId,
    subCategoryName: l.subCategoryName,
    agentId: l.agentId,
    agentName: l.agentName,
    gameType: l.gameType,
    tier: l.tier,
    position: l.position,
    tickets: l.tickets,
    /** Owner 2026-12-10: price per ticket — ours and the agent's (null = no matching price row). */
    ourPrice: l.ourPrice?.toFixed(2) ?? null,
    agentPrice: l.agentPrice?.toFixed(2) ?? null,
    ticketCommission: l.ticketCommission.toFixed(2),
    /** Owner 2026-12-10: ticket commission = rate commission + price margin. */
    rateCommission: l.ticketCommission.minus(l.priceMargin).toFixed(2),
    /** Owner 2026-12-10: commission rate per ticket, so a line reads tickets × (rate + agent price − our price). */
    ratePerTicket: l.tickets ? l.ticketCommission.minus(l.priceMargin).dividedBy(l.tickets).toFixed(2) : '0.00',
    priceMargin: l.priceMargin.toFixed(2),
    winCommission: l.winCommission.toFixed(2),
  }));
  return {
    filter,
    lines,
    totals: {
      tickets: lines.reduce((n, l) => n + l.tickets, 0),
      ticketCommission: sum(lines.map((l) => l.ticketCommission)).toFixed(2),
      rateCommission: sum(lines.map((l) => l.rateCommission)).toFixed(2),
      priceMargin: sum(lines.map((l) => l.priceMargin)).toFixed(2),
      winCommission: sum(lines.map((l) => l.winCommission)).toFixed(2),
    },
  };
}
