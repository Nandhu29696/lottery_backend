import { exec, legacyRef, type Executor } from '../executor.js';
import type { DrawResultsRow, KuberaDrawResultsRow } from '../schema.generated.js';

/** Results are keyed by draw id stored as text in `game_name`. */

export const KUBERA_POSITIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] as const;
export type KuberaPosition = (typeof KUBERA_POSITIONS)[number];

export interface DigitResultByDate {
  name: string | null;
  time: string;
  date: string;
  number: string | null;
}

export const digitResultsRepository = {
  findByDraw(drawId: number, trx?: Executor): Promise<DrawResultsRow | undefined> {
    return exec(trx)<DrawResultsRow>('draw_results').where('game_name', legacyRef(drawId)).first();
  },

  async create(drawId: number, drawDate: string, winningNumber: string, trx: Executor): Promise<number> {
    const [id] = await trx('draw_results').insert({
      game_name: legacyRef(drawId),
      draw_date: drawDate,
      winning_numbers: winningNumber,
    });
    return Number(id);
  },

  updateNumber(drawId: number, winningNumber: string, trx: Executor): Promise<number> {
    return trx('draw_results').where('game_name', legacyRef(drawId)).update({ winning_numbers: winningNumber });
  },

  deleteByDraw(drawId: number, trx: Executor): Promise<number> {
    return trx('draw_results').where('game_name', legacyRef(drawId)).delete();
  },

  /** Every digit draw on `date` with its result (null when not declared) — PHP get_draw_results_by_date. */
  listByDate(date: string, trx?: Executor): Promise<DigitResultByDate[]> {
    return exec(trx)('lotterygames as lg')
      .leftJoin('ticket_category as tc', 'tc.id', 'lg.sub_category')
      .leftJoin('draw_results as dr', 'dr.game_name', 'lg.id')
      .select('tc.sub_category as name', 'lg.draw_time as time', 'lg.draw_date as date', 'dr.winning_numbers as number')
      .where('lg.draw_date', date)
      .orderBy('lg.draw_time', 'asc');
  },

  /** Latest declared results for a sub-category (result history screens). */
  listHistory(subCategoryId: number, limit: number, trx?: Executor) {
    return exec(trx)('draw_results as dr')
      .join('lotterygames as lg', 'lg.id', 'dr.game_name')
      .select('dr.id', 'lg.id as draw_id', 'lg.draw_date', 'lg.draw_time', 'dr.winning_numbers')
      .where('lg.sub_category', legacyRef(subCategoryId))
      .orderBy([
        { column: 'lg.draw_date', order: 'desc' },
        { column: 'lg.draw_time', order: 'desc' },
      ])
      .limit(limit);
  },
};

export type KuberaNumbers = Record<KuberaPosition, string>;

const kuberaColumns = (numbers: KuberaNumbers) =>
  Object.fromEntries(KUBERA_POSITIONS.map((p) => [`winning_numbers_${p.toLowerCase()}`, numbers[p]]));

export const kuberaResultsRepository = {
  findByDraw(drawId: number, trx?: Executor): Promise<KuberaDrawResultsRow | undefined> {
    return exec(trx)<KuberaDrawResultsRow>('kubera_draw_results').where('game_name', legacyRef(drawId)).first();
  },

  async create(drawId: number, drawDate: string, numbers: KuberaNumbers, trx: Executor): Promise<number> {
    const [id] = await trx('kubera_draw_results').insert({
      game_name: legacyRef(drawId),
      draw_date: drawDate,
      ...kuberaColumns(numbers),
    });
    return Number(id);
  },

  updateNumbers(drawId: number, numbers: KuberaNumbers, trx: Executor): Promise<number> {
    return trx('kubera_draw_results').where('game_name', legacyRef(drawId)).update(kuberaColumns(numbers));
  },

  deleteByDraw(drawId: number, trx: Executor): Promise<number> {
    return trx('kubera_draw_results').where('game_name', legacyRef(drawId)).delete();
  },

  /** Kubera draws on `date` with results (PHP get_draw_results_kubera_by_date). */
  listByDate(date: string, trx?: Executor) {
    return exec(trx)('kubera_lotterygames as klg')
      .leftJoin('ticket_category as tc', 'tc.id', 'klg.sub_category')
      .leftJoin('kubera_draw_results as kdr', 'kdr.game_name', 'klg.id')
      .select(
        'klg.id',
        'tc.sub_category as name',
        'klg.draw_time as time',
        'klg.draw_date as date',
        ...KUBERA_POSITIONS.map((p) => `kdr.winning_numbers_${p.toLowerCase()}`),
      )
      .where('klg.draw_date', date)
      .orderBy('klg.draw_time', 'asc');
  },
};
