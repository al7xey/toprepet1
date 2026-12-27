import type { Lesson } from '../api/types';

type Timing = Pick<Lesson, 'status' | 'start' | 'durationMin' | 'confirmBy'>;

/** Display deadlines without treating elapsed time as proof a lesson took place. */
export function lessonTiming(lesson: Timing, now: number) {
  const start = Date.parse(lesson.start);
  const ended = now >= start + lesson.durationMin * 60_000;
  const overdue = lesson.status === 'pending' &&
    (now >= start || (!!lesson.confirmBy && now >= Date.parse(lesson.confirmBy)));
  return { ended, overdue, live: lesson.status === 'confirmed' && now >= start && !ended };
}
