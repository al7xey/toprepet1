import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, LESSON_MINUTES, type Tutor } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { studentLessonOverlap } from '../../lib/lesson-overlap';
import type { TutorBookingState } from '../../lib/catalog-return';
import { minutes, lessonFee, bookingWhenLabel } from '../../lib/format';
import { Button, Card, Checkbox, EmptyState, FormError, Icon, MissingRecord, Note, PageHeader, QueryView, Rows, Section, SelectField, Skeleton, SlotPicker, TutorCard } from '../../ui';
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
  const profilePath = bookingProfilePath(id, params.get('subject') ?? '');
  return (
    <AppLayout role="student">
      {/* The unavailable offer already has a return action in its own notice. */}
      {(!tutor.data || unavailableIntro) && <PageHeader title={title} />}
      {missingTutor ? <div className="p-book-unavailable" role="alert">
        <EmptyState icon="cal" title="Запись недоступна" text={tutor.error}
          actions={<Button to={params.has('request')?'/me/requests':'/teachers'} variant="fill">{params.has('request')?'К моим заявкам':'К репетиторам'}</Button>} />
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

function bookingProfilePath(id: string, subject: string, durationMin?: number) {
  const params = new URLSearchParams();
  if (subject) params.set('subject', subject);
  if (durationMin) params.set('durationMin', String(durationMin));
  return `/teachers/${encodeURIComponent(id)}/${params.size ? '?' + params : ''}`;
}

function BookForm({ tutor, refreshTutor, tutorRefreshing, profileState }: { tutor: Tutor; profileState?: TutorBookingState['profileOrigin']; refreshTutor: () => void; tutorRefreshing: boolean }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const wantIntro = params.get('kind') === 'intro';
  const kind: 'intro' | 'regular' = wantIntro ? 'intro' : 'regular';
  const requestId = params.get('request') ?? undefined;
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  // The owner's request is independent of its offer list. In particular a
  // pending/confirmed lesson is authoritative even if offers cannot load.
  const requestInfo = useQuery(requestId ? 'booking-request-' + requestId : null, () => api.getRequest(requestId!));
  const requested = requestInfo.loading || requestInfo.error ? undefined : requestInfo.data;
  const linkedLesson = requested?.linkedLesson;
  const canReadReplies = !!requested && requested.status === 'open' && !linkedLesson && !wantIntro;
  const responses = useQuery(canReadReplies ? 'booking-responses-' + requestId : null, () => api.listResponses(requestId!));
  const response = canReadReplies && !responses.loading && !responses.error
    ? responses.data?.find(r => r.tutorId === tutor.id && ['accepted','sent'].includes(r.status)) : undefined;
  const denied = (status?: number) => status === 401 || status === 403 || status === 404;
  const missingRequest = denied(requestInfo.status);
  const missingReply = denied(responses.status);
  const requestLoading = !!requestId && (requestInfo.loading || (canReadReplies && responses.loading));
  const requestError = !!requestId && ((!!requestInfo.error && !missingRequest) || (canReadReplies && !!responses.error && !missingReply));
  const requestUnavailable = !!requestId && !requestLoading && !linkedLesson &&
    (missingRequest || missingReply || (!requestError && (!canReadReplies || !response)));
  const requestNotice = useRef<HTMLDivElement>(null);
  const quote = useRef<HTMLDivElement>(null);
  const restoreQuote = useRef(false);
  useEffect(() => {
    if (!restoreQuote.current || requestLoading) return;
    restoreQuote.current = false;
    const active = document.activeElement;
    if (active && active !== document.body && !requestNotice.current?.contains(active)) return;
    const target = requestError || requestUnavailable || linkedLesson ? requestNotice.current : quote.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [requestLoading, requestError, requestUnavailable, linkedLesson]);
  const retryResponse = () => {
    restoreQuote.current = true;
    if (requestInfo.error) requestInfo.reload();
    else responses.reload();
  };
  const quoteReady = !requestId || !!response;
  const allowedSubjects = requestId
    ? requested?.customSubject ? tutor.subjects
      : tutor.subjects.filter((name) => (requested?.subjects?.length ? requested.subjects : [requested?.subject ?? '']).some((s) => s.startsWith(name)))
    : tutor.subjects;
  const [start, setStart] = useState<string | null>(() => {
    const value = params.get('start');
    return value && Number.isFinite(Date.parse(value)) ? value : null;
  });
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
  const [pickedDuration, setRegularDuration] = useState<number>();
  const chosenDuration = pickedDuration ?? response?.durationMin ?? (Number(params.get('durationMin')) || LESSON_MINUTES);
  const regularDuration = durations.includes(chosenDuration) ? chosenDuration : durations[0];
  const duration = kind === 'intro' ? tutor.introMinutes : regularDuration;
  const from = useMemo(() => new Date().toISOString(), []);
  const slots = useQuery(quoteReady ? `slots-${tutor.id}-${kind}-${duration}` : null, () => api.getTutorSlots(tutor.id, from, 14, duration, { kind }));
  const noSlots = !slots.loading && !slots.error && slots.data?.every((slot) => !slot.available) === true;
  const selectedStart = start && Date.parse(start) > Date.now() ? slots.data?.find((slot) => slot.available && Date.parse(slot.start) === Date.parse(start))?.start : null;
  const stalePrefill = !!start && !slots.loading && !slots.error && !!slots.data && !selectedStart;
  const when = !start ? 'Время не выбрано'
    : slots.loading ? 'Проверяем выбранное время…'
    : slots.error ? 'Не удалось проверить время'
    : selectedStart ? bookingWhenLabel(selectedStart)
    : 'Время недоступно';
  const upcoming = useQuery(quoteReady ? 'booking-upcoming' : null, () => api.listLessons('upcoming'));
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
      if (error instanceof ApiError && requestId && ['booking_pending','response_unavailable'].includes(error.code ?? '')) {
        // Another tab or a moderator may have changed the request during checkout.
        // Show the real linked lesson or the end of the offer instead of a dead form.
        setAgree(false);
        requestInfo.reload();
      }
      if (error instanceof ApiError && error.code === 'slot_taken') {
        setSlotConflict({ start: input.start, message: error.message });
        setStart(null);
        slots.reload();
      }
      if (error instanceof ApiError && error.code === 'student_overlap') {
        setServerOverlap(slotKey);
        upcoming.reload();
      }
      throw error;
    }
  });
  const chooseStart = (value: string) => {
    if (slotConflict) {
      setSlotConflict(null);
      book.reset();
    }
    setStart(value);
  };
  const total = kind === 'intro' ? 0 : Math.round((response?.price ?? tutor.studentPrice) * duration / (response?.durationMin ?? 60));
  const canBookRequest = quoteReady && (!requestId || allowedSubjects.length > 0);
  const problems = { start: !selectedStart, agree: !agree, subject: !subject, overlap: hasOverlap && overlapKey !== slotKey };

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

  const profileLink = { to: bookingProfilePath(tutor.id, subject, regularDuration), state: { ...profileState, bookingStart: selectedStart ?? null } };
  const chatPath = `/me/chats/new?tutor=${encodeURIComponent(tutor.id)}`;
  if (requestId && linkedLesson) {
    return <div ref={requestNotice} tabIndex={-1} className="tr-route-result tr-route-private">
      <div className="tr-route-card">
        <h1>Запись уже создана</h1>
        <p>{linkedLesson.status === 'pending' ? 'Репетитор ещё не подтвердил запись по этой заявке.' : 'У этой заявки уже есть занятие.'}</p>
        <Button to={`/me/lessons/${encodeURIComponent(linkedLesson.id)}`}>Открыть запись</Button>
      </div>
    </div>;
  }
  if (requestUnavailable) {
    return <div ref={requestNotice} tabIndex={-1}>
      {missingRequest || missingReply
        ? <MissingRecord title="Заявка недоступна" to="/me/requests" action="К моим заявкам" />
        : <MissingRecord
            title={requested?.status === 'expired' ? 'Срок заявки истёк'
              : requested?.status === 'paused' ? 'Заявка приостановлена'
              : requested?.status === 'closed' ? 'Заявка закрыта'
              : requested?.status === 'booked' ? 'По заявке уже была запись'
              : 'Отклик недоступен'}
            text={requested?.status === 'expired' ? 'Продлите заявку, чтобы снова выбрать отклик.'
              : requested?.status === 'open' && !wantIntro ? 'Выберите другой отклик на вашу заявку.' : undefined}
            to={`/me/requests/${encodeURIComponent(requestId!)}`} action="К заявке" />}
    </div>;
  }
  if (requestError) {
    return <div ref={requestNotice} tabIndex={-1} role="alert" className="tr-route-result tr-route-private">
      <div className="tr-route-card">
        <h1>Не удалось проверить отклик.</h1>
        <p>Запись пока недоступна.</p>
        <Button onClick={retryResponse}>Повторить проверку отклика</Button>
      </div>
    </div>;
  }
  if (requestLoading) {
    return <>
      <PageHeader title={kind === 'intro' ? 'Запись на знакомство' : 'Запись на урок'} back={{to:`/me/requests/${encodeURIComponent(requestId!)}`,label:'К заявке'}} />
      <Card><output className="trk-sr">Проверяем отклик</output><Skeleton height={120} radius={22} /></Card>
    </>;
  }
  if (requestId && response && allowedSubjects.length === 0) {
    const requestPath = `/me/requests/${encodeURIComponent(requestId)}`;
    return <div className="trk-book-flow">
      <PageHeader title="Запись недоступна" />
      <EmptyState icon="book" title="Подходящих предметов в анкете нет." text="Можно выбрать другой отклик на вашу заявку."
        actions={<Button to={requestPath}>К заявке</Button>} />
    </div>;
  }
  return (
    <div className="trk-book-flow">
      <PageHeader title={kind === 'intro' ? 'Запись на знакомство' : 'Запись на урок'} back={requestId?{to:`/me/requests/${encodeURIComponent(requestId)}`,label:'К заявке'}:{ ...profileLink, label: 'К анкете' }} />
      <div className="p-book-choices">
        <TutorCard tutor={tutor} compact profileLink={profileLink} />
        {(allowedSubjects.length > 1 || (kind === 'regular' && durations.length > 1)) && <Card className="p-book-options">
          {allowedSubjects.length > 1 && <SelectField id={validationId + '-subject'} aria-invalid={showErrors && problems.subject || undefined}
            aria-describedby={showErrors && problems.subject ? validationId + '-subject-err' : undefined}
            label="Предмет" value={subject} onChange={(e) => setSubject(e.target.value)}
            options={[...(requestId ? [{ value: '', label: 'Выберите предмет из заявки' }] : []), ...allowedSubjects]}
            error={showErrors && problems.subject ? 'Выберите предмет' : undefined} />}
          {kind === 'regular' && durations.length > 1 && <SelectField label="Длительность занятия" value={regularDuration} onChange={(e) => setRegularDuration(Number(e.target.value))} options={durations.map((d) => ({ value: String(d), label: minutes(d) }))} />}
        </Card>}
        <Section title="Когда">
          <Card className="p-book-calendar">
            {stalePrefill&&!slotConflict&&!noSlots&&<Note tone="plain" icon="clock">Выбранное ранее время больше недоступно. Выберите другое свободное время.</Note>}
            {slotConflict && <div ref={conflictNotice} tabIndex={-1}>
              <Note tone="bad">{noSlots ? 'Выбранное время уже недоступно.' : slotConflict.message}</Note>
            </div>}
            {slots.error ? <Note tone="bad" action={<Button variant="line" size="s" onClick={slots.reload}>Обновить расписание</Button>}>Не удалось загрузить свободное время.</Note> : <QueryView query={slots}
              loading={<SlotPicker slots={[]} value={start} onChange={chooseStart} days={14} loading />}
              empty={() => noSlots ? <EmptyState
                icon="cal"
                title="На ближайшие 14 дней нет свободного времени"
                text="Договоритесь о другом времени с репетитором."
                actions={<Button to={chatPath} size="lg" disabled={tutorRefreshing}>Написать репетитору</Button>}
              /> : null}
            >
              {(items) => <SlotPicker
                slots={items}
                dayError={!noSlots && !slotConflict && !slots.loading && showErrors && problems.start
                  ? (start ? 'Это время больше недоступно. Выберите другое.' : 'Выберите время') : undefined}
                dayErrorRef={slotError}
                value={selectedStart ?? null}
                dayHint={slotConflict?.start}
                onChange={chooseStart}
                onDayChange={() => setStart(null)}
                days={14}
                loading={!!slotConflict && slots.loading}
                timezoneInToolbar showTimezone={false}
              />}
            </QueryView>}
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
        </Section>
      </div>
      {!noSlots && <Section title="Итог" className="p-book-review">
        <Card className="trk-summary">
          <Rows rows={[
            ['Репетитор', tutor.name],
            ['Предмет', subject],
            ['Когда (МСК)', when],
            ['Длительность', minutes(duration)],
          ]} />
          <div className="p-student-book-price">
            <div aria-live="polite" aria-atomic="true" className="trk-total" ref={quote} tabIndex={-1}>
              <span>{kind === 'intro' ? 'Стоимость' : 'Стоимость урока'}</span>
              <b className="tn trk-price-xl">{lessonFee(total)}</b>
            </div>
            {kind === 'regular' && quoteReady && total > 0 && <p className="muted sm">Оплата напрямую репетитору.</p>}
          </div>
          {!requestId && <p className="sm">Запись подтвердится сразу и появится в чате.</p>}
          <details className="p-student-book-rules sm">
            <summary className="btn btn-line btn-s">
              <span className="p-book-rules-closed">Показать правила</span>
              <span className="p-book-rules-open">Скрыть правила</span>
            </summary>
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
          <Button className="p-book-submit" size="lg" onClick={submit} disabled={tutorRefreshing || slots.loading || Boolean(slots.error || !canBookRequest)} loading={book.pending}>{kind === 'intro' ? 'Записаться на знакомство' : 'Записаться'}</Button>
        </Card>
      </Section>}
    </div>
  );
}
