import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { today } from '../../src/common/time.js';
import { env } from '../../src/config/env.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { phpNumberFormat } from '../../src/legacy/customer/wallet.legacy.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Wallet, profile, bank account, deposits and withdrawals — legacy routes
 * (PHP parity) and v1 routes — with temporary customers. UPI account 6 exists in the dump.
 */

const app = createApp();
const database = await pingDatabase();
const L = env.LEGACY_PREFIX;
const MOBILES = { rich: '6300000001', poor: '6300000002', nobank: '6300000003' };
const ids = { rich: 0, poor: 0, nobank: 0 };
const tokens: Record<string, string> = {};
let adminToken = '';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(32)]);
const FAKE_PNG = Buffer.from('this is not an image');

const balances = async (id: number) => db('users').select('wallet', 'amount').where('id', id).first();
const legacy = (path: string, body: Record<string, string | number>) =>
  request(app).post(`${L}${path}`).type('form').send(body);
const v1 = (method: 'get' | 'post' | 'put' | 'patch', path: string, who: string) =>
  request(app)
    [method](`/api/v1${path}`)
    .set('Authorization', `Bearer ${tokens[who] ?? who}`);

async function cleanup() {
  const userIds = (await db('users').select('id').whereIn('mobileNo', Object.values(MOBILES))).map(
    (u: { id: number }) => u.id,
  );
  if (userIds.length) {
    await db('transactions').whereIn('user_name', userIds.map(String)).delete();
    const depositIds = (
      (await db('recharge_request').select('id').whereIn('user_id', userIds)) as { id: number }[]
    ).map((request) => request.id);
    if (depositIds.length) {
      await db('api_deposit_account_acceptances').whereIn('recharge_request_id', depositIds).delete();
      await db('api_deposit_request_settings').whereIn('recharge_request_id', depositIds).delete();
      await db('api_deposit_transaction_ids').whereIn('recharge_request_id', depositIds).delete();
    }
    await db('recharge_request').whereIn('user_id', userIds).delete();
    await db('bank_accounts').whereIn('user_id', userIds).delete();
    await db('tbl_user_financial').whereIn('user_id', userIds).delete();
    await db('api_idempotency_keys')
      .where('subject_type', 'customer')
      .whereIn('subject_id', userIds.map(String))
      .delete();
    await db('api_refresh_tokens')
      .where('subject_type', 'customer')
      .whereIn('subject_id', userIds.map(String))
      .delete();
    await db('users').whereIn('id', userIds).delete();
  }
}

it('formats amounts like PHP number_format()', () => {
  expect(phpNumberFormat('8200')).toBe('8,200.00');
  expect(phpNumberFormat('1234567.5')).toBe('1,234,567.50');
  expect(phpNumberFormat(0)).toBe('0.00');
});

