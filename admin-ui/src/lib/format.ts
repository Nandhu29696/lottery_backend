/**
 * Display helpers. Money arrives as decimal strings ("1250.00") and is only
 * formatted, never calculated with floating point. Dates and times are India time
 * as sent by the server ("2026-11-17", "13:05:00", "2026-11-17 13:05:00").
 */

import dayjs, { type Dayjs } from 'dayjs';

/** "1234567" → "12,34,567" (Indian grouping: last three digits, then pairs). */
function groupIndian(whole: string): string {
  const digits = whole.replace(/^0+(?=\d)/, '');
  if (digits.length <= 3) return digits;
  const head = digits.slice(0, -3);
  return `${head.replace(/\B(?=(\d{2})+$)/g, ',')},${digits.slice(-3)}`;
}

/** "1250.5" → "₹1,250.50"; null / empty → "—". Pure string work — no floating point. */
export function money(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const text = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return text;
  const negative = text.startsWith('-');
  const [whole = '0', fraction = ''] = text.replace('-', '').split('.');
  // amounts from the server have at most 2 decimals; longer ones are cut, not rounded
  return `${negative ? '-' : ''}₹${groupIndian(whole)}.${(fraction + '00').slice(0, 2)}`;
}

/** "2026-11-17" or "2026-11-17 13:05:00" → "17-11-2026". */
export function date(value: string | null | undefined): string {
  if (!value) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : value;
}

/** "13:05:00" or "2026-11-17 13:05:00" → "01:05 PM". */
export function time(value: string | null | undefined): string {
  if (!value) return '—';
  const match = /(\d{2}):(\d{2})(?::\d{2})?$/.exec(value);
  if (!match) return value;
  const hours = Number(match[1]);
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const twelve = hours % 12 || 12;
  return `${String(twelve).padStart(2, '0')}:${match[2]} ${suffix}`;
}

/** "2026-11-17 13:05:00" → "17-11-2026 01:05 PM". */
export function dateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return /\d{2}:\d{2}/.test(value) ? `${date(value)} ${time(value)}` : date(value);
}

/** YYYY-MM-DD of today in India time (for default filters). */
export function todayIst(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

/**
 * Today → today in India time: the default of every report date range
 * (owner 2026-12-14), whatever the time zone of the browser.
 */
export function todayRange(): [Dayjs, Dayjs] {
  const today = dayjs(todayIst());
  return [today, today];
}

/**
 * Short money for tiles and axis ticks, Indian units: "₹2,100", "₹2.92L", "₹1.25Cr".
 * Display only (the exact value stays in tooltips and tables).
 */
export function moneyCompact(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  const trim = (x: number) => x.toFixed(2).replace(/\.?0+$/, '');
  if (a >= 1e7) return `${sign}₹${trim(a / 1e7)}Cr`;
  if (a >= 1e5) return `${sign}₹${trim(a / 1e5)}L`;
  return `${sign}₹${groupIndian(String(Math.round(a)))}`;
}

/** Counts with Indian grouping: 123456 → "1,23,456". */
export function count(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? `${n < 0 ? '-' : ''}${groupIndian(String(Math.abs(n)))}` : String(value);
}

/** "2026-11-17" → "17 Nov". */
export function dayMonth(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(match[3])} ${months[Number(match[2]) - 1] ?? ''}`;
}
