import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Lesson, ScheduleException, WeekSchedule } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { DEFAULT_SCHEDULE_TIME_ZONE, effectiveHours, hoursOn, lessonFits, scheduleStamp, weekdayOf } from '../../lib/schedule-window';
import { Button, Card, CardTitle, FormError, Icon, IconButton, LoadingList, MonthCalendar, OptionChips, PageHeader, QueryView, SelectField, Tabs, WeekEditor, weekProblem, useToast, type DayMark } from '../../ui';

const HOURS = Array.from({ length: 19 }, (_, i) => `${String(i + 5).padStart(2, '0')}:00`);
type Mode = 'bookings' | 'week' | 'dates';
type DayKind = 'normal' | ScheduleException['kind'];
const DAY_KINDS: { value: DayKind; label: string }[] = [
  { value: 'normal', label: 'Как обычно' }, { value: 'off', label: 'Выходной' },
  { value: 'extra', label: 'Добавить часы' }, { value: 'replace', label: 'Заменить часы' },
];

/** Расписание: недельный шаблон, который повторяется каждую неделю, и отдельные даты, где время меняется. */
export default function SchedulePage() {
  const [mode, setMode] = useState<Mode>('bookings');
  const week = useQuery('my-week', () => api.getWeek());
  const exceptions = useQuery('my-exceptions', () => api.listExceptions());
  const lessons = useQuery('my-upcoming-lessons', () => api.listLessons('upcoming'));
  const editor = useWeekDraft(week.setData);
  const timeZone = week.data?.timeZone ?? DEFAULT_SCHEDULE_TIME_ZONE;
  return (
    <AppLayout role="tutor">
      <PageHeader title="Расписание" lead={<span className="sm trk-tz"><Icon name="globe" />{timeZone === DEFAULT_SCHEDULE_TIME_ZONE ? 'Время по МСК' : timeZone}</span>} />
      <Tabs<Mode> items={[{ value: 'bookings', label: 'Записи' }, { value: 'week', label: 'Неделя' }, { value: 'dates', label: 'Даты' }]} value={mode} onChange={setMode} />
      <QueryView query={week}>
        {(saved) => (
          <QueryView query={exceptions}>
            {(changes) => mode === 'bookings'
              ? <BookingsPanel week={saved} exceptions={changes} lessons={lessons} timeZone={timeZone} />
              : <QueryView query={lessons}>
                {(upcoming) => mode === 'week'
                  ? <WeekPanel saved={saved} exceptions={changes} upcoming={upcoming} timeZone={timeZone} editor={editor} />
                  : <DatesPanel week={saved} exceptions={changes} upcoming={upcoming} timeZone={timeZone} onChanged={exceptions.setData} />}
              </QueryView>}
          </QueryView>
        )}
      </QueryView>
    </AppLayout>
  );
}

const DAY_NAMES = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];

