import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { invalidateAccess } from '../../src/modules/access/access.service.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Phase A2: account reports (PHP "Accounts" menu), agent transactions, audit log
 * and the old commission table. Uses its own customers, draws (dated 2001-02-01)
 * and tickets with known amounts, so every figure is exact; removed afterwards.
 */

const app = createApp();
const database = await pingDatabase();
const DATE = '2001-02-01';
const MOBILES = { noAgentNull: '6300000061', noAgentZero: '6300000062', agent12: '6300000063' };
const STAFF = { manager: 'a2testmanager', finance: 'a2testfinance' };
const AUDIT_ENTITY = 'a2test';

const t = { superAdmin: '', manager: '', finance: '', agent: '' };
const ids = { a: 0, b: 0, c: 0, digitDraw: 0, kuberaDraw: 0 };

const api = (url: string, token = t.superAdmin) =>
  request(app).get(`/api/v1${url}`).set('Authorization', `Bearer ${token}`);
const range = `from=${DATE}&to=${DATE}`;

async function cleanup() {
  const users = (await db('users').whereIn('mobileNo', Object.values(MOBILES)).pluck('id')) as number[];
  const digit = (await db('lotterygames').where({ draw_date: DATE, sub_category: '7' }).pluck('id')) as number[];
  const kubera = (await db('kubera_lotterygames')
    .where({ draw_date: DATE, sub_category: '2' })
    .pluck('id')) as number[];
  if (digit.length) await db('digits_prizeselection').whereIn('ticket_id', digit).delete();
  if (kubera.length) await db('kubera_prizeselection').whereIn('game_id', kubera.map(String)).delete();
  await db('lotterygames').whereIn('id', digit).delete();
  await db('kubera_lotterygames').whereIn('id', kubera).delete();
  if (users.length) {
    await db('transactions').whereIn('user_name', users.map(String)).delete();
    await db('users').whereIn('id', users).delete();
  }
  const staff = (await db('api_staff_users').whereIn('username', Object.values(STAFF)).pluck('id')) as number[];
  if (staff.length) {
    await db('api_staff_roles').where('subject_type', 'staff').whereIn('subject_id', staff).delete();
    await db('api_staff_users').whereIn('id', staff).delete();
  }
  await db('api_audit_log').where('entity_type', AUDIT_ENTITY).delete();
  invalidateAccess();
}

async function staffToken(username: string, roleKey: string) {
  const [id] = await db('api_staff_users').insert({
    username,
    password_hash: '$2b$04$not.a.real.hash.used.only.for.tokens.in.tests........',
    name: username,
    status: 'active',
    must_change_password: false,
  });
  const role = await db('api_roles').where('role_key', roleKey).first();
  await db('api_staff_roles').insert({ subject_type: 'staff', subject_id: Number(id), role_id: role.id });
  return (await issueTokens({ type: 'staff', id: Number(id), role: 'staff' })).accessToken;
}

