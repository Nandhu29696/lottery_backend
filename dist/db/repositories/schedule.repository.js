import { exec, legacyRef } from '../executor.js';
export const digitDrawsRepository = {
    findById(id, trx) {
        return exec(trx)('lotterygames').where('id', id).first();
    },
    /** Draws on or after `fromDate` for the given sub-categories, earliest first. */
    listFromDate(subCategoryIds, fromDate, trx) {
        if (!subCategoryIds.length)
            return Promise.resolve([]);
        return exec(trx)('lotterygames')
            .whereIn('sub_category', subCategoryIds.map(legacyRef))
            .where('draw_date', '>=', fromDate)
            .orderBy([
            { column: 'draw_date', order: 'asc' },
            { column: 'start_time', order: 'asc' },
        ]);
    },
    /** Last draw of the day for a sub-category (latest end_time) — used by the "show tomorrow" rule. */
    findLastOnDate(subCategoryId, date, trx) {
        return exec(trx)('lotterygames')
            .where({ sub_category: legacyRef(subCategoryId), draw_date: date })
            .orderBy('end_time', 'desc')
            .first();
    },
    listTemplates(trx) {
        return exec(trx)('lotterydigitgames').orderBy('id');
    },
    async exists(draw, trx) {
        const row = await exec(trx)('lotterygames').select('id').where(draw).first();
        return Boolean(row);
    },
    async create(draw, trx) {
        const [id] = await exec(trx)('lotterygames').insert(draw);
        return Number(id);
    },
};
export const kuberaDrawsRepository = {
    findById(id, trx) {
        return exec(trx)('kubera_lotterygames').where('id', id).first();
    },
    /** Draws on `date`, optionally only those whose draw_time is after `afterTime`. */
    listOnDate(date, afterTime, trx) {
        const query = exec(trx)('kubera_lotterygames').where('draw_date', date);
        if (afterTime)
            query.where('draw_time', '>', afterTime);
        return query.orderBy('draw_time', 'asc');
    },
    async existsForDate(subCategoryId, date, trx) {
        const row = await exec(trx)('kubera_lotterygames')
            .select('id')
            .where({ sub_category: legacyRef(subCategoryId), draw_date: date })
            .first();
        return Boolean(row);
    },
    async createMany(draws, trx) {
        if (draws.length)
            await exec(trx)('kubera_lotterygames').insert(draws);
    },
};
//# sourceMappingURL=schedule.repository.js.map