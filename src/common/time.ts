import { DateTime } from 'luxon';

/**
 * Business time is always India Standard Time, matching PHP `date()` on the
 * current server. The clock is replaceable so tests can freeze time
 * (e.g. "one minute before booking closes").
 */
export const BUSINESS_ZONE = 'Asia/Kolkata';

export interface Clock {
  now(): DateTime;
}

const systemClock: Clock = { now: () => DateTime.now().setZone(BUSINESS_ZONE) };
let activeClock: Clock = systemClock;

export function setClock(clock: Clock | null): void {
  activeClock = clock ?? systemClock;
}

/** Freeze time for tests: fixedClock('2026-11-04 19:39:30'). */
export function fixedClock(isoOrSql: string): Clock {
  const parsed = DateTime.fromSQL(isoOrSql, { zone: BUSINESS_ZONE });
  const at = parsed.isValid ? parsed : DateTime.fromISO(isoOrSql, { zone: BUSINESS_ZONE });
  if (!at.isValid) throw new Error(`Invalid clock time: ${isoOrSql}`);
  return { now: () => at };
}

export function now(): DateTime {
  return activeClock.now();
}

/** PHP date('Y-m-d') */
export function today(): string {
  return now().toFormat('yyyy-MM-dd');
}

/** PHP date('H:i:s') */
export function currentTime(): string {
  return now().toFormat('HH:mm:ss');
}

/** PHP date('Y-m-d H:i:s') — the format written to DATETIME columns. */
export function currentDateTime(): string {
  return now().toFormat('yyyy-MM-dd HH:mm:ss');
}

/** Parses a DATETIME string as written by the app ('yyyy-MM-dd HH:mm:ss', IST). */
export function parseDateTime(value: string): DateTime {
  return DateTime.fromSQL(value, { zone: BUSINESS_ZONE });
}

/** True strictly before a draw and no more than `minutes` before it. */
export function isWithinMinutesBefore(target: string, minutes: number): boolean {
  const drawAt = parseDateTime(target);
  const minutesUntilDraw = drawAt.diff(now(), 'minutes').minutes;
  return (
    drawAt.isValid && Number.isFinite(minutes) && minutes > 0 && minutesUntilDraw > 0 && minutesUntilDraw <= minutes
  );
}

/** IST DATETIME string `seconds` from now. */
export function dateTimeIn(seconds: number): string {
  return now().plus({ seconds }).toFormat('yyyy-MM-dd HH:mm:ss');
}

export function addDays(date: string, days: number): string {
  return DateTime.fromISO(date, { zone: BUSINESS_ZONE }).plus({ days }).toFormat('yyyy-MM-dd');
}

/** Normalises "9:5", "09:05", "09:05:00" to "09:05:00" so times compare as strings. */
export function normalizeTime(time: string): string {
  const [h = '0', m = '0', s = '0'] = time.trim().split(':');
  return [h, m, s].map((part) => part.padStart(2, '0')).join(':');
}

/**
 * True when `time` lies inside [start, end]. Handles windows that cross
 * midnight (start > end), exactly like the PHP getDigitGames rule.
 */
export function isTimeWithin(time: string, start: string, end: string): boolean {
  const t = normalizeTime(time);
  const s = normalizeTime(start);
  const e = normalizeTime(end);
  return s > e ? t >= s || t <= e : t >= s && t <= e;
}
