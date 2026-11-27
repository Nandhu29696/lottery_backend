import { afterEach, describe, expect, it } from 'vitest';
import {
  addDays,
  currentDateTime,
  currentTime,
  fixedClock,
  isWithinMinutesBefore,
  isTimeWithin,
  normalizeTime,
  setClock,
  today,
} from '../../src/common/time.js';

afterEach(() => setClock(null));

describe('IST clock', () => {
  it('formats like PHP date()', () => {
    setClock(fixedClock('2026-11-04 19:39:30'));
    expect(today()).toBe('2026-11-04');
    expect(currentTime()).toBe('19:39:30');
    expect(currentDateTime()).toBe('2026-11-04 19:39:30');
  });

  it('uses IST regardless of the host time zone', () => {
    setClock(fixedClock('2026-11-04T23:59:59'));
    expect(today()).toBe('2026-11-04');
  });

  it('adds days across month ends', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
  });
});

describe('isTimeWithin', () => {
  it('handles a normal booking window', () => {
    expect(isTimeWithin('10:10:00', '09:00:00', '10:17:00')).toBe(true);
    expect(isTimeWithin('10:17:01', '09:00:00', '10:17:00')).toBe(false);
  });

  describe('isWithinMinutesBefore', () => {
    it('only opens in the final ten minutes before the draw', () => {
      setClock(fixedClock('2026-11-27 11:50:00'));
      expect(isWithinMinutesBefore('2026-11-27 12:00:00', 10)).toBe(true);

      setClock(fixedClock('2026-11-27 11:49:59'));
      expect(isWithinMinutesBefore('2026-11-27 12:00:00', 10)).toBe(false);

      setClock(fixedClock('2026-11-27 12:00:00'));
      expect(isWithinMinutesBefore('2026-11-27 12:00:00', 10)).toBe(false);
    });
  });

  it('handles windows that cross midnight', () => {
    expect(isTimeWithin('23:30:00', '22:00:00', '02:00:00')).toBe(true);
    expect(isTimeWithin('01:00:00', '22:00:00', '02:00:00')).toBe(true);
    expect(isTimeWithin('12:00:00', '22:00:00', '02:00:00')).toBe(false);
  });

  it('normalises short time strings', () => {
    expect(normalizeTime('9:5')).toBe('09:05:00');
    expect(isTimeWithin('9:30', '09:00', '10:00')).toBe(true);
  });
});
