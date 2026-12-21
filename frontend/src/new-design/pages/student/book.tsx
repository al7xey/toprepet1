import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, LESSON_MINUTES, type Tutor } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { studentLessonOverlap } from '../../lib/lesson-overlap';
import type { TutorBookingState } from '../../lib/catalog-return';
import { minutes, rub, bookingWhenLabel } from '../../lib/format';
import { Button, Card, Checkbox, EmptyState, FormError, Icon, Note, PageHeader, QueryView, Rows, Section, SelectField, Skeleton, SlotPicker, TutorCard } from '../../ui';
import './student.css';
import './booking-glass.css';

/** Запись на урок или бесплатное знакомство: проверить сводку и подтвердить. */
export default function BookPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const origin = (useLocation().state as TutorBookingState | null)?.profileOrigin;
  const profileState = { ...origin, afterBooking: true };
  // The public preview is not a quote: its durations and introductory offer may be stale.
  const tutor = useQuery(`tutor-${id}`, () => api.getTutor(id));
  const intro = params.get('kind') === 'intro';
  const unavailableIntro = Boolean(intro && tutor.data && !tutor.data.introMinutes);
  const title = intro ? 'Запись на знакомство' : 'Запись на урок';
  const missingTutor = !tutor.data && (tutor.status === 403 || tutor.status === 404);
  const profilePath = `/teachers/${id}/?${new URLSearchParams({ subject: params.get('subject') ?? '' })}`;
  return (
    <AppLayout role="student">
      {/* The unavailable offer already has a return action in its own notice. */}
      {(!tutor.data || unavailableIntro) && <PageHeader title={title} />}
      {missingTutor ? <div className="p-book-unavailable" role="alert">
        <EmptyState icon="cal" title="Запись недоступна" text={tutor.error}
          actions={<Button to="/teachers" variant="fill">К репетиторам</Button>} />
      </div> : <QueryView query={tutor} loading={<div className="p-book-loading" aria-busy="true">
        <output className="trk-sr">Загружаем запись</output>
        <Card><Skeleton height={90} radius={22} /><Skeleton height={210} radius={24} /></Card>
        <Card><Skeleton height={140} radius={24} /></Card>
      </div>} empty={() => unavailableIntro ? (
        <div className="p-book-unavailable"><EmptyState icon="cal" title="Знакомство недоступно"
          text="Репетитор больше не предлагает бесплатное знакомство."
          actions={<Button to={profilePath} state={profileState} size="lg">К анкете</Button>} />
        </div>
      ) : null}>
        {(t) => <BookForm key={id} tutor={t} refreshTutor={tutor.reload} profileState={profileState} tutorRefreshing={tutor.loading || !!tutor.error} />}
      </QueryView>}
    </AppLayout>
  );
}

