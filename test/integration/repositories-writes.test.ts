import type { Knex } from 'knex';
import { afterAll, describe, expect, it } from 'vitest';
import { db, pingDatabase } from '../../src/db/knex.js';
import { agentCommissionsRepository, agentPayoutsRepository } from '../../src/db/repositories/agents.repository.js';
import { categoriesRepository, pricesRepository } from '../../src/db/repositories/catalogue.repository.js';
import {
  alertsRepository,
  disputesRepository,
  notificationsRepository,
  supportRepository,
} from '../../src/db/repositories/engagement.repository.js';
import {
  agentsRepository,
  bankAccountsRepository,
  usersRepository,
} from '../../src/db/repositories/identity.repository.js';
import { digitResultsRepository, kuberaResultsRepository } from '../../src/db/repositories/results.repository.js';
import { digitDrawsRepository, kuberaDrawsRepository } from '../../src/db/repositories/schedule.repository.js';
import { holdBidsRepository, kuberaLinesRepository } from '../../src/db/repositories/tickets.repository.js';
import {
  rechargeRequestsRepository,
  TRANSACTION_TYPE,
  transactionsRepository,
  upiAccountsRepository,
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

describe.skipIf(!database.ok)('repositories: remaining write and read paths', () => {
  it('updates profile and balances (rolled back)', async () => {
    await inRollback(async (trx) => {
      await usersRepository.updateProfile(12, { user_name: 'Renamed' }, trx);
      await usersRepository.setBalances(12, { wallet: '10.00', amount: '20.00' }, trx);
      expect(await usersRepository.findById(12, trx)).toMatchObject({
        user_name: 'Renamed',
        wallet: '10.00',
        amount: '20.00',
      });
    });
    expect((await usersRepository.findById(12))?.user_name).toBe('Sachin');
  });

  it('updates a bank account and reads agents by id/username', async () => {
    expect((await agentsRepository.findById(8))?.referral_code).toBe('MAH123');
    expect(await agentsRepository.findActiveByUsername('mahesh')).toBeDefined();
    await inRollback(async (trx) => {
      const existing = await bankAccountsRepository.findByUserId(2, trx);
      expect(existing).toBeDefined();
      const { name_in_book, account_no, ifsc_code, email_id } = existing!;
      await bankAccountsRepository.updateByUserId(
        2,
        { name_in_book, account_no, ifsc_code, email_id, upi_address: 'new@upi' },
        trx,
      );
      expect((await bankAccountsRepository.findByUserId(2, trx))?.upi_address).toBe('new@upi');
    });
  });

  it('reads prices by id, categories by id and state limits', async () => {
    expect((await categoriesRepository.findById(2))?.sub_category).toBe('Kubera Win Win');
    expect((await pricesRepository.find3dPricesByIds([2]))[0]?.ticket_price).toBe('250');
    expect((await pricesRepository.find4dPricesByIds([2]))[0]?.ticket_price).toBe('500');
    expect(await pricesRepository.listStateLotteryLimits()).toEqual([]);
  });

  it('creates Kubera draws and lines, declares, settles and resets (rolled back)', async () => {
    await inRollback(async (trx) => {
      await kuberaDrawsRepository.createMany(
        [
          {
            category: '3',
            sub_category: '2',
            draw_date: '2099-01-01',
            draw_time: '10:00:00',
            start_time: '09:00:00',
            end_time: '09:57:00',
            created_at: '2099-01-01 19:40:00',
          },
        ],
        trx,
      );
      const [created] = await kuberaDrawsRepository.listOnDate('2099-01-01', undefined, trx);
      expect(created).toBeDefined();
      const drawId = created!.id;
      expect(await kuberaDrawsRepository.findById(drawId, trx)).toBeDefined();

      await kuberaLinesRepository.insertMany(
        [
          {
            user_id: 12,
            game_id: String(drawId),
            game_type: 'kubera',
            selected_position: 'C',
            number: '5',
            count: 4,
            amount: '52.00',
          },
        ],
        trx,
      );
      const [line] = await kuberaLinesRepository.listByDraw(drawId, trx);
      expect(line).toMatchObject({ ticket_id: 0, draw_no: '', amount: '52.00' });
      expect((await kuberaLinesRepository.listByUser(12, trx))[0]?.id).toBe(line!.id);

      const numbers = { A: '3', B: '6', C: '5', D: '6', E: '3', F: '3', G: '7', H: '1', I: '1', J: '2' };
      await kuberaResultsRepository.create(drawId, '2099-01-01', numbers, trx);
      await kuberaResultsRepository.updateNumbers(drawId, { ...numbers, A: '9' }, trx);
      expect((await kuberaResultsRepository.findByDraw(drawId, trx))?.winning_numbers_a).toBe('9');

      await kuberaLinesRepository.updateWinningAmounts(new Map([[line!.id, '400.00']]), trx);
      expect((await kuberaLinesRepository.listByDraw(drawId, trx))[0]?.winning_amount).toBe('400.00');
      await kuberaLinesRepository.resetWinningForDraw(drawId, trx);
      expect((await kuberaLinesRepository.listByDraw(drawId, trx))[0]?.winning_amount).toBe('0.00');
      expect(await kuberaResultsRepository.deleteByDraw(drawId, trx)).toBe(1);
    });
  });

  it('creates, updates and deletes a digit result; reads history, holds and last draw (rolled back)', async () => {
    expect((await digitResultsRepository.listHistory(6, 5)).length).toBeGreaterThan(0);
    expect(Array.isArray(await holdBidsRepository.listByDraw(47))).toBe(true);
    expect(await digitDrawsRepository.findLastOnDate(6, '2025-11-18')).toBeDefined();
    await inRollback(async (trx) => {
      await digitResultsRepository.create(999999, '2099-01-01', '4123', trx);
      await digitResultsRepository.updateNumber(999999, '0086', trx);
      expect((await digitResultsRepository.findByDraw(999999, trx))?.winning_numbers).toBe('0086');
      expect(await digitResultsRepository.deleteByDraw(999999, trx)).toBe(1);
    });
  });

  it('creates and processes a recharge request exactly once (rolled back)', async () => {
    await inRollback(async (trx) => {
      const id = await rechargeRequestsRepository.create(
        {
          user_id: 12,
          name: 'Test',
          amount: '500',
          account_id: 6,
          transactionId: 'TEST-UPI-1',
          payment_proof: 'p.jpg',
        },
        trx,
      );
      expect((await rechargeRequestsRepository.findById(id, trx))?.status).toBe(0);
      expect(await rechargeRequestsRepository.setStatusIfPending(id, 1, trx)).toBe(1);
      expect(await rechargeRequestsRepository.setStatusIfPending(id, 2, trx)).toBe(0);
      const txn = await transactionsRepository.create(
        { userId: 12, type: TRANSACTION_TYPE.RECHARGE, amount: '500.00', status: 'Completed' },
        trx,
      );
      expect((await transactionsRepository.findById(txn.id, trx))?.user_name).toBe('12');
      expect((await upiAccountsRepository.list(trx)).length).toBeGreaterThan(0);
    });
  });

  it('writes earned commission rows, win commission and payouts (rolled back)', async () => {
    expect((await agentCommissionsRepository.listDigitRules(3, 7)).length).toBeGreaterThan(0);
    await inRollback(async (trx) => {
      await agentCommissionsRepository.insertEarned(
        [
          {
            agent_id: 99999,
            user_id: 12,
            ticket_id: 47,
            game_type: '1D',
            selected_position: 'A',
            count: 2,
            number: 7,
            ticket_commission: '12.00',
          },
        ],
        trx,
      );
      const updated = await agentCommissionsRepository.setWinCommission(
        { agent_id: 99999, user_id: 12, ticket_id: 47, selected_position: 'A', number: 7 },
        '2.00',
        trx,
      );
      expect(updated).toBe(1);
      expect((await agentCommissionsRepository.listEarnedByAgent(99999, trx))[0]).toMatchObject({
        win_commission: '2.00',
        date: '0000-00-00',
      });
      const payoutId = await agentPayoutsRepository.create(
        { agent_id: 99999, date: '2099-01-01', time: '10:00:00', payout_amount: '50.00' },
        trx,
      );
      expect(payoutId).toBeGreaterThan(0);
      expect((await agentPayoutsRepository.listByAgent(99999, trx)).length).toBe(1);
    });
  });

  it('lists support requests, alerts, disputes and unread notifications', async () => {
    expect(Array.isArray(await supportRepository.list())).toBe(true);
    expect(await alertsRepository.list()).toEqual([]);
    expect(await disputesRepository.list()).toEqual([]);
    expect(Array.isArray(await notificationsRepository.listUnread(1))).toBe(true);
  });
});
