import { describe, expect, it } from 'vitest';
import { holdFileRows, holdTotals, type HoldSection } from '../../admin-ui/src/lib/holdFiles';

/** Owner 2026-12-26: 50 tickets sold, hold 20 → one file with 20 tickets, another with 30. */
const none = { A: null, B: null, C: null };
const oneD = (soldOnB: number | null): HoldSection => ({
  game: '1D',
  typeId: null,
  typeName: null,
  positions: ['A', 'B', 'C'],
  holds: { A: 20, B: null, C: null },
  rows: [
    {
      number: '5',
      sold: { A: 50, B: soldOnB, C: null },
      held: { ...none, A: 20 },
      extra: { ...none, A: 30 },
      own: none,
    },
  ],
});
const draw = { lottery: 'kerala lottery', date: '26 Dec 2026', time: '3:00 PM' };

describe('hold and extra Excel files', () => {
  it('split the tickets sold into the two files', () => {
    const held = holdFileRows('held', draw, [oneD(null)]);
    const extra = holdFileRows('extra', draw, [oneD(null)]);
    expect(held.rows).toContainEqual(['Hold tickets (this file)', 20]);
    expect(held.rows).toContainEqual(['5', 20, 'Nil', 'Nil']);
    expect(held.rows.at(-1)).toEqual(['Total', 20, 0, 0]);
    expect(extra.rows).toContainEqual(['Extra tickets (this file)', 30]);
    expect(extra.rows).toContainEqual(['5', 30, 'Nil', 'Nil']);
    expect(extra.rows.at(-1)).toEqual(['Total', 30, 0, 0]);
    // every 1D number is listed; headings are marked
    expect(held.rows.filter((r) => /^\d$/.test(String(r[0])))).toHaveLength(10);
    expect(held.bold.map((i) => held.rows[i]![0])).toEqual([
      'Hold tickets (this file)',
      '1D - Hold tickets',
      'Number',
      'Total',
    ]);
  });

  it('names the tickets that are in neither file (no hold on the position)', () => {
    expect(holdTotals([oneD(7)])).toEqual({ sold: 57, held: 20, extra: 30, noHold: 7 });
    expect(holdFileRows('extra', draw, [oneD(7)]).rows).toContainEqual(['No hold set (in neither file)', 7]);
  });

  it('lists only the sold numbers of a 3D tier', () => {
    const tier: HoldSection = {
      game: '3D',
      typeId: 4,
      typeName: 'Diamond',
      positions: ['ABC'],
      holds: { ABC: 2 },
      rows: [
        { number: '012', sold: { ABC: 3 }, held: { ABC: 2 }, extra: { ABC: 1 }, own: { ABC: null } },
        { number: '999', sold: { ABC: null }, held: { ABC: null }, extra: { ABC: null }, own: { ABC: 1 } },
      ],
    };
    const { rows } = holdFileRows('extra', draw, [tier]);
    expect(rows.slice(-4)).toEqual([['3D - Extra tickets - Diamond'], ['Number', 'ABC'], ['012', 1], ['Total', 1]]);
  });
});
