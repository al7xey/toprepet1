import type { Lesson } from '../api/types';

export function studentLessonOverlap(lessons: Lesson[], start: string | null | undefined, durationMin: number, excludeId?: string): boolean {
  if (!start) return false;
  const lo = Date.parse(start);
  const hi = lo + durationMin * 60_000;
  return lessons.some((lesson) => {
    if (lesson.id === excludeId || !['pending', 'confirmed'].includes(lesson.status)) return false;
    const a = Date.parse(lesson.start);
    return a < hi && a + lesson.durationMin * 60_000 > lo;
  });
}
