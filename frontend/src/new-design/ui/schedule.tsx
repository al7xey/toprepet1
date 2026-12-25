import { useId, useRef, useState } from 'react';
import type { WeekInterval, WeekSchedule } from '../api/types';
import { Button, IconButton } from './kit';
import { Icon } from './icon';

export const WEEKDAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const HOURS = Array.from({ length: 19 }, (_, i) => String(i + 5).padStart(2, '0') + ':00');

// Existing API values can include minutes or 24:00. Never display them as 05:00.
export function hourOptions(value: string) {
  return HOURS.includes(value) ? HOURS : [...HOURS, value].sort();
}

/** Use only whole hours fully inside a gap, preferring the latest gap. */
export function nextWindow(intervals: WeekInterval[]): WeekInterval | null {
  if (!intervals.length) return { from: '17:00', to: '21:00' };
  const { sorted, issue } = checkIntervals(intervals);
  if (issue) return null;
  for (let i = sorted.length; i >= 0; i--) {
    const start = sorted[i - 1]?.to ?? HOURS[0];
    const end = sorted[i]?.from ?? HOURS[HOURS.length - 1];
    const gap = HOURS.filter(time => time >= start && time <= end);
    if (gap.length < 2) continue;
    // Extend forward after a shift, or backwards before the first one.
    const from = i === 0 ? Math.max(0, gap.length - 3) : 0;
    return { from: gap[from], to: gap[Math.min(from + 2, gap.length - 1)] };
  }
  return null;
}

/** Проверка недели: «с» раньше «до», интервалы одного дня не пересекаются. Возвращает текст ошибки или null. */
export function weekProblem(week: WeekSchedule): string | null {
  return weekIssue(week)?.message ?? null;
}

/** Sort a copy: retain the original interval objects so errors point to their row in edit order. */
export function checkIntervals(intervals: WeekInterval[]) {
  const sorted = [...intervals].sort((a, b) => a.from.localeCompare(b.from));
  for (const [i, interval] of sorted.entries()) {
    if (interval.from >= interval.to) return { sorted, issue: { interval, bound: 'to', message: 'время «до» должно быть позже «с»' } };
    if (i > 0 && interval.from < sorted[i - 1].to) return { sorted, issue: { interval, bound: 'from', message: 'интервалы пересекаются' } };
  }
  return { sorted, issue: null };
}

function weekIssue(week: WeekSchedule) {
  for (const day of week.days) {
    const { issue } = checkIntervals(day.intervals);
    if (issue) return { ...issue, message: `${WEEKDAYS[day.weekday - 1]}: ${issue.message}` };
  }
  return null;
}

export const weekIsEmpty = (week: WeekSchedule) => !week.days.some((d) => d.intervals.length);

function HourSelect({ label, value, errorId, onChange }: { label: string; errorId?: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="trk-hour">
      <span className="trk-sr">{label}</span>
      <select aria-invalid={errorId ? true : undefined} aria-describedby={errorId} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {hourOptions(value).map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
    </label>
  );
}


const PERIODS: { name: string; range: WeekInterval }[] = [
  { name: 'Утро', range: { from: '09:00', to: '12:00' } },
  { name: 'День', range: { from: '14:00', to: '17:00' } },
  { name: 'Вечер', range: { from: '18:00', to: '21:00' } },
];

/** Presets are proposals in the draft; the same validator checks every saved range. */
export function IntervalActions({ intervals, onAdd, label }: { intervals: WeekInterval[]; onAdd: (range: WeekInterval) => void; label: string }) {
  const hint = useId();
  const [open, setOpen] = useState(false);
  const actionLine = useRef<HTMLDivElement>(null);
  const next = nextWindow(intervals);
  const options = PERIODS.filter(({ range }) => !checkIntervals([...intervals, range]).issue);
  const addRange = (range: WeekInterval, fromPreset = false) => {
    setOpen(false);
    onAdd({ ...range });
    if (fromPreset) requestAnimationFrame(() => actionLine.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true }));
  };
  return <div className="msw-add">
    <div className="msw-add-bar" ref={actionLine}>
      <Button variant="line" size="s" aria-label={next ? undefined : label + ': нет свободных часов'} disabled={!next} onClick={() => { if (next) addRange(next); }}>
        {next ? `${label}: ${next.from}–${next.to}` : 'Нет свободных часов'}
      </Button>
      <Button className="msw-preset-toggle" variant="line" size="s" aria-expanded={open} aria-controls={open ? hint : undefined} disabled={!options.length} onClick={() => setOpen(v => !v)}>
        Другие интервалы
      </Button>
    </div>
    {open && options.length > 0 && <div className="msw-presets" id={hint}>
      {options.map(({ name, range }) => <button key={name} type="button" className="msw-preset" onClick={() => addRange(range, true)}>
        <span>{name}</span><b>{range.from}–{range.to}</b>
      </button>)}
    </div>}
  </div>;
}

