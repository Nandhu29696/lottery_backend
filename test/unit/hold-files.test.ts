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
const draw = { date: '26 Dec 2026', time: '3:00 PM' };

describe('hold and extra Excel files', () => {
  it('split the tickets sold into the two files', () => {
    const held = holdFileRows('held', draw, [oneD(null)]);
    const extra = holdFileRows('extra', draw, [oneD(null)]);
    expect(held.rows).toContainEqual(['5', 20, 'Nil', 'Nil']);
    expect(held.rows.at(-1)).toEqual(['Total', 20, 0, 0]);
    // owner 2026-12-27: only the draw date and time above the numbers, no ticket counts
    const when = [['Draw date', '26 Dec 2026'], ['Draw time', '3:00 PM'], []];
    expect(held.rows.slice(0, 4)).toEqual([...when, ['1D - Hold tickets']]);
    expect(extra.rows.slice(0, 4)).toEqual([...when, ['1D - Extra tickets']]);
    expect(extra.rows).toContainEqual(['5', 30, 'Nil', 'Nil']);
    expect(extra.rows.at(-1)).toEqual(['Total', 30, 0, 0]);
    // every 1D number is listed; headings are marked
    expect(held.rows.filter((r) => /^\d$/.test(String(r[0])))).toHaveLength(10);
    expect(held.bold.map((i) => held.rows[i]![0])).toEqual(['1D - Hold tickets', 'Number', 'Total']);
  });

  it('counts the tickets that are in neither file (no hold on the position) for the screen', () => {
    expect(holdTotals([oneD(7)])).toEqual({ sold: 57, held: 20, extra: 30, noHold: 7 });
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
