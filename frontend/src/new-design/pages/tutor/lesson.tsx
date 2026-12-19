import { useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Lesson } from '../../api/types';
import { LessonDispute } from '../shared/lesson-dispute';
import { AppLayout } from '../../layout/layouts';
import { minutes, rub, until, bookingWhenLabel, lessonWhenLabel } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { Button, Card, FormError, LessonStatus, Modal, Note, OptionChips, PageHeader, QueryView, Rows, SlotPicker, StudentCard, lessonTitle, useToast } from '../../ui';
import { DeclineModal } from './lessons';
import { TutorRecordCard } from '../shared/lesson-record';

const CANCEL_REASONS = ['Не получается в это время', 'Заболел(а)', 'Другая причина'];

/** Карточка урока репетитора: ответить на запись, перенести, отменить, отметить результат. */
export default function TutorLessonPage() {
  const { id = '' } = useParams();
  const lesson = useQuery(`lesson-${id}`, () => api.getLesson(id));
  return (
    <AppLayout role="tutor" narrow>
      <QueryView query={lesson} empty={() => null}>
        {(l) => <View lesson={l} onChange={lesson.setData} />}
      </QueryView>
    </AppLayout>
  );
}

function View({ lesson, onChange }: { lesson: Lesson; onChange: (l: Lesson) => void }) {
  const toast = useToast();
  const fromNotifications = useLocation().state?.from === '/tutor/notifications';
  const now = useNow();
  const [declineOpen, setDeclineOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const startMs = new Date(lesson.start).getTime();
  const endMs = startMs + lesson.durationMin * 60_000;
  const active = lesson.status === 'pending' || lesson.status === 'confirmed';
  const listPath = active && endMs > now ? '/tutor/lessons' : '/tutor/lessons?scope=past';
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
      <PageHeader title={lessonTitle(lesson)} back={fromNotifications ? { to: '/tutor/notifications', label: 'К уведомлениям' } : { to: listPath, label: 'Уроки' }} lead={<>{lessonWhenLabel(lesson.start)}<span className="trk-lesson-state"><LessonStatus lesson={lesson} role="tutor" /></span></>} />
      <Card>
        <StudentCard name={lesson.studentName} photo={lesson.studentPhoto} sub={lesson.subject} />
        <Rows rows={[
          ...(lesson.topic ? [['Тема', lesson.topic] as [string, string]] : []),
          ['Когда (МСК)', bookingWhenLabel(lesson.start)],
          ['Длительность', minutes(lesson.durationMin)],
          ['Стоимость', lesson.kind === 'intro' ? 'Бесплатное знакомство' : rub(lesson.tutorPrice)],
          ...(lesson.kind === 'regular' ? [['Оплата', 'Напрямую от ученика'] as [string, string]] : []),
        ]} />
      </Card>
      {lesson.status === 'pending' && <Note tone="info" icon="clock">Ответьте {lesson.confirmBy ? <b>{until(lesson.confirmBy)}</b> : 'как можно скорее'}: если не ответить вовремя, запись отменится.</Note>}
      {lesson.status === 'confirmed' && !ended && <Note tone="ok" icon="chat">Запись подтверждена. Видеозвонка на платформе нет. Детали занятия можно обсудить в чате.</Note>}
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
        <Note tone="info" icon="repeat" action={<span className="trk-actions"><Button size="s" onClick={() => run(answer.run(true), 'Перенос подтверждён')} loading={answer.pending}>Принять</Button><Button size="s" variant="fill" onClick={() => run(answer.run(false), 'Перенос отклонён')}>Отклонить</Button></span>}>
          Ученик предлагает перенести урок на <b>{bookingWhenLabel(proposal.start)} МСК</b>.
        </Note>
      )}
      {lesson.disputeId && <LessonDispute id={lesson.disputeId} role="tutor" />}
      <FormError error={confirm.error ?? mark.error ?? answer.error} />
      <div className="trk-actions">
        {lesson.status === 'pending' && <><Button size="lg" onClick={() => run(confirm.run(), 'Запись подтверждена')} loading={confirm.pending}>Подтвердить</Button><Button size="lg" variant="fill" onClick={() => setDeclineOpen(true)}>Отклонить</Button></>}
        {ended && <><Button size="lg" onClick={() => run(mark.run('happened'), 'Урок отмечен как состоявшийся')} loading={mark.pending}>Урок состоялся</Button><Button size="lg" variant="fill" onClick={() => run(mark.run('no_show_student'), 'Отметили: ученик не пришёл')}>Ученик не пришёл</Button></>}
        {lesson.status === 'confirmed' && !ended && <>{canMove && <Button size="lg" variant="line" icon="repeat" onClick={() => setMoveOpen(true)}>Предложить перенос</Button>}<Button size="lg" variant="danger" onClick={() => setCancelOpen(true)}>Отменить урок</Button></>}
      </div>
      {lesson.kind === 'regular' && <TutorRecordCard lesson={lesson} />}
      {declineOpen && <DeclineModal lesson={lesson} open onClose={() => setDeclineOpen(false)} onDone={(l) => { onChange(l); setDeclineOpen(false); toast('Запись отклонена'); }} />}
      <CancelModal lesson={lesson} open={cancelOpen} onClose={() => setCancelOpen(false)} onDone={(l) => { onChange(l); setCancelOpen(false); toast('Урок отменён'); }} />
      {moveOpen && canMove && <MoveModal key={lesson.id} lesson={lesson} onClose={() => setMoveOpen(false)} onDone={(l) => { onChange(l); setMoveOpen(false); toast('Предложение отправлено ученику'); }} />}
    </>
  );
}

