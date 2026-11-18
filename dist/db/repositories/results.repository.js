import { exec, legacyRef } from '../executor.js';
/** Results are keyed by draw id stored as text in `game_name`. */
export const KUBERA_POSITIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
export const digitResultsRepository = {
    findByDraw(drawId, trx) {
        return exec(trx)('draw_results').where('game_name', legacyRef(drawId)).first();
    },
    async create(drawId, drawDate, winningNumber, trx) {
        const [id] = await trx('draw_results').insert({
            game_name: legacyRef(drawId),
            draw_date: drawDate,
            winning_numbers: winningNumber,
        });
        return Number(id);
    },
    updateNumber(drawId, winningNumber, trx) {
        return trx('draw_results').where('game_name', legacyRef(drawId)).update({ winning_numbers: winningNumber });
    },
    deleteByDraw(drawId, trx) {
        return trx('draw_results').where('game_name', legacyRef(drawId)).delete();
    },
    /** Every digit draw on `date` with its result (null when not declared) — PHP get_draw_results_by_date. */
    listByDate(date, trx) {
        return exec(trx)('lotterygames as lg')
            .leftJoin('ticket_category as tc', 'tc.id', 'lg.sub_category')
            .leftJoin('draw_results as dr', 'dr.game_name', 'lg.id')
            .select('tc.sub_category as name', 'lg.draw_time as time', 'lg.draw_date as date', 'dr.winning_numbers as number')
            .where('lg.draw_date', date)
            .orderBy('lg.draw_time', 'asc');
    },
    /** Latest declared results for a sub-category (result history screens). */
    listHistory(subCategoryId, limit, trx) {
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
const kuberaColumns = (numbers) => Object.fromEntries(KUBERA_POSITIONS.map((p) => [`winning_numbers_${p.toLowerCase()}`, numbers[p]]));
export const kuberaResultsRepository = {
    findByDraw(drawId, trx) {
        return exec(trx)('kubera_draw_results').where('game_name', legacyRef(drawId)).first();
    },
    async create(drawId, drawDate, numbers, trx) {
        const [id] = await trx('kubera_draw_results').insert({
            game_name: legacyRef(drawId),
            draw_date: drawDate,
            ...kuberaColumns(numbers),
        });
        return Number(id);
    },
    updateNumbers(drawId, numbers, trx) {
        return trx('kubera_draw_results').where('game_name', legacyRef(drawId)).update(kuberaColumns(numbers));
    },
    deleteByDraw(drawId, trx) {
        return trx('kubera_draw_results').where('game_name', legacyRef(drawId)).delete();
    },
    /** Kubera draws on `date` with results (PHP get_draw_results_kubera_by_date). */
    listByDate(date, trx) {
        return exec(trx)('kubera_lotterygames as klg')
            .leftJoin('ticket_category as tc', 'tc.id', 'klg.sub_category')
            .leftJoin('kubera_draw_results as kdr', 'kdr.game_name', 'klg.id')
            .select('klg.id', 'tc.sub_category as name', 'klg.draw_time as time', 'klg.draw_date as date', ...KUBERA_POSITIONS.map((p) => `kdr.winning_numbers_${p.toLowerCase()}`))
            .where('klg.draw_date', date)
            .orderBy('klg.draw_time', 'asc');
    },
};
//# sourceMappingURL=results.repository.js.map