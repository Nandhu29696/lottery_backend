/**
 * Owner decision 2026-12-11: an agent's own customer account (same phone as the agent) that was
 * not linked to the agent earned no commission (PHP and Node pay commission only through
 * users.agent_id). This script, per agent:user pair:
 *   1. adds the missing ticket commission for the account's past DIGIT tickets, at the agent's
 *      commission rates as set today (no price margin: the tickets were bought at our price;
 *      no win commission; Kubera waits until a Kubera rate is set), one agent_commission_earned
 *      row per ticket line, dated the day it was bought, and adds the totals to commission_earned
 *      (sales = tickets × our price today: digits_prizeselection.amount is not a reliable price —
 *      PHP versions stored a line total or the commission there);
 *   2. links the account to the agent (users.agent_id), so future tickets earn commission normally.
 *
 *   npx tsx scripts/backfill-own-commission.ts --pairs 12:13,9:12             # dry run: prints only
 *   npx tsx scripts/backfill-own-commission.ts --pairs 12:13,9:12 --apply     # writes (one transaction)
 *
 * With --apply it first saves a backup (the users rows, the agents' commission_earned rows) and,
 * after the write, a rollback file listing the inserted rows and totals, to ../backups/.
 * Refuses a pair when the phones differ, the account is linked to another agent, or the account
 * already has commission rows (nothing is written twice). Kubera tickets are counted, not paid.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../src/db/knex.js';
import { auditRepository } from '../src/db/repositories/system.repository.js';
import { legacyMoney, money, sum, type Money } from '../src/common/money.js';
import { currentDateTime } from '../src/common/time.js';
import {
  digitUnitPrice,
  loadDigitPricing,
  type DigitPricing,
  type DigitType,
} from '../src/modules/orders/digit-pricing.js';

const argv = process.argv.slice(2);
const apply = argv.includes('--apply');
const pairsArg = argv[argv.indexOf('--pairs') + 1];
if (!argv.includes('--pairs') || !pairsArg) throw new Error('--pairs agentId:userId[,agentId:userId] is required');
const pairs = pairsArg.split(',').map((p) => {
  const [agentId, userId] = p.split(':').map(Number);
  if (!agentId || !userId) throw new Error(`bad pair "${p}"`);
  return { agentId, userId };
});

const backupDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'backups');
const stamp = currentDateTime()
  .replace(/[^0-9]/g, '')
  .slice(0, 14);
const last10 = (s: unknown) =>
  String(s ?? '')
    .replace(/\D/g, '')
    .slice(-10);
const typeKey = (s: unknown) =>
  String(s ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? '')).slice(0, 10);

type Line = {
  id: number;
  ticket_id: number;
  category: string;
  sub_category: string;
  game_type: string;
  selected_position: string;
  number: string;
  count: number;
  amount: string | null;
  p3: number | null;
  p4: number | null;
  created_at: unknown;
};

/** The agent's commission rate per ticket for one line, as set today (Agents → Commission). */
async function rateFinder(agentId: number) {
  const cache = new Map<string, Money>();
  return async (line: Line): Promise<Money> => {
    const priceId = line.game_type === '3D' ? line.p3 : line.game_type === '4D' ? line.p4 : null;
    const key = `${line.sub_category}|${line.game_type}|${priceId ?? ''}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const admin = await db('3d_lottery').where({ category: line.sub_category, agent_id: 0 }).first();
    const rules = admin
      ? await db('agent_commision').where({ agent_id: agentId, lottery_id: admin.id }).orderBy('id')
      : [];
    let rate = money(0);
    if (line.game_type === '1D' || line.game_type === '2D') {
      rate = legacyMoney(rules[0]?.[line.game_type === '1D' ? '1d_com' : '2d_com']);
    } else if ((line.game_type === '3D' || line.game_type === '4D') && priceId) {
      // the ticket was bought from our price list; the agent's rule is set on the agent's own tier
      // of the same name (or, failing that, on the tier bought)
      const is3 = line.game_type === '3D';
      const table = is3 ? '3d_price_selections' : '4d_price_selections';
      const column = is3 ? '3d_price_selection_id' : '4d_price_selection_id';
      const bought = await db(table).where('id', priceId).first();
      const agentTable = await db('3d_lottery').where({ category: line.sub_category, agent_id: agentId }).first();
      const own =
        bought && agentTable
          ? (
              (await db(table).where({ agent_id: agentId }).whereRaw('lottery_id = ?', [agentTable.id])) as {
                id: number;
                type_name: string;
              }[]
            ).find((r) => typeKey(r.type_name) === typeKey(bought.type_name))
          : undefined;
      const rule =
        rules.find((r: Record<string, unknown>) => own && Number(r[column]) === own.id) ??
        rules.find((r: Record<string, unknown>) => Number(r[column]) === priceId);
      rate = legacyMoney(rule?.[is3 ? '3d_com' : '4d_com']);
    }
    cache.set(key, rate);
    return rate;
  };
}

type Plan = {
  agent: { id: number; name: string; phone: string };
  user: Record<string, unknown> & { id: number; agent_id: number | null };
  rows: Record<string, string | number>[];
  commission: Money;
  sales: Money;
  lastLineId: number;
  noRate: number;
  noPrice: number;
  kuberaTickets: number;
};

try {
  const plans: Plan[] = [];
  for (const { agentId, userId } of pairs) {
    const agent = await db('agents').select('id', 'name', 'phone').where('id', agentId).first();
    const user = await db('users').where('id', userId).first();
    if (!agent || !user) throw new Error(`agent ${agentId} or user ${userId} not found — nothing changed`);
    if (last10(agent.phone) !== last10(user.mobileNo))
      throw new Error(`user ${userId} is not ${agent.name}'s own account (phones differ) — nothing changed`);
    if (Number(user.agent_id) > 0 && Number(user.agent_id) !== agentId)
      throw new Error(`user ${userId} is linked to agent ${user.agent_id} — nothing changed`);
    const existing = await db('agent_commission_earned').where('user_id', userId).count({ n: '*' }).first();
    if (Number(existing?.n) > 0)
      throw new Error(
        `user ${userId} already has ${existing?.n} commission rows — nothing changed (no double back-fill)`,
      );

    const lines = (await db('digits_prizeselection as d')
      .join('lotterygames as g', 'g.id', 'd.ticket_id')
      .where('d.user_id', userId)
      .select(
        'd.id',
        'd.ticket_id',
        'g.category',
        'g.sub_category',
        'd.game_type',
        'd.selected_position',
        'd.number',
        'd.count',
        'd.amount',
        'd.3d_id as p3',
        'd.4d_id as p4',
        'd.created_at',
      )
      .orderBy('d.id')) as Line[];
    const rateOf = await rateFinder(agentId);
    const ourPricing = new Map<string, Promise<DigitPricing>>();
    const rows = [];
    const sales: Money[] = [];
    let noPrice = 0;
    for (const l of lines) {
      const rate = await rateOf(l);
      if (!ourPricing.has(l.sub_category)) ourPricing.set(l.sub_category, loadDigitPricing(l.sub_category, 0));
      const unit = digitUnitPrice(
        await ourPricing.get(l.sub_category)!,
        l.game_type as DigitType,
        l.game_type === '3D' ? l.p3 : l.game_type === '4D' ? l.p4 : null,
      );
      if (unit) sales.push(unit.times(l.count));
      else noPrice += l.count;
      rows.push({
        agent_id: agentId,
        user_id: userId,
        ticket_id: l.ticket_id,
        category: Number(l.category),
        sub_category: Number(l.sub_category),
        game_type: l.game_type,
        selected_position: l.selected_position,
        number: Number(l.number),
        count: l.count,
        date: dayOf(l.created_at),
        ticket_commission: money(l.count).times(rate).toFixed(2),
        '3d_id': l.p3 ? String(l.p3) : '',
        '4d_id': l.p4 ? String(l.p4) : '',
        amount: '0.00',
        win_commission: '0.00',
      });
    }
    const commission = sum(rows.map((r) => r.ticket_commission));
    const kubera = await db('kubera_prizeselection').where('user_id', userId).sum({ n: 'count' }).first();
    const noRate = rows.filter((r) => Number(r.ticket_commission) === 0).reduce((n, r) => n + r.count, 0);
    const salesTotal = sum(sales);
    plans.push({
      agent,
      user,
      rows,
      commission,
      sales: salesTotal,
      lastLineId: lines.at(-1)?.id ?? 0,
      noRate,
      noPrice,
      kuberaTickets: Number(kubera?.n ?? 0),
    });
    console.log(
      `${agent.name} (agent ${agentId}) ← user ${userId}: ${rows.length} lines, ${rows.reduce((n, r) => n + r.count, 0)} tickets, ` +
        `commission ₹${commission.toFixed(2)}, sales ₹${salesTotal.toFixed(2)} (tickets without our price ${noPrice}), tickets without a rate ${noRate}, ` +
        `Kubera tickets not paid ${kubera?.n ?? 0}`,
    );
  }
  const total = sum(plans.map((p) => p.commission));
  console.log(`TOTAL commission to add: ₹${total.toFixed(2)}`);
  if (!apply) {
    console.log('dry run — nothing written (add --apply to write)');
    process.exitCode = 0;
  } else {
    mkdirSync(backupDir, { recursive: true });
    const agentIds = plans.map((p) => p.agent.id);
    const backup = {
      takenAt: currentDateTime(),
      users: plans.map((p) => p.user),
      commissionEarned: await db('commission_earned').whereIn('agent_id', agentIds),
      maxAgentCommissionEarnedId: (await db('agent_commission_earned').max({ m: 'id' }).first())?.m ?? 0,
    };
    const backupFile = join(backupDir, `own-commission-backfill-${stamp}-backup.json`);
    writeFileSync(backupFile, JSON.stringify(backup, null, 2));
    console.log(`backup saved: ${backupFile}`);

    const result = await db.transaction(async (trx) => {
      const out = [];
      for (const p of plans) {
        // re-check inside the transaction: nothing bought or back-filled since the dry run
        const user = await trx('users').where('id', p.user.id).forUpdate().first();
        const newer = await trx('digits_prizeselection')
          .where('user_id', p.user.id)
          .where('id', '>', p.lastLineId)
          .first();
        const already = await trx('agent_commission_earned').where('user_id', p.user.id).first();
        if (newer || already || (Number(user.agent_id) > 0 && Number(user.agent_id) !== p.agent.id))
          throw new Error(`user ${p.user.id} changed since the dry run — nothing written; run again`);
        const before = Number((await trx('agent_commission_earned').max({ m: 'id' }).first())?.m ?? 0);
        for (let i = 0; i < p.rows.length; i += 500)
          await trx('agent_commission_earned').insert(p.rows.slice(i, i + 500));
        const after = Number((await trx('agent_commission_earned').max({ m: 'id' }).first())?.m ?? 0);
        const totals = await trx('commission_earned').where('agent_id', p.agent.id).orderBy('id').forUpdate().first();
        if (totals) {
          await trx('commission_earned')
            .where('id', totals.id)
            .update({
              total_sales: trx.raw('COALESCE(total_sales, 0) + ?', [p.sales.toFixed(2)]),
              commission_earned: trx.raw('COALESCE(commission_earned, 0) + ?', [p.commission.toFixed(2)]),
            });
        } else {
          await trx('commission_earned').insert({
            agent_id: p.agent.id,
            total_sales: p.sales.toFixed(2),
            commission_earned: p.commission.toFixed(2),
          });
        }
        await trx('users').where('id', p.user.id).update({ agent_id: p.agent.id, updated_at: currentDateTime() });
        const change = {
          before: { agentId: p.user.agent_id, commissionRows: 0 },
          after: {
            agentId: p.agent.id,
            commissionRows: p.rows.length,
            insertedIds: [before + 1, after],
            commission: p.commission.toFixed(2),
            sales: p.sales.toFixed(2),
            reason:
              "owner 2026-12-11: agent's own account linked; past digit ticket commission back-filled at today's rates",
          },
        };
        await auditRepository.record(
          {
            actorType: 'system',
            actorId: 'backfill-own-commission',
            action: 'admin.agent.own_commission_backfill',
            entityType: 'users',
            entityId: p.user.id,
            ...change,
          },
          trx,
        );
        out.push({
          agentId: p.agent.id,
          userId: p.user.id,
          previousAgentId: p.user.agent_id,
          insertedIds: [before + 1, after],
          rows: p.rows.length,
          commission: p.commission.toFixed(2),
          sales: p.sales.toFixed(2),
        });
      }
      return out;
    });
    const rollbackFile = join(backupDir, `own-commission-backfill-${stamp}-rollback.json`);
    writeFileSync(
      rollbackFile,
      JSON.stringify(
        {
          appliedAt: currentDateTime(),
          result,
          howToRollBack:
            'Per entry: DELETE FROM agent_commission_earned WHERE user_id = userId AND agent_id = agentId AND id BETWEEN insertedIds[0] AND insertedIds[1]; ' +
            'UPDATE commission_earned SET commission_earned = commission_earned - commission, total_sales = total_sales - sales WHERE agent_id = agentId; ' +
            'UPDATE users SET agent_id = previousAgentId WHERE id = userId. (If commission was paid out since, check the payouts first.)',
        },
        null,
        2,
      ),
    );
    console.log(`applied. rollback file: ${rollbackFile}`);
    for (const r of result) console.log(JSON.stringify(r));
  }
} finally {
  await db.destroy();
}
