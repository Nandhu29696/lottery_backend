import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

/**
 * APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md: account approval (§2), deposit and withdrawal
 * decisions with the approver (§3), the result pre-check (§4), the payback setting (§5),
 * Kubera buying and selling (§6) and result notifications (§7). Runs on its own
 * customers, shop and draws dated 2001-01-09 with a frozen clock; the e-mail and WhatsApp
 * providers are replaced by a fake. Everything is removed afterwards and the settings
 * that were there are put back.
 */
process.env.CUSTOMER_APPROVAL_REQUIRED = 'true';
process.env.RESULT_PRECHECK_REQUIRED = 'true';
process.env.RESULT_NOTIFICATIONS_ENABLED = 'false'; // sent on demand in the test, not in the background
process.env.SMTP_HOST = 'smtp.invalid';
process.env.MAIL_FROM = 'results@example.com';

const { createApp } = await import('../../src/app.js');
const { db, pingDatabase } = await import('../../src/db/knex.js');
const { issueTokens } = await import('../../src/modules/auth/tokens.service.js');
const { fixedClock, setClock } = await import('../../src/common/time.js');
const { setSender } = await import('../../src/modules/notifications/result-notifications.service.js');

const app = createApp();
const database = await pingDatabase();
const DAY = '2001-01-09';
const NEW_MOBILE = '6300000097';
const OLD_MOBILE = '6300000098';
const SHOP_MOBILE = '6300000099';
const OWNER_MAILS = ['ok-owner@example.com', 'bad-owner@example.com'];
const OWNER_WHATSAPP = '919999900001';
const t = { admin: '' };
const ids = { newUser: 0, oldUser: 0, digits: 0, kubera: 0, shop: 0, deposit: 0, withdrawal: 0 };
const saved: { payback?: Record<string, unknown>; groups?: Record<string, unknown> } = {};

const legacy = (path: string, body: Record<string, unknown>) =>
  request(app).post(`/chakra/admin/auth/${path}`).type('form').send(body);
const api = (method: 'get' | 'post' | 'put' | 'delete', url: string, token = t.admin) =>
  request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

async function cleanup() {
  const users = (await db('users').whereIn('mobileNo', [NEW_MOBILE, OLD_MOBILE]).pluck('id')) as number[];
  if (users.length) {
    const deposits = (await db('recharge_request').whereIn('user_id', users).pluck('id')) as number[];
    const txns = (await db('transactions').whereIn('user_name', users.map(String)).pluck('id')) as number[];
    await db('api_wallet_decisions')
      .where('kind', 'deposit')
      .whereIn('request_id', deposits.length ? deposits : [0])
      .delete();
    await db('api_wallet_decisions')
      .where('kind', 'withdrawal')
      .whereIn('request_id', txns.length ? txns : [0])
      .delete();
    await db('api_deposit_request_settings')
      .whereIn('recharge_request_id', deposits.length ? deposits : [0])
      .delete();
    await db('recharge_request').whereIn('user_id', users).delete();
    await db('transactions').whereIn('user_name', users.map(String)).delete();
    await db('tbl_user_financial').whereIn('user_id', users).delete();
    await db('kubera_prizeselection').whereIn('user_id', users).delete();
    await db('api_account_approvals').where('subject_type', 'customer').whereIn('subject_id', users).delete();
    await db('api_refresh_tokens').where('subject_type', 'customer').whereIn('subject_id', users.map(String)).delete();
    await db('api_notification_recipients').where('kind', 'customer').whereIn('ref_id', users).delete();
    await db('users').whereIn('id', users).delete();
  }
  await db('api_otp_codes').whereIn('mobile', [NEW_MOBILE, OLD_MOBILE]).delete();
  const shops = (await db('api_shops').where('mobile', SHOP_MOBILE).pluck('id')) as number[];
  if (shops.length) {
    await db('api_shop_kubera_lines').whereIn('shop_id', shops).delete();
    await db('api_shop_bills').whereIn('shop_id', shops).delete();
    await db('api_account_approvals').where('subject_type', 'shop').whereIn('subject_id', shops).delete();
    await db('api_shops').whereIn('id', shops).delete();
  }
  await db('api_notification_recipients')
    .where('kind', 'owner')
    .whereIn('address', [...OWNER_MAILS, OWNER_WHATSAPP])
    .delete();
  const digit = (await db('lotterygames').where({ draw_date: DAY, sub_category: '7' }).pluck('id')) as number[];
  const kubera = (await db('kubera_lotterygames').where({ draw_date: DAY, sub_category: '2' }).pluck('id')) as number[];
  for (const [kind, list, results, table] of [
    ['digits', digit, 'draw_results', 'lotterygames'],
    ['kubera', kubera, 'kubera_draw_results', 'kubera_lotterygames'],
  ] as const) {
    if (!list.length) continue;
    await db('api_notification_sends').where('draw_kind', kind).whereIn('draw_id', list).delete();
    await db('api_result_checks').where('draw_kind', kind).whereIn('draw_id', list).delete();
    await db('api_result_draws').where('draw_kind', kind).whereIn('draw_id', list).delete();
    await db(results).whereIn('game_name', list.map(String)).delete();
    const settlements = (await db('api_settlements')
      .where('draw_kind', kind)
      .whereIn('draw_id', list)
      .pluck('id')) as number[];
    if (settlements.length) {
      await db('api_settlement_credits').whereIn('settlement_id', settlements).delete();
      await db('api_settlements').whereIn('id', settlements).delete();
    }
    if (kind === 'digits') await db('digits_prizeselection').whereIn('ticket_id', list).delete();
    await db(table).whereIn('id', list).delete();
  }
}

