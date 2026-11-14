import { exec, type Executor } from '../executor.js';
import type {
  AgentCommisionRow,
  AgentCommissionEarnedRow,
  AgentCommissionKuberaRow,
  AgentPayoutsRow,
  CommissionEarnedRow,
} from '../schema.generated.js';

/** Agent commission rules, earned commission rows, running totals and payouts. */

export type NewEarnedCommission = Partial<Omit<AgentCommissionEarnedRow, 'id'>> &
  Pick<AgentCommissionEarnedRow, 'agent_id' | 'user_id' | 'ticket_id' | 'game_type' | 'selected_position' | 'count'>;

export const agentCommissionsRepository = {
  /** Digit commission rules for an agent on one admin price table (`3d_lottery.id`). */
  listDigitRules(agentId: number, lotteryId: number, trx?: Executor): Promise<AgentCommisionRow[]> {
    return exec(trx)<AgentCommisionRow>('agent_commision')
      .where({ agent_id: agentId, lottery_id: lotteryId })
      .orderBy('id');
  },

  /** PHP uses the first Kubera rule of the agent. */
  findKuberaRule(agentId: number, trx?: Executor): Promise<AgentCommissionKuberaRow | undefined> {
    return exec(trx)<AgentCommissionKuberaRow>('agent_commission_kubera')
      .where('agent_id', agentId)
      .orderBy('id')
      .first();
  },

  async insertEarned(rows: NewEarnedCommission[], trx: Executor): Promise<void> {
    // Legacy NOT NULL columns without defaults get the same values PHP leaves behind.
    const prepared = rows.map((row) => ({
      category: 0,
      sub_category: 0,
      number: 0,
      amount: '0.00',
      '3d_id': '',
      '4d_id': '',
      ticket_commission: '0.00',
      win_commission: '0.00',
      date: '0000-00-00',
      ...row,
    }));
    for (let i = 0; i < prepared.length; i += 500) {
      await trx('agent_commission_earned').insert(prepared.slice(i, i + 500));
    }
  },

  setWinCommission(
    where: Pick<AgentCommissionEarnedRow, 'agent_id' | 'user_id' | 'ticket_id' | 'selected_position'> & {
      number: string | number;
      '3d_id'?: string | number;
      '4d_id'?: string | number;
    },
    winCommission: string,
    trx: Executor,
  ): Promise<number> {
    return trx('agent_commission_earned').where(where).update({ win_commission: winCommission });
  },

  listEarnedByAgent(agentId: number, trx?: Executor): Promise<AgentCommissionEarnedRow[]> {
    return exec(trx)<AgentCommissionEarnedRow>('agent_commission_earned')
      .where('agent_id', agentId)
      .orderBy('id', 'desc');
  },
};

export const commissionTotalsRepository = {
  findByAgent(agentId: number, trx?: Executor): Promise<CommissionEarnedRow | undefined> {
    return exec(trx)<CommissionEarnedRow>('commission_earned').where('agent_id', agentId).orderBy('id').first();
  },

  /**
   * Adds to the agent's running totals (creates the row on first sale).
   * The row is locked and updated in place; call it LAST in the transaction (PERF-01).
   */
  async add(agentId: number, delta: { sales?: string; commission?: string }, trx: Executor): Promise<void> {
    const sales = delta.sales ?? '0';
    const commission = delta.commission ?? '0';
    const existing = await trx('commission_earned')
      .select('id')
      .where('agent_id', agentId)
      .orderBy('id')
      .forUpdate()
      .first();
    if (existing) {
      await trx('commission_earned')
        .where('id', existing.id)
        .update({
          total_sales: trx.raw('COALESCE(total_sales, 0) + ?', [sales]),
          commission_earned: trx.raw('COALESCE(commission_earned, 0) + ?', [commission]),
        });
    } else {
      await trx('commission_earned').insert({ agent_id: agentId, total_sales: sales, commission_earned: commission });
    }
  },
};

export const agentPayoutsRepository = {
  listByAgent(agentId: number, trx?: Executor): Promise<AgentPayoutsRow[]> {
    return exec(trx)<AgentPayoutsRow>('agent_payouts').where('agent_id', agentId).orderBy('id', 'desc');
  },

  async create(data: Omit<AgentPayoutsRow, 'id' | 'created_at'>, trx?: Executor): Promise<number> {
    const [id] = await exec(trx)('agent_payouts').insert(data);
    return Number(id);
  },
};
