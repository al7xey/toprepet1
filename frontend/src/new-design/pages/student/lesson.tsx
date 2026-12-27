import {LessonLocalTime} from './lesson-local-time';
import './student-workspace.css';
import {LessonQueryView} from '../shared/lesson-query-view';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Lesson } from '../../api/types';
import { LessonDispute } from '../shared/lesson-dispute';
import { AppLayout } from '../../layout/layouts';
import { studentLessonOverlap } from '../../lib/lesson-overlap';
import {usePolling} from '../../lib/usePolling';
import { useNow } from '../../lib/useNow';
import { minutes, lessonFee, bookingWhenLabel, archivedLessonWhenLabel, lessonWhenLabel } from '../../lib/format';
import { StudentRecordCard } from '../shared/lesson-record';
import { StudentReviewProgress } from './review-progress';
import { Button, Card, Checkbox, ErrorState, FormError, LessonStatus, Modal, Note, OptionChips, PageHeader, Person, Rows, SlotPicker, TextArea, lessonTitle, studentLessonListPath, useToast } from '../../ui';

import {fitsLesson,lessonResult,lessonArchivePath} from '../../lib/student-list-filters';
import {textLength} from '../../lib/request-limits';
import { lessonProblemWindow } from '../../lib/lesson-problem-window';
const REASONS = ['Изменились планы', 'Заболел(а)', 'Нашёл(ла) другого репетитора', 'Другое'];

/** Preserve only the explicit local history entry; normal/direct lesson links keep their own parent. */
const historyBack = (state: { fromLearningHistory?: boolean; historySubject?: string; historyFromProfile?: boolean } | null) =>
  state?.fromLearningHistory === true ? {
    to: '/me/history',
    label: 'К истории обучения',
    state: { historySubject: state.historySubject, from: state.historyFromProfile ? '/me/account' : undefined },
  } : undefined;

/** Карточка урока ученика: статус, детали, перенос и отмена. */
export default function LessonPage() {
  const { id = '' } = useParams();
  const lesson = useQuery(`lesson-${id}`, () => api.getLesson(id));
  const history = historyBack(useLocation().state);
  const [failedSnapshot,setFailedSnapshot]=useState<Lesson|undefined>();
  if(lesson.error&&lesson.data&&failedSnapshot!==lesson.data)setFailedSnapshot(lesson.data);
  if(!lesson.loading&&!lesson.error&&failedSnapshot!==undefined)setFailedSnapshot(undefined);
  const verified=lesson.error||(failedSnapshot!==undefined&&failedSnapshot===lesson.data)?undefined:lesson.data;
  const busy=useRef(lesson.loading);
  useEffect(()=>{busy.current=lesson.loading},[lesson.loading]);
  const reload=()=>{if(busy.current||lesson.loading)return;busy.current=true;lesson.reload()};
  usePolling(()=>{
    if(!verified||lesson.error||busy.current||document.querySelector('[role=dialog]')||
      document.activeElement?.closest('.p-student-lesson-change,.note,.trk-lesson-summary,.student-record'))return;
    reload();
  },60_000);
  return (
    <AppLayout role="student" narrow>
      <LessonQueryView query={{...lesson,data:verified,reload}} role="student" pendingHeader={<PageHeader className="trk-lesson-heading" center title="Урок" back={history ?? { to: '/me/lessons', label: 'Уроки' }} />}>
        {(l) => <LessonView lesson={l} onChange={lesson.setData} refreshing={lesson.loading} />}
      </LessonQueryView>
    </AppLayout>
  );
}

