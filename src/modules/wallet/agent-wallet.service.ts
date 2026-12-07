import { conflict, notFound } from '../../common/errors.js';
import { legacyMoney, money } from '../../common/money.js';
import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import type { Principal } from '../auth/tokens.service.js';
import { audit } from '../admin/admin-common.js';
import { withTransaction } from '../../db/transaction.js';

export interface AgentBankAccountInput {
  accountHolderName: string;
  accountNumber: string;
  ifsc: string;
  upiId: string;
  email: string;
}

const maskAccount = (accountNumber: string) => `****${accountNumber.slice(-4)}`;

export async function getAgentWallet(agentId: number) {
  const [agent, commission, pending, paid] = await Promise.all([
    db('agents').select('id').where('id', agentId).first(),
    db('commission_earned').where('agent_id', agentId).sum({ amount: 'commission_earned' }).first(),
    db('api_agent_withdrawal_requests')
      .where({ agent_id: agentId, status: 'pending' })
      .sum({ amount: 'amount' })
      .first(),
    db('agent_payouts').where('agent_id', agentId).sum({ amount: 'payout_amount' }).first(),
  ]);
  if (!agent) throw notFound('Agent not found');
  const commissionBalance = legacyMoney((commission as { amount?: string } | undefined)?.amount);
  const pendingWithdrawals = legacyMoney((pending as { amount?: string } | undefined)?.amount);
  return {
    agentId,
    commissionBalance: commissionBalance.toFixed(2),
    pendingWithdrawals: pendingWithdrawals.toFixed(2),
    availableForWithdrawal: commissionBalance.minus(pendingWithdrawals).toFixed(2),
    paidOut: legacyMoney((paid as { amount?: string } | undefined)?.amount).toFixed(2),
  };
}

export async function getAgentBankAccount(agentId: number) {
  const bank = await db('api_agent_bank_accounts').where('agent_id', agentId).first();
  return bank
    ? {
        accountHolderName: bank.account_holder_name as string,
        accountNumberMasked: maskAccount(bank.account_number as string),
        ifsc: bank.ifsc as string,
        upiId: bank.upi_id as string,
        email: bank.email as string,
      }
    : null;
}

export async function updateAgentBankAccount(agentId: number, input: AgentBankAccountInput, actor: Principal) {
  return withTransaction(async (trx) => {
    if (!(await trx('agents').select('id').where('id', agentId).forUpdate().first())) throw notFound('Agent not found');
    const pending = (await trx('api_agent_withdrawal_requests')
      .where({ agent_id: agentId, status: 'pending' })
      .count({ total: '*' })
      .first()) as { total?: number | string } | undefined;
    if (Number(pending?.total ?? 0) > 0) {
      throw conflict('WITHDRAWAL_PENDING', 'Bank details cannot change while a withdrawal request is pending');
    }

    const now = currentDateTime();
    const existing = await trx('api_agent_bank_accounts').where('agent_id', agentId).forUpdate().first();
    const details = {
      account_holder_name: input.accountHolderName,
      account_number: input.accountNumber,
      ifsc: input.ifsc,
      upi_id: input.upiId,
      email: input.email,
      updated_at: now,
    };
    let id: number;
    if (existing) {
      await trx('api_agent_bank_accounts').where('id', existing.id).update(details);
      id = Number(existing.id);
    } else {
      const [inserted] = await trx('api_agent_bank_accounts').insert({
        ...details,
        agent_id: agentId,
        created_at: now,
      });
      id = Number(inserted);
    }
    await audit(
      actor,
      existing ? 'agent.bank-account.update' : 'agent.bank-account.create',
      { type: 'api_agent_bank_accounts', id },
      {
        after: {
          accountHolderName: input.accountHolderName,
          accountNumberMasked: maskAccount(input.accountNumber),
          ifsc: input.ifsc,
          upiId: input.upiId,
          email: input.email,
        },
      },
      trx,
    );
    return { saved: true, created: !existing };
  });
}

