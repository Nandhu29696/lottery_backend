import { money, sum } from '../../common/money.js';
import { planDigitSettlement, planKuberaSettlement } from '../results/settlement-engine.js';
const TABLE = { digits: 'api_shop_digit_lines', kubera: 'api_shop_kubera_lines' };
export async function resetShopLines(trx, kind, drawId) {
    await trx(TABLE[kind]).where('draw_id', drawId).update({ winning_amount: 0 });
}
async function writeWinnings(trx, table, winnings) {
    const entries = [...winnings.entries()];
    for (let i = 0; i < entries.length; i += 500) {
        const chunk = entries.slice(i, i + 500);
        await trx(table)
            .whereIn('id', chunk.map(([id]) => id))
            .update({
            winning_amount: trx.raw(`CASE id ${chunk.map(() => 'WHEN ? THEN ?').join(' ')} ELSE winning_amount END`, chunk.flatMap(([id, amount]) => [id, amount.toFixed(2)])),
        });
    }
}
const summary = (winnings) => ({
    shopWinnings: sum(winnings.values()).toFixed(2),
    shopWinningLines: winnings.size,
});
/** Parses the settlement value of a Kubera result ("A=1,B=2,…,J=0"). */
export function parseKuberaValue(value) {
    return Object.fromEntries(value
        .split(',')
        .map((pair) => pair.split('='))
        .filter((p) => p.length === 2)
        .map(([k, v]) => [k.trim(), v.trim()]));
}
/** What the shop tickets of a draw win with this result, per line (reads only: used by the pre-check too). */
export async function planShopLines(trx, kind, drawId, resultValue) {
    if (kind === 'kubera') {
        const lines = await trx('api_shop_kubera_lines')
            .where('draw_id', drawId)
            .select('id', 'shop_id', 'position', 'number', 'count');
        if (!lines.length)
            return new Map();
        const draw = await trx('kubera_lotterygames').where('id', drawId).first();
        const prize = await trx('kubera_tickets')
            .where({ category: String(draw?.sub_category), agent_id: 0 })
            .orderBy('id')
            .first();
        const plan = planKuberaSettlement({
            numbers: parseKuberaValue(resultValue),
            lines: lines.map((l) => ({
                id: l.id,
                user_id: l.shop_id,
                selected_position: l.position,
                number: l.number,
                count: l.count,
            })),
            winAmount: prize?.win_amount,
            userAgents: new Map(),
            agentWinCommission: new Map(),
        });
        return plan.lineWinnings;
    }
    const lines = await trx('api_shop_digit_lines')
        .where('draw_id', drawId)
        .select('id', 'shop_id', 'game_type', 'position', 'number', 'count', 'price_id_3d', 'price_id_4d');
    if (!lines.length)
        return new Map();
    const draw = await trx('lotterygames').where('id', drawId).first();
    const admin = await trx('3d_lottery')
        .where({ category: String(draw?.sub_category), agent_id: 0 })
        .orderBy('id')
        .first();
    const ids3d = [...new Set(lines.map((l) => l.price_id_3d).filter((v) => v !== null))];
    const ids4d = [...new Set(lines.map((l) => l.price_id_4d).filter((v) => v !== null))];
    const [rows3d, rows4d] = await Promise.all([
        ids3d.length ? trx('3d_price_selections').whereIn('id', ids3d) : [],
        ids4d.length ? trx('4d_price_selections').whereIn('id', ids4d) : [],
    ]);
    const plan = planDigitSettlement({
        winningNumber: resultValue.padStart(4, '0'),
        lines: lines.map((l) => ({
            id: l.id,
            user_id: l.shop_id,
            game_type: l.game_type,
            selected_position: l.position,
            number: l.number,
            count: l.count,
            '3d_id': l.price_id_3d,
            '4d_id': l.price_id_4d,
        })),
        amount1D: admin?.['1D_amount'],
        amount2D: admin?.['2D_amount'],
        prices3d: new Map(rows3d.map((r) => [r.id, r])),
        prices4d: new Map(rows4d.map((r) => [r.id, r])),
        userAgents: new Map(),
        agentRules: new Map(),
        payWinCommission1D2D: false,
    });
    return plan.lineWinnings;
}
export async function settleShopLines(trx, kind, drawId, resultValue) {
    await resetShopLines(trx, kind, drawId);
    const winnings = await planShopLines(trx, kind, drawId, resultValue);
    await writeWinnings(trx, TABLE[kind], winnings);
    return summary(winnings);
}
/** Preview of what shops would pay their winners (pre-check). */
export async function previewShopLines(kind, drawId, resultValue, exec) {
    const winnings = await planShopLines(exec, kind, drawId, resultValue);
    const largest = [...winnings.values()].reduce((m, v) => (v.greaterThan(m) ? v : m), money(0));
    return { ...summary(winnings), largestShopLine: largest.toFixed(2) };
}
//# sourceMappingURL=shop-settlement.js.map