/** A paused profile does not close an existing lesson chat. Never guess its ID from the lesson. */
function LessonTutorActions({ tutorId, planMeeting, format }: { tutorId: string; planMeeting: boolean; format: Lesson['agreedFormat'] }) {
  const { pathname: from } = useLocation();
  const tutors = useQuery(`lesson-tutor-${tutorId}`, () => api.listMyTutors());
  const tutor = tutors.data?.find((item) => item.tutorId === tutorId);
  const actions = useRef<HTMLDivElement>(null);
  const retryFocus = useRef(false);
  useEffect(() => {
    if (!retryFocus.current || tutors.loading) return;
    retryFocus.current = false;
    if (document.activeElement === document.body) {
      // Recovery follows the restored profile when public, not the visual order of the CTAs.
      // For a hidden profile only the existing chat (or the status itself) is available.
      const target = actions.current?.querySelector<HTMLAnchorElement>('a[href*="/teachers/"]')
        ?? actions.current?.querySelector<HTMLElement>('a, button') ?? actions.current;
      target?.focus();
    }
  }, [tutors.loading]);
  return (
    <div className="g12 p-student-lesson-contact" ref={actions} tabIndex={-1}>
      {tutors.loading ? <output className="muted sm">Проверяем доступность анкеты и чата…</output>
        : tutors.error ? (
          <Note tone="plain" icon="info" action={<Button variant="line" size="s" onClick={() => { retryFocus.current = true; tutors.reload(); }}>Повторить</Button>}>
            Не удалось загрузить ссылки на анкету и чат.
          </Note>
        ) : !tutor ? (
          <Note tone="plain" icon="info" action={<Button to="/me/tutors" variant="line" size="s">Мои репетиторы</Button>}>
            Контакты репетитора для этой записи недоступны.
          </Note>
        ) : (
          <>
            {tutor.profileVisible === false && <p className="muted sm">Анкета сейчас недоступна</p>}
            {planMeeting && (tutor.profileVisible || tutor.conversationId) && <p className="muted sm">{format === 'online' ? 'Ссылку на онлайн-урок согласуйте в переписке.' : format === 'in_person' ? 'Адрес встречи согласуйте в переписке.' : 'Ссылку или место встречи согласуйте в переписке.'}</p>}
            {(tutor.profileVisible || tutor.conversationId) && (
              <div className="trk-actions">
                {tutor.conversationId
                  ? <Button to={`/me/chats/${encodeURIComponent(tutor.conversationId)}`} state={{ from }} size="s">Открыть переписку</Button>
                  : <Button to={`/me/chats/new?tutor=${encodeURIComponent(tutorId)}`} state={{ from }} size="s">Написать</Button>}
                {tutor.profileVisible && <Button to={`/teachers/${encodeURIComponent(tutorId)}/`} state={{back:from}} variant="line" size="s">Анкета</Button>}
              </div>
            )}
          </>
        )}
    </div>
  );
}

