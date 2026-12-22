import type { Lesson } from '../api/types';

export function lessonProblemWindow(lesson: Pick<Lesson, 'status' | 'start' | 'durationMin'>, now: number): 'available' | 'upcoming' | 'closed' {
  if (!['confirmed', 'completed', 'no_show_student', 'no_show_tutor'].includes(lesson.status)) return 'closed';
  const start = Date.parse(lesson.start);
  if (now < start) return 'upcoming';
  return now <= start + lesson.durationMin * 60_000 + 86_400_000 ? 'available' : 'closed';
}
