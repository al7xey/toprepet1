import { useId, useState, type KeyboardEvent } from 'react';
import { useChoiceLens } from './choice-lens';
import { IconButton, useRovingTabFocus } from './kit';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const calendarDate = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day));

export type DayMark = 'off' | 'extra' | 'regular';

/**
 * Месячный календарь для выбора даты. Прошлые дни недоступны.
 * Отметки под числом: «regular» — по недельному расписанию есть время, «extra» — добавлено время, «off» — выходной.
 */
export function MonthCalendar({ todayKey, value, onChange, markOf, draftOf, hasDrafts }: { todayKey: string; value: string | null; onChange: (date: string | null) => void; markOf: (key: string) => DayMark | undefined; draftOf?: (key: string) => boolean; hasDrafts?: boolean }) {
  // The caller supplies the date in the schedule's own timezone. Use UTC
  // internally only as a stable representation of calendar dates, not instants.
  const [todayYear, todayMonth] = todayKey.split('-').map(Number);
  const earliestMonth = calendarDate(todayYear, todayMonth - 1, 1);
  const [viewMonth, setMonth] = useState(() => earliestMonth);
  // A page left open across midnight/month-end must not retain an entirely
  // disabled month. Derive the visible month without wiping future navigation.
  const month = viewMonth < earliestMonth ? earliestMonth : viewMonth;
  const selectedValue = value && value >= todayKey ? value : null;
  const [focusedDate, setFocusedDate] = useState<string | null>(null);
  const showKeyboardFocus = useRovingTabFocus();
  const titleId = useId();
  const instructionsId = useId();
  // «Декабрь 2026» без «г.»: так короче и привычнее в заголовке календаря
  const year = month.getUTCFullYear();
  const monthIndex = month.getUTCMonth();
  const monthName = month.toLocaleDateString('ru-RU', { month: 'long', timeZone: 'UTC' });
  const title = `${monthName.charAt(0).toUpperCase()}${monthName.slice(1)} ${year}`;
  const first = (month.getUTCDay() + 6) % 7; // понедельник — первый столбец
  const days = calendarDate(year, monthIndex + 1, 0).getUTCDate();
  const cells: (Date | null)[] = [...Array.from({ length: first }, () => null), ...Array.from({ length: days }, (_, i) => calendarDate(year, monthIndex, i + 1))];
  const keys = cells.map((date) => date?.toISOString().slice(0, 10) ?? null);
  const isAvailable = (key: string | null) => key !== null && key >= todayKey;
  const firstAvailable = keys.findIndex(isAvailable);
  const tabDate = [focusedDate, selectedValue].find((key) => isAvailable(key) && keys.includes(key)) ?? keys[firstAvailable];
  const lens = useChoiceLens(selectedValue ?? title, true);
  const canGoBack = month.toISOString().slice(0, 7) > todayKey.slice(0, 7);
  const shift = (delta: number) => {
    onChange(null);
    setFocusedDate(null);
    setMonth(calendarDate(year, monthIndex + delta, 1));
  };
  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, i: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = i - 1; break;
      case 'ArrowRight': next = i + 1; break;
      case 'ArrowUp': next = i - 7; break;
      case 'ArrowDown': next = i + 7; break;
      case 'Home': next = Math.max(firstAvailable, i - i % 7); break;
      case 'End': next = Math.min(keys.length - 1, i + 6 - i % 7); break;
      default: return;
    }
    event.preventDefault();
    const key = keys[next];
    if (!key || !isAvailable(key) || next === i) return;
    const target = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`button[data-choice="${key}"]`);
    if (!target) return;
    // Moving the focus does not change the date being edited.
    target.focus();
    showKeyboardFocus(target);
  }

  return (
    <div className="trk-month">
      <div className="trk-month-head">
        <IconButton className="trk-month-nav" icon="left" label="Предыдущий месяц" disabled={!canGoBack} onClick={() => shift(-1)} />
        <b id={titleId} className="trk-month-title">{title}</b>
        <IconButton className="trk-month-nav" icon="right" label="Следующий месяц" onClick={() => shift(1)} />
      </div>
      <span id={instructionsId} className="trk-sr">Стрелки перемещают фокус по датам. Enter или пробел выбирают день.</span>
      <section className="trk-month-grid trk-optic-choices" aria-labelledby={titleId} aria-describedby={instructionsId} {...lens.host}>
        {lens.indicator}
        {WEEKDAYS.map((w) => <span key={w} className="trk-month-wd" aria-hidden="true">{w}</span>)}
        {cells.map((date, i) => {
          if (!date) return <span key={`gap-${i}`} />;
          const key = date.toISOString().slice(0, 10);
          const past = key < todayKey;
          // у прошедших дней нет отметок: записаться на них уже нельзя
          const mark = past ? undefined : markOf(key);
          const draft = !past && Boolean(draftOf?.(key));
          const label = `${date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })}${mark === 'off' ? ', выходной' : mark === 'extra' ? ', часы изменены' : mark === 'regular' ? ', есть время по расписанию' : past ? ', прошёл' : ', нет времени'}${draft ? ', черновик' : ''}`;
          return (
            <button key={key} data-choice={key} data-draft={draft ? 'true' : undefined} type="button" disabled={past} tabIndex={key === tabDate ? 0 : -1}
              aria-label={label} aria-current={key === todayKey ? 'date' : undefined} aria-pressed={selectedValue === key && !past}
              className={['trk-month-day', selectedValue === key && !past && 'on', key === todayKey && 'today', mark && `m-${mark}`].filter(Boolean).join(' ')}
              onFocus={() => setFocusedDate(key)} onKeyDown={(event) => moveFocus(event, i)}
              onClick={() => { setFocusedDate(key); onChange(key); }}>
              <span>{date.getUTCDate()}</span>
            </button>
          );
        })}
      </section>
      <ul className="trk-month-legend" aria-label="Обозначения">
        <li><span className="trk-month-key m-regular" />По расписанию</li>
        <li><span className="trk-month-key m-extra" />Часы изменены</li>
        <li><span className="trk-month-key m-off" />Выходной</li>
        {hasDrafts && <li><span className="trk-month-key m-draft" />Черновик</li>}
      </ul>
    </div>
  );
}