function LessonView({ lesson, onChange,refreshing }: { lesson: Lesson; onChange: (l: Lesson) => void; refreshing:boolean }) {
  const toast = useToast();
  const { state } = useLocation();
  const fromNotifications = state?.from === '/me/notifications';
  const history = historyBack(state);
  const now = useNow();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const startMs = new Date(lesson.start).getTime();
  const active = lesson.status === 'pending' || lesson.status === 'confirmed';
  // Прямая ссылка не содержит from. Возвращаемся в тот же раздел, что и /me/lessons по статусу и времени окончания.
  const canonicalPath=studentLessonListPath(lesson,now);
  const from=typeof state?.from==='string'&&/^\/me\/lessons\?scope=past(?:&result=(completed|cancelled|missed|disputed))?$/.test(state.from)?state.from:null;
  const filter=lessonResult(from?new URLSearchParams(from.split('?')[1]).get('result'):null);
  const listPath=from&&canonicalPath==='/me/lessons?scope=past'&&fitsLesson(filter,lesson.status)?lessonArchivePath(filter):canonicalPath;
  const canMove = active && now < startMs;
  const problemOpen = lessonProblemWindow(lesson, now) === 'available';
  const proposal = canMove && lesson.moveProposal && lesson.moveProposal.by !== 'student' ? lesson.moveProposal : null;
  const upcoming = useQuery(moveOpen || proposal ? 'student-move-upcoming' : null, () => api.listLessons('upcoming'));
  const [acceptedOverlapStart, setAcceptedOverlapStart] = useState<string | null>(null);
  const [serverOverlapStart, setServerOverlapStart] = useState<string | null>(null);
  const hasOverlap = !!proposal && (serverOverlapStart === proposal.start ||
    studentLessonOverlap(upcoming.data ?? [], proposal.start, lesson.durationMin, lesson.id));
  const allowOverlap = !!proposal && acceptedOverlapStart === proposal.start;
  const answer = useMutation(async (accept: boolean) => {
    try {
      return await api.answerMove(lesson.id, accept, allowOverlap);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'slot_taken') onChange({ ...lesson, moveProposal: null });
      if (error instanceof ApiError && error.code === 'student_overlap' && proposal) setServerOverlapStart(proposal.start);
      if(proposal&&(!(error instanceof ApiError)||error.status===408||error.status>=500)){
        const current=await api.getLesson(lesson.id).catch(()=>null);
        const expected=accept?proposal.start:lesson.start;
        if(current?.id===lesson.id&&['confirmed','pending'].includes(current.status)&&!current.moveProposal&&Date.parse(current.start)===Date.parse(expected))return current;
      }
      throw error;
    }
  });

  const reply = async (accept: boolean) => {
    const updated = await answer.run(accept);
    if (updated) { onChange(updated); toast(accept ? 'Перенос подтверждён' : 'Перенос отклонён'); }
  };

  return (
    <>
      <PageHeader className="trk-lesson-heading" center title={lessonTitle(lesson)} back={history ?? (fromNotifications ? { to: '/me/notifications', label: 'К уведомлениям' } : { to: listPath, label: 'Мои уроки' })} lead={<><time dateTime={lesson.start} data-lesson-start>{archivedLessonWhenLabel(lesson.start)}</time><LessonLocalTime start={lesson.start} /><span className="trk-lesson-state"><LessonStatus lesson={lesson} role="student" /></span></>} />
      <Card className="trk-lesson-summary p-student-lesson-summary">
        <Person name={lesson.tutorName} photo={lesson.tutorPhoto} sub={lesson.kind === 'intro' ? lesson.subject : undefined} />
        <LessonTutorActions tutorId={lesson.tutorId} format={lesson.agreedFormat} planMeeting={lesson.status === 'confirmed' && now < startMs + lesson.durationMin * 60_000} />
        <Rows rows={[
          ...(lesson.topic ? [['Тема', lesson.topic] as [string, string]] : []),
          ...(lesson.agreedFormat ? [['Формат', lesson.agreedFormat==='online'?'Онлайн':'Очно'] as [string,string]] : []),
          ['Длительность', minutes(lesson.durationMin)],
          ['Стоимость', lessonFee(lesson.price)],
          // у бесплатного знакомства строка «Оплата» повторяла бы «Стоимость: Бесплатно»
          ...(lesson.kind === 'regular' && lesson.price > 0 ? [['Оплата', 'Напрямую репетитору'] as [string, string]] : []),
        ]} />
      </Card>

      {lesson.status === 'pending' && <Note tone="plain" icon="clock">Запись ещё не подтверждена{lesson.confirmBy ? <>, ответ ожидается до <b>{bookingWhenLabel(lesson.confirmBy)} МСК</b></> : null}. Если ответа не будет, запись отменится.</Note>}
      {lesson.status === 'declined' && <Note tone="bad">Репетитор отклонил запись{lesson.declineReason ? `: ${lesson.declineReason}` : ''}.</Note>}
      {lesson.status === 'expired' && <Note tone="plain" icon="clock">Репетитор не успел ответить, запись отменена.</Note>}
      {lesson.status === 'cancelled' && <Note tone="plain" icon="x">Урок отменён{lesson.cancelReason ? `: ${lesson.cancelReason}` : ''}.</Note>}
      {lesson.kind === 'regular' && lesson.price > 0 && ['cancelled', 'declined', 'expired'].includes(lesson.status) && <p className="cap">Если вы уже договорились об оплате, обсудите отмену с репетитором напрямую.</p>}
      {proposal && (
        <Note tone="info" icon="repeat" action={<span className="trk-actions"><Button size="s" onClick={() => reply(true)} loading={answer.pending} disabled={refreshing || (hasOverlap && !allowOverlap)}>Принять</Button><Button size="s" variant="fill" disabled={answer.pending||refreshing} onClick={() => reply(false)}>Отклонить</Button></span>}>
          Репетитор предлагает перенести урок на <b>{bookingWhenLabel(proposal.start)} МСК</b>.
          {hasOverlap && <OverlapWarning checked={allowOverlap} onChange={(checked) => setAcceptedOverlapStart(checked ? proposal.start : null)} />}
        </Note>
      )}
      <FormError error={answer.error} />

      {active && (
        <div className="trk-actions p-student-lesson-change">
          {canMove && !lesson.moveProposal && <Button variant="line" size="lg" disabled={answer.pending||refreshing} onClick={() => setMoveOpen(true)}>Перенести</Button>}
          <Button variant="line" className="student-cancel-entry" size="lg" disabled={answer.pending||refreshing} onClick={() => setCancelOpen(true)}>Отменить урок</Button>
        </div>
      )}
      {canMove && lesson.moveProposal?.by === 'student' && <Note tone="plain" icon="clock">Вы предложили перенести урок на {bookingWhenLabel(lesson.moveProposal.start)} МСК. Ждём ответ репетитора.</Note>}

      {lesson.status === 'completed' && lesson.kind === 'regular' && <StudentReviewProgress lesson={lesson} />}
      {lesson.disputeId
        ? <LessonDispute id={lesson.disputeId} role="student" />
        : problemOpen && <Note tone="plain" icon="flag" action={<Button size="s" variant="line" to={`/me/lessons/${lesson.id}/problem`}>Сообщить о проблеме</Button>}>Что-то пошло не так? Расскажите, и поддержка разберётся.</Note>}

      {(lesson.status === 'completed' || lesson.status === 'confirmed') && lesson.kind === 'regular' && <StudentRecordCard lesson={lesson} />}

      {cancelOpen && active && <CancelModal key={lesson.id} lesson={lesson} onClose={() => setCancelOpen(false)} onDone={(l) => { onChange(l); setCancelOpen(false); toast('Урок отменён'); }} />}
      {moveOpen && canMove && <MoveModal key={lesson.id} lesson={lesson} upcoming={upcoming.data ?? []} onClose={() => setMoveOpen(false)} onDone={(l) => { onChange(l); setMoveOpen(false); toast('Предложение отправлено репетитору'); }} />}
    </>
  );
}

