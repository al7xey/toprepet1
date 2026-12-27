import { expect, it } from 'vitest';
import { lessonTiming } from './lesson-timing';

const lesson = { start:'2026-12-27T12:00:00Z', durationMin:60, status:'pending' } as const;
const start = Date.parse(lesson.start);

it('stops requesting confirmation at the deadline, even before the server updates', () => {
  const pending = {...lesson, confirmBy:'2026-12-27T11:30:00Z'};
  const deadline = Date.parse(pending.confirmBy);
  expect(lessonTiming(pending, deadline - 1).overdue).toBe(false);
  expect(lessonTiming(pending, deadline).overdue).toBe(true);
  expect(lessonTiming(lesson, start).overdue).toBe(true);
});

it('distinguishes an ongoing lesson from an elapsed slot without marking attendance', () => {
  const confirmed = {...lesson, status:'confirmed'} as const;
  expect(lessonTiming(confirmed, start).live).toBe(true);
  expect(lessonTiming(confirmed, start + 3600000)).toEqual({ended:true,live:false,overdue:false});
  expect(lessonTiming({...lesson,status:'cancelled'}, start).overdue).toBe(false);
});