describe.skipIf(!database.ok)('Approvals, results and notifications', () => {
  beforeAll(async () => {
    setClock(null);
    await cleanup();
    saved.payback = await db('api_settings').where('key', 'payback.target_percent').first();
    saved.groups = await db('api_settings').where('key', 'notify.groups').first();
    t.admin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    // a customer from before approvals started: no approval row
    ids.oldUser = Number(
      (
        await db('users').insert({
          user_name: 'Approvals Old Customer',
          mobileNo: OLD_MOBILE,
          amount: '0.00',
          wallet: '100.00',
          agent_id: null,
          profileImage: '',
          updated_at: '',
        })
      )[0],
    );
    const draw = {
      category: '1',
      sub_category: '7',
      start_time: '08:00:00',
      end_time: '12:55:00',
      draw_time: '13:05:00',
    };
    ids.digits = Number(
      (await db('lotterygames').insert({ ...draw, draw_date: DAY, created_at: '2001-01-08 00:00:00' }))[0],
    );
    ids.kubera = Number(
      (
        await db('kubera_lotterygames').insert({
          category: '3',
          sub_category: '2',
          draw_date: DAY,
          start_time: '09:00:00',
          end_time: '10:17:00',
          draw_time: '10:20:00',
          created_at: '2001-01-08 00:00:00',
        })
      )[0],
    );
  });

  afterEach(() => setClock(null));
  afterAll(async () => {
    setClock(null);
    setSender(null);
    await cleanup();
    await db('api_settings').whereIn('key', ['payback.target_percent', 'notify.groups']).delete();
    if (saved.payback) await db('api_settings').insert(saved.payback);
    if (saved.groups) await db('api_settings').insert(saved.groups);
  });

  it('a new customer waits for approval; an existing customer is not affected', async () => {
    const signup = await legacy('signup', { name: 'Approvals New Customer', mobileNo: NEW_MOBILE });
    expect(signup.body.status).toBe('1');
    ids.newUser = Number(signup.body.user_id);
    expect(
      await db('api_account_approvals').where({ subject_type: 'customer', subject_id: ids.newUser }).first(),
    ).toMatchObject({
      status: 'pending',
    });

    // v1 and legacy sign-in and the money paths are refused while pending
    const verify = await request(app)
      .post('/api/v1/auth/customer/otp/verify')
      .send({ mobile: NEW_MOBILE, otp: signup.body.otp });
    expect(verify.status).toBe(403);
    expect(verify.body.error.code).toBe('ACCOUNT_PENDING');
    expect((await legacy('login', { mobile_number: NEW_MOBILE })).body).toEqual({
      status: '0',
      message: 'Your account is waiting for approval',
    });
    const withdraw = await legacy('withdraw_request', { user_id: ids.newUser, amount: '10' });
    expect(withdraw.body).toEqual({ status: '0', message: 'Your account is waiting for approval' });

    // an existing customer (no approval row) signs in as before
    expect((await legacy('login', { mobile_number: OLD_MOBILE })).body.status).toBe('1');

    const pending = await api('get', '/admin/account-approvals?kind=customer&status=pending');
    expect(pending.body.data).toContainEqual(
      expect.objectContaining({ id: ids.newUser, status: 'pending', decidedBy: null }),
    );

    const approved = await api('post', `/admin/customers/${ids.newUser}/approve`).send({});
    expect(approved.body.data).toEqual({ id: ids.newUser, status: 'approved' });
    const login = await legacy('login', { mobile_number: NEW_MOBILE });
    expect(login.body.status).toBe('1');
    const session = await request(app)
      .post('/api/v1/auth/customer/otp/verify')
      .send({ mobile: NEW_MOBILE, otp: login.body.otp });
    expect(session.status).toBe(200);

    const list = await api('get', '/admin/account-approvals?kind=customer&status=approved&limit=100');
    const row = list.body.data.find((r: { id: number }) => r.id === ids.newUser);
    expect(row.decidedBy).toMatchObject({ type: 'admin', id: '1' });
    expect(row.decidedAt).toBeTruthy();

    // rejecting signs the customer out: the refresh token stops working
    expect((await api('post', `/admin/customers/${ids.newUser}/reject`).send({})).status).toBe(422); // reason needed
    await api('post', `/admin/customers/${ids.newUser}/reject`).send({ reason: 'Test rejection' });
    const refresh = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.body.data.refreshToken });
    expect(refresh.status).toBe(401);
    await api('post', `/admin/customers/${ids.newUser}/approve`).send({ reason: 'Checked again' });
  });

  it('deposits and withdrawals show the accounts, the approver and the time; the history has it all', async () => {
    const account = await db('upi_details').orderBy('id').first();
    ids.deposit = Number(
      (
        await db('recharge_request').insert({
          user_id: ids.newUser,
          name: 'Approvals New Customer',
          amount: '250',
          account_id: account?.id ?? 0,
          transactionId: `APPROVALS-${Date.now()}`,
          payment_proof: '',
          status: 0,
          is_read: 0,
        })
      )[0],
    );
    await db('api_deposit_request_settings').insert({
      recharge_request_id: ids.deposit,
      expires_at: '2099-01-01 00:00:00',
    });
    expect((await api('put', `/admin/deposits/${ids.deposit}`).send({ decision: 'reject' })).status).toBe(200);
    const deposits = await api('get', '/admin/deposits?status=rejected&limit=100');
    const deposit = deposits.body.data.find((d: { id: number }) => d.id === ids.deposit);
    expect(deposit.decision).toMatchObject({ decision: 'rejected', decidedBy: { type: 'admin', id: '1' } });
    expect(deposit.creditedTo.wallet).toBe('customer wallet');
    if (account) expect(deposit.creditedTo.upiAccount).toMatchObject({ id: account.id });

    await db('users').where('id', ids.newUser).update({ wallet: '100.00' });
    ids.withdrawal = Number(
      (
        await db('transactions').insert({
          transaction_id: `TXNAPPROVALS${Date.now()}`,
          user_name: String(ids.newUser),
          transaction_type: 'Withdrawal',
          amount: '10.00',
          status: 'Pending',
          date: '2026-12-01 10:00:00',
        })
      )[0],
    );
    expect((await api('put', `/admin/withdrawals/${ids.withdrawal}`).send({ decision: 'complete' })).status).toBe(200);
    const withdrawals = await api('get', '/admin/withdrawals?status=Completed&limit=100');
    const withdrawal = withdrawals.body.data.find((w: { id: number }) => w.id === ids.withdrawal);
    expect(withdrawal).toMatchObject({
      debitedFrom: 'customer winnings, then wallet',
      decision: { decision: 'completed', decidedBy: { type: 'admin', id: '1' } },
    });

    const history = await api('get', `/admin/customers/${ids.newUser}/history?from=2000-01-01&to=2099-12-31`);
    const kinds = history.body.data.events.map((e: { kind: string; status: string }) => `${e.kind}:${e.status}`);
    expect(kinds).toEqual(expect.arrayContaining(['account:approved', 'deposit:rejected', 'withdrawal:Completed']));
    expect(history.body.data.events.find((e: { kind: string }) => e.kind === 'withdrawal').decidedBy).toBeTruthy();
  });

  it('a result is published only with a fresh pre-check of the same number', async () => {
    setClock(fixedClock(`${DAY} 14:00:00`));
    const reference = 'Dear lottery test draw 09-01-2001';
    const url = `/admin/draws/${ids.digits}/result`;
    expect((await api('post', url).send({ winningNumber: '1234', officialReference: reference })).body.error.code).toBe(
      'RESULT_CHECK_REQUIRED',
    );

    const check = await api('post', `${url}/check`).send({ winningNumber: '1234', officialReference: reference });
    expect(check.status).toBe(200);
    expect(check.body.data).toMatchObject({
      action: 'declare',
      value: '1234',
      source: 'official',
      ticketLines: 0,
      customers: { totalWinnings: '0.00' },
      shops: { totalWinnings: '0.00' },
    });
    const checkId = check.body.data.checkId as string;
    // another number than the one checked
    expect(
      (await api('post', url).send({ winningNumber: '9999', officialReference: reference, checkId })).body.error.code,
    ).toBe('RESULT_CHECK_STALE');
    // a ticket sold after the check
    await db('digits_prizeselection').insert({
      user_id: ids.oldUser,
      ticket_id: ids.digits,
      draw_no: 'x',
      game_type: '1D',
      selected_position: 'A',
      number: '2',
      count: 1,
      amount: '13.00',
      created_at: `${DAY} 09:00:00`,
    });
    expect(
      (await api('post', url).send({ winningNumber: '1234', officialReference: reference, checkId })).body.error
        .message,
    ).toMatch(/Tickets changed/);

    const fresh = (await api('post', `${url}/check`).send({ winningNumber: '1234', officialReference: reference })).body
      .data;
    expect(fresh.ticketLines).toBe(1);
    const published = await api('post', url).send({
      winningNumber: '1234',
      officialReference: reference,
      checkId: fresh.checkId,
    });
    expect(published.status).toBe(201);
    // the same check cannot publish twice
    const again = await api('put', url).send({
      winningNumber: '1234',
      officialReference: reference,
      checkId: fresh.checkId,
    });
    expect(again.body.error.code).toBe('RESULT_CHECK_STALE');

    // Kubera (random source): the check accepts only the number the server drew
    const kuberaUrl = `/admin/kubera-draws/${ids.kubera}/result`;
    const drawn = (await api('post', `${kuberaUrl}/random-draw`)).body.data.value as string;
    const numbers = Object.fromEntries(drawn.split(',').map((p) => p.split('=') as [string, string]));
    const kuberaCheck = await api('post', `${kuberaUrl}/check`).send({ numbers });
    expect(kuberaCheck.status).toBe(200);
    expect(kuberaCheck.body.data).toMatchObject({ value: drawn, source: 'random', action: 'declare' });
  });

  it('the payback setting is 70/30 or 60/40 and is used by the prize checks', async () => {
    expect((await api('put', '/admin/payback/target').send({ targetPercent: 50 })).status).toBe(422);
    const sixty = await api('put', '/admin/payback/target').send({ targetPercent: 60 });
    expect(sixty.body.data.setting).toMatchObject({ targetPercent: 60, split: '60/40', source: 'panel' });
    expect(sixty.body.data.targets).toMatchObject({ '1D': 60, KUBERA: 60 });
    const back = await api('put', '/admin/payback/target').send({ targetPercent: null });
    expect(back.body.data.setting.source).toBe('env');
  });

  it('Kubera buying and selling are listed together with totals per side', async () => {
    await db('kubera_prizeselection').insert({
      user_id: ids.oldUser,
      game_id: String(ids.kubera),
      ticket_id: 0,
      draw_no: '',
      game_type: 'kubera',
      selected_position: 'A',
      number: '3',
      count: 2,
      amount: '20.00',
      winning_amount: '0.00',
      created_at: `${DAY} 09:30:00`,
    });
    ids.shop = Number(
      (
        await db('api_shops').insert({
          shop_name: 'Approvals Shop',
          mobile: SHOP_MOBILE,
          unique_name: 'ZQ7',
          device_id: 'apdev1',
          region_id: 1,
          area_id: 1,
          status: 1,
        })
      )[0],
    );
    const bill = Number(
      (
        await db('api_shop_bills').insert({
          shop_id: ids.shop,
          game: 'kubera',
          bill_no: 'APPROVALSZQ7',
          status: 'sold',
        })
      )[0],
    );
    await db('api_shop_kubera_lines').insert({
      bill_id: bill,
      shop_id: ids.shop,
      draw_id: ids.kubera,
      position: 'B',
      number: '7',
      count: 3,
      unit_price: '10.00',
      amount: '30.00',
      winning_amount: '0.00',
      created_at: `${DAY} 09:40:00`,
    });
    const report = await api('get', `/admin/reports/kubera-activity?from=${DAY}&to=${DAY}`);
    expect(report.status).toBe(200);
    expect(report.body.data.totals).toEqual({
      bought: { lines: 1, tickets: 2, amount: '20.00', winnings: '0.00' },
      sold: { lines: 1, tickets: 3, amount: '30.00', winnings: '0.00' },
    });
    expect(report.body.data.rows.map((r: { side: string }) => r.side)).toEqual(['sold', 'bought']);
    const onlySold = await api('get', `/admin/reports/kubera-activity?from=${DAY}&to=${DAY}&side=sold`);
    expect(onlySold.body.data.totals.bought).toBeNull();
    const csv = await api('get', `/admin/reports/kubera-activity?from=${DAY}&to=${DAY}&format=csv`);
    expect(csv.text).toContain('Sold at shop');
  });

  it('published results are sent by e-mail and WhatsApp with a status per message', async () => {
    let failBad = true;
    const sent: string[] = [];
    setSender(async (channel, address) => {
      if (failBad && address.startsWith('bad-')) throw new Error('Mailbox unavailable');
      sent.push(`${channel}:${address}`);
      return `msg-${sent.length}`;
    });
    expect((await api('put', '/admin/notifications/groups').send({ groups: ['owner'] })).body.data.groups).toEqual([
      'owner',
    ]);
    for (const address of OWNER_MAILS) {
      expect((await api('post', '/admin/notifications/recipients').send({ channel: 'email', address })).status).toBe(
        201,
      );
    }
    await api('post', '/admin/notifications/recipients').send({ channel: 'whatsapp', address: OWNER_WHATSAPP });
    const status = await api('get', '/admin/notifications/status');
    expect(status.body.data).toMatchObject({ email: { configured: true }, whatsapp: { configured: false } });
    expect(JSON.stringify(status.body.data)).not.toContain('PASSWORD');

    const send = await api('post', '/admin/notifications/send').send({ drawKind: 'digits', drawId: ids.digits });
    expect(send.body.data).toEqual({ queued: 2, sent: 1, failed: 1 });
    expect(sent).toEqual(['email:ok-owner@example.com']);
    const log = await api('get', `/admin/notifications/sends?drawKind=digits&drawId=${ids.digits}`);
    expect(log.body.meta.counts).toEqual({ sent: 1, failed: 1, skipped: 1 });
    const failed = log.body.data.find((r: { status: string }) => r.status === 'failed');
    expect(failed).toMatchObject({ channel: 'email', error: 'Mailbox unavailable', address: 'b***@example.com' });
    // sending the result again does not repeat messages already sent
    expect(
      (await api('post', '/admin/notifications/send').send({ drawKind: 'digits', drawId: ids.digits })).body.data.sent,
    ).toBe(0);

    failBad = false;
    const retried = await api('post', `/admin/notifications/sends/${failed.id}/retry`);
    expect(retried.body.data.status).toBe('sent');
    const skipped = log.body.data.find((r: { status: string }) => r.status === 'skipped');
    expect((await api('post', `/admin/notifications/sends/${skipped.id}/retry`)).body.error.code).toBe(
      'CHANNEL_NOT_CONFIGURED',
    );

    // the owner list can be read and changed
    const list = await api('get', '/admin/notifications/recipients');
    const whatsapp = list.body.data.find((r: { address: string }) => r.address === OWNER_WHATSAPP);
    expect(list.body.data.map((r: { address: string }) => r.address)).toEqual(
      expect.arrayContaining([...OWNER_MAILS, OWNER_WHATSAPP]),
    );
    expect((await api('delete', `/admin/notifications/recipients/${whatsapp.id}`)).status).toBe(204);
  });

  it('a customer can agree to get results on WhatsApp', async () => {
    const token = (await issueTokens({ type: 'customer', id: ids.newUser, role: 'customer' })).accessToken;
    expect((await api('get', '/me/notifications/whatsapp', token)).body.data).toEqual({ whatsappResults: false });
    expect((await api('put', '/me/notifications/whatsapp', token).send({ whatsappResults: true })).body.data).toEqual({
      whatsappResults: true,
    });
    const row = await db('api_notification_recipients').where({ kind: 'customer', ref_id: ids.newUser }).first();
    expect(row).toMatchObject({ channel: 'whatsapp', address: `91${NEW_MOBILE}`, active: 1 });
    await api('put', '/me/notifications/whatsapp', token).send({ whatsappResults: false });
    // the customer's own history shows the same events as the admin's view
    const mine = await api('get', '/me/history?from=2000-01-01&to=2099-12-31', token);
    expect(mine.body.data.events.map((e: { kind: string }) => e.kind)).toEqual(
      expect.arrayContaining(['account', 'deposit', 'withdrawal']),
    );
    expect((await api('get', '/me/notifications/whatsapp', token)).body.data).toEqual({ whatsappResults: false });
  });
});