describe.skipIf(!database.ok)('Phase A2: account reports, agent transactions, audit log', () => {
  beforeAll(async () => {
    await cleanup();
    const customer = async (name: string, mobile: string, agentId: number | null) =>
      Number(
        (
          await db('users').insert({
            user_name: name,
            mobileNo: mobile,
            amount: '0.00',
            wallet: '0.00',
            agent_id: agentId,
            profileImage: '',
            updated_at: '',
          })
        )[0],
      );
    ids.a = await customer('A2 No Agent Null', MOBILES.noAgentNull, null);
    ids.b = await customer('A2 No Agent Zero', MOBILES.noAgentZero, 0);
    ids.c = await customer('A2 Agent Twelve', MOBILES.agent12, 12);

    ids.digitDraw = Number(
      (
        await db('lotterygames').insert({
          category: '1',
          sub_category: '7',
          draw_date: DATE,
          start_time: '08:00:00',
          end_time: '12:55:00',
          draw_time: '13:05:00',
          created_at: '2001-01-31 00:05:00',
        })
      )[0],
    );
    ids.kuberaDraw = Number(
      (
        await db('kubera_lotterygames').insert({
          category: '3',
          sub_category: '2',
          draw_date: DATE,
          draw_time: '10:20:00',
          start_time: '10:00:00',
          end_time: '10:17:00',
          created_at: '2001-01-31 19:40:00',
        })
      )[0],
    );
    const digitLine = (
      userId: number,
      type: string,
      position: string,
      number: string,
      count: number,
      amount: string,
      win: string,
    ) => ({
      user_id: userId,
      ticket_id: ids.digitDraw,
      draw_no: `A2${ids.digitDraw}`,
      game_type: type,
      selected_position: position,
      number,
      count,
      amount,
      winning_amount: win,
      '3d_id': null,
      '4d_id': null,
      created_at: '2001-02-01 09:00:00',
    });
    await db('digits_prizeselection').insert([
      // `amount` is the price of ONE ticket, as orders store it; sales = count × amount
      digitLine(ids.a, '1D', 'A', '5', 2, '10.00', '0'), // no agent (NULL)
      digitLine(ids.b, '1D', 'A', '5', 1, '10.00', '100.00'), // no agent (0) — same group as A
      digitLine(ids.c, '2D', 'AB', '12', 3, '10.00', '0'), // agent 12
    ]);
    await db('kubera_prizeselection').insert({
      user_id: ids.c,
      ticket_id: ids.kuberaDraw,
      draw_no: `A2K${ids.kuberaDraw}`,
      game_id: String(ids.kuberaDraw),
      game_type: 'kubera',
      selected_position: 'B',
      number: '7',
      count: 4,
      amount: '40.00',
      winning_amount: '0',
      created_at: '2001-02-01 10:05:00',
    });
    const tx = (userId: number, amount: string) => ({
      transaction_id: `A2TX${userId}`,
      user_name: String(userId),
      transaction_type: 'Ticket Purchase',
      amount,
      date: '2001-02-01 09:00:00',
      status: 'Completed',
      created_at: '2001-02-01 09:00:00',
      updated_at: '2001-02-01 09:00:00',
    });
    await db('transactions').insert([tx(ids.a, '20.00'), tx(ids.c, '30.00')]);
    await db('api_audit_log').insert([
      {
        actor_type: 'system',
        actor_id: 'a2',
        action: 'admin.banner.create',
        entity_type: AUDIT_ENTITY,
        entity_id: '1',
        ip: '10.0.0.1',
      },
      {
        actor_type: 'system',
        actor_id: 'a2',
        action: 'wallet.deposit.decide',
        entity_type: AUDIT_ENTITY,
        entity_id: '2',
        ip: '10.0.0.1',
      },
    ]);

    t.superAdmin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    t.agent = (await issueTokens({ type: 'agent', id: 12, role: 'agent' })).accessToken;
    t.manager = await staffToken(STAFF.manager, 'manager');
    t.finance = await staffToken(STAFF.finance, 'finance');
  });

  afterAll(async () => {
    await cleanup();
  });

  it('digit and Kubera tickets per draw, position and number, with totals', async () => {
    const digits = await api(`/admin/reports/digit-tickets?${range}`);
    expect(digits.status).toBe(200);
    expect(digits.body.data.totals).toEqual({ count: 6, sales: '60.00', winnings: '100.00', balance: '-40.00' });
    expect(digits.body.meta).toMatchObject({ page: 1, total: 2 });
    const five = digits.body.data.rows.find((r: { number: string }) => r.number === '5');
    expect(five).toMatchObject({
      drawId: ids.digitDraw,
      position: 'A',
      gameType: '1D',
      count: 3,
      sales: '30.00',
      drawTime: '13:05:00',
    });

    const kubera = await api(`/admin/reports/kubera-tickets?${range}`);
    expect(kubera.body.data.rows).toEqual([
      expect.objectContaining({ drawId: ids.kuberaDraw, position: 'B', number: '7', count: 4, sales: '40.00' }),
    ]);
  });

  it('each ticket with who bought it (owner 2026-12-08): the customer and the agent of the customer', async () => {
    const res = await api(`/admin/reports/digit-ticket-lines?${range}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const rows = res.body.data.rows as {
      userId: number;
      customerName: string;
      customerMobile: string;
      agentId: number | null;
      agentName: string | null;
    }[];
    expect(rows.length).toBeGreaterThan(0);
    const agent12 = await db('agents').where('id', 12).first();
    for (const row of rows) {
      expect(row.customerName).toBeTruthy();
      expect(row.customerMobile).toBeTruthy();
      if (row.userId === ids.c) {
        expect(row.agentId).toBe(agent12 ? 12 : null);
        expect(row.agentName).toBe(agent12?.name ?? null);
      } else {
        expect(row.agentId).toBeNull();
      }
    }
    expect(res.body.data.totals).toEqual({ count: 6, sales: '60.00', winnings: '100.00', balance: '-40.00' });
    const kubera = await api(`/admin/reports/kubera-ticket-lines?${range}`);
    expect(kubera.status).toBe(200);
    expect(kubera.body.data.rows[0]).toMatchObject({ drawId: ids.kuberaDraw, number: '7', count: 4 });
    // line total (owner 2026-12-08): digit lines keep the price of one ticket, Kubera lines the total
    for (const r of rows as unknown as { count: number; amount: string; unitPrice: string; lineTotal: string }[]) {
      expect(r.unitPrice).toBe(r.amount);
      expect(r.lineTotal).toBe((Number(r.amount) * r.count).toFixed(2));
    }
    for (const r of kubera.body.data.rows as {
      count: number;
      amount: string;
      unitPrice: string;
      lineTotal: string;
    }[]) {
      expect(r.lineTotal).toBe(r.amount);
      expect(r.unitPrice).toBe((Number(r.amount) / r.count).toFixed(2));
    }
    expect((await api(`/admin/reports/digit-ticket-lines?${range}`, t.agent)).status).toBe(403);
  });

  it('all tickets (owner 2026-12-08): customers with their source; shops only for staff who may see shops', async () => {
    const res = await api(`/admin/reports/digit-all-tickets?${range}&subCategoryId=7&limit=100`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const customerRows = (res.body.data.rows as { source: string; customerId: number }[]).filter(
      (r) => r.source === 'customer',
    );
    const lines = await api(`/admin/reports/digit-ticket-lines?${range}&subCategoryId=7&limit=100`);
    expect(customerRows).toHaveLength(lines.body.data.rows.length);
    expect(res.body.data.parts.shopsIncluded).toBe(true);
    // a manager may read customer reports but not shops: customers only
    const manager = await api(`/admin/reports/digit-all-tickets?${range}&subCategoryId=7`, t.manager);
    expect(manager.status).toBe(200);
    expect(manager.body.data.parts).toMatchObject({ shops: 0, shopsIncluded: false });
    expect(manager.body.data.totals).toEqual(lines.body.data.totals);
    expect((await api(`/admin/reports/kubera-all-tickets?${range}`)).status).toBe(200);
    expect((await api(`/admin/reports/digit-all-tickets?${range}`, t.agent)).status).toBe(403);
    expect((await api(`/admin/reports/digit-all-tickets?${range}&page=200&limit=100`)).status).toBe(400);
  });

  it('ticket result filter and CSV downloads (owner 2026-12-08)', async () => {
    const won = await api(`/admin/reports/digit-all-tickets?${range}&subCategoryId=7&status=won&limit=100`);
    expect(won.status).toBe(200);
    expect(won.body.data.rows.length).toBeGreaterThan(0);
    for (const r of won.body.data.rows as { result: string; winnings: string }[]) {
      expect(r.result).toBe('won');
      expect(Number(r.winnings)).toBeGreaterThan(0);
    }
    const waiting = await api(`/admin/reports/digit-all-tickets?${range}&subCategoryId=7&status=waiting&limit=100`);
    for (const r of waiting.body.data.rows as { result: string }[]) expect(r.result).toBe('waiting');
    const all = await api(`/admin/reports/digit-all-tickets?${range}&subCategoryId=7&limit=100`);
    const lost = await api(`/admin/reports/digit-all-tickets?${range}&subCategoryId=7&status=lost&limit=100`);
    expect(won.body.meta.total + waiting.body.meta.total + lost.body.meta.total).toBe(all.body.meta.total);

    const lines = await api(`/admin/reports/digit-ticket-lines?${range}&subCategoryId=7&format=csv`);
    expect(lines.status).toBe(200);
    expect(lines.headers['content-type']).toContain('text/csv');
    const [header, ...body] = lines.text.trim().split('\r\n');
    expect(header).toContain('Source');
    expect(header).toContain('Agent code');
    expect(header).toContain('Tickets,Price per ticket,Line total,Winnings');
    expect(body.length).toBe(all.body.data.parts.customers);
    expect(body[0]).toContain('Customer');
    const allCsv = await api(`/admin/reports/digit-all-tickets?${range}&subCategoryId=7&format=csv`);
    expect(allCsv.headers['content-type']).toContain('text/csv');
    expect(allCsv.text.trim().split('\r\n').length - 1).toBe(all.body.meta.total);
  });

  it('history per agent: customers without agent (NULL or 0) are one "Admin" row', async () => {
    const res = await api(`/admin/reports/digit-history?${range}`);
    expect(res.body.data.rows).toEqual([
      { agentId: 0, agentName: 'Admin', count: 3, sales: '30.00', winnings: '100.00', balance: '-70.00' },
      expect.objectContaining({ agentId: 12, count: 3, sales: '30.00', winnings: '0.00', balance: '30.00' }),
    ]);
    const onlyNoAgent = await api(`/admin/reports/digit-history?${range}&agentId=0`);
    expect(onlyNoAgent.body.data.rows).toHaveLength(1);
    const kubera = await api(`/admin/reports/kubera-history?${range}`);
    expect(kubera.status).toBe(200);
    expect(Array.isArray(kubera.body.data.rows)).toBe(true);
  });

  it('payments add the sales of all games; accounts break down by type or position', async () => {
    const pay = await api(`/admin/reports/payments?${range}&game=digits&view=customer`);
    const c = pay.body.data.rows.find((r: { userId: number }) => r.userId === ids.c);
    expect(c).toMatchObject({ customerName: 'A2 Agent Twelve', sales: '30.00', allGamesSales: '70.00' }); // 30 digits + 40 Kubera
    // owner 2026-12-14: each customer row names the customer's agent (users.agent_id), or none
    const agent12 = await db('agents').where('id', 12).first();
    expect(c).toMatchObject({ agentId: agent12 ? 12 : null, agentName: agent12?.name ?? null });
    const noAgent = pay.body.data.rows.find((r: { userId: number }) => r.userId === ids.a);
    expect(noAgent).toMatchObject({ agentId: null, agentName: null });
    const payCsv = await api(`/admin/reports/payments?${range}&game=digits&view=customer&format=csv`);
    expect(payCsv.text).toContain('A2 Agent Twelve'); // the customer, not the agent, names the CSV row

    const accounts = await api(`/admin/reports/accounts?${range}&game=digits&view=agent`);
    const admin = accounts.body.data.rows.find((r: { agentId: number }) => r.agentId === 0);
    expect(admin.breakdown).toEqual([
      { gameType: '1D', tierId: null, tierName: '1D', count: 3, sales: '30.00', winnings: '100.00', balance: '-70.00' },
    ]);
    const kubera = await api(`/admin/reports/accounts?${range}&game=kubera&view=agent`);
    expect(kubera.body.data.rows[0].breakdown).toEqual([expect.objectContaining({ position: 'B', count: 4 })]);
  });

  it('game-wise per lottery and draw time, with the price per ticket in the breakdown', async () => {
    const res = await api(`/admin/reports/game-wise?${range}&game=digits&breakdown=true&subCategoryId=7`);
    expect(res.body.data.rows).toEqual([
      expect.objectContaining({
        subCategoryId: 7,
        drawTime: '13:05:00',
        count: 6,
        sales: '60.00',
        breakdown: [
          expect.objectContaining({ gameType: '1D', count: 3, rate: '10.00' }),
          expect.objectContaining({ gameType: '2D', count: 3, rate: '10.00' }),
        ],
      }),
    ]);
  });

  it('CSV downloads, date validation and permissions', async () => {
    const csv = await api(`/admin/reports/digit-history?${range}&format=csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    // owner 2026-12-14: the PHP export layout (title line, PHP headings, S. No first)
    expect(csv.text.split('\r\n').slice(0, 2)).toEqual([
      `Digit_History_All_${DATE} to ${DATE}`,
      'S. No,Agent Name,Total Count,Total Sales Amount,Total Winning Amount',
    ]);
    expect(csv.headers['content-disposition']).toContain(`Digit_History_All_${DATE} to ${DATE}.csv`);

    const tickets = (await api(`/admin/reports/digit-tickets?${range}&format=csv`)).text.split('\r\n');
    expect(tickets[0]).toBe(`Digits_Tickets_All_${DATE} to ${DATE}`);
    expect(tickets[1]).toBe(
      'S. No,Sub Category,Draw Date,Game ID,Start Time,End Time,Draw Time,Selected Position,Type Name,Number,Count,Price,Amount,Winning Amount',
    );
    // dates DD-MM-YYYY and times hh:mm AM/PM, as PHP
    if (tickets[2]) expect(tickets[2]).toMatch(/^1,[^,]*,\d{2}-\d{2}-\d{4},\d+,\d{2}:\d{2} [AP]M,/);

    const accounts = (await api(`/admin/reports/accounts?${range}&game=digits&format=csv`)).text.split('\r\n');
    expect(accounts.slice(0, 2)).toEqual([
      `Accounts_${DATE}_to_${DATE}`,
      'S. No,Agent Name,Type Name,Count,Sales Amount,Winning Amount,Balance',
    ]);
    expect(accounts.at(-2)).toMatch(/^,GRAND TOTAL,,\d+,/);

    const payments = (await api(`/admin/reports/payments?${range}&game=digits&format=csv`)).text.split('\r\n');
    expect(payments[1]).toBe('S. No,Agent/User Name,Total Sales,Count,Sales Amount,Winning Amount,Balance');

    const gameWise = (await api(`/admin/reports/game-wise?${range}&game=digits&breakdown=true&format=csv`)).text;
    expect(gameWise.split('\r\n')[0]).toBe(`Game_wise_accounts_All_${DATE}_to_${DATE}`);
    expect(gameWise).toContain('GRAND TOTAL');

    expect((await api(`/admin/reports/digit-tickets?from=2001-02-02&to=2001-02-01`)).status).toBe(422);
    expect((await api(`/admin/reports/digit-tickets?from=2001-01-01&to=2002-06-01`)).status).toBe(422);
    expect((await api(`/admin/reports/digit-tickets`)).status).toBe(422);

    expect((await api(`/admin/reports/digit-tickets?${range}`, t.manager)).status).toBe(200); // reports.accounts
    expect((await api(`/admin/reports/payments?${range}&game=digits`, t.manager)).status).toBe(403); // no reports.finance
    expect((await api(`/admin/reports/payments?${range}&game=digits`, t.finance)).status).toBe(200);
    expect((await api(`/admin/reports/digit-tickets?${range}`, t.agent)).status).toBe(403);
    expect((await api('/admin/commission-earned', t.manager)).status).toBe(200);
  });

  it("an agent sees only their own customers' transactions", async () => {
    const own = await api('/agent/transactions?from=2001-02-01&to=2001-02-01', t.agent);
    expect(own.status).toBe(200);
    expect(own.body.data.map((x: { userId: number }) => x.userId)).toEqual([ids.c]);
    const other = await api(`/agent/transactions?userId=${ids.a}`, t.agent);
    expect(other.body.data).toEqual([]);
    expect((await api('/agent/transactions', t.superAdmin)).status).toBe(403);
  });

  it('audit log: super admin sees everything, finance only money actions, manager nothing', async () => {
    const all = await api(`/admin/audit-log?entityType=${AUDIT_ENTITY}`);
    expect(all.body.data.map((r: { action: string }) => r.action).sort()).toEqual([
      'admin.banner.create',
      'wallet.deposit.decide',
    ]);
    expect(all.body.data[0].ip).toBe('10.0.0.1');

    const finance = await api(`/admin/audit-log?entityType=${AUDIT_ENTITY}`, t.finance);
    expect(finance.body.data.map((r: { action: string }) => r.action)).toEqual(['wallet.deposit.decide']);
    expect(finance.body.data[0].ip).toBeUndefined();

    const prefix = await api(`/admin/audit-log?entityType=${AUDIT_ENTITY}&action=wallet.`);
    expect(prefix.body.data).toHaveLength(1);
    expect((await api('/admin/audit-log', t.manager)).status).toBe(403);
  });
});
