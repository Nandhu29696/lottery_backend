import { exec, legacyRef, type Executor } from '../executor.js';
import type { DrawResultsRow, KuberaDrawResultsRow, TicketCategoryRow } from '../schema.generated.js';

/** Read-only queries of the public results websites (/api/v1/public). */

export interface PublicDrawRow {
  id: number;
  drawDate: string;
  gameId: number;
  gameName: string;
  drawTime: string;
}

const DIGITS_CATEGORY = '1';
const KUBERA_CATEGORY = '3';

/** Days to read (both included) and optionally one game. */
export interface PublicDrawFilter {
  from: string;
  to: string;
  gameId?: number;
}

const drawsOf = (
  table: 'lotterygames' | 'kubera_lotterygames',
  { from, to, gameId }: PublicDrawFilter,
  trx?: Executor,
) =>
  exec(trx)(`${table} as d`)
    .join('ticket_category as tc', 'tc.id', 'd.sub_category')
    .select(
      'd.id',
      'd.draw_date as drawDate',
      'tc.id as gameId',
      'tc.sub_category as gameName',
      'd.draw_time as drawTime',
    )
    .whereBetween('d.draw_date', [from, to])
    .modify((q) => {
      if (gameId) void q.where('tc.id', gameId);
    })
    .orderBy([
      { column: 'tc.id' },
      { column: 'd.draw_date' },
      { column: 'd.draw_time' },
      { column: 'd.id' },
    ]) as Promise<PublicDrawRow[]>;

export const publicResultsRepository = {
  /** Digit and Kubera lotteries (state tickets are not sold and have no results). */
  listGames(trx?: Executor): Promise<TicketCategoryRow[]> {
    return exec(trx)<TicketCategoryRow>('ticket_category')
      .select('id', 'category', 'sub_category')
      .whereIn('category', [DIGITS_CATEGORY, KUBERA_CATEGORY])
      .orderBy('id');
  },

  listDigitDraws: (filter: PublicDrawFilter, trx?: Executor) => drawsOf('lotterygames', filter, trx),
  listKuberaDraws: (filter: PublicDrawFilter, trx?: Executor) => drawsOf('kubera_lotterygames', filter, trx),

  // The results tables have no index on game_name (text): one IN list means one scan for the
  // whole period, where a join on the numeric draw id would scan the table once per draw.
  async digitResultsOf(drawIds: number[], trx?: Executor): Promise<DrawResultsRow[]> {
    if (drawIds.length === 0) return [];
    return exec(trx)<DrawResultsRow>('draw_results').whereIn('game_name', drawIds.map(legacyRef)).orderBy('id');
  },

  async kuberaResultsOf(drawIds: number[], trx?: Executor): Promise<KuberaDrawResultsRow[]> {
    if (drawIds.length === 0) return [];
    return exec(trx)<KuberaDrawResultsRow>('kubera_draw_results')
      .whereIn('game_name', drawIds.map(legacyRef))
      .orderBy('id');
  },
};
