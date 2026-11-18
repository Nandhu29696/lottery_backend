import { legacyMoney, money } from '../../common/money.js';
/**
 * Pure winner calculation — no database access, so every rule is unit-testable.
 * Mirrors PHP Lottery_games::process_3d_winner(), process_state_winner() and
 * process_kubera_winner() of the customer platform.
 */
/** PHP (int) cast of a legacy money string: "1500.75" -> 1500. */
export const phpInt = (value) => money(Math.trunc(legacyMoney(value).toNumber()));
/** PHP 7 loose `==` between strings: numeric strings compare as numbers ("05" == "5"). */
export function phpLooseEquals(a, b) {
    const numeric = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/;
    if (numeric.test(a) && numeric.test(b))
        return Number(a) === Number(b);
    return a === b;
}
function credit(plan, userId, agentId) {
    let entry = plan.credits.get(userId);
    if (!entry) {
        entry = { userId, agentId, winnings: money(0), commission: money(0) };
        plan.credits.set(userId, entry);
    }
    return entry;
}
const emptyPlan = () => ({ lineWinnings: new Map(), credits: new Map(), winCommissionUpdates: [] });
export function planDigitSettlement(input) {
    const plan = emptyPlan();
    const draw = input.winningNumber;
    const last3 = draw.slice(-3);
    const target1D = { A: last3[0] ?? '', B: last3[1] ?? '', C: last3[2] ?? '' };
    const target2D = {
        AB: `${last3[0] ?? ''}${last3[1] ?? ''}`,
        BC: `${last3[1] ?? ''}${last3[2] ?? ''}`,
        AC: `${last3[0] ?? ''}${last3[2] ?? ''}`,
    };
    const tiers3d = { abc: last3, bc: last3.slice(1, 3), c: last3.slice(2, 3) };
    const tiers4d = { abcd: draw, bcd: draw.slice(1, 4), cd: draw.slice(2, 4), d: draw.slice(3, 4) };
    const amount1D = phpInt(input.amount1D);
    const amount2D = phpInt(input.amount2D);
    for (const line of input.lines) {
        const userExists = input.userAgents.has(line.user_id);
        const agentId = input.userAgents.get(line.user_id) ?? 0;
        const rules = agentId ? (input.agentRules.get(agentId) ?? []) : [];
        const number = String(line.number);
        const count = money(line.count);
        let win = money(0);
        let commissionRate = null;
        let commissionUpdate = null;
        if (line.game_type === '1D' || line.game_type === '2D') {
            const targets = line.game_type === '1D' ? target1D : target2D;
            const target = targets[line.selected_position] ?? '';
            if (phpLooseEquals(number, target)) {
                win = count.times(line.game_type === '1D' ? amount1D : amount2D);
                if (input.payWinCommission1D2D && rules[0]) {
                    commissionRate = phpInt(line.game_type === '1D' ? rules[0]['1d_win_com'] : rules[0]['2d_win_com']);
                    commissionUpdate = { position: line.selected_position, number };
                }
            }
        }
        else if (line.game_type === '3D') {
            // PHP: prize needs the price row; agent commission needs only the rule (checked separately).
            const priceId = line['3d_id'];
            const tier = number.slice(-3) === tiers3d.abc
                ? 'abc'
                : number.slice(-2) === tiers3d.bc
                    ? 'bc'
                    : number.slice(-1) === tiers3d.c
                        ? 'c'
                        : null;
            const row = priceId === null ? undefined : input.prices3d.get(priceId);
            if (tier && row)
                win = count.times(phpInt(row[`win_amount_${tier}`]));
            const rule = priceId === null ? undefined : rules.find((r) => r['3d_price_selection_id'] === priceId);
            if (tier && rule) {
                commissionRate = money(rule[`win_amount_${tier}_com`]);
                commissionUpdate = { position: 'ABC', number, priceColumn: '3d_id', priceId: priceId };
            }
        }
        else if (line.game_type === '4D') {
            const priceId = line['4d_id'];
            const tier = number.slice(-4) === tiers4d.abcd
                ? 'abcd'
                : number.slice(-3) === tiers4d.bcd
                    ? 'bcd'
                    : number.slice(-2) === tiers4d.cd
                        ? 'cd'
                        : number.slice(-1) === tiers4d.d
                            ? 'd'
                            : null;
            const row = priceId === null ? undefined : input.prices4d.get(priceId);
            if (tier && row)
                win = count.times(phpInt(row[`win_amount_${tier}`]));
            const rule = priceId === null ? undefined : rules.find((r) => r['4d_price_selection_id'] === priceId);
            if (tier && rule) {
                commissionRate = money(rule[`win_amount_${tier}_com`]);
                commissionUpdate = { position: 'ABCD', number, priceColumn: '4d_id', priceId: priceId };
            }
        }
        if (win.greaterThan(0))
            plan.lineWinnings.set(line.id, win);
        if (!userExists)
            continue;
        if (win.greaterThan(0))
            credit(plan, line.user_id, agentId).winnings = credit(plan, line.user_id, agentId).winnings.plus(win);
        if (agentId && commissionRate && commissionUpdate && commissionRate.greaterThan(0)) {
            const entry = credit(plan, line.user_id, agentId);
            entry.commission = entry.commission.plus(count.times(commissionRate));
            plan.winCommissionUpdates.push({ agentId, userId: line.user_id, rate: commissionRate, ...commissionUpdate });
        }
    }
    return plan;
}
/** PHP process_state_winner(): stake × 2 when the last N digits match (position = "1D".."4D"). */
export function planStateSettlement(winningNumber, lines, users) {
    const plan = emptyPlan();
    const digits = { '1D': 1, '2D': 2, '3D': 3, '4D': 4 };
    for (const line of lines) {
        const n = digits[line.selected_position];
        if (!n || winningNumber.slice(-n) !== String(line.number))
            continue;
        const win = legacyMoney(line.amount).times(2);
        if (!win.greaterThan(0))
            continue;
        plan.lineWinnings.set(line.id, win);
        if (users.has(line.user_id)) {
            const entry = credit(plan, line.user_id, 0);
            entry.winnings = entry.winnings.plus(win);
        }
    }
    return plan;
}
export function planKuberaSettlement(input) {
    const plan = emptyPlan();
    const winAmount = phpInt(input.winAmount);
    for (const line of input.lines) {
        const target = input.numbers[line.selected_position];
        if (target === undefined || target !== String(line.number))
            continue;
        const win = money(line.count).times(winAmount);
        if (!win.greaterThan(0))
            continue;
        plan.lineWinnings.set(line.id, win);
        if (!input.userAgents.has(line.user_id))
            continue;
        const agentId = input.userAgents.get(line.user_id) ?? 0;
        const entry = credit(plan, line.user_id, agentId);
        entry.winnings = entry.winnings.plus(win);
        const rate = agentId ? input.agentWinCommission.get(agentId) : undefined;
        if (rate && rate.greaterThan(0)) {
            entry.commission = entry.commission.plus(money(line.count).times(rate));
            plan.winCommissionUpdates.push({
                agentId,
                userId: line.user_id,
                position: line.selected_position,
                number: String(line.number),
                rate,
            });
        }
    }
    return plan;
}
//# sourceMappingURL=settlement-engine.js.map