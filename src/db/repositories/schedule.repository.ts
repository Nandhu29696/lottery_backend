import { exec, legacyRef, type Executor } from '../executor.js';
import type { KuberaLotterygamesRow, LotterydigitgamesRow, LotterygamesRow } from '../schema.generated.js';

/**
 * Draws. `lotterygames.id` is the digit draw id (apps call it ticket_id);
 * `kubera_lotterygames.id` is the Kubera draw id (apps call it game_id).
 * Time-window rules (booking open/closed) live in the schedule service (Phase 4);
 * these queries only narrow by date so they stay index-friendly.
 */

type NewDraw = Omit<LotterygamesRow, 'id'>;

export const digitDrawsRepository = {
  findById(id: number, trx?: Executor): Promise<LotterygamesRow | undefined> {
    return exec(trx)<LotterygamesRow>('lotterygames').where('id', id).first();
  },

  /** Draws on or after `fromDate` for the given sub-categories, earliest first. */
  listFromDate(subCategoryIds: number[], fromDate: string, trx?: Executor): Promise<LotterygamesRow[]> {
    if (!subCategoryIds.length) return Promise.resolve([]);
    return exec(trx)<LotterygamesRow>('lotterygames')
      .whereIn('sub_category', subCategoryIds.map(legacyRef))
      .where('draw_date', '>=', fromDate)
      .orderBy([
        { column: 'draw_date', order: 'asc' },
        { column: 'start_time', order: 'asc' },
      ]);
  },

  /** Last draw of the day for a sub-category (latest end_time) — used by the "show tomorrow" rule. */
  findLastOnDate(subCategoryId: number, date: string, trx?: Executor): Promise<LotterygamesRow | undefined> {
    return exec(trx)<LotterygamesRow>('lotterygames')
      .where({ sub_category: legacyRef(subCategoryId), draw_date: date })
      .orderBy('end_time', 'desc')
      .first();
  },

  listTemplates(trx?: Executor): Promise<LotterydigitgamesRow[]> {
    return exec(trx)<LotterydigitgamesRow>('lotterydigitgames').orderBy('id');
  },

  async exists(draw: Omit<NewDraw, 'created_at'>, trx?: Executor): Promise<boolean> {
    const row = await exec(trx)('lotterygames').select('id').where(draw).first();
    return Boolean(row);
  },

  async create(draw: NewDraw, trx?: Executor): Promise<number> {
    const [id] = await exec(trx)('lotterygames').insert(draw);
    return Number(id);
  },
};

type NewKuberaDraw = Omit<KuberaLotterygamesRow, 'id'>;

export const kuberaDrawsRepository = {
  findById(id: number | string, trx?: Executor): Promise<KuberaLotterygamesRow | undefined> {
    return exec(trx)<KuberaLotterygamesRow>('kubera_lotterygames').where('id', id).first();
  },

  /** Draws on `date`, optionally only those whose draw_time is after `afterTime`. */
  listOnDate(date: string, afterTime?: string, trx?: Executor): Promise<KuberaLotterygamesRow[]> {
    const query = exec(trx)<KuberaLotterygamesRow>('kubera_lotterygames').where('draw_date', date);
    if (afterTime) query.where('draw_time', '>', afterTime);
    return query.orderBy('draw_time', 'asc');
  },

  async existsForDate(subCategoryId: number, date: string, trx?: Executor): Promise<boolean> {
    const row = await exec(trx)('kubera_lotterygames')
      .select('id')
      .where({ sub_category: legacyRef(subCategoryId), draw_date: date })
      .first();
    return Boolean(row);
  },

  async createMany(draws: NewKuberaDraw[], trx?: Executor): Promise<void> {
    if (draws.length) await exec(trx)('kubera_lotterygames').insert(draws);
  },
};
