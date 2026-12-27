import { Activity, useId, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import {useNow} from '../../lib/useNow';
import type { Lesson, ScheduleException, WeekSchedule } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { DEFAULT_SCHEDULE_TIME_ZONE, effectiveHours, hoursOn, lessonFits, scheduleStamp, weekdayOf } from '../../lib/schedule-window';
import { Button, Card, CardTitle, FormError, Icon, IconButton, LoadingList, MonthCalendar, Note, OptionChips, PageHeader, QueryView, SelectField, Tabs, WeekEditor, checkIntervals, hourOptions, weekProblem, useToast, type DayMark } from '../../ui';

import './schedule-layout.css';
import './schedule-workbench.css';
import './schedule-drafts.css';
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
  const fromLesson = location.state?.fromLesson;
  const bookedOnly = params.get('booked')==='1';
  const setBookedOnly=(enabled:boolean)=>{const query=new URLSearchParams(params);if(enabled)query.set('booked','1');else query.delete('booked');setParams(query,{replace:true,preventScrollReset:true,state:location.state});};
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
  const [unconfirmedDates,setUnconfirmedDates]=useState<string[]>([]);
  const datePending=(date:string,pending:boolean)=>setUnconfirmedDates(current=>pending ? current.includes(date)?current:[...current,date] : current.includes(date)?current.filter(item=>item!==date):current);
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
      <PageHeader title="Расписание" back={typeof fromLesson === 'string' && /^[a-zA-Z0-9_-]+$/.test(fromLesson) ? {to:'/tutor/lessons/'+encodeURIComponent(fromLesson),label:'К уроку'} : undefined} lead={<span className="sm trk-tz"><Icon name="globe" />{timeZone === DEFAULT_SCHEDULE_TIME_ZONE ? 'Время по МСК' : timeZone}</span>} />
      <Tabs<Mode> items={[{ value: 'bookings', label: 'Записи' }, { value: 'week', label: 'Неделя' }, { value: 'dates', label: 'Даты' }]} value={mode} onChange={setMode} />
      {mode === 'bookings' && <BookingsPanel week={week} exceptions={exceptions} lessons={lessons} timeZone={timeZone} bookedOnly={bookedOnly} setBookedOnly={setBookedOnly} weekUnconfirmed={editor.save.pending || editor.verify.pending || !!editor.checkAttempt} unconfirmedDates={unconfirmedDates} />}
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
                    {(upcoming) => <DatesPanel week={saved} exceptions={changes} upcoming={upcoming} timeZone={timeZone} onChanged={daySaved} onPendingDate={datePending} />}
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
function BookingsPanel({ week, exceptions, lessons, timeZone, weekUnconfirmed, unconfirmedDates, bookedOnly, setBookedOnly }: { week: ReturnType<typeof useQuery<WeekSchedule>>; exceptions: ReturnType<typeof useQuery<ScheduleException[]>>; lessons: ReturnType<typeof useQuery<Lesson[]>>; timeZone: string; weekUnconfirmed:boolean; unconfirmedDates:string[]; bookedOnly:boolean; setBookedOnly:(enabled:boolean)=>void }) {
  const hoursKnown = Boolean(!weekUnconfirmed && week.data && exceptions.data && !week.loading && !exceptions.loading && !week.error && !exceptions.error);
  const failedHours = [week, exceptions].filter(query => query.error);
  const retryable = failedHours.filter(query => query.status !== 401 && query.status !== 403);
  const retryHours = () => retryable.forEach(query => query.reload());
  const now=useNow();
  const today = Date.parse(`${scheduleStamp(new Date(now), timeZone).date}T12:00:00Z`);
  const days = Array.from({ length: 14 }, (_, i) => new Date(today + i * 86_400_000));
  const active = (lessons.data ?? []).filter((l) => ['pending', 'confirmed'].includes(l.status));
  const scheduledDays = new Set(active.map(l=>scheduleStamp(new Date(l.start),timeZone).date));
  const hasBookings = days.some(d=>scheduledDays.has(d.toISOString().slice(0,10)));
  const dateUnconfirmed=days.some(day=>unconfirmedDates.includes(day.toISOString().slice(0,10)));
  return (
    <div className="trk-form">
      {failedHours.length > 0 ? <Note tone="bad" action={retryable.length > 0 ? <Button variant="line" size="s" aria-label="Повторить загрузку часов" onClick={retryHours}>Повторить</Button> : undefined}>
        {retryable.length ? 'Не удалось загрузить рабочие часы.' : 'Рабочие часы недоступны.'}
      </Note> : weekUnconfirmed ? <output className="sm muted">Сохранение рабочих часов недели не подтверждено.</output> : dateUnconfirmed ? <output className="sm muted">Сохранение часов отдельных дат не подтверждено.</output> : !hoursKnown && <output className="sm muted">Загружаем рабочие часы…</output>}
      <Card pad="sm" className="ms-book-card">
      <QueryView query={lessons} loading={<LoadingList rows={4} height={64} />}>
        {() => (
          <div className="trk-timetable" aria-label="Записи на ближайшие две недели">
            <div className="p-schedule-overview"><b>Ближайшие 14 дней</b><span className="muted sm">Записей: {active.filter(l=>days.some(d=>d.toISOString().slice(0,10)===scheduleStamp(new Date(l.start),timeZone).date)).length}</span></div>
            {(hasBookings || bookedOnly) && <div className="p-schedule-filter"><Button variant="line" size="s" aria-pressed={bookedOnly} onClick={()=>setBookedOnly(!bookedOnly)}>Только с уроками</Button></div>}
            {bookedOnly && !hasBookings && <p className="muted">На эти две недели уроков нет.</p>}
            {days.map((d, i) => {
              const key = d.toISOString().slice(0, 10);
              if (bookedOnly && !scheduledDays.has(key)) return null;
              const items = active.filter((l) => scheduleStamp(new Date(l.start), timeZone).date === key).sort((a, b) => a.start.localeCompare(b.start));
              const exception = exceptions.data?.find((x) => x.date === key);
              const hours = hoursKnown && !unconfirmedDates.includes(key) && week.data ? hoursOn(week.data, key, exception) : undefined;
              const label = i === 0 ? 'Сегодня' : i === 1 ? 'Завтра' : d.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
              return (
                <div className={`trk-tt-row${i === 0 ? ' today' : ''}${items.length===0?' is-empty':''}`} key={key} aria-current={i === 0 ? 'date' : undefined}>
                  <div className="trk-tt-day"><b>{label}</b>{i < 2 && <span>{d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })}</span>}</div>
                  <div className="trk-tt-items">
                    {items.map((l) => (
                      <Link key={l.id} className={`trk-tt-item ${l.status}`} to={`/tutor/lessons/${encodeURIComponent(l.id)}`} state={{from:bookedOnly?"/tutor/schedule?booked=1":"/tutor/schedule"}}>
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

// Keep the draft, pending write and read-only confirmation alive while the
// tutor checks other schedule tabs. A later edit is not the submitted version.
function sameWeek(left:WeekSchedule,right:WeekSchedule) {
  return left.days.length===right.days.length && left.days.every(day=>{
    const other=right.days.find(item=>item.weekday===day.weekday);
    return !!other && matchingWindows(day.intervals,other.intervals);
  });
}
function useWeekDraft(onSaved: (week: WeekSchedule) => void) {
  const toast = useToast();
  const [draft, setDraft] = useState<WeekSchedule | null>(null);
  const [checkAttempt,setCheckAttempt]=useState<WeekSchedule|null>(null);
  const readWeek=async(value:WeekSchedule)=>{
    try { return await api.getWeek(); }
    catch(error) { setCheckAttempt(value); throw error; }
  };
  const save = useMutation(async(value: WeekSchedule) => {
    try { return await api.saveWeek(value); }
    catch(error) {
      if (scheduleAccessDenied(error)) { setCheckAttempt(value); throw error; }
      if (!uncertainScheduleWrite(error)) throw error;
      const actual=await readWeek(value);
      if (sameWeek(actual,value)) return actual;
      onSaved(actual);
      throw new ApiError('Расписание пока не сохранено. Повторите сохранение расписания.',0);
    }
  }, 'Не удалось подтвердить сохранение расписания. Проверьте соединение и попробуйте ещё раз.');
  const verify=useMutation(readWeek);
  const adopt=(done:WeekSchedule,submitted:WeekSchedule)=>{
    onSaved(done);setCheckAttempt(null);save.reset();verify.reset();
    // Adopt the server's normalized week unless the tutor edited it again during the request.
    setDraft(current=>current===submitted ? null : current);
    toast('Расписание сохранено');
  };
  const submit = async () => {
    if (!draft || weekProblem(draft) || checkAttempt || save.pending || verify.pending) return;
    const submitted=draft;
    const done = await save.run(submitted);
    if (done) adopt(done,submitted);
  };
  const verifySave=async()=>{
    if (!checkAttempt || verify.pending || save.pending) return;
    const submitted=checkAttempt;
    const actual=await verify.run(submitted);
    if (!actual) return;
    if (sameWeek(actual,submitted)) adopt(actual,submitted);
    else { onSaved(actual);setCheckAttempt(null);save.reset();verify.reset();toast('Расписание пока не сохранено','info'); }
  };
  const reset = () => { if (!checkAttempt && !save.pending && !verify.pending) { setDraft(null); save.reset(); } };
  return { draft, setDraft, save, verify, checkAttempt, verifySave, submit, reset };
}

function WeekPanel({ saved, exceptions, upcoming, timeZone, editor }: { saved: WeekSchedule; exceptions: ScheduleException[]; upcoming: Lesson[]; timeZone: string; editor: ReturnType<typeof useWeekDraft> }) {
  const { setDraft, save, verify, checkAttempt, verifySave, submit, reset } = editor;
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
        {checkAttempt ? <Note tone="bad">Не удалось подтвердить сохранение расписания.{verify.error?' Повторите проверку позже.':''}</Note> : <FormError error={save.error} />}
        <div className={dirty ? 'msw-save is-dirty' : 'msw-save'}>
          {!checkAttempt && <output className="muted">{save.pending ? 'Сохраняем…' : dirty ? 'Есть несохранённые изменения' : 'Изменений нет'}</output>}
          <div className="trk-actions">
          {checkAttempt ? <Button size="lg" onClick={verifySave} loading={verify.pending||save.pending}>Проверить сохранение</Button> : <>
            <Button size="lg" onClick={submit} disabled={!dirty || Boolean(problem)} loading={save.pending}>Сохранить расписание</Button>
            {dirty && <Button size="lg" variant="fill" onClick={reset} disabled={save.pending}>Сбросить изменения</Button>}
          </>}
          </div>
        </div>
      </div>
    </Card>
  );
}

type DayDraft = { kind: DayKind; windows: ScheduleException['intervals'] };
type DateEdit = { draft?: DayDraft; busy?: boolean; checking?: boolean; error?: string };
const fromException = (exception?: ScheduleException): DayDraft => ({
  kind:exception?.kind ?? 'normal', windows:exception?.intervals.length ? exception.intervals : [{ from:'10:00', to:'14:00' }],
});
const customKind = (kind: DayKind) => kind==='extra' || kind==='replace';
function matchingWindows(a: ScheduleException['intervals'], b: ScheduleException['intervals']) {
  const left=checkIntervals(a).sorted, right=checkIntervals(b).sorted;
  return left.length===right.length && left.every((item,i)=>item.from===right[i].from && item.to===right[i].to);
}
function changedDay(draft: DayDraft, original?: ScheduleException) {
  return draft.kind!==(original?.kind ?? 'normal') || (customKind(draft.kind) && !matchingWindows(draft.windows, original?.intervals ?? []));
}
function exceptionFor(date: string, draft: DayDraft): ScheduleException | null {
  return draft.kind==='normal' ? null : {date,kind:draft.kind,intervals:customKind(draft.kind)?checkIntervals(draft.windows).sorted:[]};
}
function matchesException(sent: ScheduleException | null, actual?: ScheduleException) {
  return sent===null ? !actual : !!actual && sent.kind===actual.kind && matchingWindows(sent.intervals,actual.intervals);
}
const uncertainScheduleWrite = (error: unknown) => !(error instanceof ApiError) || error.status===0 || error.status===408 || error.status>=500;
const scheduleAccessDenied = (error: unknown) => error instanceof ApiError && [401,403,404].includes(error.status);
const scheduleError = (error: unknown) => error instanceof ApiError ? error.message : 'Не удалось сохранить рабочие часы.';

function DatesPanel({ week, exceptions, upcoming, timeZone, onChanged, onPendingDate }: { week: WeekSchedule; exceptions: ScheduleException[]; upcoming: Lesson[]; timeZone: string; onChanged: (date: string, items: ScheduleException[]) => void; onPendingDate:(date:string,pending:boolean)=>void }) {
  const now=useNow();
  const todayKey=scheduleStamp(new Date(now), timeZone).date;
  const toast=useToast();
  const [date, setDate] = useState<string | null>(null);
  // Data belongs to the date, not to the visible editor. Switching dates,
  // months or schedule tabs cannot discard unfinished work or its response.
  const [edits,setEdits] = useState<Record<string,DateEdit>>({});
  const busyDates=useRef(new Set<string>());
  const byDate = new Map(exceptions.map((x) => [x.date, x]));
  const regular = new Set(week.days.filter((d) => d.intervals.length).map((d) => d.weekday));
  const update = (key: string, patch: Partial<DateEdit>) => setEdits(current => {
    const entry={...current[key],...patch}; const next={...current};
    if (!entry.draft && !entry.busy && !entry.checking && !entry.error) delete next[key]; else next[key]=entry;
    return next;
  });
  const updateDraft=(key: string, draft: DayDraft) => update(key,{draft:changedDay(draft,byDate.get(key))?draft:undefined,error:undefined});
  const markOf = (key: string): DayMark | undefined => {
    const x = byDate.get(key);
    if (x) return x.kind === 'off' ? 'off' : 'extra';
    return regular.has(weekdayOf(key)) ? 'regular' : undefined;
  };
  const hasDraft=(key: string) => !!(edits[key]?.draft || edits[key]?.busy || edits[key]?.checking);
  const hasDrafts=Object.keys(edits).some(key=>key>=todayKey&&hasDraft(key));
  const readAfterUncertain=(key: string, error: unknown) => update(key,{checking:true,error:scheduleAccessDenied(error)
    ? 'Рабочие часы недоступны. Проверьте сохранение позже.' : 'Не удалось подтвердить сохранение этой даты.'});
  const saveDate = async (key: string, draft: DayDraft, checkOnly = false) => {
    // Re-check at click time; a new write for a date that just passed
    // must not be sent. A read-only recovery of an uncertain save is allowed.
    if (!checkOnly && key < scheduleStamp(new Date(),timeZone).date) return;
    if (busyDates.current.has(key) || (!checkOnly && (!changedDay(draft,byDate.get(key)) || (customKind(draft.kind) && checkIntervals(draft.windows).issue)))) return;
    const sent=exceptionFor(key,draft);
    busyDates.current.add(key); update(key,{busy:true,error:undefined}); onPendingDate(key,true);
    let actual:ScheduleException[], unresolved=false;
    try {
      if (checkOnly) {
        try { actual=await api.listExceptions(); }
        catch(error) { unresolved=true; readAfterUncertain(key,error); return; }
      } else {
        try { actual=sent ? await api.saveException(sent) : await api.deleteException(key); }
        catch(error) {
          if (scheduleAccessDenied(error)) { unresolved=true; readAfterUncertain(key,error); return; }
          if (!uncertainScheduleWrite(error)) throw error;
          // A lost response is not a failed save. Check the actual date;
          // the read-only verification never changes a second date or resends a PUT.
          try { actual=await api.listExceptions(); }
          catch(readError) { unresolved=true; readAfterUncertain(key,readError); return; }
        }
      }
      onChanged(key,actual);
      if (matchesException(sent,actual.find(item=>item.date===key))) {
        update(key,{draft:undefined,checking:false,error:undefined});
        toast(sent===null?'День снова по расписанию':'Сохранено');
      } else update(key,{checking:false,error:'Часы пока не сохранены. Повторите сохранение.'});
    } catch(error) { update(key,{checking:false,error:scheduleError(error)}); }
    finally { busyDates.current.delete(key); update(key,{busy:false}); if(!unresolved)onPendingDate(key,false); }
  };
  const edit = date ? edits[date] : undefined;
  const draft = date ? edit?.draft ?? fromException(byDate.get(date)) : undefined;
  return (
    <div className="trk-account ms-dates-layout">
      <Card className="ms-month-card">
        <MonthCalendar todayKey={todayKey} value={date && date>=todayKey ? date : null} onChange={setDate} markOf={markOf} draftOf={hasDraft} hasDrafts={hasDrafts} />
      </Card>
      <Card className="ms-day-panel">
        {date && draft ? <DayPanel key={date} date={date} week={week} exception={byDate.get(date)} upcoming={upcoming} timeZone={timeZone}
          draft={draft} expired={date<todayKey} busy={Boolean(edit?.busy)} checking={Boolean(edit?.checking)} error={edit?.error}
          onDraftChange={value=>updateDraft(date,value)} onSave={()=>void saveDate(date,draft,Boolean(edit?.checking))}
          onReset={()=>{ if (!busyDates.current.has(date) && !edit?.checking) update(date,{draft:undefined,error:undefined}); }} />
          : <div className="trk-form"><CardTitle>Выберите дату</CardTitle><p className="cap">Можно добавить часы или сделать день выходным.</p></div>}
      </Card>
    </div>
  );
}

function DayPanel({ date, week, exception, upcoming, timeZone, draft, expired, busy, checking, error, onDraftChange, onSave, onReset }: {
  date:string; week:WeekSchedule; exception?:ScheduleException; upcoming:Lesson[]; timeZone:string;
  draft:DayDraft; expired:boolean; busy:boolean; checking:boolean; error?:string; onDraftChange:(draft:DayDraft)=>void; onSave:()=>void; onReset:()=>void;
}) {
  const {kind,windows}=draft;
  const setKind=(next:DayKind)=>onDraftChange({...draft,kind:next});
  const setWindows=(next:DayDraft['windows'])=>onDraftChange({...draft,windows:next});
  const errorId = useId();
  const group = useRef<HTMLDivElement>(null);
  const usual = week.days.find((d) => d.weekday === weekdayOf(date))?.intervals ?? [];
  const customHours = customKind(kind);
  const { issue } = checkIntervals(customHours ? windows : []);
  const changed=changedDay(draft,exception);
  const invalid = (window: typeof windows[number], bound: 'from' | 'to') =>
    issue?.interval === window && issue.bound === bound ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};
  const pendingHours = effectiveHours(usual, exceptionFor(date,draft) ?? undefined);
  const savedHours=effectiveHours(usual,exception);
  const conflicts = upcoming.filter((lesson) =>
    scheduleStamp(new Date(lesson.start), timeZone).date === date && !lessonFits(lesson, timeZone, pendingHours));
  const newlyOutside=conflicts.filter(lesson=>lessonFits(lesson,timeZone,savedHours));
  const title = new Date(`${date}T12:00:00Z`).toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const usualText = usual.length ? usual.map((i) => `${i.from}–${i.to}`).join(', ') : 'нет времени';

  return (
    <div className="trk-form">
      <CardTitle>{title.charAt(0).toUpperCase() + title.slice(1)}</CardTitle>
      <p className="cap">По расписанию: {usualText}.</p>
      {expired && <Note tone="plain">Дата уже прошла. {changed&&!checking&&!busy?'Изменения не сохранены. ':''}Выберите другую дату.</Note>}
      <fieldset className="trk-form trk-fieldset" disabled={expired || busy || checking}>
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
      {changed && !issue && <>
        <p className="cap"><b>После изменения:</b> {pendingHours.length ? pendingHours.map((i) => `${i.from}–${i.to}`).join(', ') : 'выходной'}.</p>
      </>}
      {!issue && <ScheduleConflicts lessons={changed ? newlyOutside : conflicts} timeZone={timeZone} saved={!changed} />}
      {checking ? <Note tone="bad">{error ?? 'Не удалось подтвердить сохранение этой даты.'}</Note> : <FormError error={error} />}
      <div className="ms-day-actions">
        <Button size="lg" block onClick={onSave} disabled={!checking && (expired || !changed || Boolean(issue))} loading={busy}>{checking?'Проверить сохранение':'Сохранить'}</Button>
        {changed && !checking && <Button size="lg" block variant="fill" onClick={onReset} disabled={busy}>Сбросить изменения</Button>}
      </div>
    </div>
  );
}


function ScheduleConflicts({ lessons, timeZone, saved=false }: { lessons: Lesson[]; timeZone: string; saved?:boolean }) {
  if (!lessons.length) return null;
  return (
    <div className="trk-form ms-conflicts" aria-live="polite">
      <b>Записи вне новых рабочих часов</b>
      <p className="cap">{saved?'Эти занятия остаются действующими вне рабочих часов.':'Сохранение часов не отменяет эти занятия.'} Откройте запись, чтобы предложить перенос.</p>
      <ul>{lessons.map((lesson) => {
        const { date, time } = scheduleStamp(new Date(lesson.start), timeZone);
        return <li key={lesson.id}><Link to={`/tutor/lessons/${lesson.id}`}>{new Date(`${date}T12:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })}, {time}: {lesson.studentName}</Link></li>;
      })}</ul>
    </div>
  );
}
