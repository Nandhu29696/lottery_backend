import { describe, expect, it } from 'vitest';
import { InvalidMoneyError, legacyMoney, money, sum, toMoneyString } from '../../src/common/money.js';

describe('money', () => {
  it('adds without floating point error', () => {
    expect(money('0.1').plus('0.2').toFixed(2)).toBe('0.30');
    expect(sum(['13.00', '13', 0.1, '970.55']).toFixed(2)).toBe('996.65');
  });

  it('multiplies count x unit price exactly', () => {
    expect(money('13.00').times(7).toFixed(2)).toBe('91.00');
    expect(money('0.07').times(3).toFixed(2)).toBe('0.21');
  });

  it('rejects non-numeric input in strict mode', () => {
    expect(() => money('abc')).toThrow(InvalidMoneyError);
    expect(() => money('')).toThrow(InvalidMoneyError);
    expect(() => money(null)).toThrow(InvalidMoneyError);
    expect(() => money(Number.NaN)).toThrow(InvalidMoneyError);
  });

  it('mirrors PHP (float) casts for legacy columns', () => {
    expect(legacyMoney('').toNumber()).toBe(0);
    expect(legacyMoney(null).toNumber()).toBe(0);
    expect(legacyMoney('13abc').toNumber()).toBe(13);
    expect(legacyMoney('41560.00').toFixed(2)).toBe('41560.00');
  });

  it('formats with two decimals and rounds half up', () => {
    expect(toMoneyString(5)).toBe('5.00');
    expect(toMoneyString('2.345')).toBe('2.35');
  });
});