function CancelModal({ lesson, onClose, onDone }: { lesson: Lesson; onClose: () => void; onDone: (l: Lesson) => void }) {
  const [reason, setReason] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const tooLong=reason==='Другое'&&textLength(other.trim())>1000;
  const cancel = useMutation(async (text: string) => {
    try { return await api.cancelLesson(lesson.id, text); }
    catch (error) {
      // A lost response must not make an already cancelled lesson appear active.
      if (error instanceof ApiError && error.status < 500 && error.status !== 408 && error.status !== 409) throw error;
      const current = await api.getLesson(lesson.id).catch(() => null);
      if (current?.id !== lesson.id || current.status !== 'cancelled') throw error;
      return current;
    }
  });
  const submit = async () => {
    if (!reason || tooLong || cancel.pending) return;
    const text = reason === 'Другое' ? other.trim() || 'Другое' : reason ?? '';
    const updated = await cancel.run(text);
    if (updated) onDone(updated);
  };
  return (
    <Modal open dismissible={!cancel.pending} onClose={onClose} title="Отменить урок?" className="lesson-cancel-dialog" formActions={{ primary: <Button variant="danger" onClick={submit} disabled={!reason||tooLong} loading={cancel.pending}>Отменить урок</Button>, secondary: <Button variant="fill" onClick={onClose} disabled={cancel.pending}>Не отменять</Button> }}>
      <p className="cap">{lesson.tutorName} · {lessonWhenLabel(lesson.start)}</p>
      {lesson.kind === 'regular' && lesson.price > 0 && <Note tone="info">Если вы уже договорились об оплате, обсудите отмену с репетитором напрямую.</Note>}
      {!reason && <p className="muted sm">Для отмены выберите причину.</p>}
      <fieldset disabled={cancel.pending} className="trk-fieldset">
        <OptionChips options={REASONS} value={reason} onChange={(value) => { setReason(value); cancel.reset(); }} label="Причина" />
        {reason === 'Другое' && <TextArea label="Что случилось" hint={`${textLength(other.trim())} из 1000 символов`} error={tooLong?'Сократите причину до 1000 символов':undefined} value={other} onChange={(e) => { setOther(e.target.value); cancel.reset(); }} rows={3} />}
      </fieldset>
      <FormError error={cancel.error} />
    </Modal>
  );
}

