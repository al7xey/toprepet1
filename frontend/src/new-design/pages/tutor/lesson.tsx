import {LessonQueryView} from '../shared/lesson-query-view';
import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useSession } from '../../api/session';
import { api, ApiError } from '../../api';
import { useMutation, useQuery, type Query } from '../../api/hooks';
import type { Lesson, Conversation } from '../../api/types';
import { LessonDispute } from '../shared/lesson-dispute';
import { AppLayout } from '../../layout/layouts';
import { minutes, lessonFee, bookingWhenLabel, lessonWhenLabel, archivedLessonWhenLabel } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { Button, Card, ErrorState, FormError, LessonStatus, Modal, Note, OptionChips, PageHeader, Rows, SlotPicker, StudentCard, lessonTitle, useToast } from '../../ui';
import { DeclineModal } from './lessons';
import { TutorRecordCard } from '../shared/lesson-record';

function lessonBack(from: unknown, fallback: string) {
  if(from==='/tutor/lessons?scope=past&result=completed'||from==='/tutor/lessons?scope=past') return {to:from,label:'Уроки'};
  if (from === '/tutor/schedule' || from === '/tutor/schedule?booked=1') return {to: from, label: 'К расписанию'};
  if (from === '/tutor/notifications') return {to: '/tutor/notifications', label: 'К уведомлениям'};
  return {to: fallback, label: 'Уроки'};
}

const CANCEL_REASONS = ['Не получается в это время', 'Заболел(а)', 'Другая причина'];

/** Карточка урока репетитора: ответить на запись, перенести, отменить, отметить результат. */
export default function TutorLessonPage() {
  const { id = '' } = useParams();
  const from = useLocation().state?.from;
  const lesson = useQuery(`lesson-${id}`, () => api.getLesson(id));
  const { user } = useSession();
  const chats = useQuery(user ? `chats-${user.id}` : null, () => api.listConversations());
  return (
    <AppLayout role="tutor" narrow conversationList={chats}>
      <LessonQueryView query={lesson} role="tutor" pendingHeader={<PageHeader className="trk-lesson-heading" title="Урок" back={lessonBack(from, '/tutor/lessons')} />}>
        {(l) => <View lesson={l} onChange={lesson.setData} conversationId={!chats.loading&&!chats.error?chats.data?.find(c => c.studentId === l.studentId)?.id:undefined} chatLookup={chats} />}
      </LessonQueryView>
    </AppLayout>
  );
}

