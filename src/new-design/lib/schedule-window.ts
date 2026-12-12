import type { Lesson, ScheduleException, WeekInterval, WeekSchedule } from '../api/types';

export const DEFAULT_SCHEDULE_TIME_ZONE = 'Europe/Moscow';
export const weekdayOf = (date: string) => ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

export function scheduleStamp(instant: Date, timeZone: string) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant).map(({ type, value }) => [type, value]));
  return { date: `${values.year}-${values.month}-${values.day}`, time: `${values.hour}:${values.minute}` };
}

export function effectiveHours(usual: WeekInterval[], exception?: ScheduleException): WeekInterval[] {
  if (exception?.kind === 'off') return [];
  const windows = exception?.kind === 'replace' ? exception.intervals : [...usual, ...(exception?.intervals ?? [])];
  const merged: WeekInterval[] = [];
  for (const interval of [...windows].sort((a, b) => a.from.localeCompare(b.from))) {
    const last = merged.at(-1);
    if (last && interval.from <= last.to) {
      if (interval.to > last.to) last.to = interval.to;
    } else merged.push({ ...interval });
  }
  return merged;
}

export function hoursOn(week: WeekSchedule, date: string, exception?: ScheduleException) {
  return effectiveHours(week.days.find((d) => d.weekday === weekdayOf(date))?.intervals ?? [], exception);
}

export function lessonFits(lesson: Lesson, timeZone: string, hours: WeekInterval[]): boolean {
  const start = scheduleStamp(new Date(lesson.start), timeZone);
  const end = scheduleStamp(new Date(Date.parse(lesson.start) + 60_000 * lesson.durationMin), timeZone);
  return start.date === end.date && hours.some((w) => w.from <= start.time && end.time <= w.to);
}
