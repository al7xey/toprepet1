import { useState } from 'react';
import { useChoiceLens } from './choice-lens';
import { IconButton } from './kit';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const calendarDate = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day));

export type DayMark = 'off' | 'extra' | 'regular';

/**
 * Месячный календарь для выбора даты. Прошлые дни недоступны.
 * Отметки под числом: «regular» — по недельному расписанию есть время, «extra» — добавлено время, «off» — выходной.
 */
export function MonthCalendar({ todayKey, value, onChange, markOf }: { todayKey: string; value: string | null; onChange: (date: string | null) => void; markOf: (key: string) => DayMark | undefined }) {
  // The caller supplies the date in the schedule's own timezone. Use UTC
  // internally only as a stable representation of calendar dates, not instants.
  const [todayYear, todayMonth] = todayKey.split('-').map(Number);
  const [month, setMonth] = useState(() => calendarDate(todayYear, todayMonth - 1, 1));
  // «Декабрь 2026» без «г.»: так короче и привычнее в заголовке календаря
  const year = month.getUTCFullYear();
  const monthIndex = month.getUTCMonth();
  const monthName = month.toLocaleDateString('ru-RU', { month: 'long', timeZone: 'UTC' });
  const title = `${monthName.charAt(0).toUpperCase()}${monthName.slice(1)} ${year}`;
  const first = (month.getUTCDay() + 6) % 7; // понедельник — первый столбец
  const days = calendarDate(year, monthIndex + 1, 0).getUTCDate();
  const cells: (Date | null)[] = [...Array.from({ length: first }, () => null), ...Array.from({ length: days }, (_, i) => calendarDate(year, monthIndex, i + 1))];
  const lens = useChoiceLens(value ?? title, true);
  const canGoBack = month.toISOString().slice(0, 7) > todayKey.slice(0, 7);
  const shift = (delta: number) => {
    onChange(null);
    setMonth(calendarDate(year, monthIndex + delta, 1));
  };

  return (
    <div className="trk-month">
      <div className="trk-month-head">
        <IconButton className="trk-month-nav" icon="left" label="Предыдущий месяц" disabled={!canGoBack} onClick={() => shift(-1)} />
        <b className="trk-month-title">{title}</b>
        <IconButton className="trk-month-nav" icon="right" label="Следующий месяц" onClick={() => shift(1)} />
      </div>
      <div className="trk-month-grid trk-optic-choices" {...lens.host}>
        {lens.indicator}
        {WEEKDAYS.map((w) => <span key={w} className="trk-month-wd" aria-hidden="true">{w}</span>)}
        {cells.map((date, i) => {
          if (!date) return <span key={`gap-${i}`} />;
          const key = date.toISOString().slice(0, 10);
          const past = key < todayKey;
          // у прошедших дней нет отметок: записаться на них уже нельзя
          const mark = past ? undefined : markOf(key);
          const label = `${date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })}${mark === 'off' ? ', выходной' : mark === 'extra' ? ', часы изменены' : mark === 'regular' ? ', есть время по расписанию' : past ? ', прошёл' : ', нет времени'}`;
          return (
            <button key={key} data-choice={key} type="button" disabled={past} aria-label={label} aria-current={key === todayKey ? 'date' : undefined} aria-pressed={value === key}
              className={['trk-month-day', value === key && 'on', key === todayKey && 'today', mark && `m-${mark}`].filter(Boolean).join(' ')} onClick={() => onChange(key)}>
              <span>{date.getUTCDate()}</span>
            </button>
          );
        })}
      </div>
      <ul className="trk-month-legend" aria-label="Обозначения">
        <li><span className="trk-month-key m-regular" />По расписанию</li>
        <li><span className="trk-month-key m-extra" />Часы изменены</li>
        <li><span className="trk-month-key m-off" />Выходной</li>
      </ul>
    </div>
  );
}