describe.skipIf(!database.ok)('wallet', () => {
  beforeAll(async () => {
    await cleanup();
    for (const [key, mobile] of Object.entries(MOBILES) as [keyof typeof ids, string][]) {
      const [id] = await db('users').insert({
        user_name: `Wallet Test ${key}`,
        mobileNo: mobile,
        amount: key === 'rich' ? '200.00' : '0.00',
        wallet: key === 'poor' ? '50.00' : '1000.00',
        agent_id: null,
        profileImage: '',
        updated_at: '',
      });
      ids[key] = Number(id);
      tokens[key] = (await issueTokens({ type: 'customer', id: Number(id), role: 'customer' })).accessToken;
    }
    adminToken = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    tokens.admin = adminToken;
  });

  afterAll(async () => {
    await cleanup();
    await db('api_refresh_tokens').where({ subject_type: 'admin', subject_id: '1' }).delete();
    rmSync(path.resolve(env.UPLOAD_ROOT), { recursive: true, force: true });
    await db.destroy();
  });

  // -------------------------------------------------------------------------
  describe('legacy profile, transactions and bank account', () => {
    it('get_profile answers like PHP', async () => {
      expect((await legacy('/get_profile', {})).body).toEqual({ status: '0', message: 'User ID is required' });
      expect((await legacy('/get_profile', { user_id: 99999999 })).body).toEqual({
        status: '0',
        message: 'No user found',
      });
      const res = await legacy('/get_profile', { user_id: ids.rich });
      expect(Object.keys(res.body)).toEqual([
        'status',
        'message',
        'user_id',
        'name',
        'wallet',
        'profileImage',
        'balance',
        'totalWithdrawal',
        'todayWithdrawal',
        'agent_name', // owner 2026-12-11: new field, "" without an agent
      ]);
      expect(res.body.agent_name).toBe('');
      expect(res.body).toMatchObject({
        status: '1',
        user_id: String(ids.rich),
        wallet: '1000.00',
        balance: '200.00',
        // PHP: base_url('uploads/users/' . '') -> folder URL when no picture is set
        profileImage: `${env.UPLOAD_PUBLIC_BASE_URL}/users/`,
        totalWithdrawal: '0.00',
        todayWithdrawal: '0.00',
      });
    });

    it('edit_profile stores the picture with the PHP file name and refuses non-images', async () => {
      const ok = await request(app)
        .post(`${L}/edit_profile`)
        .field('user_id', String(ids.rich))
        .field('name', 'Renamed Rich')
        .attach('profileImage', PNG, 'my photo.png');
      expect(ok.body).toEqual({ status: '1', message: 'Profile updated successfully' });
      const user = await db('users').where('id', ids.rich).first();
      expect(user.user_name).toBe('Renamed Rich');
      expect(user.profileImage).toMatch(/^user_[0-9a-f]{13}_myphoto\.png$/);
      expect(existsSync(path.resolve(env.UPLOAD_ROOT, 'users', user.profileImage))).toBe(true);

      const fake = await request(app)
        .post(`${L}/edit_profile`)
        .field('user_id', String(ids.rich))
        .field('name', 'X')
        .attach('profileImage', FAKE_PNG, 'virus.png');
      expect(fake.body).toEqual({ status: '0', message: 'The filetype you are attempting to upload is not allowed.' });
      expect((await legacy('/edit_profile', { user_id: ids.rich })).body).toEqual({
        status: '0',
        message: 'Missing required fields',
      });

      // the stored picture is served publicly like PHP's /uploads/users/...
      expect((await request(app).get(`/uploads/users/${user.profileImage}`)).status).toBe(200);
    });

    it('manages the bank account like PHP', async () => {
      expect((await legacy('/get_bank_details', { user_id: ids.rich })).body).toEqual({
        status: '0',
        message: 'No bank details found',
      });
      const bank = {
        user_id: ids.rich,
        nameInBook: 'Rich',
        accountNo: '50200076536261',
        codeIFSC: 'HDFC0000155',
        addressUPI: 'rich@okaxis',
        emailId: 'r@x.in',
      };
      expect((await legacy('/add_bankaccount', bank)).body).toEqual({
        status: '1',
        message: 'Successfully added bank account',
      });
      expect((await legacy('/add_bankaccount', bank)).body).toEqual({
        status: '0',
        message: 'Bank account already exists for this user',
      });
      expect((await legacy('/update_bankaccount', { ...bank, addressUPI: 'new@ybl' })).body).toEqual({
        status: '1',
        message: 'Successfully updated bank account',
      });
      expect((await legacy('/get_bank_details', { user_id: ids.rich })).body).toEqual({
        status: '1',
        message: 'Bank details fetched successfully',
        data: {
          name_in_book: 'Rich',
          account_no: '50200076536261',
          ifsc_code: 'HDFC0000155',
          upi_address: 'new@ybl',
          email_id: 'r@x.in',
        },
      });
    });
  });

  // -------------------------------------------------------------------------
  describe('legacy deposits and withdrawals', () => {
    const deposit = (extra: Record<string, string> = {}) => ({
      user_id: String(ids.rich),
      name: 'Rich Payer',
      amount: '500',
      transactionId: `T${randomUUID().replace(/-/g, '').slice(0, 18)}`,
      account_id: '6',
      ...extra,
    });
    const sendDeposit = (fields: Record<string, string>, file?: [Buffer, string]) => {
      const req = request(app).post(`${L}/recharge_request`);
      for (const [k, v] of Object.entries(fields)) req.field(k, v);
      if (file) req.attach('payment_proof', file[0], file[1]);
      return req;
    };

    it('recharge_request validates and stores a pending request with the proof', async () => {
      expect((await sendDeposit({ user_id: String(ids.rich) })).body).toEqual({
        status: '0',
        message: 'Missing required fields',
      });
      expect((await sendDeposit(deposit({ amount: '-5' }))).body).toEqual({ status: '0', message: 'Invalid amount' });
      expect((await sendDeposit(deposit(), [WEBP, 'shot.webp'])).body).toEqual({
        status: '0',
        message: 'The filetype you are attempting to upload is not allowed.',
      });

      const fields = deposit();
      expect((await sendDeposit(fields, [PNG, 'shot.png'])).body).toEqual({
        status: '1',
        message: 'Recharge verification in process',
      });
      const row = await db('recharge_request').where('transactionId', fields.transactionId).first();
      expect(row).toMatchObject({ user_id: ids.rich, amount: '500', account_id: 6, status: 0 });
      expect(row.payment_proof).toMatch(/^proof_[0-9a-f]{13}_shot\.png$/);

      expect((await sendDeposit(fields, [PNG, 'shot.png'])).body).toEqual({
        status: '0',
        message: 'This transaction ID has already been used.',
      });
      // proof is optional on the legacy route, as in PHP
      expect((await sendDeposit(deposit({ amount: '300' }))).body.status).toBe('1');
    });

    it('withdraw_request: one pending at a time, no balance check by default (D8 kept)', async () => {
      expect((await legacy('/withdraw_request', { user_id: ids.poor })).body).toEqual({
        status: 'error',
        message: 'User ID and amount are required',
      });
      const first = await legacy('/withdraw_request', { user_id: ids.poor, amount: 500 }); // balance is only 50
      expect(first.body).toMatchObject({ status: 'success', message: 'Withdrawal request received' });
      expect(first.body.transaction_id).toMatch(/^TXN[0-9A-F]{21}$/);
      expect((await legacy('/withdraw_request', { user_id: ids.poor, amount: 10 })).body).toEqual({
        status: '0',
        message: 'You already have a pending withdrawal request',
      });
    });

    it('get_transactions lists in PHP order', async () => {
      expect((await legacy('/get_transactions', { user_id: ids.nobank })).body).toEqual({
        status: '0',
        message: 'No transactions found for this user',
      });
      const res = await legacy('/get_transactions', { user_id: ids.poor });
      expect(res.body.transaction_list).toEqual([
        expect.objectContaining({ transaction_type: 'Withdrawal', amount: '500.00', status: 'Pending' }),
      ]);
    });
  });

  // -------------------------------------------------------------------------
  describe('admin decisions', () => {
    it('lists pending deposits and accepts with the STORED amount, exactly once', async () => {
      expect((await v1('get', '/admin/deposits?status=pending', 'rich')).status).toBe(403);
      const list = await v1('get', '/admin/deposits?status=pending&limit=100', 'admin');
      const mine = list.body.data.filter((d: { userId: number }) => d.userId === ids.rich);
      expect(mine.length).toBe(2);
      const target = mine.find((d: { amount: string }) => d.amount === '500');

      const before = await balances(ids.rich);
      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          v1('put', `/admin/deposits/${target.id}`, 'admin').send({ decision: 'accept' }),
        ),
      );
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.body.error?.code === 'ALREADY_PROCESSED')).toHaveLength(3);
      const after = await balances(ids.rich);
      expect(Number(after.wallet) - Number(before.wallet)).toBe(500);

      const other = mine.find((d: { amount: string }) => d.amount === '300');
      expect(
        (await v1('put', `/admin/deposits/${other.id}`, 'admin').send({ decision: 'reject' })).body.data.status,
      ).toBe(2);
      expect((await balances(ids.rich)).wallet).toBe(after.wallet);
    });

    it('serves payment proofs to admins only, never publicly', async () => {
      const row = await db('recharge_request').where({ user_id: ids.rich }).whereNot('payment_proof', '').first();
      const proof = await v1('get', `/admin/deposits/${row.id}/proof`, 'admin');
      expect(proof.status).toBe(200);
      expect(Buffer.from(proof.body).subarray(0, 8)).toEqual(PNG.subarray(0, 8));
      expect((await request(app).get(`/uploads/payment_proofs/${row.payment_proof}`)).status).toBe(404);
      expect((await v1('get', `/admin/deposits/${row.id}/proof`, 'rich')).status).toBe(403);
    });

    it('completes a withdrawal from winnings first, then wallet, exactly once', async () => {
      await legacy('/withdraw_request', { user_id: ids.rich, amount: 300 });
      const pending = await db('transactions')
        .where({ user_name: String(ids.rich), transaction_type: 'Withdrawal', status: 'Pending' })
        .first();
      const before = await balances(ids.rich); // winnings 200, wallet 1500

      // owner 2026-12-14: marking paid needs a note of how it was paid
      const noNote = await v1('put', `/admin/withdrawals/${pending.id}`, 'admin').send({ decision: 'complete' });
      expect(noNote.status).toBe(422);
      expect(noNote.body.error.details[0].path).toBe('note');
      expect((await db('transactions').where('id', pending.id).first()).status).toBe('Pending');

      const done = await v1('put', `/admin/withdrawals/${pending.id}`, 'admin').send({
        decision: 'complete',
        note: '  UPI · ref 412345678901  ',
      });
      expect(done.body.data).toMatchObject({
        status: 'Completed',
        amount: '300.00',
        balances: { winnings: '0.00' },
        note: 'UPI · ref 412345678901',
      });
      const listed = await v1('get', '/admin/withdrawals?status=Completed&limit=100', 'admin');
      const row = listed.body.data.find((w: { id: number }) => w.id === pending.id);
      expect(row.decision.comment).toBe('UPI · ref 412345678901');
      const history = await v1('get', `/admin/customers/${ids.rich}/history`, 'admin');
      expect(
        history.body.data.events.find(
          (e: { kind: string; reference: string }) => e.kind === 'withdrawal' && e.reference === pending.transaction_id,
        ),
      ).toMatchObject({ note: 'UPI · ref 412345678901' });
      const after = await balances(ids.rich);
      expect(after.amount).toBe('0.00');
      expect(Number(before.wallet) - Number(after.wallet)).toBe(100);
      expect(
        (await db('tbl_user_financial').where({ user_id: ids.rich, created_at: today() }).first()).today_withdrawal,
      ).toBe('300.00');

      const again = await v1('put', `/admin/withdrawals/${pending.id}`, 'admin').send({
        decision: 'complete',
        note: 'Bank transfer',
      });
      expect(again.body.error.code).toBe('ALREADY_PROCESSED');
      const profile = await legacy('/get_profile', { user_id: ids.rich });
      expect(profile.body).toMatchObject({ totalWithdrawal: '300.00', todayWithdrawal: '300.00' });
    });

    it('refuses to complete without enough balance and can fail a withdrawal', async () => {
      const pending = await db('transactions')
        .where({ user_name: String(ids.poor), status: 'Pending' })
        .first(); // 500 vs 50
      const res = await v1('put', `/admin/withdrawals/${pending.id}`, 'admin').send({
        decision: 'complete',
        note: 'Bank transfer',
      });
      expect(res.body.error).toMatchObject({
        code: 'INSUFFICIENT_BALANCE',
        details: { requested: '500.00', available: '50.00' },
      });
      expect((await db('transactions').where('id', pending.id).first()).status).toBe('Pending');
      expect(
        (await v1('put', `/admin/withdrawals/${pending.id}`, 'admin').send({ decision: 'fail' })).body.data.status,
      ).toBe('Failed');
      expect((await balances(ids.poor)).wallet).toBe('50.00');
    });

    it('does not let admins complete a ticket purchase as a withdrawal', async () => {
      const [id] = await db('transactions').insert({
        transaction_id: 'TXNTEST',
        user_name: String(ids.poor),
        transaction_type: 'Ticket Purchase',
        amount: 13,
        status: 'Completed',
      });
      expect(
        (await v1('put', `/admin/withdrawals/${id}`, 'admin').send({ decision: 'complete', note: 'Bank transfer' }))
          .status,
      ).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  describe('v1 /me', () => {
    it('returns the profile with both balances', async () => {
      const res = await v1('get', '/me', 'poor');
      expect(res.body.data).toMatchObject({
        id: ids.poor,
        balances: { wallet: '50.00', winnings: '0.00', withdrawable: '50.00' },
        profileImageUrl: null,
      });
      expect((await v1('get', '/me', 'admin')).status).toBe(403);
    });

    // owner 2026-12-11: the customer's dashboard shows the agent they joined with (referral code)
    it('includes the agent the customer joined with', async () => {
      expect((await v1('get', '/me', 'poor')).body.data.agent).toBeNull();
      const agent = await db('agents').orderBy('id').first();
      await db('users').where('id', ids.poor).update({ agent_id: agent.id });
      try {
        expect((await v1('get', '/me', 'poor')).body.data).toMatchObject({
          agentId: agent.id,
          agent: { id: agent.id, name: String(agent.name).trim() },
        });
        expect((await legacy('/get_profile', { user_id: ids.poor })).body.agent_name).toBe(String(agent.name).trim());
      } finally {
        await db('users').where('id', ids.poor).update({ agent_id: null });
      }
    });

    it('updates the profile and lists transactions with filters', async () => {
      expect((await v1('patch', '/me', 'poor').field('name', 'Poor Renamed')).body.data.name).toBe('Poor Renamed');
      expect((await v1('patch', '/me', 'poor').field('name', 'P')).status).toBe(422);
      const res = await v1('get', '/me/transactions?type=Withdrawal&limit=1', 'poor');
      expect(res.body.meta).toMatchObject({ limit: 1 });
      expect(res.body.data[0]).toMatchObject({ type: 'Withdrawal' });
    });

    it('validates and saves the bank account, showing only the last 4 digits', async () => {
      const bad = await v1('put', '/me/bank-account', 'poor').send({
        accountHolderName: 'Poor',
        accountNumber: '123',
        ifsc: 'BAD',
        upiId: 'x',
        email: 'no',
      });
      expect(bad.status).toBe(422);
      expect(bad.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual([
        'accountNumber',
        'email',
        'ifsc',
        'upiId',
      ]);
      const ok = await v1('put', '/me/bank-account', 'poor').send({
        accountHolderName: 'Poor Person',
        accountNumber: '123456789012',
        ifsc: 'sbin0001234',
        upiId: 'poor@okaxis',
        email: 'p@x.in',
      });
      expect(ok.body.data).toEqual({ saved: true, created: true });
      expect((await v1('get', '/me/bank-account', 'poor')).body.data).toMatchObject({
        accountNumberMasked: '****9012',
        ifsc: 'SBIN0001234',
      });
    });

    it('submits deposits with a required, verified proof', async () => {
      const base = (amount: string) =>
        v1('post', '/me/deposits', 'poor')
          .field('amount', amount)
          .field('payerName', 'Poor Person')
          .field('upiTransactionId', `UPI${randomUUID().slice(0, 12)}`)
          .field('accountId', '6');
      expect((await base('100')).body.error.details[0].path).toBe('proof');
      expect((await base('100001').attach('proof', PNG, 'a.png')).status).toBe(422);
      expect((await base('100').attach('proof', FAKE_PNG, 'a.png')).body.error.code).toBe('INVALID_FILE');
      expect((await base('100').attach('proof', Buffer.alloc(6 * 1024 * 1024, 0xff), 'big.png')).status).toBe(413);
      const ok = await base('250.50').attach('proof', WEBP, 'a.webp');
      expect(ok.status).toBe(201);
      expect(ok.body.data).toMatchObject({ status: 'pending', amount: '250.50' });
      expect((await v1('get', '/me/deposits', 'poor')).body.data[0]).toMatchObject({
        amount: '250.50',
        status: 'pending',
      });
    });

    it('requests withdrawals with limits, balance check, bank account and idempotency', async () => {
      const withdraw = (who: string, amount: string, key: string | null = randomUUID()) => {
        const req = v1('post', '/me/withdrawals', who);
        if (key) req.set('Idempotency-Key', key);
        return req.send({ amount });
      };
      expect((await withdraw('poor', '100', null)).body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
      expect((await withdraw('poor', '50')).status).toBe(422); // below 100
      expect((await withdraw('nobank', '100')).body.error.code).toBe('NO_BANK_ACCOUNT');
      expect((await withdraw('poor', '100')).body.error).toMatchObject({
        code: 'INSUFFICIENT_BALANCE',
        details: { available: '50.00' },
      });

      await db('users').where('id', ids.poor).update({ wallet: '1000.00' });
      const key = randomUUID();
      const created = await withdraw('poor', '150', key);
      expect(created.status).toBe(201);
      const replay = await withdraw('poor', '150', key);
      expect(replay.headers['idempotent-replayed']).toBe('true');
      expect(replay.body).toEqual(created.body);
      expect((await withdraw('poor', '150')).body.error.code).toBe('PENDING_WITHDRAWAL');
    });

    it('allows only one pending withdrawal under parallel requests', async () => {
      await db('users').where('id', ids.rich).update({ wallet: '5000.00' });
      await db('transactions')
        .where({ user_name: String(ids.rich), status: 'Pending' })
        .update({ status: 'Failed' });
      const results = await Promise.all(
        Array.from({ length: 6 }, () =>
          v1('post', '/me/withdrawals', 'rich').set('Idempotency-Key', randomUUID()).send({ amount: '200' }),
        ),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.body.error?.code === 'PENDING_WITHDRAWAL')).toHaveLength(5);
    });
  });
});