function View({ lesson, onChange, conversationId, chatLookup }: { lesson: Lesson; conversationId?: string; onChange: (l: Lesson) => void; chatLookup: Query<Conversation[]> }) {
  const toast = useToast();
  const from = useLocation().state?.from;
  const now = useNow();
  const [declineOpen, setDeclineOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const focusCancelled = useRef(false);
  useLayoutEffect(() => {
    if (cancelOpen || !focusCancelled.current) return;
    focusCancelled.current = false;
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [cancelOpen]);
  const startMs = new Date(lesson.start).getTime();
  const endMs = startMs + lesson.durationMin * 60_000;
  const active = lesson.status === 'pending' || lesson.status === 'confirmed';
  const listPath = active && endMs > now ? '/tutor/lessons' : '/tutor/lessons?scope=past';
  const confirmExpired = Boolean(lesson.confirmBy && Date.parse(lesson.confirmBy) <= now);
  const canMove = active && now < startMs;
  const ended = lesson.status === 'confirmed' && now >= endMs;
  const confirm = useMutation(() => api.confirmLesson(lesson.id));
  const mark = useMutation((value: 'happened' | 'no_show_student') => api.markLessonResult(lesson.id, value));
  const answer = useMutation(async (accept: boolean) => {
    try {
      return await api.answerMove(lesson.id, accept);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'slot_taken') onChange({ ...lesson, moveProposal: null });
      throw error;
    }
  });
  const proposal = canMove && lesson.moveProposal && lesson.moveProposal.by !== 'tutor' ? lesson.moveProposal : null;

  const run = async <T extends Lesson>(p: Promise<T | undefined>, message: string) => { const done = await p; if (done) { onChange(done); toast(message); } };

  return (
    <>
      <PageHeader className="trk-lesson-heading" titleRef={title} title={lessonTitle(lesson)} back={lessonBack(from, listPath)} lead={<><time dateTime={lesson.start} data-lesson-start>{archivedLessonWhenLabel(lesson.start)}</time><span className="trk-lesson-state"><LessonStatus lesson={lesson} role="tutor" /></span></>} />
      <Card>
        <StudentCard name={lesson.studentName} photo={lesson.studentPhoto} sub={lesson.kind === 'intro' ? lesson.subject : undefined} />
        {conversationId && <Button to={`/tutor/chats/${encodeURIComponent(conversationId)}`} state={{ from: `/tutor/lessons/${encodeURIComponent(lesson.id)}` }}>Открыть переписку</Button>}
        {chatLookup.loading&&<output className="muted sm">Проверяем переписку…</output>}
        {chatLookup.error&&<Note tone="bad" action={[401,403].includes(chatLookup.status??0)?undefined:<Button variant="line" size="s" onClick={chatLookup.reload}>Повторить</Button>}>{[401,403].includes(chatLookup.status??0)?'Нет доступа к переписке.':'Не удалось проверить переписку.'}</Note>}
        <Rows rows={[
          ...(lesson.topic ? [['Тема', lesson.topic] as [string, string]] : []),
          ...(lesson.agreedFormat ? [['Формат', lesson.agreedFormat==='online'?'Онлайн':'Очно'] as [string,string]] : []),
          ['Длительность', minutes(lesson.durationMin)],
          ['Стоимость', lesson.kind === 'intro' ? 'Бесплатное знакомство' : lessonFee(lesson.tutorPrice)],
          ...(lesson.kind === 'regular' && lesson.price > 0 ? [['Оплата', 'Напрямую от ученика'] as [string, string]] : []),
        ]} />
      </Card>
      {lesson.status === 'pending' && confirmExpired && <Note tone="info" icon="clock">Срок подтверждения истек. Подтвердить эту запись уже нельзя.</Note>}
      {lesson.status === 'pending' && !confirmExpired && <Note tone="info" icon="clock">Ответьте {lesson.confirmBy ? <b>до <time dateTime={lesson.confirmBy}>{lessonWhenLabel(lesson.confirmBy)}</time></b> : 'как можно скорее'}: если не ответить вовремя, запись отменится.</Note>}

      {lesson.status === 'expired' && <Note tone="plain" icon="clock">Срок ответа истёк, запись отменена.</Note>}
      {lesson.status === 'declined' && <Note tone="plain" icon="x">Вы отклонили запись{lesson.declineReason ? `: ${lesson.declineReason}` : ''}.</Note>}
      {lesson.status === 'cancelled' && <Note tone="plain" icon="x">Урок отменён{lesson.cancelReason ? `: ${lesson.cancelReason}` : ''}.</Note>}
      {lesson.kind === 'regular' && ['cancelled', 'declined', 'expired'].includes(lesson.status) && <p className="cap">Если вы уже договорились об оплате, обсудите отмену с учеником напрямую.</p>}
      {canMove && lesson.moveProposal?.by === 'tutor' && (
        <Note tone="plain" icon="clock">
          Вы предложили перенести урок на <b>{lessonWhenLabel(lesson.moveProposal.start)}</b>. Ждём ответ ученика.
        </Note>
      )}
      {proposal && (
        <Note tone="info" icon="repeat" action={<span className="trk-actions"><Button size="s" onClick={() => run(answer.run(true), 'Перенос подтверждён')} loading={answer.pending}>Принять</Button><Button size="s" variant="fill" disabled={answer.pending} onClick={() => run(answer.run(false), 'Перенос отклонён')}>Отклонить</Button></span>}>
          Ученик предлагает перенести урок на <b>{bookingWhenLabel(proposal.start)} МСК</b>.
        </Note>
      )}
      {lesson.disputeId && <LessonDispute id={lesson.disputeId} role="tutor" />}
      <FormError error={confirm.error ?? mark.error ?? answer.error} />
      <div className="trk-actions">
        {lesson.status === 'pending' && <><Button size="lg" onClick={() => run(confirm.run(), 'Запись подтверждена')} loading={confirm.pending} disabled={confirmExpired}>Подтвердить</Button><Button size="lg" variant="fill" disabled={confirm.pending || confirmExpired} onClick={() => setDeclineOpen(true)}>Отклонить</Button></>}
        {ended && <><Button size="lg" onClick={() => run(mark.run('happened'), 'Урок отмечен как состоявшийся')} loading={mark.pending}>Урок состоялся</Button><Button size="lg" variant="fill" disabled={mark.pending} onClick={() => run(mark.run('no_show_student'), 'Отметили: ученик не пришёл')}>Ученик не пришёл</Button></>}
        {lesson.status === 'confirmed' && !ended && <>{canMove && <Button size="lg" variant="line" disabled={answer.pending} onClick={() => setMoveOpen(true)}>Предложить перенос</Button>}<Button size="lg" variant="danger" disabled={answer.pending} onClick={() => setCancelOpen(true)}>Отменить урок</Button></>}
      </div>
      {lesson.kind === 'regular' && <TutorRecordCard lesson={lesson} />}
      {declineOpen && <DeclineModal lesson={lesson} open onClose={() => setDeclineOpen(false)} onDone={(l) => { onChange(l); setDeclineOpen(false); toast('Запись отклонена'); }} />}
      {cancelOpen && <CancelModal lesson={lesson} onClose={() => setCancelOpen(false)} onDone={(l) => {
        focusCancelled.current = true;
        onChange(l);
        setCancelOpen(false);
        toast('Урок отменён');
      }} />}
      {moveOpen && canMove && <MoveModal key={lesson.id} lesson={lesson} onClose={() => setMoveOpen(false)} onDone={(l) => { onChange(l); setMoveOpen(false); toast('Предложение отправлено ученику'); }} />}
    </>
  );
}

function CancelModal({ lesson, onClose, onDone }: { lesson: Lesson; onClose: () => void; onDone: (l: Lesson) => void }) {
  const [reason, setReason] = useState<string | null>(null);
  const cancel = useMutation(async (text: string) => {
    try {
      return await api.cancelLesson(lesson.id, text);
    } catch (error) {
      // The response can fail after cancellation. Check what actually happened without replaying it.
      if (error instanceof ApiError && error.status < 500 && error.status !== 409) throw error;
      const current = await api.getLesson(lesson.id).catch(() => null);
      if (current?.id !== lesson.id || current.status !== 'cancelled') throw error;
      return current;
    }
  });
  const submit = async () => {
    if (!reason || cancel.pending) return;
    const updated = await cancel.run(reason);
    if (updated) onDone(updated);
  };
  return (
    <Modal open dismissible={!cancel.pending} onClose={onClose} title="Отменить урок?" className="lesson-cancel-dialog"
      formActions={{ primary: <Button variant="danger" onClick={submit} disabled={!reason} loading={cancel.pending}>Отменить урок</Button>, secondary: <Button variant="fill" onClick={onClose} disabled={cancel.pending}>Не отменять</Button> }}>
      <p className="cap">{lesson.studentName} · {lessonWhenLabel(lesson.start)}</p>
      {lesson.kind === 'regular' && <Note tone="info">Если вы уже договорились об оплате, обсудите отмену с учеником напрямую.</Note>}
      <fieldset disabled={cancel.pending} className="trk-fieldset">
        <OptionChips options={CANCEL_REASONS} value={reason} onChange={(value) => { setReason(value); cancel.reset(); }} label="Причина" />
      </fieldset>
      <FormError error={cancel.error} />
    </Modal>
  );
}

function MoveModal({ lesson, onClose, onDone }: { lesson: Lesson; onClose: () => void; onDone: (l: Lesson) => void }) {
  const [start, setStart] = useState<string | null>(null);
  const now=useNow();
  const from = useState(() => new Date().toISOString())[0];
  const slots = useQuery(`slots-${lesson.id}-move-${lesson.durationMin}`, () => api.getTutorSlots(lesson.tutorId, from, 14, lesson.durationMin, {lessonId:lesson.id}));
  const guidance = useRef<HTMLParagraphElement>(null);
  const futureSlots=slots.data?.filter(slot=>Date.parse(slot.start)>now)??[];
  const expired=!!start && Date.parse(start)<=now;
  const canSubmit = start !== null && !expired && !slots.loading && !slots.error
    && futureSlots.some((slot) => slot.available && slot.start === start);
  const move = useMutation(async (value: string) => {
    try {
      return await api.proposeMove(lesson.id, value);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'slot_taken') {
        setStart(null);
        slots.reload();
      }
      throw error;
    }
  });
  const submit = async () => {
    if (!canSubmit || start === null || Date.parse(start)<=Date.now() || move.pending) return;
    const updated = await move.run(start);
    if (updated) onDone(updated);
  };
  const choose = (value: string | null) => { setStart(value); move.reset(); };
  return (
    <Modal open dismissible={!move.pending} onClose={onClose} width={640} title="Предложить перенос"
      className="lesson-move-dialog" formActions={{ primary: <Button onClick={submit} disabled={!canSubmit} loading={move.pending}>Предложить это время</Button> }}>
      <p className="cap" ref={guidance} tabIndex={-1}>Выберите свободное время из своего расписания. Урок перенесётся, когда ученик согласится.</p>
      {expired&&<Note tone="plain">Выбранное время уже прошло. Выберите другое.</Note>}
      {slots.error ? <ErrorState text="Не удалось загрузить свободное время." onRetry={() => {
        guidance.current?.focus({ preventScroll: true });
        slots.reload();
      }} /> : slots.loading || futureSlots.some((slot) => slot.available) ? (
        <fieldset disabled={move.pending} className="trk-fieldset">
          <SlotPicker slots={futureSlots} value={expired?null:start} onChange={choose} onDayChange={() => choose(null)} days={14} loading={slots.loading} />
        </fieldset>
      ) : <Note tone="plain" icon="clock" action={<Button to="/tutor/schedule?view=dates" state={{fromLesson:lesson.id}} variant="line" size="s">Настроить часы</Button>}>В вашем расписании нет свободного времени на ближайшие 14 дней.</Note>}
      <FormError error={move.error} />
    </Modal>
  );
}