export async function createAgentWithdrawalRequest(agentId: number, amountValue: string, actor: Principal) {
  return withTransaction(async (trx) => {
    const agent = await trx('agents').select('id').where('id', agentId).forUpdate().first();
    if (!agent) throw notFound('Agent not found');
    const balanceRows = (await trx('commission_earned')
      .select('id', 'commission_earned')
      .where('agent_id', agentId)
      .orderBy('id')
      .forUpdate()) as { id: number; commission_earned: string | null }[];
    const balance = balanceRows.reduce((total, row) => total.plus(legacyMoney(row.commission_earned)), money('0'));
    const pendingRow = (await trx('api_agent_withdrawal_requests')
      .where({ agent_id: agentId, status: 'pending' })
      .sum({ amount: 'amount' })
      .first()) as { amount?: string } | undefined;
    const pending = legacyMoney(pendingRow?.amount);
    const amount = money(amountValue);
    const available = balance.minus(pending);
    if (available.lt(amount)) {
      throw conflict('INSUFFICIENT_COMMISSION', 'Insufficient commission available for withdrawal', {
        requested: amount.toFixed(2),
        available: available.toFixed(2),
      });
    }
    if (!(await trx('api_agent_bank_accounts').where('agent_id', agentId).first())) {
      throw conflict('NO_BANK_ACCOUNT', 'Add a bank account before requesting a withdrawal');
    }

    const requestedAt = currentDateTime();
    const [id] = await trx('api_agent_withdrawal_requests').insert({
      agent_id: agentId,
      amount: amount.toFixed(2),
      status: 'pending',
      requested_at: requestedAt,
    });
    const result = { id: Number(id), amount: amount.toFixed(2), status: 'pending', requestedAt };
    await audit(
      actor,
      'agent.withdrawal.request',
      { type: 'api_agent_withdrawal_requests', id: result.id },
      { after: result },
      trx,
    );
    return result;
  });
}

export async function listAgentWithdrawalRequests(agentId: number, page: { offset: number; limit: number }) {
  const base = db('api_agent_withdrawal_requests').where('agent_id', agentId);
  const total = Number(
    ((await base.clone().count({ total: '*' }).first()) as { total?: number | string } | undefined)?.total ?? 0,
  );
  const rows = await base
    .clone()
    .select('id', 'amount', 'status', 'requested_at', 'decided_at', 'payout_id', 'note')
    .orderBy('id', 'desc')
    .limit(page.limit)
    .offset(page.offset);
  return {
    rows: rows.map((row) => ({
      id: Number(row.id),
      amount: legacyMoney(row.amount).toFixed(2),
      status: row.status,
      requestedAt: row.requested_at,
      decidedAt: row.decided_at,
      payoutId: row.payout_id === null ? null : Number(row.payout_id),
      note: row.note,
    })),
    total,
  };
}

export async function listAdminAgentWithdrawalRequests(filter: {
  offset: number;
  limit: number;
  status?: 'pending' | 'paid' | 'rejected';
}) {
  const base = db('api_agent_withdrawal_requests as w')
    .leftJoin('agents as a', 'a.id', 'w.agent_id')
    .leftJoin('api_agent_bank_accounts as b', 'b.agent_id', 'w.agent_id');
  if (filter.status) base.where('w.status', filter.status);
  const total = Number(
    ((await base.clone().countDistinct({ total: 'w.id' }).first()) as { total?: number | string } | undefined)?.total ??
      0,
  );
  const rows = await base
    .clone()
    .select(
      'w.id',
      'w.agent_id',
      'a.name as agent_name',
      'w.amount',
      'w.status',
      'w.requested_at',
      'w.decided_at',
      'w.decided_by_type',
      'w.decided_by_id',
      'w.payout_id',
      'w.note',
      'b.account_holder_name',
      'b.account_number',
      'b.ifsc',
      'b.upi_id',
      'b.email',
    )
    .orderBy('w.id', 'desc')
    .limit(filter.limit)
    .offset(filter.offset);
  return {
    rows: rows.map((row) => ({
      id: Number(row.id),
      agentId: Number(row.agent_id),
      agentName: row.agent_name,
      amount: legacyMoney(row.amount).toFixed(2),
      status: row.status,
      requestedAt: row.requested_at,
      decidedAt: row.decided_at,
      decidedBy: row.decided_by_type ? { type: row.decided_by_type, id: row.decided_by_id } : null,
      payoutId: row.payout_id === null ? null : Number(row.payout_id),
      note: row.note,
      bankAccount: row.account_number
        ? {
            accountHolderName: row.account_holder_name,
            accountNumber: row.account_number,
            ifsc: row.ifsc,
            upiId: row.upi_id,
            email: row.email,
          }
        : null,
    })),
    total,
  };
}
