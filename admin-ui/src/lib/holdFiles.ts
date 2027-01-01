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

/** Most Excel files one split may give (each is a separate download). */
export const MAX_PARTS = 30;

/**
 * "20" → parts of 20 each; "40, 30, 20" → parts of those sizes; empty → no split (null).
 * Throws with a message for the screen when it is something else.
 */
export function parseSplit(text: string): { sizes: number[]; equal: boolean } | null {
  const words = text.split(/[\s,;+]+/).filter(Boolean);
  if (!words.length) return null;
  const sizes = words.map(Number);
  if (words.some((w) => !/^\d+$/.test(w)) || sizes.some((n) => n < 1))
    throw new Error('Enter whole numbers from 1, for example 20 or 40, 30, 20');
  if (sizes.length >= MAX_PARTS) throw new Error(`At most ${MAX_PARTS - 1} sizes`);
  return { sizes, equal: sizes.length === 1 };
}

/**
 * Owner 2027-01-01: the extra tickets in parts, to give each to someone else. Like the hold, each
 * number is split on its own: 90 extra by 20 → 20, 20, 20, 20, 10. What is left after the listed
 * sizes is the last part, so the parts always add up to all extra tickets.
 */
export function splitExtra(sections: HoldSection[], split: { sizes: number[]; equal: boolean }): HoldSection[][] {
  const left = new Map<string, number>();
  const key = (s: number, number: string, p: string) => `${s}|${number}|${p}`;
  sections.forEach((s, i) =>
    s.rows.forEach((r) => s.positions.forEach((p) => r.extra[p] && left.set(key(i, r.number, p), r.extra[p]))),
  );
  const parts: HoldSection[][] = [];
  while (left.size) {
    if (parts.length === MAX_PARTS) throw new Error(`That makes more than ${MAX_PARTS} files: use a bigger number`);
    const size = split.equal ? split.sizes[0]! : (split.sizes[parts.length] ?? Infinity);
    parts.push(
      sections
        .map((s, i) => ({
          ...s,
          rows: s.rows
            .map((r) => {
              const extra: Record<string, number | null> = {};
              for (const p of s.positions) {
                const k = key(i, r.number, p);
                const rest = left.get(k) ?? 0;
                const take = Math.min(rest, size);
                extra[p] = take || null;
                if (rest > take) left.set(k, rest - take);
                else left.delete(k);
              }
              return { ...r, extra };
            })
            .filter((r) => s.positions.some((p) => r.extra[p])),
        }))
        .filter((s) => s.rows.length),
    );
  }
  return parts;
}

/** The rows of one file, and which of them are headings. `part`: 1, 2, 3… of split extra tickets. */
export function holdFileRows(
  kind: HoldFileKind,
  draw: { date: string; time: string },
  sections: HoldSection[],
  part?: number,
): { rows: Cell[][]; bold: number[] } {
  // owner 2026-12-27: both files start with the draw date and time only, no ticket counts
  const rows: Cell[][] = [
    ['Draw date', draw.date],
    ['Draw time', draw.time],
  ];
  const bold: number[] = [];

  for (const s of sections) {
    const width = s.game === '1D' ? 1 : 2;
    const byNumber = new Map(s.rows.map((r) => [r.number, r]));
    const numbers =
      s.game === '1D' || s.game === '2D'
        ? Array.from({ length: 10 ** width }, (_, i) => String(i).padStart(width, '0'))
        : s.rows.filter((r) => s.positions.some((p) => r.sold[p])).map((r) => r.number);
    if (!numbers.length) continue;
    const title = kind === 'held' ? 'Hold tickets' : `Extra tickets${part ? ` ${part}` : ''}`;
    rows.push([], [`${s.game} - ${title}${s.typeName ? ` - ${s.typeName}` : ''}`]);
    bold.push(rows.length - 1, rows.length);
    rows.push(['Number', ...s.positions.map((p) => (kind === 'held' ? `${p} (Hold ${s.holds[p] ?? 0})` : p))]);
    for (const n of numbers) rows.push([n, ...s.positions.map((p) => byNumber.get(n)?.[kind][p] || 'Nil')]);
    bold.push(rows.length);
    rows.push(['Total', ...s.positions.map((p) => s.rows.reduce((sum, r) => sum + (r[kind][p] ?? 0), 0))]);
  }
  return { rows, bold };
}
