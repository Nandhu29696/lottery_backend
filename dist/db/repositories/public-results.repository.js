import { exec, legacyRef } from '../executor.js';
const DIGITS_CATEGORY = '1';
const KUBERA_CATEGORY = '3';
const drawsOf = (table, { from, to, gameId }, trx) => exec(trx)(`${table} as d`)
    .join('ticket_category as tc', 'tc.id', 'd.sub_category')
    .select('d.id', 'd.draw_date as drawDate', 'tc.id as gameId', 'tc.sub_category as gameName', 'd.draw_time as drawTime')
    .whereBetween('d.draw_date', [from, to])
    .modify((q) => {
    if (gameId)
        void q.where('tc.id', gameId);
})
    .orderBy([
    { column: 'tc.id' },
    { column: 'd.draw_date' },
    { column: 'd.draw_time' },
    { column: 'd.id' },
]);
export const publicResultsRepository = {
    /** Digit and Kubera lotteries (state tickets are not sold and have no results). */
    listGames(trx) {
        return exec(trx)('ticket_category')
            .select('id', 'category', 'sub_category')
            .whereIn('category', [DIGITS_CATEGORY, KUBERA_CATEGORY])
            .orderBy('id');
    },
    listDigitDraws: (filter, trx) => drawsOf('lotterygames', filter, trx),
    listKuberaDraws: (filter, trx) => drawsOf('kubera_lotterygames', filter, trx),
    // The results tables have no index on game_name (text): one IN list means one scan for the
    // whole period, where a join on the numeric draw id would scan the table once per draw.
    async digitResultsOf(drawIds, trx) {
        if (drawIds.length === 0)
            return [];
        return exec(trx)('draw_results').whereIn('game_name', drawIds.map(legacyRef)).orderBy('id');
    },
    async kuberaResultsOf(drawIds, trx) {
        if (drawIds.length === 0)
            return [];
        return exec(trx)('kubera_draw_results')
            .whereIn('game_name', drawIds.map(legacyRef))
            .orderBy('id');
    },
};
//# sourceMappingURL=public-results.repository.js.map