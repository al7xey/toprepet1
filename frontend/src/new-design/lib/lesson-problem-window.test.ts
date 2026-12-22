import { describe, expect, it } from 'vitest';
import { lessonProblemWindow } from './lesson-problem-window';

const start = Date.UTC(2026, 11, 22, 12);
const lesson = { status: 'confirmed', start: new Date(start).toISOString(), durationMin: 45 } as const;

describe('student reporting window', () => {
  it('distinguishes upcoming and ongoing lessons; stays open for 24 hours after the lesson', () => {
    const end = start + 45 * 60_000 + 86_400_000;
    expect(lessonProblemWindow(lesson, start - 1)).toBe('upcoming');
    expect(lessonProblemWindow(lesson, start)).toBe('available');
    expect(lessonProblemWindow({ ...lesson, status: 'completed' }, end - 1)).toBe('available');
    expect(lessonProblemWindow(lesson, end)).toBe('available');
    expect(lessonProblemWindow(lesson, end + 1)).toBe('closed');
    for (const status of ['no_show_tutor', 'no_show_student'] as const) {
      expect(lessonProblemWindow({ ...lesson, status }, start + 3600000)).toBe('available');
    }
  });
  it('does not offer a new report when the lesson was not held or is already disputed', () => {
    for (const status of ['pending', 'cancelled', 'declined', 'disputed'] as const) {
      expect(lessonProblemWindow({ ...lesson, status }, start)).toBe('closed');
    }
  });
});
