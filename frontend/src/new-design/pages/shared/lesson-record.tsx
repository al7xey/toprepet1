import { useId, useLayoutEffect, useRef, useState, type FocusEvent } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Lesson, LessonRecord, TaskStatus } from '../../api/types';
import { Button, Card, FormError, Note, QueryView, Rows, Section, TextArea, useToast } from '../../ui';
import { SourceNote } from '../chats/assistant';

export const TASK_LABEL: Record<TaskStatus, string> = {
  none: 'Без задания', assigned: 'Задание выдано', submitted: 'Ответ отправлен, ждёт проверки', checked: 'Задание проверено', revision: 'Нужна доработка',
};

function Text({ label, value }: { label: string; value: string }) {
  return value ? <div className="lr-text"><b>{label}</b><p>{value}</p></div> : null;
}

/** Итог занятия глазами ученика: что разобрали, что осталось трудным, задание и ответ на него. */
export function StudentRecordCard({ lesson }: { lesson: Lesson }) {
  const record = useQuery(`record-${lesson.id}`, () => api.getLessonRecord(lesson.id));
  const toast = useToast();
  const [answer, setAnswer] = useState<string | null>(null);
  const send = useMutation((text: string) => api.answerLessonTask(lesson.id, text));
  const r = record.data;
  if (!r) return null;
  const editable = r.nextTask && ['assigned', 'revision', 'submitted'].includes(r.taskStatus);
  const submit = async () => {
    const updated = await send.run((answer ?? r.studentAnswer).trim());
    if (updated) { record.setData(updated); setAnswer(null); toast('Ответ отправлен репетитору'); }
  };
  return (
    <>
      {r.plan && (
        <Section title="План занятия" className="lr-section">
          <Card><p className="lr-plan">{r.plan}</p></Card>
        </Section>
      )}
      {r.covered && (
        <Section title="Итог занятия" className="lr-section">
          <Card>
            <Text label="Что разобрали" value={r.covered} />
            <Text label="Что осталось трудным" value={r.difficulties} />
            {r.nextTask && <Text label="Следующее задание" value={r.nextTask} />}
            {r.nextTask && <p className={`lr-status lr-${r.taskStatus}`}>{TASK_LABEL[r.taskStatus]}</p>}
            {r.tutorFeedback && <Text label="Комментарий репетитора" value={r.tutorFeedback} />}
            {editable && (
              <form className="lr-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
                <TextArea label="Ваш ответ на задание" rows={4} value={answer ?? r.studentAnswer} onChange={(e) => setAnswer(e.target.value)} maxLength={3000} />
                <FormError error={send.error} />
                <Button type="submit" loading={send.pending} disabled={!(answer ?? r.studentAnswer).trim()}>{r.taskStatus === 'submitted' ? 'Обновить ответ' : 'Отправить ответ'}</Button>
              </form>
            )}
            {r.taskStatus === 'checked' && r.studentAnswer && <Text label="Ваш ответ" value={r.studentAnswer} />}
          </Card>
        </Section>
      )}
    </>
  );
}

