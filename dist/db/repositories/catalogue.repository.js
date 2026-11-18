import { exec, legacyRef } from '../executor.js';
/**
 * Categories and price tables. Admin defaults have agent_id = 0; an agent's
 * override rows carry that agent's id. Callers pass the customer's agent id
 * (0 when the customer has none) and receive both sets — resolution rules
 * ("agent row wins per tier") live in the catalogue service (Phase 4).
 */
export const CATEGORY = { DIGITS: '1', STATE: '2', KUBERA: '3' };
const agentScope = (agentId) => (agentId > 0 ? [0, agentId] : [0]);
export const categoriesRepository = {
    listByCategory(category, trx) {
        return exec(trx)('ticket_category').where('category', category).orderBy('id');
    },
    findById(id, trx) {
        return exec(trx)('ticket_category').where('id', id).first();
    },
    listGameTypes(categoryIds, trx) {
        if (!categoryIds.length)
            return Promise.resolve([]);
        return exec(trx)('3d_4d_types').whereIn('category_id', categoryIds).orderBy('id');
    },
};
export const pricesRepository = {
    /** Every 1D/2D price table visible to the agent scope (admin rows + the agent's own). */
    listAllLotteryPrices(agentId, trx) {
        return exec(trx)('3d_lottery').whereIn('agent_id', agentScope(agentId)).orderBy('id');
    },
    /** 1D/2D prices per sub-category (`3d_lottery.category` stores the sub-category id as text). */
    listLotteryPrices(subCategoryIds, agentId, trx) {
        if (!subCategoryIds.length)
            return Promise.resolve([]);
        return exec(trx)('3d_lottery')
            .whereIn('category', subCategoryIds.map(legacyRef))
            .whereIn('agent_id', agentScope(agentId))
            .orderBy('id');
    },
    /** 3D tier prices joined to their tier type, for the given price-table (3d_lottery) ids. */
    list3dPrices(lotteryIds, agentId, trx) {
        if (!lotteryIds.length)
            return Promise.resolve([]);
        return exec(trx)('3d_price_selections as ps')
            .join('3d_4d_types as t', function joinType() {
            this.on('t.id', '=', 'ps.type_id').andOnVal('t.game_type', '=', 2);
        })
            .select('ps.*', 't.category_id as type_category_id', 't.game_type as type_game_type', 't.type_name as type_label')
            .whereIn('ps.lottery_id', lotteryIds.map(legacyRef))
            .whereIn('ps.agent_id', agentScope(agentId))
            .orderBy('ps.id');
    },
    list4dPrices(lotteryIds, agentId, trx) {
        if (!lotteryIds.length)
            return Promise.resolve([]);
        return exec(trx)('4d_price_selections as ps')
            .join('3d_4d_types as t', function joinType() {
            this.on('t.id', '=', 'ps.type_id').andOnVal('t.game_type', '=', 1);
        })
            .select('ps.*', 't.category_id as type_category_id', 't.game_type as type_game_type', 't.type_name as type_label')
            .whereIn('ps.lottery_id', lotteryIds)
            .whereIn('ps.agent_id', agentScope(agentId))
            .orderBy('ps.id');
    },
    /** Price rows by their own ids (the `3d_id` / `4d_id` values sent by apps). */
    find3dPricesByIds(ids, trx) {
        if (!ids.length)
            return Promise.resolve([]);
        return exec(trx)('3d_price_selections').whereIn('id', ids);
    },
    find4dPricesByIds(ids, trx) {
        if (!ids.length)
            return Promise.resolve([]);
        return exec(trx)('4d_price_selections').whereIn('id', ids);
    },
    /** Kubera price/win amounts (`kubera_tickets.category` = sub-category id as text). */
    listKuberaPrices(subCategoryIds, agentId, trx) {
        if (!subCategoryIds.length)
            return Promise.resolve([]);
        return exec(trx)('kubera_tickets')
            .whereIn('category', subCategoryIds.map(legacyRef))
            .whereIn('agent_id', agentScope(agentId))
            .orderBy('id');
    },
    /**
     * State lottery limits joined to their sub-category name and to every upcoming
     * draw of that sub-category — one row per draw, exactly like PHP getStateLotteryGame.
     */
    listStateLotteryGames(today, nowTime, trx) {
        return exec(trx)('statelottery')
            .leftJoin('ticket_category', 'ticket_category.id', 'statelottery.category')
            .join('lotterygames', 'lotterygames.sub_category', 'statelottery.category')
            .select('statelottery.*', 'ticket_category.sub_category')
            .where((q) => q
            .where('lotterygames.draw_date', '>', today)
            .orWhere((inner) => inner.where('lotterygames.draw_date', today).where('lotterygames.draw_time', '>=', nowTime)))
            .orderBy([
            { column: 'statelottery.id', order: 'asc' },
            { column: 'lotterygames.id', order: 'asc' },
        ]);
    },
    listStateLotteryLimits(trx) {
        return exec(trx)('statelottery').orderBy('id');
    },
};
//# sourceMappingURL=catalogue.repository.js.map