import type { Knex } from 'knex';
import { afterAll, describe, expect, it } from 'vitest';
import { money } from '../../src/common/money.js';
import { generateTransactionId } from '../../src/db/executor.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { agentCommissionsRepository, commissionTotalsRepository } from '../../src/db/repositories/agents.repository.js';
import { categoriesRepository, CATEGORY, pricesRepository } from '../../src/db/repositories/catalogue.repository.js';
import {
  bannersRepository,
  notificationsRepository,
  supportRepository,
} from '../../src/db/repositories/engagement.repository.js';
import {
  adminRepository,
  agentsRepository,
  bankAccountsRepository,
  usersRepository,
} from '../../src/db/repositories/identity.repository.js';
import { digitResultsRepository, kuberaResultsRepository } from '../../src/db/repositories/results.repository.js';
import { digitDrawsRepository, kuberaDrawsRepository } from '../../src/db/repositories/schedule.repository.js';
import { auditRepository, jobRunsRepository } from '../../src/db/repositories/system.repository.js';
import {
  digitLinesRepository,
  holdBidsRepository,
  kuberaLinesRepository,
} from '../../src/db/repositories/tickets.repository.js';
import {
  rechargeRequestsRepository,
  TRANSACTION_TYPE,
  transactionsRepository,
  upiAccountsRepository,
  withdrawalTotalsRepository,
} from '../../src/db/repositories/wallet.repository.js';
import { withTransaction } from '../../src/db/transaction.js';

const database = await pingDatabase();

afterAll(async () => {
  await db.destroy();
});

const ROLLBACK = new Error('test rollback');

/** Runs `work` in a transaction that is always rolled back — tests never change the database. */
async function inRollback(work: (trx: Knex.Transaction) => Promise<void>): Promise<void> {
  await expect(
    withTransaction(async (trx) => {
      await work(trx);
      throw ROLLBACK;
    }),
  ).rejects.toBe(ROLLBACK);
}