// Tab может оставить кнопку под закреплённым меню, даже если браузер прокрутил её в окно.
function revealPlanControl({ target }: FocusEvent<HTMLDivElement>) {
  requestAnimationFrame(() => {
    if (document.activeElement !== target) return;
    const dock = target.closest('.trk-app')?.querySelector('.trk-tabbar')?.getBoundingClientRect();
    if (dock?.height && target.getBoundingClientRect().bottom > dock.top) {
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  });
}

function PlanAssistant({ lesson, record, onSaved }: { lesson: Lesson; record: LessonRecord | null; onSaved: (r: LessonRecord) => void }) {
  const toast = useToast();
  const topicId = useId();
  const planId = useId();
  const revision = useRef(0);
  const [topic, setTopic] = useState(lesson.topic ?? '');
  const [text, setText] = useState<string | null>(null);
  const [source, setSource] = useState<'gigachat' | 'template' | null>(null);
  const draft = useMutation(() => api.draftLessonPlan({ subject: lesson.subject, topic: topic.trim(), studentNote: lesson.topic ?? '', minutes: lesson.durationMin }));
  const save = useMutation((share: boolean) => api.saveLessonPlan(lesson.id, (text ?? record?.plan ?? '').trim(), share));
  const current = text ?? record?.plan ?? '';
  const changed = current !== (record?.plan ?? '');
  const [focus, requestFocus] = useState<{ id: string; trigger: Element | null } | null>(null);
  useLayoutEffect(() => {
    // Поле появляется только после отрисовки ответа. Не уводим фокус, если пользователь уже перешёл дальше.
    if (!focus || (document.activeElement !== document.body && document.activeElement !== focus.trigger)) return;
    const field = document.getElementById(focus.id);
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [focus]);
  const generate = async () => {
    const trigger = document.activeElement;
    const started = revision.current;
    const plan = await draft.run();
    // Поздний ответ по старой теме не должен затирать ручные правки.
    if (started !== revision.current) return;
    if (plan) {
      setText(plan.text);
      setSource(plan.source === 'gigachat' ? 'gigachat' : 'template');
    }
    requestFocus({ id: plan ? planId : topicId, trigger });
  };
  const revert = () => {
    revision.current++;
    setText(null);
    setSource(null);
    save.reset();
    draft.reset();
    requestFocus({ id: record?.plan ? planId : topicId, trigger: document.activeElement });
  };
  const store = async (share: boolean) => {
    const trigger = document.activeElement;
    const saved = await save.run(share);
    if (saved) {
      onSaved(saved);
      setText(null);
      setSource(null);
      toast(share ? 'План сохранён и показан ученику' : 'План сохранён');
    }
    requestFocus({ id: planId, trigger });
  };
  return (
    <Section title="План занятия" className="lr-section">
      <div onFocusCapture={revealPlanControl}>
        <Card>
          <p className="cap">Проверьте черновик. План можно сохранить только для себя или показать ученику.</p>
          <TextArea id={topicId} label="Тема занятия" rows={2} value={topic} onChange={(e) => { revision.current++; setTopic(e.target.value); }} maxLength={300} />
          <Button variant="line" onClick={() => void generate()} loading={draft.pending} disabled={changed || save.pending || !topic.trim()}>Составить черновик плана</Button>
          <FormError error={draft.error} />
          {(current || text !== null) && (
            <>
              {source && <SourceNote source={source} />}
              <TextArea id={planId} label="План занятия" rows={7} value={current} readOnly={save.pending} onChange={(e) => { revision.current++; setText(e.target.value); }} maxLength={3000} />
              <p className="cap"><output>{changed ? 'Есть несохранённые изменения.' : record?.planShared ? 'Ученик видит этот план.' : 'План виден только вам.'}</output></p>
              <FormError error={save.error} />
              <div className="trk-actions">
                <Button variant="line" onClick={() => void store(false)} loading={save.pending} disabled={draft.pending || !current.trim() || (!changed && !record?.planShared)}>Сохранить для себя</Button>
                <Button onClick={() => void store(true)} loading={save.pending} disabled={draft.pending || !current.trim() || (!changed && record?.planShared)}>Сохранить и показать ученику</Button>
                {changed && <Button variant="fill" onClick={revert} disabled={save.pending}>Отменить правки</Button>}
              </div>
            </>
          )}
        </Card>
      </div>
    </Section>
  );
}

/** Итог занятия глазами репетитора: форма, проверка ответа ученика и план занятия с помощником. */
export function TutorRecordCard({ lesson }: { lesson: Lesson }) {
  const record = useQuery(`record-${lesson.id}`, () => api.getLessonRecord(lesson.id));
  const toast = useToast();
  const r = record.data ?? null;
  const [form, setForm] = useState<{ covered: string; difficulties: string; nextTask: string } | null>(null);
  const [feedback, setFeedback] = useState('');
  const values = form ?? { covered: r?.covered ?? '', difficulties: r?.difficulties ?? '', nextTask: r?.nextTask ?? '' };
  const save = useMutation(() => api.saveLessonRecord(lesson.id, values));
  const review = useMutation((accept: boolean) => api.reviewLessonTask(lesson.id, accept, feedback));
  const completed = lesson.status === 'completed';
  const planOpen = lesson.status === 'confirmed' || completed;
  const set = (key: keyof typeof values, value: string) => setForm({ ...values, [key]: value });
  const submit = async () => { const saved = await save.run(); if (saved) { record.setData(saved); setForm(null); toast('Итог занятия сохранён, ученик его увидит'); } };
  const check = async (accept: boolean) => { const done = await review.run(accept); if (done) { record.setData(done); setFeedback(''); toast(accept ? 'Задание принято' : 'Отправлено на доработку'); } };
  if (!planOpen) return null;
  return (
    <>
      <QueryView query={record}>{(loaded) => <PlanAssistant key={lesson.id} lesson={lesson} record={loaded} onSaved={record.setData} />}</QueryView>
      {completed && (
        <Section title="Итог занятия" className="lr-section">
          <Card>
            <form className="lr-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
              <TextArea label="Что разобрали" rows={3} value={values.covered} onChange={(e) => set('covered', e.target.value)} maxLength={3000} />
              <TextArea label="Какие трудности остались" rows={3} value={values.difficulties} onChange={(e) => set('difficulties', e.target.value)} maxLength={3000} />
              <TextArea label="Следующее задание" rows={3} value={values.nextTask} onChange={(e) => set('nextTask', e.target.value)} maxLength={3000} />
              <FormError error={save.error} />
              <Button type="submit" loading={save.pending} disabled={!values.covered.trim()}>{r?.covered ? 'Обновить итог' : 'Сохранить итог'}</Button>
            </form>
            {r?.nextTask && <p className={`lr-status lr-${r.taskStatus}`}>{TASK_LABEL[r.taskStatus]}</p>}
            {r?.studentAnswer && <Rows rows={[['Ответ ученика', r.studentAnswer, 'block']]} />}
            {r?.taskStatus === 'submitted' && (
              <div className="lr-form">
                <TextArea label="Комментарий ученику" rows={3} value={feedback} onChange={(e) => setFeedback(e.target.value)} maxLength={3000} />
                <FormError error={review.error} />
                <div className="trk-actions">
                  <Button onClick={() => void check(true)} loading={review.pending}>Принять задание</Button>
                  <Button variant="line" onClick={() => void check(false)} loading={review.pending} disabled={!feedback.trim()}>На доработку</Button>
                </div>
              </div>
            )}
            {r?.tutorFeedback && r.taskStatus !== 'submitted' && <Note tone="plain">Ваш комментарий: {r.tutorFeedback}</Note>}
          </Card>
        </Section>
      )}
    </>
  );
}
