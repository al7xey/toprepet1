import { Activity, useId, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Lesson, ScheduleException, WeekSchedule } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { DEFAULT_SCHEDULE_TIME_ZONE, effectiveHours, hoursOn, lessonFits, scheduleStamp, weekdayOf } from '../../lib/schedule-window';
import { Button, Card, CardTitle, FormError, Icon, IconButton, LoadingList, MonthCalendar, Note, OptionChips, PageHeader, QueryView, SelectField, Tabs, WeekEditor, checkIntervals, hourOptions, weekProblem, useToast, type DayMark } from '../../ui';

import './schedule-layout.css';
import './schedule-workbench.css';
import { IntervalActions, focusAfterIntervalRemoval } from '../../ui/schedule';

type Mode = 'bookings' | 'week' | 'dates';
type DayKind = 'normal' | ScheduleException['kind'];
const DAY_KINDS: { value: DayKind; label: string }[] = [
  { value: 'normal', label: 'Как обычно' }, { value: 'off', label: 'Выходной' },
  { value: 'extra', label: 'Добавить часы' }, { value: 'replace', label: 'Заменить часы' },
];

/** Расписание: недельный шаблон, который повторяется каждую неделю, и отдельные даты, где время меняется. */
export default function SchedulePage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const view = params.get('view');
  const mode: Mode = view === 'week' || view === 'dates' ? view : 'bookings';
  function setMode(next: Mode) {
    const query = new URLSearchParams(params);
    if (next === 'bookings') query.delete('view'); else query.set('view', next);
    setParams(query, { replace:true, preventScrollReset:true, state:location.state });
  }
  const week = useQuery('my-week', () => api.getWeek());
  const exceptions = useQuery('my-exceptions', () => api.listExceptions());
  const lessons = useQuery('my-upcoming-lessons', () => api.listLessons('upcoming'));
  const editor = useWeekDraft(week.setData);
  // Ответ содержит все даты на момент записи. Опоздавший снимок не должен отменять соседние правки.
  const daySaved = (date: string, items: ScheduleException[]) => {
    exceptions.setData((current) => [
      ...(current ?? []).filter((item) => item.date !== date),
      ...items.filter((item) => item.date === date),
    ]);
  };
  const timeZone = week.data?.timeZone ?? DEFAULT_SCHEDULE_TIME_ZONE;
  return (
    <AppLayout role="tutor">
      <PageHeader title="Расписание" lead={<span className="sm trk-tz"><Icon name="globe" />{timeZone === DEFAULT_SCHEDULE_TIME_ZONE ? 'Время по МСК' : timeZone}</span>} />
      <Tabs<Mode> items={[{ value: 'bookings', label: 'Записи' }, { value: 'week', label: 'Неделя' }, { value: 'dates', label: 'Даты' }]} value={mode} onChange={setMode} />
      {mode === 'bookings' && <BookingsPanel week={week} exceptions={exceptions} lessons={lessons} timeZone={timeZone} />}
      {/* Working-hours editors need all three sources. The independent list of
          bookings remains usable if one schedule request fails. Keep editor
          state alive while switching back to this read-only list. */}
      <Activity mode={mode === 'bookings' ? 'hidden' : 'visible'}>
      <QueryView query={week}>
        {(saved) => (
          <QueryView query={exceptions}>
            {(changes) => (
              <>
                {mode === 'week' && (
                  <QueryView query={lessons}>
                    {(upcoming) => <WeekPanel saved={saved} exceptions={changes} upcoming={upcoming} timeZone={timeZone} editor={editor} />}
                  </QueryView>
                )}
                {/* Сверка с другими вкладками не должна сбрасывать месяц, дату и несохранённые часы. */}
                <Activity mode={mode === 'dates' ? 'visible' : 'hidden'}>
                  <QueryView query={lessons}>
                    {(upcoming) => <DatesPanel week={saved} exceptions={changes} upcoming={upcoming} timeZone={timeZone} onChanged={daySaved} />}
                  </QueryView>
                </Activity>
              </>
            )}
          </QueryView>
        )}
      </QueryView>
      </Activity>
    </AppLayout>
  );
}