function CancelModal({ lesson, open, onClose, onDone }: { lesson: Lesson; open: boolean; onClose: () => void; onDone: (l: Lesson) => void }) {
  const [reason, setReason] = useState<string | null>(null);
  const close = () => { setReason(null); onClose(); };
  const cancel = useMutation((text: string) => api.cancelLesson(lesson.id, text));
  const submit = async () => { const updated = await cancel.run(reason ?? ''); if (updated) onDone(updated); };
  return (
    <Modal open={open} dismissible={!cancel.pending} onClose={close} title="Отменить урок?" footer={<><Button variant="fill" onClick={close}>Не отменять</Button><Button variant="danger" onClick={submit} disabled={!reason} loading={cancel.pending}>Отменить урок</Button></>}>
      <p className="cap">{lesson.studentName} · {lessonWhenLabel(lesson.start)}</p>
      {lesson.kind === 'regular' && <Note tone="info">Если вы уже договорились об оплате, обсудите отмену с учеником напрямую.</Note>}
      <OptionChips options={CANCEL_REASONS} value={reason} onChange={setReason} label="Причина" />
      <FormError error={cancel.error} />
    </Modal>
  );
}

function MoveModal({ lesson, onClose, onDone }: { lesson: Lesson; onClose: () => void; onDone: (l: Lesson) => void }) {
  const [start, setStart] = useState<string | null>(null);
  const from = useState(() => new Date().toISOString())[0];
  const slots = useQuery(`slots-${lesson.tutorId}-move-${lesson.durationMin}`, () => api.getTutorSlots(lesson.tutorId, from, 14, lesson.durationMin));
  const move = useMutation((value: string) => api.proposeMove(lesson.id, value));
  const submit = async () => { if (!start) return; const updated = await move.run(start); if (updated) onDone(updated); };
  return (
    <Modal open dismissible={!move.pending} onClose={onClose} width={640} title="Предложить перенос" footer={<><Button variant="fill" onClick={onClose} disabled={move.pending}>Закрыть</Button><Button onClick={submit} disabled={!start} loading={move.pending}>Предложить это время</Button></>}>
      <p className="cap">Выберите свободное время из своего расписания. Урок перенесётся, когда ученик согласится.</p>
      <SlotPicker slots={slots.data ?? []} value={start} onChange={setStart} onDayChange={() => { setStart(null); move.reset(); }} days={14} loading={slots.loading && !slots.data} />
      <FormError error={move.error} />
    </Modal>
  );
}
