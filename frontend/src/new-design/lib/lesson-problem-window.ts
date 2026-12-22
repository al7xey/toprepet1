import type { Lesson } from '../api/types';

export function lessonProblemWindow(lesson: Pick<Lesson, 'status' | 'start' | 'durationMin'>, now: number): 'available' | 'upcoming' | 'closed' {
  if (lesson.status !== 'confirmed' && lesson.status !== 'completed') return 'closed';
  const start = Date.parse(lesson.start);
  if (now < start) return 'upcoming';
  return now < start + lesson.durationMin * 60_000 + 86_400_000 ? 'available' : 'closed';
}
