import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

const app = createApp();
const database = await pingDatabase();
const suffix = randomUUID().replace(/-/g, '');
const username = `agentwallet${suffix.slice(0, 10)}`;
const phone = `7${suffix.replace(/\D/g, '').padEnd(9, '0').slice(0, 9)}`;
const email = `agent-wallet-${suffix}@example.invalid`;
const bankAccount = {
  accountHolderName: 'Agent Wallet Test',
  accountNumber: '123456789012',
  ifsc: 'SBIN0001234',
  upiId: 'agent.wallet@upi',
  email: 'agent-wallet@example.invalid',
};
let agentId = 0;
const tokens = { agent: '', superAdmin: '' };
const api = (method: 'get' | 'post' | 'put', url: string, token = tokens.superAdmin) =>
  request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

async function cleanup() {
  if (!agentId) return;
  await db('api_agent_withdrawal_requests').where('agent_id', agentId).delete();
  await db('api_agent_bank_accounts').where('agent_id', agentId).delete();
  await db('api_idempotency_keys')
    .where({ subject_type: 'agent', subject_id: String(agentId), endpoint: 'agent.withdrawals' })
    .delete();
  await db('agent_payouts').where('agent_id', agentId).delete();
  await db('commission_earned').where('agent_id', agentId).delete();
  await db('api_refresh_tokens')
    .where({ subject_type: 'agent', subject_id: String(agentId) })
    .delete();
  await db('agents').where('id', agentId).delete();
  agentId = 0;
}

describe.skipIf(!database.ok)('agent commission wallet and withdrawal requests', () => {
  beforeAll(async () => {
    await cleanup();
    const [id] = await db('agents').insert({
      name: 'Agent Wallet Test',
      phone,
      email,
      username,
      password: 'test-only-password-hash',
      referral_code: `AW${suffix.slice(0, 8).toUpperCase()}`,
      status: 'active',
    });
    agentId = Number(id);
    await db('commission_earned').insert({
      agent_id: agentId,
      total_sales: '1000.00',
      commission_earned: '50.00',
    });
    tokens.agent = (await issueTokens({ type: 'agent', id: agentId, role: 'agent' })).accessToken;
    tokens.superAdmin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
  });

  afterAll(async () => {
    await cleanup();
    await db.destroy();
  });

  it('exposes an agent commission balance and requires payout bank details', async () => {
    expect((await api('get', '/agent/wallet', tokens.agent)).body.data).toMatchObject({
      agentId,
      commissionBalance: '50.00',
      pendingWithdrawals: '0.00',
      availableForWithdrawal: '50.00',
      paidOut: '0.00',
    });
    expect((await api('get', '/agent/bank-account', tokens.agent)).body.data).toBeNull();
    expect(
      (
        await api('post', '/agent/withdrawals', tokens.agent).set('Idempotency-Key', 'agent-wallet-1').send({
          amount: '10.00',
        })
      ).body.error.code,
    ).toBe('NO_BANK_ACCOUNT');
  });

  it('reserves requested commission until admin approval and pays it once', async () => {
    const saved = await api('put', '/agent/bank-account', tokens.agent).send(bankAccount);
    expect(saved.status).toBe(200);
    expect(saved.body.data).toEqual({ saved: true, created: true });
    expect((await api('get', '/agent/bank-account', tokens.agent)).body.data).toMatchObject({
      accountHolderName: bankAccount.accountHolderName,
      accountNumberMasked: '****9012',
      ifsc: bankAccount.ifsc,
    });

    const withdrawal = await api('post', '/agent/withdrawals', tokens.agent)
      .set('Idempotency-Key', 'agent-wallet-request-1')
      .send({ amount: '30.00' });
    expect(withdrawal.status).toBe(201);
    expect(withdrawal.body.data).toMatchObject({ amount: '30.00', status: 'pending' });
    const replay = await api('post', '/agent/withdrawals', tokens.agent)
      .set('Idempotency-Key', 'agent-wallet-request-1')
      .send({ amount: '30.00' });
    expect(replay.status).toBe(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');

    expect((await api('get', '/agent/wallet', tokens.agent)).body.data).toMatchObject({
      commissionBalance: '50.00',
      pendingWithdrawals: '30.00',
      availableForWithdrawal: '20.00',
    });
    const overdraw = await api('post', `/admin/agents/${agentId}/payouts`)
      .set('Idempotency-Key', 'agent-wallet-direct-payout')
      .send({ amount: '25.00' });
    expect(overdraw.status).toBe(409);
    expect(overdraw.body.error.code).toBe('INSUFFICIENT_BALANCE');

    const adminRequests = await api('get', '/admin/agent-withdrawals?status=pending');
    expect(adminRequests.status).toBe(200);
    expect(adminRequests.body.data).toContainEqual(
      expect.objectContaining({
        id: withdrawal.body.data.id,
        agentId,
        bankAccount: expect.objectContaining({ accountNumber: bankAccount.accountNumber }),
      }),
    );
    const approved = await api('put', `/admin/agent-withdrawals/${withdrawal.body.data.id}`).send({
      decision: 'approve',
      note: 'Transfer completed',
    });
    expect(approved.status).toBe(200);
    expect(approved.body.data).toMatchObject({ status: 'paid', amount: '30.00' });

    const wallet = await api('get', '/agent/wallet', tokens.agent);
    expect(wallet.body.data).toMatchObject({
      commissionBalance: '20.00',
      pendingWithdrawals: '0.00',
      availableForWithdrawal: '20.00',
      paidOut: '30.00',
    });
    const history = await api('get', '/agent/withdrawals?limit=10', tokens.agent);
    expect(history.body.data).toContainEqual(expect.objectContaining({ status: 'paid', payoutId: expect.any(Number) }));
    expect(
      (await api('put', `/admin/agent-withdrawals/${withdrawal.body.data.id}`).send({ decision: 'approve' })).body.error
        .code,
    ).toBe('WITHDRAWAL_ALREADY_DECIDED');
  });

  it('rejects a request without deducting commission and blocks bank changes while pending', async () => {
    const withdrawal = await api('post', '/agent/withdrawals', tokens.agent)
      .set('Idempotency-Key', 'agent-wallet-request-2')
      .send({ amount: '10.00' });
    expect(withdrawal.status).toBe(201);
    expect((await api('put', '/agent/bank-account', tokens.agent).send(bankAccount)).body.error.code).toBe(
      'WITHDRAWAL_PENDING',
    );
    const rejected = await api('put', `/admin/agent-withdrawals/${withdrawal.body.data.id}`).send({
      decision: 'reject',
      note: 'Invalid bank account',
    });
    expect(rejected.body.data.status).toBe('rejected');
    expect((await api('get', '/agent/wallet', tokens.agent)).body.data.commissionBalance).toBe('20.00');
    expect((await api('put', '/agent/bank-account', tokens.agent).send(bankAccount)).body.data).toEqual({
      saved: true,
      created: false,
    });
  });
});
