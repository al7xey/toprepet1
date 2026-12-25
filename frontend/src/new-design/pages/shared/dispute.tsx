import './workspace-records.css';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Dispute, DisputeStatus, Lesson, Role } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { ago, lessonWhenLabel } from '../../lib/format';
import { Button, Card, FormError, MissingRecord, Note, PageHeader, QueryView, Rows, Section, Status, Steps, TextArea, lessonTitle, useToast, type StepItem, type Tone } from '../../ui';

const STATUS: Record<DisputeStatus, { tone: Tone; text: string }> = {
  open: { tone: 'wait', text: 'Ждём ответ репетитора' },
  tutor_replied: { tone: 'wait', text: 'Поддержка разбирает' },
  resolved_refund: { tone: 'ok', text: 'В пользу ученика' },
  resolved_paid: { tone: 'ok', text: 'В пользу репетитора' },
};

function stepsFor(d: Dispute, role: Role): StepItem[] {
  const resolved = d.status === 'resolved_refund' || d.status === 'resolved_paid';
  return [
    { title: role === 'student' ? 'Вы сообщили о проблеме' : 'Ученик сообщил о проблеме', text: `Обращение создано ${ago(d.createdAt)}.`, state: 'done' },
    { title: d.tutorReply ? (role === 'tutor' ? 'Вы ответили' : 'Репетитор ответил') : resolved ? 'Ответ не поступил' : 'Репетитор отвечает',
      text: d.tutorReply ? undefined : resolved ? 'Поддержка приняла решение без ответа репетитора.' : 'Репетитору отправили уведомление.',
      state: d.tutorReply || resolved ? 'done' : 'current' },
    { title: resolved ? 'Решение принято' : 'Поддержка принимает решение', text: resolved ? undefined : 'Поддержка рассмотрит обращение. Оплату и возврат согласуйте напрямую.', state: resolved ? 'done' : d.tutorReply ? 'current' : 'todo' },
  ];
}

/** Спор по уроку: ученик следит за статусом, репетитор отвечает. */
export default function DisputePage({ role }: { role: 'student' | 'tutor' }) {
  const { id = '' } = useParams();
  const dispute = useQuery(`dispute-${id}`, () => api.getDispute(id));
  const lessonId = dispute.data?.lessonId ?? null;
  const lesson = useQuery(lessonId ? `lesson-${lessonId}` : null, () => api.getLesson(lessonId as string));
  const base = role === 'student' ? '/me' : '/tutor';
  // The backend deliberately returns 404 for both unknown and inaccessible
  // disputes. Do not retry a permanent absence or reveal which case it is.
  if (!dispute.data && dispute.status === 404) {
    return <AppLayout role={role} narrow><MissingRecord title="Спор недоступен" to={`${base}/lessons`} action="К урокам" /></AppLayout>;
  }
  return (
    <AppLayout role={role} narrow>
      <PageHeader title="Спор по уроку" back={{ to: lessonId ? `${base}/lessons/${lessonId}` : `${base}/lessons`, label: lesson.data ? lessonTitle(lesson.data) : 'Уроки' }} />
      <QueryView query={dispute} empty={() => null}>
        {(d) => (
          <DisputeBody dispute={d} lesson={lesson.data} lessonLoading={lesson.loading} role={role} onChange={dispute.setData} />
        )}
      </QueryView>
    </AppLayout>
  );
}

function DisputeBody({ dispute, lesson, lessonLoading, role, onChange }: { dispute: Dispute; lesson: Lesson | undefined; lessonLoading: boolean; role: Role; onChange: (d: Dispute) => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);
  const reply = useMutation(() => api.replyDispute(dispute.id, text.trim()));
  const canReply = role === 'tutor' && dispute.status === 'open';
  const submit = async () => {
    setTouched(true);
    if (!text.trim()) return;
    const updated = await reply.run();
    if (updated) { onChange(updated); toast('Ответ добавлен к обращению'); }
  };
  return (
    <>
      <Card>
        <div className="wr-placement-head"><h2 className="trk-cardtitle wr-record-name">{dispute.reason}</h2><Status tone={STATUS[dispute.status].tone}>{STATUS[dispute.status].text}</Status></div>
        <p className="wr-review-text">{dispute.text}</p>
        {lesson && <Rows rows={[['Урок', lessonWhenLabel(lesson.start)], [role === 'student' ? 'Репетитор' : 'Ученик', role === 'student' ? lesson.tutorName : lesson.studentName]]} />}
      </Card>
      {dispute.tutorReply && <Card><h2 className="trk-cardtitle">Ответ репетитора</h2><p className="wr-review-text">{dispute.tutorReply}</p></Card>}
      {dispute.resolution && <Card><h2 className="trk-cardtitle">Решение поддержки</h2><p className="wr-review-text">{dispute.resolution}</p></Card>}
      <Section title={dispute.status.startsWith('resolved_') ? 'История обращения' : 'Что дальше'}><Steps items={stepsFor(dispute, role)} /></Section>
      {canReply && lessonLoading && <output className="cap">Загружаем данные занятия…</output>}
      {canReply && !lessonLoading && (
        <Card>
          <form className="trk-form" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
            <TextArea label="Ваш ответ" rows={5} maxLength={1500} hint="Ответ увидят ученик и поддержка." placeholder="Расскажите, как прошло занятие" value={text} onChange={(e) => setText(e.target.value)} error={touched && !text.trim() ? 'Напишите ответ' : undefined} />
            <FormError error={reply.error} />
            <div className="trk-actions"><Button type="submit" size="lg" loading={reply.pending}>Отправить ответ</Button></div>
          </form>
        </Card>
      )}
      {role === 'tutor' && dispute.status === 'tutor_replied' && <Note tone="plain" icon="clock">Ответ отправлен. Решение поддержки появится здесь.</Note>}
    </>
  );
}