/** Записи на две недели вперёд таблицей: по строке на день, в строке — кто записан и во сколько. Сегодня выделен. */
function BookingsPanel({ week, exceptions, lessons, timeZone }: { week: WeekSchedule; exceptions: ScheduleException[]; lessons: ReturnType<typeof useQuery<Lesson[]>>; timeZone: string }) {
  const today = Date.parse(`${scheduleStamp(new Date(), timeZone).date}T12:00:00Z`);
  const days = Array.from({ length: 14 }, (_, i) => new Date(today + i * 86_400_000));
  const active = (lessons.data ?? []).filter((l) => ['pending', 'confirmed'].includes(l.status));
  return (
    <Card pad="sm">
      <QueryView query={lessons} loading={<LoadingList rows={4} height={64} />}>
        {() => (
          <div className="trk-timetable">
            <div className="trk-tt-head" aria-hidden="true"><span>День</span><span>Часы работы</span><span>Записи</span></div>
            <ol aria-label="Записи на ближайшие две недели">
              {days.map((d, i) => {
                const key = d.toISOString().slice(0, 10);
                const items = active.filter((l) => scheduleStamp(new Date(l.start), timeZone).date === key).sort((a, b) => a.start.localeCompare(b.start));
                const exception = exceptions.find((x) => x.date === key);
                const hours = hoursOn(week, key, exception);
                const label = i === 0 ? 'Сегодня' : i === 1 ? 'Завтра' : DAY_NAMES[d.getUTCDay()];
                return (
                  <li className={`trk-tt-row${i === 0 ? ' today' : ''}`} key={key} aria-current={i === 0 ? 'date' : undefined}>
                    <time className="trk-tt-day" dateTime={key}>
                      <b>{label}</b>
                      <span>{d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })}</span>
                    </time>
                    <span className="trk-tt-hours">
                      {hours.length ? <><span className="trk-sr">Часы работы: </span>{hours.map((h) => `${h.from}–${h.to}`).join(', ')}</> : 'Выходной'}
                    </span>
                    <div className="trk-tt-items">
                      {items.map((l) => (
                        <Link key={l.id} className={`trk-tt-item ${l.status}`} to={`/tutor/lessons/${l.id}`}>
                          <b>{scheduleStamp(new Date(l.start), timeZone).time} · {l.studentName}</b>
                          <span>{l.kind === 'intro' ? 'Знакомство' : l.subject}{l.status === 'pending' ? ' · ждёт ответа' : ''}</span>
                        </Link>
                      ))}
                      {!items.length && <span className="trk-tt-empty"><span aria-hidden="true">—</span><span className="trk-sr">Нет записей</span></span>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </QueryView>
    </Card>
  );
}

// Keep the draft and pending request alive while the tutor checks other schedule tabs.
function useWeekDraft(onSaved: (week: WeekSchedule) => void) {
  const toast = useToast();
  const [draft, setDraft] = useState<WeekSchedule | null>(null);
  const save = useMutation((value: WeekSchedule) => api.saveWeek(value));
  const submit = async () => {
    if (!draft || weekProblem(draft)) return;
    const done = await save.run(draft);
    if (!done) return;
    onSaved(done);
    // Adopt the server's normalized week unless the tutor edited it again during the request.
    setDraft((current) => current === draft ? null : current);
    toast('Расписание сохранено');
  };
  const reset = () => { setDraft(null); save.reset(); };
  return { draft, setDraft, save, submit, reset };
}

function WeekPanel({ saved, exceptions, upcoming, timeZone, editor }: { saved: WeekSchedule; exceptions: ScheduleException[]; upcoming: Lesson[]; timeZone: string; editor: ReturnType<typeof useWeekDraft> }) {
  const { setDraft, save, submit, reset } = editor;
  const draft = editor.draft ?? saved;
  const dirty = draft !== saved && JSON.stringify(draft.days) !== JSON.stringify(saved.days);
  const problem = weekProblem(draft);
  const conflicts = useMemo(() => upcoming.filter((lesson) => {
    const day = scheduleStamp(new Date(lesson.start), timeZone).date;
    const exception = exceptions.find((x) => x.date === day);
    return lessonFits(lesson, timeZone, hoursOn(saved, day, exception)) && !lessonFits(lesson, timeZone, hoursOn(draft, day, exception));
  }), [draft, exceptions, saved, timeZone, upcoming]);
  return (
    <Card>
      <div className="trk-form">
        <p className="cap">Эти часы повторяются каждую неделю. Чтобы изменить отдельный день, откройте вкладку «Даты».</p>
        <WeekEditor value={draft} onChange={setDraft} showError />
        {dirty && !problem && <ScheduleConflicts lessons={conflicts} timeZone={timeZone} />}
        <FormError error={save.error} />
        <div className="trk-actions">
          <Button size="lg" onClick={submit} disabled={!dirty || Boolean(problem)} loading={save.pending}>Сохранить расписание</Button>
          {dirty && <Button size="lg" variant="fill" onClick={reset} disabled={save.pending}>Сбросить изменения</Button>}
        </div>
      </div>
    </Card>
  );
}

function DatesPanel({ week, exceptions, upcoming, timeZone, onChanged }: { week: WeekSchedule; exceptions: ScheduleException[]; upcoming: Lesson[]; timeZone: string; onChanged: (items: ScheduleException[]) => void }) {
  const [date, setDate] = useState<string | null>(null);
  const byDate = new Map(exceptions.map((x) => [x.date, x]));
  const regular = new Set(week.days.filter((d) => d.intervals.length).map((d) => d.weekday));
  const markOf = (key: string): DayMark | undefined => {
    const x = byDate.get(key);
    if (x) return x.kind === 'off' ? 'off' : 'extra';
    return regular.has(weekdayOf(key)) ? 'regular' : undefined;
  };
  return (
    <div className="trk-account trk-calendar-edit">
      <Card>
        <MonthCalendar todayKey={scheduleStamp(new Date(), timeZone).date} value={date} onChange={setDate} markOf={markOf} />
      </Card>
      <Card>
        {date
          ? <DayPanel key={date} date={date} week={week} exception={byDate.get(date)} upcoming={upcoming} timeZone={timeZone} onChanged={onChanged} />
          : <div className="trk-form"><CardTitle>Выберите дату</CardTitle><p className="cap">Здесь можно изменить часы работы или назначить выходной.</p></div>}
      </Card>
    </div>
  );
}

function DayPanel({ date, week, exception, upcoming, timeZone, onChanged }: { date: string; week: WeekSchedule; exception: ScheduleException | undefined; upcoming: Lesson[]; timeZone: string; onChanged: (items: ScheduleException[]) => void }) {
  const toast = useToast();
  const initialKind: DayKind = exception?.kind ?? 'normal';
  const [kind, setKind] = useState<DayKind>(initialKind);
  const [windows, setWindows] = useState<{ from: string; to: string }[]>(exception?.intervals.length ? exception.intervals : [{ from: '10:00', to: '14:00' }]);
  const [error, setError] = useState<string | undefined>();
  const save = useMutation((item: ScheduleException | null) => item ? api.saveException(item) : api.deleteException(date));
  const usual = week.days.find((d) => d.weekday === weekdayOf(date))?.intervals ?? [];
  const customHours = kind === 'extra' || kind === 'replace';
  const changed = kind !== initialKind || (customHours && JSON.stringify(windows) !== JSON.stringify(exception?.intervals ?? []));
  const pendingHours = effectiveHours(usual, kind === 'normal' ? undefined : { date, kind, intervals: customHours ? windows : [] });
  const conflicts = upcoming.filter((lesson) =>
    scheduleStamp(new Date(lesson.start), timeZone).date === date && !lessonFits(lesson, timeZone, pendingHours));

  const title = new Date(`${date}T12:00:00Z`).toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const usualText = usual.length ? usual.map((i) => `${i.from}–${i.to}`).join(', ') : 'нет времени';

  const apply = async () => {
    setError(undefined);
    const hourOf = (v: string) => Number(v.slice(0, 2));
    const sorted = [...windows].sort((a, b) => hourOf(a.from) - hourOf(b.from));
    if (customHours) {
      if (sorted.some((w) => hourOf(w.from) >= hourOf(w.to))) { setError('Время «до» должно быть позже «с»'); return; }
      if (sorted.some((w, i) => i > 0 && hourOf(w.from) < hourOf(sorted[i - 1].to))) { setError('Окошки не должны пересекаться'); return; }
    }
    const item: ScheduleException | null = kind === 'normal' ? null : { date, kind, intervals: customHours ? sorted : [] };
    const done = await save.run(item);
    if (done) { toast(kind === 'normal' ? 'День снова по расписанию' : 'Сохранено'); onChanged(done); }
  };

  return (
    <div className="trk-form">
      <CardTitle>{title.charAt(0).toUpperCase() + title.slice(1)}</CardTitle>
      <p className="cap">По расписанию в этот день: {usualText}.</p>
      <OptionChips options={DAY_KINDS} value={kind} onChange={setKind} />
      {customHours && (
        <div className="trk-form">
          {windows.map((w, i) => (
            <div className="trk-two trk-window" key={i}>
              <SelectField label="С" value={w.from} onChange={(e) => setWindows(windows.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} options={HOURS} />
              <SelectField label="До" value={w.to} onChange={(e) => setWindows(windows.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} options={HOURS} error={i === windows.length - 1 ? error : undefined} />
              {windows.length > 1 && <IconButton icon="x" label={`Убрать окошко ${i + 1}`} onClick={() => setWindows(windows.filter((_, j) => j !== i))} />}
            </div>
          ))}
          <div><IconButton icon="plus" label="Добавить окошко" className="trk-addbtn" onClick={() => { const last = windows[windows.length - 1]; const h = Math.min(21, Number(last.to.slice(0, 2))); setWindows([...windows, { from: `${String(h).padStart(2, '0')}:00`, to: `${String(Math.min(23, h + 2)).padStart(2, '0')}:00` }]); }} /></div>
        </div>
      )}
      {(changed || exception) && <p className="cap"><b>После изменения:</b> {pendingHours.length ? pendingHours.map((i) => `${i.from}–${i.to}`).join(', ') : 'выходной'}.</p>}
      <ScheduleConflicts lessons={conflicts} timeZone={timeZone} />
      <FormError error={save.error} />
      <Button size="lg" block onClick={apply} disabled={!changed} loading={save.pending}>Сохранить</Button>
    </div>
  );
}


function ScheduleConflicts({ lessons, timeZone }: { lessons: Lesson[]; timeZone: string }) {
  if (!lessons.length) return null;
  return (
    <div className="trk-form" aria-live="polite">
      <b>Записи вне новых рабочих часов</b>
      <p className="cap">Сохранение часов не отменяет эти занятия. Откройте запись, чтобы предложить перенос.</p>
      <ul>{lessons.map((lesson) => {
        const { date, time } = scheduleStamp(new Date(lesson.start), timeZone);
        return <li key={lesson.id}><Link to={`/tutor/lessons/${lesson.id}`}>{new Date(`${date}T12:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })}, {time}: {lesson.studentName}</Link></li>;
      })}</ul>
    </div>
  );
}