describe.skipIf(!database.ok)('repositories on the imported dump', () => {
  describe('identity', () => {
    it('finds users by id and mobile with money as strings', async () => {
      const user = await usersRepository.findById(12);
      expect(user).toMatchObject({ id: 12, user_name: 'Sachin', mobileNo: '9791374319' });
      expect(typeof user?.wallet).toBe('string');
      expect((await usersRepository.findByMobile('9791374319'))?.id).toBe(12);
    });

    it('returns the first row for the duplicated mobile number, like PHP', async () => {
      const rows = await db('users').select('id').where('mobileNo', '9500551239').orderBy('id');
      expect(rows.length).toBe(2);
      expect((await usersRepository.findByMobile('9500551239'))?.id).toBe(rows[0].id);
    });

    it('finds agents by referral code and admin by username', async () => {
      expect((await agentsRepository.findByReferralCode('MAH123'))?.id).toBe(8);
      expect((await adminRepository.findByUsername('superadmin'))?.role).toBe(1);
    });

    it('creates a user and bank account, and adds admin earnings in place (rolled back)', async () => {
      await inRollback(async (trx) => {
        const id = await usersRepository.create({ user_name: 'Test User', mobileNo: '9000000001', agent_id: 8 }, trx);
        const created = await usersRepository.findById(id, trx);
        expect(created).toMatchObject({ user_name: 'Test User', agent_id: 8, wallet: '0.00' });

        await bankAccountsRepository.create(
          id,
          {
            name_in_book: 'Test',
            account_no: '123456789',
            ifsc_code: 'HDFC0000155',
            upi_address: 't@ok',
            email_id: 't@t.in',
          },
          trx,
        );
        expect((await bankAccountsRepository.findByUserId(id, trx))?.ifsc_code).toBe('HDFC0000155');

        const before = await adminRepository.findById(1, trx);
        await adminRepository.addEarnings('117.50', trx);
        const after = await adminRepository.findById(1, trx);
        expect(money(after!.Earned_amount).minus(money(before!.Earned_amount)).toFixed(2)).toBe('117.50');
      });
      expect(await usersRepository.findByMobile('9000000001')).toBeUndefined();
    });

    it('locks a user row for update inside a transaction', async () => {
      await inRollback(async (trx) => {
        const locked = await usersRepository.lockForUpdate(trx, 12);
        expect(locked).toMatchObject({ id: 12 });
      });
    });
  });

  describe('catalogue', () => {
    it('lists digit sub-categories and their 3D/4D tiers', async () => {
      const subs = await categoriesRepository.listByCategory(CATEGORY.DIGITS);
      expect(subs.map((s) => s.id)).toEqual([6, 7, 8]);
      const types = await categoriesRepository.listGameTypes([6]);
      expect(types.length).toBe(6);
    });

    it('returns admin and agent price rows, and joined 3D/4D tiers', async () => {
      const admin = await pricesRepository.listLotteryPrices([6, 7, 8], 0);
      expect(admin.every((row) => row.agent_id === 0)).toBe(true);
      const withAgent = await pricesRepository.listLotteryPrices([6], 8);
      expect(withAgent.map((row) => row.agent_id).sort()).toEqual([0, 8]);

      const lotteryIds = withAgent.map((row) => row.id);
      const threeD = await pricesRepository.list3dPrices(lotteryIds, 8);
      expect(threeD.length).toBeGreaterThan(0);
      expect(threeD.every((row) => row.type_game_type === 2)).toBe(true);
      const fourD = await pricesRepository.list4dPrices(lotteryIds, 8);
      expect(fourD.every((row) => row.type_game_type === 1)).toBe(true);
    });

    it('returns Kubera prices for admin and agent', async () => {
      const rows = await pricesRepository.listKuberaPrices([2], 8);
      expect(rows.map((row) => row.agent_id).sort()).toEqual([0, 8]);
      expect(rows[0]?.price_amount).toMatch(/^\d+\.\d{2}$/);
    });
  });

  describe('schedule', () => {
    it('reads draw templates and draws', async () => {
      expect((await digitDrawsRepository.listTemplates()).length).toBe(9);
      const draw = await digitDrawsRepository.findById(47);
      expect(draw?.sub_category).toBe('6');
      const fromDate = await digitDrawsRepository.listFromDate([6, 7, 8], '2026-10-01');
      expect(fromDate.every((d) => d.draw_date >= '2026-10-01')).toBe(true);
    });

    it('reads Kubera draws by date and checks existence', async () => {
      const draws = await kuberaDrawsRepository.listOnDate('2025-10-23');
      expect(draws.length).toBeGreaterThan(0);
      expect(await kuberaDrawsRepository.existsForDate(2, '2025-10-23')).toBe(true);
      expect(await kuberaDrawsRepository.existsForDate(2, '1999-01-01')).toBe(false);
    });

    it('creates a draw and detects it as existing (rolled back)', async () => {
      await inRollback(async (trx) => {
        const draw = {
          category: '1',
          sub_category: '6',
          draw_date: '2099-01-01',
          draw_time: '15:10:00',
          start_time: '15:15:00',
          end_time: '15:00:00',
        };
        expect(await digitDrawsRepository.exists(draw, trx)).toBe(false);
        await digitDrawsRepository.create({ ...draw, created_at: '2099-01-01 00:05:00' }, trx);
        expect(await digitDrawsRepository.exists(draw, trx)).toBe(true);
      });
    });
  });

  describe('tickets and results', () => {
    it('reads digit lines for a user and draw', async () => {
      const lines = await digitLinesRepository.listByUserAndDraw(12, 47);
      expect(lines.length).toBeGreaterThan(0);
      expect(await digitLinesRepository.listDrawIdsByUser(12)).toContain(47);
    });

    it('inserts lines and bulk-updates winning amounts (rolled back)', async () => {
      await inRollback(async (trx) => {
        await digitLinesRepository.insertMany(
          [1, 2, 3].map((n) => ({
            user_id: 12,
            ticket_id: 999999,
            draw_no: 'TEST',
            game_type: '1D',
            selected_position: 'A',
            number: String(n),
            count: n,
            amount: '13.00',
            '3d_id': null,
            '4d_id': null,
          })),
          trx,
        );
        const lines = await digitLinesRepository.listByDraw(999999, trx);
        expect(lines.length).toBe(3);
        await digitLinesRepository.updateWinningAmounts(
          new Map([
            [lines[0]!.id, '100.00'],
            [lines[2]!.id, '300.00'],
          ]),
          trx,
        );
        const updated = await digitLinesRepository.listByDraw(999999, trx);
        expect(updated.map((l) => l.winning_amount)).toEqual(['100.00', '0.00', '300.00']);
        await digitLinesRepository.resetWinningForDraw(999999, trx);
        expect((await digitLinesRepository.listByDraw(999999, trx)).every((l) => l.winning_amount === '0.00')).toBe(
          true,
        );
      });
    });

    it('reads Kubera lines and hold-bid sold counts', async () => {
      expect((await kuberaLinesRepository.listByDraw(50)).length).toBeGreaterThan(0);
      expect(await holdBidsRepository.soldCount(47, 'A')).toBeGreaterThan(0);
    });

    it('reads digit and Kubera results', async () => {
      expect((await digitResultsRepository.findByDraw(3))?.winning_numbers).toBe('2224');
      const byDate = await digitResultsRepository.listByDate('2025-11-17');
      expect(byDate.some((r) => r.number === '2224')).toBe(true);
      expect((await kuberaResultsRepository.findByDraw(50))?.winning_numbers_a).toBe('6');
      expect((await kuberaResultsRepository.listByDate('2025-10-25')).length).toBeGreaterThan(0);
    });
  });

  describe('wallet', () => {
    it('reads transactions, UPI accounts, recharge ids and withdrawal totals', async () => {
      expect((await transactionsRepository.listByUser(11)).length).toBeGreaterThan(0);
      expect((await upiAccountsRepository.findRandomForSlot('06:00 PM - 08:00 PM'))?.id).toBe(6);
      expect(await upiAccountsRepository.findRandom()).toBeDefined();
      expect(await rechargeRequestsRepository.transactionIdExists('T2204182309520737816987')).toBe(true);
      expect(Number(await withdrawalTotalsRepository.totalWithdrawn(2))).toBeGreaterThan(0);
    });

    it('creates a transaction, changes status once, and aggregates withdrawals (rolled back)', async () => {
      await inRollback(async (trx) => {
        const { id, transactionId } = await transactionsRepository.create(
          { userId: 12, type: TRANSACTION_TYPE.WITHDRAWAL, amount: '150.00', status: 'Pending' },
          trx,
        );
        expect(transactionId).toMatch(/^TXN[0-9A-F]+$/);
        expect((await transactionsRepository.findPendingWithdrawal(12, trx))?.id).toBe(id);
        expect(await transactionsRepository.updateStatusIf(id, 'Pending', 'Completed', trx)).toBe(1);
        expect(await transactionsRepository.updateStatusIf(id, 'Pending', 'Failed', trx)).toBe(0);

        await withdrawalTotalsRepository.add(12, '2099-01-01', '100.00', trx);
        await withdrawalTotalsRepository.add(12, '2099-01-01', '50.50', trx);
        expect(await withdrawalTotalsRepository.withdrawnOn(12, '2099-01-01', trx)).toBe('150.50');
      });
    });

    it('generates unique transaction ids under a 200k burst', () => {
      const ids = new Set(Array.from({ length: 200000 }, () => generateTransactionId()));
      expect(ids.size).toBe(200000);
    });
  });

  describe('agents, engagement and system', () => {
    it('reads commission rules and accumulates running totals (rolled back)', async () => {
      const rule = await agentCommissionsRepository.findKuberaRule(3);
      expect(rule).toBeDefined();
      await inRollback(async (trx) => {
        await commissionTotalsRepository.add(99999, { sales: '100.00', commission: '5.00' }, trx);
        await commissionTotalsRepository.add(99999, { sales: '50.00', commission: '2.50' }, trx);
        const totals = await commissionTotalsRepository.findByAgent(99999, trx);
        expect(totals).toMatchObject({ total_sales: '150.00', commission_earned: '7.50' });
      });
    });

    it('reads banners and notifications, writes support requests (rolled back)', async () => {
      expect((await bannersRepository.listActiveOn('2026-11-06')).length).toBeGreaterThan(0);
      expect(await notificationsRepository.countUnread(1)).toBeGreaterThanOrEqual(0);
      await inRollback(async (trx) => {
        await notificationsRepository.createMany([12], 'Test', 'Hello', trx);
        expect(await notificationsRepository.countUnread(12, trx)).toBeGreaterThan(0);
        expect(await notificationsRepository.markAllRead(12, trx)).toBeGreaterThan(0);
        expect(await supportRepository.create(12, 'help', trx)).toBeGreaterThan(0);
      });
    });

    it('records audit rows and claims a job run only once (rolled back)', async () => {
      await inRollback(async (trx) => {
        await auditRepository.record(
          { actorType: 'admin', actorId: 1, action: 'test.audit', after: { ok: true } },
          trx,
        );
        const first = await jobRunsRepository.claim('test.job', '2099-01-01', trx);
        expect(first).toBeGreaterThan(0);
        expect(await jobRunsRepository.claim('test.job', '2099-01-01', trx)).toBeNull();
        await jobRunsRepository.finish(first!, 'succeeded', { created: 21 }, undefined, trx);
      });
    });
  });
});