/** Записи на две недели вперёд таблицей: по строке на день, в строке — кто записан и во сколько. Сегодня выделен. */
function BookingsPanel({ week, exceptions, lessons, timeZone }: { week: ReturnType<typeof useQuery<WeekSchedule>>; exceptions: ReturnType<typeof useQuery<ScheduleException[]>>; lessons: ReturnType<typeof useQuery<Lesson[]>>; timeZone: string }) {
  const hoursKnown = Boolean(week.data && exceptions.data && !week.loading && !exceptions.loading && !week.error && !exceptions.error);
  const failedHours = [week, exceptions].filter(query => query.error);
  const retryable = failedHours.filter(query => query.status !== 401 && query.status !== 403);
  const retryHours = () => retryable.forEach(query => query.reload());
  const today = Date.parse(`${scheduleStamp(new Date(), timeZone).date}T12:00:00Z`);
  const days = Array.from({ length: 14 }, (_, i) => new Date(today + i * 86_400_000));
  const active = (lessons.data ?? []).filter((l) => ['pending', 'confirmed'].includes(l.status));
  return (
    <div className="trk-form">
      {failedHours.length > 0 ? <Note tone="bad" action={retryable.length > 0 ? <Button variant="line" size="s" aria-label="Повторить загрузку часов" onClick={retryHours}>Повторить</Button> : undefined}>
        {retryable.length ? 'Не удалось загрузить рабочие часы.' : 'Рабочие часы недоступны.'}
      </Note> : !hoursKnown && <output className="sm muted">Загружаем рабочие часы…</output>}
      <Card pad="sm" className="ms-book-card">
      <QueryView query={lessons} loading={<LoadingList rows={4} height={64} />}>
        {() => (
          <div className="trk-timetable" aria-label="Записи на ближайшие две недели">
            {days.map((d, i) => {
              const key = d.toISOString().slice(0, 10);
              const items = active.filter((l) => scheduleStamp(new Date(l.start), timeZone).date === key).sort((a, b) => a.start.localeCompare(b.start));
              const exception = exceptions.data?.find((x) => x.date === key);
              const hours = hoursKnown && week.data ? hoursOn(week.data, key, exception) : undefined;
              const label = i === 0 ? 'Сегодня' : i === 1 ? 'Завтра' : d.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
              return (
                <div className={`trk-tt-row${i === 0 ? ' today' : ''}`} key={key} aria-current={i === 0 ? 'date' : undefined}>
                  <div className="trk-tt-day"><b>{label}</b>{i < 2 && <span>{d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })}</span>}</div>
                  <div className="trk-tt-items">
                    {items.map((l) => (
                      <Link key={l.id} className={`trk-tt-item ${l.status}`} to={`/tutor/lessons/${l.id}`}>
                        <b>{scheduleStamp(new Date(l.start), timeZone).time} · {l.studentName}</b>
                        <span>{l.kind === 'intro' ? 'Знакомство' : l.subject}{l.status === 'pending' ? ' · ждёт ответа' : ''}</span>
                      </Link>
                    ))}
                    {/* часы работы видны и в день с уроками: так понятно, есть ли ещё свободное время */}
                    {(items.length === 0 || Boolean(hours?.length)) && <span className="trk-tt-empty">{hours === undefined ? 'Записей нет' : hours.length ? `Часы работы: ${hours.map((h) => `${h.from}–${h.to}`).join(', ')}` : 'Выходной'}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </QueryView>
      </Card>
    </div>
  );
}

// Keep the draft and pending request alive while the tutor checks other schedule tabs.
function useWeekDraft(onSaved: (week: WeekSchedule) => void) {
  const toast = useToast();
  const [draft, setDraft] = useState<WeekSchedule | null>(null);
  const save = useMutation((value: WeekSchedule) => api.saveWeek(value), 'Не удалось подтвердить сохранение расписания. Проверьте соединение и попробуйте ещё раз.');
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
    <Card className="ms-week-card">
      <div className="trk-form">
        <div className="msw-intro">
          <h2 className="trk-cardtitle">Рабочие часы недели</h2>
          <p>Повторяются каждую неделю. Для разовых изменений откройте «Даты».</p>
        </div>
        <WeekEditor value={draft} onChange={setDraft} showError workbench />
        {dirty && !problem && <ScheduleConflicts lessons={conflicts} timeZone={timeZone} />}
        <FormError error={save.error} />
        <div className={dirty ? 'msw-save is-dirty' : 'msw-save'}>
          <output className="muted">{save.pending ? 'Сохраняем…' : dirty ? 'Есть несохранённые изменения' : 'Изменений нет'}</output>
          <div className="trk-actions">
          <Button size="lg" onClick={submit} disabled={!dirty || Boolean(problem)} loading={save.pending}>Сохранить расписание</Button>
          {dirty && <Button size="lg" variant="fill" onClick={reset} disabled={save.pending}>Сбросить изменения</Button>}
          </div>
        </div>
      </div>
    </Card>
  );
}

function DatesPanel({ week, exceptions, upcoming, timeZone, onChanged }: { week: WeekSchedule; exceptions: ScheduleException[]; upcoming: Lesson[]; timeZone: string; onChanged: (date: string, items: ScheduleException[]) => void }) {
  const [date, setDate] = useState<string | null>(null);
  // При возврате до ответа нужен тот же редактор с блокировкой повторной отправки.
  const [saving, setSaving] = useState<string[]>([]);
  const editors = date && !saving.includes(date) ? [...saving, date] : saving;
  const byDate = new Map(exceptions.map((x) => [x.date, x]));
  const regular = new Set(week.days.filter((d) => d.intervals.length).map((d) => d.weekday));
  const markOf = (key: string): DayMark | undefined => {
    const x = byDate.get(key);
    if (x) return x.kind === 'off' ? 'off' : 'extra';
    return regular.has(weekdayOf(key)) ? 'regular' : undefined;
  };
  return (
    <div className="trk-account ms-dates-layout">
      <Card className="ms-month-card">
        <MonthCalendar todayKey={scheduleStamp(new Date(), timeZone).date} value={date} onChange={setDate} markOf={markOf} />
      </Card>
      <Card className="ms-day-panel">
        {editors.map((key) => (
          <Activity key={key} mode={key === date ? 'visible' : 'hidden'}>
            <DayPanel date={key} week={week} exception={byDate.get(key)} upcoming={upcoming} timeZone={timeZone} onChanged={onChanged}
              onSaving={(pending) => setSaving((days) => pending ? [...days, key] : days.filter((d) => d !== key))} />
          </Activity>
        ))}
        {!date && <div className="trk-form"><CardTitle>Выберите дату</CardTitle><p className="cap">Нажмите на день в календаре: можно сделать его выходным, добавить или заменить рабочие часы.</p></div>}
      </Card>
    </div>
  );
}

function DayPanel({ date, week, exception, upcoming, timeZone, onChanged, onSaving }: { date: string; onSaving: (pending: boolean) => void; week: WeekSchedule; exception: ScheduleException | undefined; upcoming: Lesson[]; timeZone: string; onChanged: (date: string, items: ScheduleException[]) => void }) {
  const toast = useToast();
  const initialKind: DayKind = exception?.kind ?? 'normal';
  const [kind, setKind] = useState<DayKind>(initialKind);
  const [windows, setWindows] = useState<{ from: string; to: string }[]>(exception?.intervals.length ? exception.intervals : [{ from: '10:00', to: '14:00' }]);
  const errorId = useId();
  const group = useRef<HTMLDivElement>(null);
  const save = useMutation((item: ScheduleException | null) => item ? api.saveException(item) : api.deleteException(date), 'Не удалось подтвердить сохранение расписания на эту дату. Проверьте соединение и попробуйте ещё раз.');
  const usual = week.days.find((d) => d.weekday === weekdayOf(date))?.intervals ?? [];
  const customHours = kind === 'extra' || kind === 'replace';
  const { sorted, issue } = checkIntervals(customHours ? windows : []);
  const saved = checkIntervals(exception?.intervals ?? []).sorted;
  const changed = kind !== initialKind || (customHours && (sorted.length !== saved.length ||
    sorted.some((w, i) => w.from !== saved[i].from || w.to !== saved[i].to)));
  const invalid = (window: typeof windows[number], bound: 'from' | 'to') =>
    issue?.interval === window && issue.bound === bound ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};
  const pendingHours = effectiveHours(usual, kind === 'normal' ? undefined : { date, kind, intervals: customHours ? windows : [] });
  const conflicts = upcoming.filter((lesson) =>
    scheduleStamp(new Date(lesson.start), timeZone).date === date && !lessonFits(lesson, timeZone, pendingHours));

  const title = new Date(`${date}T12:00:00Z`).toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const usualText = usual.length ? usual.map((i) => `${i.from}–${i.to}`).join(', ') : 'нет времени';

  const apply = async () => {
    if (!changed || issue || save.pending) return;
    const item: ScheduleException | null = kind === 'normal' ? null : { date, kind, intervals: customHours ? sorted : [] };
    onSaving(true);
    const done = await save.run(item);
    onSaving(false);
    if (done) { toast(kind === 'normal' ? 'День снова по расписанию' : 'Сохранено'); onChanged(date, done); }
  };

  return (
    <div className="trk-form">
      <CardTitle>{title.charAt(0).toUpperCase() + title.slice(1)}</CardTitle>
      <p className="cap">По расписанию в этот день: {usualText}.</p>
      <fieldset className="trk-form trk-fieldset" disabled={save.pending}>
        <OptionChips options={DAY_KINDS} value={kind} onChange={setKind} />
        {customHours && (
          <div ref={group} className="trk-form trk-day-windows">
            {windows.map((w, i) => (
              <div className="trk-two trk-window" data-time-row="" key={i}>
                <SelectField label="С" {...invalid(w, 'from')} value={w.from} onChange={(e) => setWindows(windows.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} options={hourOptions(w.from)} />
                <SelectField label="До" {...invalid(w, 'to')} value={w.to} onChange={(e) => setWindows(windows.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} options={hourOptions(w.to)} />
                {windows.length > 1 && <IconButton icon="x" label={`Убрать окошко ${i + 1}`} onClick={() => {
                  setWindows(windows.filter((_, j) => j !== i));
                  focusAfterIntervalRemoval(group.current, i);
                }} />}
                {issue?.interval === w && <span id={errorId} role="alert" className="trk-error">Окошко {i + 1}: {issue.message}</span>}
              </div>
            ))}
            <IntervalActions label="Добавить окошко" intervals={windows} onAdd={(range) => setWindows(checkIntervals([...windows, range]).sorted)} />
          </div>
        )}
      </fieldset>
      {!issue && <>
        <p className="cap"><b>После изменения:</b> {pendingHours.length ? pendingHours.map((i) => `${i.from}–${i.to}`).join(', ') : 'выходной'}.</p>
        <ScheduleConflicts lessons={conflicts} timeZone={timeZone} />
      </>}
      <FormError error={save.error} />
      <Button size="lg" block onClick={apply} disabled={!changed || Boolean(issue)} loading={save.pending}>Сохранить</Button>
    </div>
  );
}


function ScheduleConflicts({ lessons, timeZone }: { lessons: Lesson[]; timeZone: string }) {
  if (!lessons.length) return null;
  return (
    <div className="trk-form ms-conflicts" aria-live="polite">
      <b>Записи вне новых рабочих часов</b>
      <p className="cap">Сохранение часов не отменяет эти занятия. Откройте запись, чтобы предложить перенос.</p>
      <ul>{lessons.map((lesson) => {
        const { date, time } = scheduleStamp(new Date(lesson.start), timeZone);
        return <li key={lesson.id}><Link to={`/tutor/lessons/${lesson.id}`}>{new Date(`${date}T12:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })}, {time}: {lesson.studentName}</Link></li>;
      })}</ul>
    </div>
  );
}
