/** Форматирование для интерфейса: деньги, даты, время, склонения. Всё по-русски и с неразрывными пробелами. */

const nbsp = (s: string) => s.replace(/\s/g, ' ');

export const rub = (value: number) => `${nbsp(new Intl.NumberFormat('ru-RU').format(value))} ₽`;
// Free is a lesson price, not a paid status or a platform payout.
export const lessonFee = (value: number) => value === 0 ? 'Бесплатно' : rub(value);
export const fromRub = (value: number) => `от ${rub(value)}`;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const d = (value: string | Date) => (typeof value === 'string' ? new Date(value) : value);

/** «Чт 16 окт» */
export const dayLabel = (value: string | Date) => {
  const date = d(value);
  const wd = date.toLocaleDateString('ru-RU', { weekday: 'short' }).replace('.', '');
  const month = date.toLocaleDateString('ru-RU', { month: 'short' }).replace('.', '');
  return `${cap(wd)} ${date.getDate()} ${month}`;
};
/** «19:00» */
export const timeLabel = (value: string | Date) => d(value).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
/** «Чт 16 окт, 19:00» */
export const whenLabel = (value: string | Date) => `${dayLabel(value)}, ${timeLabel(value)}`;
/** «16 октября 2026» */
export const dateLong = (value: string | Date) => d(value).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
/** Civil date from the learner's server-side calendar, not a local browser instant. */
export function civilDateLabel(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return null;
  return new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(parsed);
}

/** Personal reminders have an absolute instant and are shown in the saved account timezone. */
export function learnerDateTime(value: string, timeZone: string): string | null {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('ru-RU', { timeZone, day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }).format(parsed);
  } catch {
    return new Intl.DateTimeFormat('ru-RU', { timeZone: BOOKING_TIMEZONE, day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }).format(parsed);
  }
}

/** «2 часа назад», «16 окт» */
export const ago = (value: string | Date) => {
  const diff = Date.now() - d(value).getTime();
  const min = Math.round(diff / 60_000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} ${plural(min, 'минуту', 'минуты', 'минут')} назад`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} ${plural(h, 'час', 'часа', 'часов')} назад`;
  return dayLabel(value);
};
/** Время до события: «через 2 часа», «через 3 дня». */
export const until = (value: string | Date) => {
  const min = Math.round((d(value).getTime() - Date.now()) / 60_000);
  if (min <= 0) return 'сейчас';
  if (min < 60) return `через ${min} ${plural(min, 'минуту', 'минуты', 'минут')}`;
  const h = Math.round(min / 60);
  if (h < 24) return `через ${h} ${plural(h, 'час', 'часа', 'часов')}`;
  const days = Math.round(h / 24);
  return `через ${days} ${plural(days, 'день', 'дня', 'дней')}`;
};

export function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
export const count = (n: number, one: string, few: string, many: string) => `${n} ${plural(n, one, few, many)}`;

/** Длительность: «60 минут», «1,5 часа». */
export const minutes = (n: number) => (n === 90 ? '1,5 часа' : count(n, 'минута', 'минуты', 'минут'));

/** Первая буква имени для аватара без фото. */
export const initial = (name: string) => name.trim().charAt(0).toUpperCase() || '•';

/** One civil timezone for choosing, grouping and confirming lesson slots. */
export const BOOKING_TIMEZONE = 'Europe/Moscow';
const bookingDay = new Intl.DateTimeFormat('ru-RU', { timeZone: BOOKING_TIMEZONE, weekday: 'short' });
const bookingDate = new Intl.DateTimeFormat('ru-RU', { timeZone: BOOKING_TIMEZONE, day: 'numeric' });
const bookingMonth = new Intl.DateTimeFormat('ru-RU', { timeZone: BOOKING_TIMEZONE, month: 'short' });
// Absolute event times for moderation: two colleagues must see the same civil date.
export const moscowDateTime = new Intl.DateTimeFormat('ru-RU', {
  timeZone: BOOKING_TIMEZONE, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const bookingKey = new Intl.DateTimeFormat('en-CA', { timeZone: BOOKING_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const bookingClock = new Intl.DateTimeFormat('ru-RU', { timeZone: BOOKING_TIMEZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const bookingDayKey = (value: string | Date) => bookingKey.format(d(value));
export const bookingDayParts = (value: string | Date) => {
  const date = d(value);
  return { weekday: bookingDay.format(date).replace('.', ''), day: bookingDate.format(date), month: bookingMonth.format(date).replace('.', '') };
};
export const bookingDayLabel = (value: string | Date) => {
  const { weekday, day, month } = bookingDayParts(value);
  return `${cap(weekday)} ${day} ${month}`;
};
export const bookingTimeLabel = (value: string | Date) => bookingClock.format(d(value));
export const bookingWhenLabel = (value: string | Date) => `${bookingDayLabel(value)}, ${bookingTimeLabel(value)}`;
/** Вне полей с явной подписью «МСК» поясняем, в каком часовом поясе урок. */
export const lessonWhenLabel = (value: string | Date) => `${bookingWhenLabel(value)} МСК`;

/** Reading past records needs a year; short labels remain unchanged in current-year lessons. */
export function archivedLessonWhenLabel(value: string | Date, now: Date = new Date()) {
  const year = bookingDayKey(value).slice(0, 4);
  if (year === bookingDayKey(now).slice(0, 4)) return lessonWhenLabel(value);
  return `${bookingDayLabel(value)} ${year}, ${bookingTimeLabel(value)} МСК`;
}