function MoveModal({ lesson, upcoming, onClose, onDone }: { lesson: Lesson; upcoming: Lesson[]; onClose: () => void; onDone: (l: Lesson) => void }) {
  const [start, setStart] = useState<string | null>(null);
  const from = useState(() => new Date().toISOString())[0];
  const slots = useQuery(`slots-${lesson.id}-move-${lesson.durationMin}`, () => api.getTutorSlots(lesson.tutorId, from, 14, lesson.durationMin, {lessonId:lesson.id}));
  const [acceptedOverlapStart, setAcceptedOverlapStart] = useState<string | null>(null);
  const [serverOverlapStart, setServerOverlapStart] = useState<string | null>(null);
  const hasOverlap = !!start && (serverOverlapStart === start || studentLessonOverlap(upcoming, start, lesson.durationMin, lesson.id));
  const allowOverlap = !!start && acceptedOverlapStart === start;
  const filteredSlots = slots.data?.map(slot=>Date.parse(slot.start)===Date.parse(lesson.start)?{...slot,available:false}:slot);
  const canSubmit = start !== null && Date.parse(start)!==Date.parse(lesson.start) && !slots.loading && !slots.error
    && filteredSlots?.some(s => s.available && s.start === start) && (!hasOverlap || allowOverlap);
  const move = useMutation(async (value: string) => {
    try {
      return await api.proposeMove(lesson.id, value, allowOverlap);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'student_overlap') setServerOverlapStart(value);
      if (error instanceof ApiError && error.code === 'slot_taken') {
        setStart(null);
        slots.reload();
      }
      if (!(error instanceof ApiError) || error.status === 408 || error.status >= 500) {
        const current = await api.getLesson(lesson.id).catch(() => null);
        if (current?.moveProposal?.by === 'student' && Date.parse(current.moveProposal.start) === Date.parse(value)) return current;
      }
      throw error;
    }
  });
  const submit = async () => {
    if (!canSubmit || start === null || move.pending) return;
    const updated = await move.run(start);
    if (updated) onDone(updated);
  };
  return (
    <Modal open dismissible={!move.pending} onClose={onClose} width={640} title="Перенести урок" className="lesson-move-dialog" formActions={{ primary: <Button onClick={submit} disabled={!canSubmit} loading={move.pending}>Предложить это время</Button> }}>
      <div className="p-move-context">
        <p><span>Сейчас</span> <b>{lessonWhenLabel(lesson.start)}</b></p>
        <p aria-live="polite"><span>Новое время</span> <b>{start ? lessonWhenLabel(start) : 'Не выбрано'}</b></p>
        {start && <LessonLocalTime start={start} />}
      </div>
      <p className="cap">Выберите другое свободное время. До подтверждения репетитором сохраняется прежнее.</p>
      {slots.error ? <ErrorState text="Не удалось загрузить свободное время."
        onRetry={slots.status === 401 || slots.status === 403 || slots.status === 404 ? undefined : slots.reload} />
        : slots.loading || filteredSlots?.some(slot => slot.available) ? (
          <fieldset disabled={move.pending} className="trk-fieldset">
            <SlotPicker slots={filteredSlots ?? []} value={start} onChange={(value) => { setStart(value); move.reset(); }}
              onDayChange={() => { setStart(null); move.reset(); }} days={14} loading={slots.loading} />
            {hasOverlap && <OverlapWarning checked={allowOverlap} onChange={(checked) => setAcceptedOverlapStart(checked ? start : null)} />}
          </fieldset>
        ) : <Note tone="plain" icon="clock">На ближайшие 14 дней нет свободного времени.</Note>}
      <FormError error={move.error} />
    </Modal>
  );
}


function OverlapWarning({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div>
      <p className="cap">У вас уже есть запись на это время. Для разных учеников можно выбрать один и тот же час.</p>
      <Checkbox checked={checked} onChange={onChange}>Подтверждаю совпадающее время</Checkbox>
    </div>
  );
}
