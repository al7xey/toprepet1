import { describe, expect, it } from 'vitest';
import {
  bookingDayKey,
  bookingDayParts,
  archivedLessonWhenLabel,
  bookingTimeLabel,
  bookingWhenLabel,
  moscowDateTime,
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

it('keeps moderation timestamps on the same Moscow civil year across the UTC boundary', () => {
  const values = Object.fromEntries(moscowDateTime.formatToParts(new Date('2025-12-31T22:15:00Z')).map(({ type, value }) => [type, value]));
  expect(values).toMatchObject({ day: '1', year: '2026', hour: '01', minute: '15' });
  expect(moscowDateTime.resolvedOptions().timeZone).toBe('Europe/Moscow');
});

it('показывает год старой записи и определяет текущий год по московской дате', () => {
  const now = new Date('2026-12-31T21:15:00Z'); // Москва уже в 2027 г.
  expect(archivedLessonWhenLabel('2026-12-31T20:59:00Z', now)).toContain('2026, 23:59 МСК');
  expect(archivedLessonWhenLabel('2026-12-31T21:00:00Z', now)).not.toContain('2027');
});
