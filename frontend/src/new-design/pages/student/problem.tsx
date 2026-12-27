import './student-workspace.css';
import {LessonQueryView} from '../shared/lesson-query-view';
import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { lessonProblemWindow } from '../../lib/lesson-problem-window';
import { textLength } from '../../lib/request-limits';
import { useNow } from '../../lib/useNow';
import { Button, Card, FormError, Note, OptionChips, PageHeader, Person, Rows, TextArea, lessonTitle } from '../../ui';

const MIN = 20;
const MAX = 1500;
// Keep recorded reasons stable; the visible choices fit even a narrow phone.
const reasonOptions = [
  'Репетитор не пришёл',
  { value: 'Не получилось подключиться', label: 'Нет подключения' },
  { value: 'Урок прошёл не так, как договаривались', label: 'Урок не по плану' },
  'Другое',
];

/** «Сообщить о проблеме»: причина и описание, затем открывается спор с поддержкой. */
export default function ProblemPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const now = useNow();
  const lesson = useQuery(`lesson-${id}`, () => api.getLesson(id));
  const [reason, setReason] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const [otherSubmission, setOtherSubmission] = useState<string | null>(null);
  const send = useMutation(async (lessonId: string, submittedReason: string, submittedText: string) => {
    try {
      return await api.reportProblem({ lessonId, reason: submittedReason, text: submittedText });
    } catch (error) {
      // If the write may already have reached the server, reconcile read-only.
      if (error instanceof ApiError && error.status > 0 && error.status < 500 && error.status !== 408 && error.code !== 'dispute_exists') throw error;
      const latest = await api.getLesson(lessonId).catch(() => null);
      if (latest?.id !== lessonId || !latest.disputeId) throw error;
      const existing = await api.getDispute(latest.disputeId).catch(() => null);
      if (existing?.id !== latest.disputeId || existing.lessonId !== lessonId) throw error;
      if (existing.reason === submittedReason && existing.text === submittedText) return existing;
      // Someone submitted different details from another tab. Do not claim this draft was sent.
      if (form.current?.dataset.lesson === lessonId) {
        setOtherSubmission(lessonId);
        lesson.setData(latest);
      }
      return null;
    }
  });
  const length = textLength(text);
  const submit = async () => {
    setTouched(true);
    if (send.pending) return;
    if (!reason || length < MIN || length > MAX) {
      const field = form.current?.querySelector<HTMLElement>(!reason ? 'fieldset button' : 'textarea');
      field?.focus({ preventScroll: true });
      field?.closest('.field-row')?.scrollIntoView({ block: 'center', behavior: 'instant' });
      return;
    }
    const dispute = await send.run(id, reason, text.trim());
    if (dispute && form.current?.dataset.lesson === id) void navigate(`/me/disputes/${dispute.id}`);
  };
  return (
    <AppLayout role="student" narrow>
      <LessonQueryView query={lesson} role="student">
        {(l) => (
          <>
            <PageHeader title="Сообщить о проблеме" back={{ to: `/me/lessons/${l.id}`, label: lessonTitle(l) }} />
            {l.disputeId ? (
              <Note tone="plain" icon="info" action={<Button size="s" to={`/me/disputes/${l.disputeId}`}>Открыть спор</Button>}>{otherSubmission === l.id ? 'По этому уроку уже открыто другое обращение. Ваш текст не отправлен.' : 'По этому уроку уже есть обращение.'}</Note>
            ) : lessonProblemWindow(l, now) !== 'available' ? (
              <Note tone="plain" action={<Button to={`/me/lessons/${l.id}`}>К уроку</Button>}>
                {lessonProblemWindow(l, now) === 'upcoming' ? 'Сообщить о проблеме можно после начала урока.' : 'Для этого урока приём обращений закрыт.'}
              </Note>
            ) : (
              <Card className="trk-lesson-summary trk-lesson-problem">
                <Person name={l.tutorName} photo={l.tutorPhoto} sub={l.subject} />
                <Rows rows={[['Когда', lessonWhenLabel(l.start)]]} />
                <form ref={form} data-lesson={l.id} className="trk-form" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
                  <OptionChips options={reasonOptions} value={reason} onChange={setReason} isDisabled={() => send.pending} label="Что произошло" />
                  {touched && !reason && <span className="trk-error" role="alert">Выберите причину</span>}
                  <TextArea label="Подробности" readOnly={send.pending} rows={5} placeholder="Опишите, что случилось и когда" value={text} onChange={(e) => setText(e.target.value)} hint={length < MIN ? `Не менее ${MIN} символов · осталось ${MIN - length}` : `${length} / ${MAX}`} error={touched && length < MIN ? `Напишите хотя бы ${MIN} символов` : length > MAX ? `Сократите текст до ${MAX} символов` : undefined} />
                  <FormError error={send.error} />
                  {send.pending && <output className="sm muted">Отправляем обращение…</output>}
                  <div className="trk-actions">
                    <Button type="submit" size="lg" loading={send.pending}>Отправить обращение</Button>
                    <Button variant="fill" size="lg" disabled={send.pending} to={`/me/lessons/${l.id}`}>Отмена</Button>
                  </div>
                </form>
              </Card>
            )}
          </>
        )}
      </LessonQueryView>
    </AppLayout>
  );
}