function BookForm({ tutor, refreshTutor, tutorRefreshing, profileState }: { tutor: Tutor; profileState?: TutorBookingState['profileOrigin']; refreshTutor: () => void; tutorRefreshing: boolean }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const wantIntro = params.get('kind') === 'intro';
  const kind: 'intro' | 'regular' = wantIntro ? 'intro' : 'regular';
  const requestId = params.get('request') ?? undefined;
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const responses = useQuery(requestId ? 'booking-response-' + requestId : null, async () => {
    const [request, replies] = await Promise.all([api.getRequest(requestId!), api.listResponses(requestId!)]);
    return { request, response: replies.find((r) => r.tutorId === tutor.id && ['accepted', 'sent'].includes(r.status)) };
  });
  const requested = responses.loading || responses.error ? undefined : responses.data?.request;
  const response = requested?.status === 'open' ? responses.data?.response : undefined;
  const missingRequest = responses.status === 403 || responses.status === 404;
  const requestError = Boolean(requestId && responses.error && !missingRequest);
  const requestUnavailable = Boolean(requestId && !responses.loading && (missingRequest || (requested && !response)));
  const requestNotice = useRef<HTMLDivElement>(null);
  const quote = useRef<HTMLDivElement>(null);
  const restoreQuote = useRef(false);
  useEffect(() => {
    if (!restoreQuote.current || responses.loading) return;
    restoreQuote.current = false;
    const active = document.activeElement;
    if (active && active !== document.body && !requestNotice.current?.contains(active)) return;
    const target = requestError || requestUnavailable ? requestNotice.current : quote.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [responses.loading, requestError, requestUnavailable]);
  const retryResponse = () => {
    restoreQuote.current = true;
    responses.reload();
  };
  const allowedSubjects = requestId
    ? requested?.customSubject ? tutor.subjects
      : tutor.subjects.filter((name) => (requested?.subjects?.length ? requested.subjects : [requested?.subject ?? '']).some((s) => s.startsWith(name)))
    : tutor.subjects;
  const linkedStart = params.get('start');
  const [start, setStart] = useState<string | null>(() => linkedStart && Number.isFinite(Date.parse(linkedStart)) ? linkedStart : null);
  const [calendarOpened, setCalendarOpened] = useState(false);
  const focusCalendar = useRef(false);
  const calendar = useRef<HTMLElement>(null);
  const [slotConflict, setSlotConflict] = useState<{ start: string; message: string } | null>(null);
  const conflictNotice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!slotConflict) return;
    conflictNotice.current?.focus({ preventScroll: true });
    conflictNotice.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [slotConflict]);
  const [subjectChoice, setSubject] = useState<string | null>(null);
  const preferredSubject = subjectChoice ?? params.get('subject') ?? '';
  const subject = allowedSubjects.includes(preferredSubject)
    ? preferredSubject : !requestId || allowedSubjects.length === 1 ? allowedSubjects[0] ?? '' : '';
  const [agree, setAgree] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const validationId = useId();
  const slotError = useRef<HTMLSpanElement>(null);
  const rulesField = useRef<HTMLDivElement>(null);
  const overlapField = useRef<HTMLDivElement>(null);
  const [focusRequest, setFocusRequest] = useState<{ field: 'subject' | 'start' | 'overlap' | 'agree' } | null>(null);
  useEffect(() => {
    if (!focusRequest) return;
    const target = {
      subject: () => document.getElementById(validationId + '-subject'),
      start: () => slotError.current ?? conflictNotice.current,
      overlap: () => overlapField.current?.querySelector('input'),
      agree: () => rulesField.current?.querySelector('input'),
    }[focusRequest.field]();
    target?.focus({ preventScroll: true });
    (target?.closest('.trk-check, .trk-field') ?? target)?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [focusRequest, validationId]);
  const durations = tutor.durations?.length ? tutor.durations : [LESSON_MINUTES];
  const [chosenDuration, setRegularDuration] = useState(LESSON_MINUTES);
  const regularDuration = durations.includes(chosenDuration) ? chosenDuration : durations[0];
  const duration = kind === 'intro' ? tutor.introMinutes : regularDuration;
  const from = useMemo(() => new Date().toISOString(), []);
  const slots = useQuery(`slots-${tutor.id}-${duration}`, () => api.getTutorSlots(tutor.id, from, 14, duration));
  const noSlots = !slots.loading && !slots.error && slots.data?.every((slot) => !slot.available) === true;
  const selectedStart = start && Date.parse(start) > Date.now() ? slots.data?.find((slot) => slot.available && Date.parse(slot.start) === Date.parse(start))?.start : null;
  const when = !start ? 'Время не выбрано'
    : slots.loading ? 'Проверяем выбранное время…'
    : slots.error ? 'Не удалось проверить время'
    : selectedStart ? bookingWhenLabel(selectedStart)
    : 'Время недоступно';
  const upcoming = useQuery('booking-upcoming', () => api.listLessons('upcoming'));
  const [overlapKey, setOverlapKey] = useState<string | null>(null);
  const [serverOverlap, setServerOverlap] = useState<string | null>(null);
  const slotKey = selectedStart ? `${selectedStart}|${duration}` : null;
  const hasOverlap = !!slotKey && (serverOverlap === slotKey || studentLessonOverlap(upcoming.data ?? [], selectedStart, duration));
  const book = useMutation(async (input: Parameters<typeof api.createBooking>[0]) => {
    try {
      return await api.createBooking(input);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'price_changed') {
        setAgree(false);
        if (requestId) responses.reload();
        else refreshTutor();
      }
      if (error instanceof ApiError && error.code === 'slot_taken') {
        setCalendarOpened(true);
        setSlotConflict({ start: input.start, message: error.message });
        setStart(null);
        slots.reload();
      }
      if (error instanceof ApiError && error.code === 'student_overlap') {
        setCalendarOpened(true);
        setServerOverlap(slotKey);
        upcoming.reload();
      }
      throw error;
    }
  });
  const chooseStart = (value: string) => {
    setCalendarOpened(true);
    if (slotConflict) {
      setSlotConflict(null);
      book.reset();
    }
    setStart(value);
  };
  const total = kind === 'intro' ? 0 : Math.round((response?.price ?? tutor.studentPrice) * duration / 60);
  const quoteReady = !requestId || !!response;
  const canBookRequest = quoteReady && (!requestId || allowedSubjects.length > 0);
  const problems = { start: !selectedStart, agree: !agree, subject: !subject, overlap: hasOverlap && overlapKey !== slotKey };
  // Only an available slot from the entry link can replace the calendar with a review.
  const compactTime = !calendarOpened && !!linkedStart && linkedStart === start && !!selectedStart &&
    !slots.loading && !slots.error && !slotConflict && !upcoming.loading && !upcoming.error &&
    upcoming.data !== undefined && !hasOverlap && !tutorRefreshing && canBookRequest && !!subject &&
    Number.isFinite(total) && total >= 0;
  useLayoutEffect(() => {
    if (compactTime || !focusCalendar.current) return;
    focusCalendar.current = false;
    calendar.current?.focus({ preventScroll: true });
    calendar.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [compactTime]);
  const editTime = () => {
    focusCalendar.current = true;
    setCalendarOpened(true);
  };

  const submit = async () => {
    setShowErrors(true);
    if (slots.loading || slots.error || book.pending || tutorRefreshing || !canBookRequest) return;
    const field = (['subject', 'start', 'overlap', 'agree'] as const).find((key) => problems[key]);
    if (field) {
      // The submit action sits below the calendar. Show the first problem where it can be fixed.
      setFocusRequest({ field });
      return;
    }
    if (!selectedStart) return;
    const input = { tutorId: tutor.id, kind, start: selectedStart, durationMin: duration, subject, requestId, expectedPrice: total, allowOverlap: !!slotKey && overlapKey === slotKey };
    const signature = JSON.stringify(input);
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: crypto.randomUUID() };
    const lesson = await book.run({ ...input, idempotencyKey: attempt.current.key });
    if (lesson) void navigate(`/book/${tutor.id}/done?lesson=${lesson.id}`, { replace: true });
  };

  const profileLink = { to: `/teachers/${tutor.id}/?${new URLSearchParams({ subject })}`, state: profileState };
  const hasOptions = allowedSubjects.length > 1 || (kind === 'regular' && durations.length > 1);
  return (
    <div className={`trk-book-flow${compactTime ? ' p-book-compact' : ''}`}>
      <PageHeader title={kind === 'intro' ? 'Запись на знакомство' : 'Запись на урок'} back={{ ...profileLink, label: 'К анкете' }} />
      {(!compactTime || hasOptions) && <div className="p-book-choices" onFocusCapture={event => {
        if (calendar.current?.contains(event.target)) setCalendarOpened(true);
      }}>
        {!compactTime && <TutorCard tutor={tutor} compact profileLink={profileLink} />}
        {requestError && <div ref={requestNotice} tabIndex={-1}>
          <Note tone="bad" action={<Button variant="line" size="s" onClick={retryResponse}>Повторить проверку отклика</Button>}>Не удалось проверить отклик. Запись пока недоступна.</Note>
        </div>}
        {requestUnavailable && <div ref={requestNotice} tabIndex={-1}>
          <Note tone="plain" action={<Button variant="line" size="s" to={`/me/requests/${encodeURIComponent(requestId!)}`}>К заявке</Button>}>Отклик больше недоступен для записи.</Note>
        </div>}
        {requestId && response && allowedSubjects.length === 0 && <Note tone="bad">Подходящих предметов в анкете нет. Вернитесь к заявке и выберите другой отклик.</Note>}
        {hasOptions && <Card className="p-book-options">
          {allowedSubjects.length > 1 && <SelectField id={validationId + '-subject'} aria-invalid={showErrors && problems.subject || undefined}
            aria-describedby={showErrors && problems.subject ? validationId + '-subject-err' : undefined}
            label="Предмет" value={subject} onChange={(e) => setSubject(e.target.value)}
            options={[...(requestId ? [{ value: '', label: 'Выберите предмет из заявки' }] : []), ...allowedSubjects]}
            error={showErrors && problems.subject ? 'Выберите предмет' : undefined} />}
          {kind === 'regular' && durations.length > 1 && <SelectField label="Длительность занятия" value={regularDuration} onChange={(e) => {
            setCalendarOpened(true);
            setRegularDuration(Number(e.target.value));
          }} options={durations.map((d) => ({ value: String(d), label: minutes(d) }))} />}
        </Card>}
        {!compactTime && <Section ref={calendar} tabIndex={-1} title="Когда">
          <Card className="p-book-calendar">
            {slotConflict && <div ref={conflictNotice} tabIndex={-1}>
              <Note tone="bad">{noSlots ? 'Выбранное время уже недоступно.' : slotConflict.message}</Note>
            </div>}
            {!noSlots && !slotConflict && !slots.loading && !slots.error && showErrors && problems.start && (
              <span className="trk-error" tabIndex={-1} ref={slotError}>
                {start ? 'Это время больше недоступно. Выберите другое.' : 'Выберите время'}
              </span>
            )}
            <QueryView query={slots}
              loading={<SlotPicker slots={[]} value={start} onChange={chooseStart} days={14} loading />}
              empty={() => noSlots ? <EmptyState
                icon="cal"
                title="Свободного времени на ближайшие дни нет."
                text="На ближайшие 14 дней подходящих окон нет. Договоритесь о другом времени в чате."
                actions={<Button to={`/me/chats/new?tutor=${encodeURIComponent(tutor.id)}`} size="lg" icon="chat" disabled={tutorRefreshing}>Написать репетитору</Button>}
              /> : null}
            >
              {(items) => slotConflict && slots.error ? null : <SlotPicker
                slots={items}
                value={selectedStart ?? null}
                dayHint={slotConflict?.start}
                onChange={chooseStart}
                onDayChange={() => { setCalendarOpened(true); setStart(null); }}
                days={14}
                loading={!!slotConflict && slots.loading}
              />}
            </QueryView>
            {hasOverlap && <Note tone="info">В это время у вас уже есть запись. Если занятия для разных учеников, можно записаться и на это время.
              <div ref={overlapField} className="p-book-overlap-choice">
                <Checkbox checked={overlapKey === slotKey} aria-invalid={showErrors && problems.overlap || undefined}
                  aria-describedby={showErrors && problems.overlap ? validationId + '-overlap-error' : undefined}
                  onChange={(checked) => setOverlapKey(checked ? slotKey : null)}>Всё равно записаться</Checkbox>
                {showErrors && problems.overlap && <span className="trk-error" id={validationId + '-overlap-error'}>Подтвердите совпадающее время или выберите другое</span>}
              </div>
            </Note>}
            {!noSlots && !showErrors && start && !selectedStart && !slots.loading && !slots.error && <div className="p-book-inline-warning"><Icon name="alert" size={18}/><output>Это время больше недоступно. Выберите другое.</output></div>}
          </Card>
        </Section>}
      </div>}
      {!noSlots && <Section title="Итог" className="p-book-review">
        <Card className="trk-summary">
          {compactTime ? <>
            <div className="p-book-compact-person">
              <strong>{tutor.name}</strong>
              <span className="muted">{subject} · {minutes(duration)}</span>
            </div>
            <div className="p-book-compact-slot">
              <div><span className="muted">Когда (МСК)</span><b>{when}</b></div>
              <Button className="p-book-edit-time" variant="line" size="s" onClick={editTime} disabled={book.pending}>Изменить время</Button>
            </div>
          </> : <Rows rows={[
            ['Репетитор', tutor.name],
            ['Предмет', subject],
            ['Когда (МСК)', when],
            ['Длительность', minutes(duration)],
          ]} />}
          <div className="p-student-book-price">
            <div aria-live="polite" aria-atomic="true" className="trk-total" ref={quote} tabIndex={-1}>
              <span>{kind === 'intro' ? 'Стоимость' : 'Стоимость урока'}</span>
              {quoteReady ? <b className="tn trk-price-xl">{kind === 'intro' ? 'Бесплатно' : rub(total)}</b>
                : <span className="muted">{responses.loading ? 'Проверяем цену отклика…' : 'Цена отклика недоступна'}</span>}
            </div>
            {kind === 'regular' && <p className="muted sm">Оплата напрямую репетитору. Согласуйте с ним способ оплаты и условия возврата. TopRepet не списывает деньги за урок.</p>}
          </div>
          {!requestId && <p className="sm">Запись подтвердится сразу. В чате с репетитором появятся детали встречи.</p>}
          <details className="p-student-book-rules sm">
            <summary>Правила отмены и переноса<Icon name="down" /></summary>
            <p>Откройте запись в разделе «Занятия», чтобы отменить урок или предложить перенос.{requestId ? ' Если репетитор не подтвердит запись вовремя, она отменится.' : ''}</p>
          </details>
          <div className={`p-student-book-consent${showErrors && problems.agree ? ' invalid' : ''}`} ref={rulesField}>
            <p className="p-book-rule-summary muted sm" id={validationId + '-rule-summary'}>До согласия второй стороны время урока не меняется.</p>
            <Checkbox checked={agree} aria-invalid={showErrors && problems.agree || undefined}
              aria-describedby={validationId + '-rule-summary' + (showErrors && problems.agree ? ' ' + validationId + '-rules-error' : '')}
              onChange={setAgree}>Согласен(на) с правилами отмены и переноса</Checkbox>
            {showErrors && problems.agree && <span className="trk-error" id={validationId + '-rules-error'}>Подтвердите согласие</span>}
          </div>
          <FormError error={slotConflict ? null : book.error} />
          <Button size="lg" block onClick={submit} disabled={tutorRefreshing || slots.loading || Boolean(slots.error || !canBookRequest)} loading={book.pending}>{kind === 'intro' ? 'Записаться на знакомство' : 'Записаться'}</Button>
        </Card>
      </Section>}
    </div>
  );
}