/** Removing a focused interval must not send the next Tab to the page header. */
export function focusAfterIntervalRemoval(group: HTMLElement | null, removed: number) {
  requestAnimationFrame(() => {
    if (!group?.isConnected || (document.activeElement !== document.body && !group.contains(document.activeElement))) return;
    // Each time field is wrapped separately. Choose the first field of the next surviving row.
    const rows = group.querySelectorAll<HTMLElement>('[data-time-row]');
    const next = rows.length ? rows[Math.min(removed, rows.length - 1)].querySelector<HTMLSelectElement>('select') : null;
    const target = next ?? group.querySelector<HTMLButtonElement>('.msw-add-bar button:not(:disabled),.trk-addbtn');
    if (!target) return;
    target.focus({ preventScroll: true });
    const bounds = target.getBoundingClientRect();
    const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    if (!target.contains(hit)) target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  });
}

/** Редактор недельного расписания: по дням недели списки интервалов «с — до» (шаг — час). Один для мастера анкеты и страницы расписания. */
export function WeekEditor({ value, onChange, showError, workbench = false }: { value: WeekSchedule; onChange: (week: WeekSchedule) => void; showError?: boolean; workbench?: boolean }) {
  const id = useId();
  const issue = showError ? weekIssue(value) : null;
  const dayOf = (weekday: number) => value.days.find((d) => d.weekday === weekday)?.intervals ?? [];
  const setDay = (weekday: number, intervals: WeekInterval[]) => {
    const has = value.days.some((d) => d.weekday === weekday);
    const days = has ? value.days.map((d) => (d.weekday === weekday ? { ...d, intervals } : d)) : [...value.days, { weekday, intervals }];
    onChange({ ...value, days: days.sort((a, b) => a.weekday - b.weekday) });
  };
  return (
    <div className={workbench ? "trk-week msw-week" : "trk-week"}>
      {WEEKDAYS.map((name, index) => {
        const weekday = index + 1;
        const list = dayOf(weekday);
        const next = nextWindow(list);
        return (
          <div className="trk-weekday" key={weekday}>
            {workbench ? <header className="msw-day-heading">
              <h3 className="trk-weekday-name">{name}</h3>
              <span className="msw-day-count">{list.length ? `Окон: ${list.length}` : 'Выходной'}</span>
            </header> : <b className="trk-weekday-name">{name}</b>}
            <div className="trk-weekday-body">
              {issue && list.includes(issue.interval) && <span role="alert" className="trk-error" id={id}>{issue.message}</span>}
              {!workbench && list.length === 0 && <span className="muted">Выходной</span>}
              {list.map((it, i) => (
                <div className="trk-interval" data-time-row="" key={i}>
                  <HourSelect label={`${name}, начало`} errorId={issue?.interval === it && issue.bound === 'from' ? id : undefined} value={it.from} onChange={(v) => setDay(weekday, list.map((x, j) => (j === i ? { ...x, from: v } : x)))} />
                  <span aria-hidden="true">—</span>
                  <HourSelect label={`${name}, конец`} errorId={issue?.interval === it && issue.bound === 'to' ? id : undefined} value={it.to} onChange={(v) => setDay(weekday, list.map((x, j) => (j === i ? { ...x, to: v } : x)))} />
                  <button type="button" className="trk-iconbtn" aria-label={`${name}: убрать интервал`} onClick={(event) => {
                    const group = event.currentTarget.closest<HTMLElement>('.trk-weekday-body');
                    setDay(weekday, list.filter((_, j) => j !== i));
                    focusAfterIntervalRemoval(group, i);
                  }}><Icon name="x" /></button>
                </div>
              ))}
              {workbench
                ? <IntervalActions label="Добавить время" intervals={list} onAdd={(range) => setDay(weekday, checkIntervals([...list, range]).sorted)} />
                : <IconButton icon="plus" label="Добавить время" disabled={!next} onClick={() => { if (next) setDay(weekday, checkIntervals([...list, next]).sorted); }} className="trk-addbtn" />}
            </div>
          </div>
        );
      })}
    </div>
  );
}
