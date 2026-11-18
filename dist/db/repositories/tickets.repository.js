import { exec, legacyRef } from '../executor.js';
/**
 * Bet lines. Inserts and winning updates are batched (no per-row round trips, PERF-10).
 * NOTE the legacy `amount` semantics differ by flow (plan D11):
 * customer digit lines store the UNIT price, Kubera lines store the LINE total.
 */
const BATCH_SIZE = 500;
/** UPDATE … SET winning_amount = CASE id WHEN … END WHERE id IN (…), in chunks. */
async function updateWinningAmounts(table, amounts, trx) {
    const entries = [...amounts.entries()];
    for (let i = 0; i < entries.length; i += BATCH_SIZE) {
        const chunk = entries.slice(i, i + BATCH_SIZE);
        const cases = chunk.map(() => 'WHEN ? THEN ?').join(' ');
        const bindings = chunk.flatMap(([id, amount]) => [id, amount]);
        await trx(table)
            .whereIn('id', chunk.map(([id]) => id))
            .update({ winning_amount: trx.raw(`CASE id ${cases} ELSE winning_amount END`, bindings) });
    }
}
export const digitLinesRepository = {
    async insertMany(lines, trx) {
        for (let i = 0; i < lines.length; i += BATCH_SIZE) {
            await trx('digits_prizeselection').insert(lines.slice(i, i + BATCH_SIZE).map((line) => ({ winning_amount: '0.00', ...line })));
        }
    },
    listByDraw(drawId, trx) {
        return exec(trx)('digits_prizeselection').where('ticket_id', drawId).orderBy('id');
    },
    listByUserAndDraw(userId, drawId, trx) {
        return exec(trx)('digits_prizeselection')
            .where({ user_id: userId, ticket_id: drawId })
            .orderBy('id');
    },
    async listDrawIdsByUser(userId, trx) {
        const rows = await exec(trx)('digits_prizeselection').distinct('ticket_id').where('user_id', userId);
        return rows.map((row) => Number(row.ticket_id));
    },
    updateWinningAmounts(amounts, trx) {
        return updateWinningAmounts('digits_prizeselection', amounts, trx);
    },
    resetWinningForDraw(drawId, trx) {
        return trx('digits_prizeselection').where('ticket_id', drawId).update({ winning_amount: 0 });
    },
};
export const kuberaLinesRepository = {
    async insertMany(lines, trx) {
        for (let i = 0; i < lines.length; i += BATCH_SIZE) {
            await trx('kubera_prizeselection').insert(lines.slice(i, i + BATCH_SIZE).map((line) => ({
                ticket_id: 0,
                draw_no: '',
                winning_amount: '0.00',
                ...line,
                game_id: legacyRef(line.game_id),
            })));
        }
    },
    listByDraw(drawId, trx) {
        return exec(trx)('kubera_prizeselection')
            .where('game_id', legacyRef(drawId))
            .orderBy('id');
    },
    listByUser(userId, trx) {
        return exec(trx)('kubera_prizeselection').where('user_id', userId).orderBy('id', 'desc');
    },
    updateWinningAmounts(amounts, trx) {
        return updateWinningAmounts('kubera_prizeselection', amounts, trx);
    },
    resetWinningForDraw(drawId, trx) {
        return trx('kubera_prizeselection').where('game_id', legacyRef(drawId)).update({ winning_amount: 0 });
    },
};
export const holdBidsRepository = {
    listByDraw(drawId, trx) {
        return exec(trx)('hold_bids').where('ticket_id', drawId).orderBy('id');
    },
    /** Total tickets sold for a position (optionally limited to 3D/4D price rows) — the hold cap. */
    async soldCount(drawId, position, priceIds, trx) {
        const query = exec(trx)('digits_prizeselection').sum({ total: 'count' }).where('ticket_id', drawId);
        if (position)
            query.where('selected_position', position);
        if (priceIds)
            query.whereIn(priceIds.column, priceIds.ids);
        const row = (await query.first());
        return Number(row?.total ?? 0);
    },
};
//# sourceMappingURL=tickets.repository.js.map