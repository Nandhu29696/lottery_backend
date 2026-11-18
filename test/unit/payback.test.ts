import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  minimumPrice,
  paybackPercent,
  paybackStatus,
  parseTargets,
  suggestedPrizes,
  type PaybackGame,
} from '../../src/modules/payback/payback.js';

/** Plan P2: fixed-odds payback of the live prize tables (CUSTOMER_AGENT_SHOP_PLAN.md §5.1). */
describe('payback arithmetic', () => {
  it('matches the figures of the live admin tables', () => {
    expect(paybackPercent('1D', '13', ['100'])).toBe(76.9);
    expect(paybackPercent('2D', '13', ['1000'])).toBe(76.9);
    expect(paybackPercent('3D', '70', ['30000', '1000', '100'])).toBe(68.6);
    expect(paybackPercent('3D', '35', ['15000', '500', '50'])).toBe(68.6);
    expect(paybackPercent('4D', '120', ['500000', '10000', '1000', '100'])).toBe(64.2);
    expect(paybackPercent('4D', '25', ['100000', '10000', '1000', '100'])).toBe(148);
    expect(paybackPercent('4D', '25', ['100000', '0', '0', '0'])).toBe(40);
    expect(paybackPercent('KUBERA', '13', ['100'])).toBe(76.9);
    expect(paybackPercent('KUBERA', '14', ['150'])).toBe(107.1);
  });

  it('has no payback without a price; empty prizes count as 0', () => {
    expect(paybackPercent('1D', '', ['100'])).toBeNull();
    expect(paybackPercent('1D', '0', ['100'])).toBeNull();
    expect(paybackPercent('4D', '25', ['90000', '', '', ''])).toBe(36);
  });

  it('suggests whole-rupee prizes at or just under the target, keeping the price', () => {
    const cases: [PaybackGame, string, string[]][] = [
      ['1D', '13', ['100']],
      ['2D', '13', ['1000']],
      ['3D', '70', ['30000', '1000', '100']],
      ['4D', '25', ['100000', '10000', '1000', '100']],
      ['KUBERA', '14', ['150']],
      ['4D', '25', ['0', '0', '0', '0']],
    ];
    for (const [game, price, prizes] of cases) {
      const suggested = suggestedPrizes(game, price, prizes, 70)!;
      const result = paybackPercent(game, price, suggested)!;
      expect(result, `${game} ${prizes.join('/')} → ${suggested.join('/')}`).toBeLessThanOrEqual(70);
      expect(result).toBeGreaterThan(69);
      expect(suggested.every((p) => /^\d+$/.test(p))).toBe(true);
    }
    expect(suggestedPrizes('1D', '13', ['100'], 70)).toEqual(['91']);
    expect(suggestedPrizes('KUBERA', '14', ['150'], 70)).toEqual(['98']);
  });

  it('lowest price for games paid at fixed (admin) prizes', () => {
    expect(minimumPrice('1D', ['100'], 70)).toBe('15'); // ₹100 on ₹15 = 66.7 %; ₹14 would be 71.4 %
    expect(minimumPrice('2D', ['1000'], 70)).toBe('15');
    expect(minimumPrice('KUBERA', ['91'], 70)).toBe('13'); // exactly 70 %
    expect(minimumPrice('1D', ['0'], 70)).toBeNull();
  });

  it('status: above the target, within 5 points under it, or below', () => {
    expect(paybackStatus(76.9, 70)).toBe('above');
    expect(paybackStatus(70, 70)).toBe('on_target');
    expect(paybackStatus(65, 70)).toBe('on_target');
    expect(paybackStatus(64.2, 70)).toBe('below');
    expect(paybackStatus(null, 70)).toBeNull();
  });

  it('per-game targets override the default; bad entries are ignored', () => {
    const t = parseTargets(70, ['4d=65', 'KUBERA=72', 'XX=10', '1D=0', '2D=abc']);
    expect(t).toEqual({ '1D': 70, '2D': 70, '3D': 70, '4D': 65, KUBERA: 72 });
  });

  it('the panel uses the same arithmetic (admin-ui/src/lib/payback.ts is a copy)', () => {
    const server = readFileSync('src/modules/payback/payback.ts', 'utf8');
    const panel = readFileSync('admin-ui/src/lib/payback.ts', 'utf8');
    expect(panel).toBe(server);
  });
});
