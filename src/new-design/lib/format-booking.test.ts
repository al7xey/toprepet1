import { describe, expect, it } from 'vitest';
import {
  bookingDayKey,
  bookingDayParts,
  bookingTimeLabel,
  bookingWhenLabel,
} from './format';

describe('TR-007: lesson slots use the declared Moscow time in all views', () => {
  it('switches days at midnight in Moscow, not at midnight UTC/where the browser runs', () => {
    const before = '2027-01-19T20:59:00Z';
    const after = '2027-01-19T21:00:00Z';
    expect(bookingDayKey(before)).not.toBe(bookingDayKey(after));
    expect(bookingDayParts(before).day).toBe('19');
    expect(bookingDayParts(after).day).toBe('20');
    expect(bookingTimeLabel(after)).toBe('00:00');
    expect(bookingWhenLabel(before)).toMatch(/19.*23:59$/u);
  });
});
