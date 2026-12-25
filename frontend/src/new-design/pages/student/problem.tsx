import {LessonQueryView} from '../shared/lesson-query-view';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { lessonProblemWindow } from '../../lib/lesson-problem-window';
import { useNow } from '../../lib/useNow';
import { Button, Card, FormError, Note, OptionChips, PageHeader, Person, Rows, TextArea, lessonTitle } from '../../ui';

const REASONS = ['Репетитор не пришёл', 'Не получилось подключиться', 'Урок прошёл не так, как договаривались', 'Другое'];
const MIN = 20;
const MAX = 1500;

/** «Сообщить о проблеме»: причина и описание, затем открывается спор с поддержкой. */
export default function ProblemPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const now = useNow();
  const lesson = useQuery(`lesson-${id}`, () => api.getLesson(id));
  const [reason, setReason] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);
  const send = useMutation((lessonId: string) => api.reportProblem({ lessonId, reason: reason ?? '', text: text.trim() }));
  const submit = async () => {
    setTouched(true);
    if (!reason || text.trim().length < MIN) return;
    const dispute = await send.run(id);
    if (dispute) void navigate(`/me/disputes/${dispute.id}`);
  };
  return (
    <AppLayout role="student" narrow>
      <LessonQueryView query={lesson} role="student">
        {(l) => (
          <>
            <PageHeader title="Сообщить о проблеме" back={{ to: `/me/lessons/${l.id}`, label: lessonTitle(l) }} />
            {l.disputeId ? (
              <Note tone="plain" icon="info" action={<Button size="s" to={`/me/disputes/${l.disputeId}`}>Открыть спор</Button>}>По этому уроку уже есть обращение.</Note>
            ) : lessonProblemWindow(l, now) !== 'available' ? (
              <Note tone="plain" action={<Button to={`/me/lessons/${l.id}`}>К уроку</Button>}>
                {lessonProblemWindow(l, now) === 'upcoming' ? 'Сообщить о проблеме можно после начала урока.' : 'Для этого урока приём обращений закрыт.'}
              </Note>
            ) : (
              <Card className="trk-lesson-summary trk-lesson-problem">
                <Person name={l.tutorName} photo={l.tutorPhoto} sub={l.subject} />
                <Rows rows={[['Когда', lessonWhenLabel(l.start)]]} />
                <form className="trk-form" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
                  <OptionChips options={REASONS} value={reason} onChange={setReason} label="Что произошло" />
                  {touched && !reason && <span className="trk-error" role="alert">Выберите причину</span>}
                  <TextArea label="Подробности" rows={5} maxLength={MAX} placeholder="Опишите, что случилось и когда" value={text} onChange={(e) => setText(e.target.value)} hint={text.trim().length < MIN ? `Не менее ${MIN} символов · осталось ${MIN - text.trim().length}` : `${text.length} / ${MAX}`} error={touched && text.trim().length < MIN ? `Напишите хотя бы ${MIN} символов` : undefined} />
                  <FormError error={send.error} />
                  <div className="trk-actions">
                    <Button type="submit" size="lg" loading={send.pending}>Отправить обращение</Button>
                    <Button variant="fill" size="lg" to={`/me/lessons/${l.id}`}>Отмена</Button>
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
