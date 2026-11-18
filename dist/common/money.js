import { Decimal } from 'decimal.js';
/**
 * Money helpers. The database stores amounts as DECIMAL or VARCHAR strings,
 * so all arithmetic goes through decimal.js — never JavaScript floats.
 */
const MoneyDecimal = Decimal.clone({ precision: 30, rounding: Decimal.ROUND_HALF_UP });
const MONEY_PATTERN = /^-?\d+(\.\d+)?$/;
export class InvalidMoneyError extends Error {
    constructor(value) {
        super(`Invalid money value: ${String(value)}`);
        this.name = 'InvalidMoneyError';
    }
}
/** Strict parse: accepts numbers and numeric strings, rejects anything else. */
export function money(value) {
    if (value instanceof MoneyDecimal)
        return value;
    if (typeof value === 'number' && Number.isFinite(value))
        return new MoneyDecimal(value);
    if (typeof value === 'string' && MONEY_PATTERN.test(value.trim()))
        return new MoneyDecimal(value.trim());
    throw new InvalidMoneyError(value);
}
/**
 * Lenient parse that mirrors PHP `(float)` casts on legacy columns:
 * null, '' and non-numeric text become 0, leading numeric text is kept ("13abc" -> 13).
 */
export function legacyMoney(value) {
    if (value === null || value === undefined)
        return new MoneyDecimal(0);
    if (typeof value === 'number')
        return Number.isFinite(value) ? new MoneyDecimal(value) : new MoneyDecimal(0);
    const match = String(value)
        .trim()
        .match(/^-?\d+(\.\d+)?/);
    return new MoneyDecimal(match ? match[0] : 0);
}
export function sum(values) {
    let total = new MoneyDecimal(0);
    for (const value of values)
        total = total.plus(money(value));
    return total;
}
/** "1234.50" — the 2-decimal string format used in API responses and DECIMAL columns. */
export function toMoneyString(value) {
    return money(value).toFixed(2);
}
export const ZERO = new MoneyDecimal(0);
//# sourceMappingURL=money.js.map