import type {Api} from './contract';

// The offline adapter must not turn an equivalent hourly rate into a bookable hour.
export function scopedDemoCalendar(base: Api): Api {
  return {...base, async getTutorSlots(id, from, days, minutes=60, purpose) {
    const tutor = await base.getTutor(id);
    if (purpose?.lessonId) {
      const lesson = await base.getLesson(purpose.lessonId);
      if (lesson.tutorId !== id || lesson.durationMin !== minutes || !['pending','confirmed'].includes(lesson.status)) return [];
    } else if (purpose?.kind === 'intro' ? tutor.introMinutes !== minutes : !(tutor.durations?.length ? tutor.durations : [60]).includes(minutes)) return [];
    return base.getTutorSlots(id, from, days, minutes);
  }};
}
