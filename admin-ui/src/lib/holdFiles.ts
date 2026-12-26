import type { Cell } from './xlsx';

/**
 * Owner 2026-12-26: the Hold Tickets screen gives two Excel files — the tickets kept (50 sold,
 * hold 20 → 20) and the extra tickets (→ 30) — each with its total. Same lists as the CSV files of
 * the API: 1D 0-9 and 2D 00-99 in full, 3D / 4D the numbers sold; none = "Nil".
 */

export interface HoldSection {
  game: '1D' | '2D' | '3D' | '4D';
  typeId: number | null;
  typeName: string | null;
  positions: string[];
  holds: Record<string, number | null>;
  rows: {
    number: string;
    held: Record<string, number | null>;
    sold: Record<string, number | null>;
    extra: Record<string, number | null>;
    /** the number's own hold per position (null = it uses the position hold) */
    own: Record<string, number | null>;
  }[];
}

export type HoldFileKind = 'held' | 'extra';

/** `noHold`: tickets on positions without a hold — neither held nor extra, so in neither file. */
export function holdTotals(sections: HoldSection[]) {
  const total = { sold: 0, held: 0, extra: 0, noHold: 0 };
  for (const s of sections)
    for (const row of s.rows)
      for (const p of s.positions) {
        const [sold, held, extra] = [row.sold[p] ?? 0, row.held[p] ?? 0, row.extra[p] ?? 0];
        total.sold += sold;
        total.held += held;
        total.extra += extra;
        total.noHold += sold - held - extra;
      }
  return total;
}

/** The rows of one file, and which of them are headings. */
export function holdFileRows(
  kind: HoldFileKind,
  draw: { lottery: string; date: string; time: string },
  sections: HoldSection[],
): { rows: Cell[][]; bold: number[] } {
  const total = holdTotals(sections);
  const rows: Cell[][] = [
    ['Lottery', draw.lottery],
    ['Draw date', draw.date],
    ['Draw time', draw.time],
    ['Tickets sold', total.sold],
    [kind === 'held' ? 'Hold tickets (this file)' : 'Extra tickets (this file)', total[kind]],
    [
      kind === 'held' ? 'Extra tickets (other file)' : 'Hold tickets (other file)',
      total[kind === 'held' ? 'extra' : 'held'],
    ],
  ];
  const bold = [4];
  if (total.noHold) rows.push(['No hold set (in neither file)', total.noHold]);

  for (const s of sections) {
    const width = s.game === '1D' ? 1 : 2;
    const byNumber = new Map(s.rows.map((r) => [r.number, r]));
    const numbers =
      s.game === '1D' || s.game === '2D'
        ? Array.from({ length: 10 ** width }, (_, i) => String(i).padStart(width, '0'))
        : s.rows.filter((r) => s.positions.some((p) => r.sold[p])).map((r) => r.number);
    if (!numbers.length) continue;
    const title = kind === 'held' ? 'Hold tickets' : 'Extra tickets';
    rows.push([], [`${s.game} - ${title}${s.typeName ? ` - ${s.typeName}` : ''}`]);
    bold.push(rows.length - 1, rows.length);
    rows.push(['Number', ...s.positions.map((p) => (kind === 'held' ? `${p} (Hold ${s.holds[p] ?? 0})` : p))]);
    for (const n of numbers) rows.push([n, ...s.positions.map((p) => byNumber.get(n)?.[kind][p] || 'Nil')]);
    bold.push(rows.length);
    rows.push(['Total', ...s.positions.map((p) => s.rows.reduce((sum, r) => sum + (r[kind][p] ?? 0), 0))]);
  }
  return { rows, bold };
}
