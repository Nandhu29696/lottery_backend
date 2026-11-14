import { exec, legacyRef, type Executor } from '../executor.js';
import type { DigitsPrizeselectionRow, HoldBidsRow, KuberaPrizeselectionRow } from '../schema.generated.js';

/**
 * Bet lines. Inserts and winning updates are batched (no per-row round trips, PERF-10).
 * NOTE the legacy `amount` semantics differ by flow (plan D11):
 * customer digit lines store the UNIT price, Kubera lines store the LINE total.
 */

const BATCH_SIZE = 500;

export type NewDigitLine = Omit<DigitsPrizeselectionRow, 'id' | 'created_at' | 'winning_amount'> & {
  winning_amount?: string;
  created_at?: string;
};
export type NewKuberaLine = Omit<
  KuberaPrizeselectionRow,
  'id' | 'created_at' | 'winning_amount' | 'ticket_id' | 'draw_no'
> & {
  ticket_id?: number;
  draw_no?: string;
  winning_amount?: string;
  created_at?: string;
};

/** UPDATE … SET winning_amount = CASE id WHEN … END WHERE id IN (…), in chunks. */
async function updateWinningAmounts(table: string, amounts: Map<number, string>, trx: Executor): Promise<void> {
  const entries = [...amounts.entries()];
  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    const chunk = entries.slice(i, i + BATCH_SIZE);
    const cases = chunk.map(() => 'WHEN ? THEN ?').join(' ');
    const bindings = chunk.flatMap(([id, amount]) => [id, amount]);
    await trx(table)
      .whereIn(
        'id',
        chunk.map(([id]) => id),
      )
      .update({ winning_amount: trx.raw(`CASE id ${cases} ELSE winning_amount END`, bindings) });
  }
}

export const digitLinesRepository = {
  async insertMany(lines: NewDigitLine[], trx: Executor): Promise<void> {
    for (let i = 0; i < lines.length; i += BATCH_SIZE) {
      await trx('digits_prizeselection').insert(
        lines.slice(i, i + BATCH_SIZE).map((line) => ({ winning_amount: '0.00', ...line })),
      );
    }
  },

  listByDraw(drawId: number, trx?: Executor): Promise<DigitsPrizeselectionRow[]> {
    return exec(trx)<DigitsPrizeselectionRow>('digits_prizeselection').where('ticket_id', drawId).orderBy('id');
  },

  listByUserAndDraw(userId: number, drawId: number, trx?: Executor): Promise<DigitsPrizeselectionRow[]> {
    return exec(trx)<DigitsPrizeselectionRow>('digits_prizeselection')
      .where({ user_id: userId, ticket_id: drawId })
      .orderBy('id');
  },

  async listDrawIdsByUser(userId: number, trx?: Executor): Promise<number[]> {
    const rows = await exec(trx)('digits_prizeselection').distinct('ticket_id').where('user_id', userId);
    return rows.map((row: { ticket_id: number }) => Number(row.ticket_id));
  },

  updateWinningAmounts(amounts: Map<number, string>, trx: Executor): Promise<void> {
    return updateWinningAmounts('digits_prizeselection', amounts, trx);
  },

  resetWinningForDraw(drawId: number, trx: Executor): Promise<number> {
    return trx('digits_prizeselection').where('ticket_id', drawId).update({ winning_amount: 0 });
  },
};

export const kuberaLinesRepository = {
  async insertMany(lines: NewKuberaLine[], trx: Executor): Promise<void> {
    for (let i = 0; i < lines.length; i += BATCH_SIZE) {
      await trx('kubera_prizeselection').insert(
        lines.slice(i, i + BATCH_SIZE).map((line) => ({
          ticket_id: 0,
          draw_no: '',
          winning_amount: '0.00',
          ...line,
          game_id: legacyRef(line.game_id),
        })),
      );
    }
  },

  listByDraw(drawId: number, trx?: Executor): Promise<KuberaPrizeselectionRow[]> {
    return exec(trx)<KuberaPrizeselectionRow>('kubera_prizeselection')
      .where('game_id', legacyRef(drawId))
      .orderBy('id');
  },

  listByUser(userId: number, trx?: Executor): Promise<KuberaPrizeselectionRow[]> {
    return exec(trx)<KuberaPrizeselectionRow>('kubera_prizeselection').where('user_id', userId).orderBy('id', 'desc');
  },

  updateWinningAmounts(amounts: Map<number, string>, trx: Executor): Promise<void> {
    return updateWinningAmounts('kubera_prizeselection', amounts, trx);
  },

  resetWinningForDraw(drawId: number, trx: Executor): Promise<number> {
    return trx('kubera_prizeselection').where('game_id', legacyRef(drawId)).update({ winning_amount: 0 });
  },
};

export const holdBidsRepository = {
  listByDraw(drawId: number, trx?: Executor): Promise<HoldBidsRow[]> {
    return exec(trx)<HoldBidsRow>('hold_bids').where('ticket_id', drawId).orderBy('id');
  },

  /** Total tickets sold for a position (optionally limited to 3D/4D price rows) — the hold cap. */
  async soldCount(
    drawId: number,
    position: string,
    priceIds?: { column: '3d_id' | '4d_id'; ids: number[] },
    trx?: Executor,
  ): Promise<number> {
    const query = exec(trx)('digits_prizeselection').sum({ total: 'count' }).where('ticket_id', drawId);
    if (position) query.where('selected_position', position);
    if (priceIds) query.whereIn(priceIds.column, priceIds.ids);
    const row = (await query.first()) as { total: string | null } | undefined;
    return Number(row?.total ?? 0);
  },
};
