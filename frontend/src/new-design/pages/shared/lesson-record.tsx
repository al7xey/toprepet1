import { useId, useLayoutEffect, useRef, useState, type FocusEvent } from 'react';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Lesson, LessonRecord, LessonRecordInput, TaskStatus } from '../../api/types';
import { Button, Card, FormError, LoadingList, Note, Rows, Section, TextArea, useToast } from '../../ui';
import { SourceNote } from '../chats/assistant';
import './student-record.css';

export const TASK_LABEL: Record<TaskStatus, string> = {
  none: 'Без задания', assigned: 'Задание выдано', submitted: 'Ответ отправлен, ждёт проверки', checked: 'Задание проверено', revision: 'Нужна доработка',
};

function Text({ label, value }: { label: string; value: string }) {
  return value ? <div className="lr-text"><b>{label}</b><p>{value}</p></div> : null;
}

const uncertainWrite = (error: unknown) => !(error instanceof ApiError) || error.status === 0 || error.status >= 500;
const accessDenied = (status?: number) => status === 401 || status === 403 || status === 404;
type PlanAttempt = { text: string; share: boolean };
const samePlan = (record: LessonRecord | null, attempt: PlanAttempt) =>
  record?.plan === attempt.text && record.planShared === attempt.share;
type RecordAttempt = { input: LessonRecordInput; revision: number };
type AnswerAttempt = { text: string; draft: string | null; previousAnswer: string };
const sameAnswer = (record: LessonRecord | null, attempt: AnswerAttempt) => !!record &&
  record.studentAnswer.trim() === attempt.text && (record.taskStatus === 'submitted' ||
    (['checked','revision'].includes(record.taskStatus) && record.studentAnswer !== attempt.previousAnswer));
const sameRecord = (record: LessonRecord | null, input: LessonRecordInput) => !!record &&
  record.covered === input.covered.trim() && record.difficulties === input.difficulties.trim() && record.nextTask === input.nextTask.trim();

const focusRecordControl = (target: HTMLElement | null | undefined) => {
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
};

/** Итог занятия глазами ученика: что разобрали, что осталось трудным, задание и ответ на него. */
export function StudentRecordCard({ lesson }: { lesson: Lesson }) {
  const record = useQuery(`record-${lesson.id}`, () => api.getLessonRecord(lesson.id));
  const toast = useToast();
  const [answer, setAnswer] = useState<string | null>(null);
  const [hasRetried, setHasRetried] = useState(false);
  const recordSection = useRef<HTMLElement>(null);
  const restoreAfterRetry = useRef(false);
  const submitFocus = useRef<Element | null>(null);
  const answerError = useRef<HTMLDivElement>(null);
  const answerErrorId = useId();
  const [answerCheck, setAnswerCheck] = useState<AnswerAttempt | null>(null);
  const applyAnswer = (updated: LessonRecord, attempt: AnswerAttempt) => {
    submitFocus.current = null;
    record.setData(updated);
    setAnswer((current) => current === attempt.draft ? null : current);
    toast(updated.taskStatus === 'checked' ? 'Ответ уже проверен' : 'Ответ отправлен репетитору');
  };
  const send = useMutation(async (attempt: AnswerAttempt) => {
    try { return await api.answerLessonTask(lesson.id, attempt.text); }
    catch (error) {
      if(error instanceof ApiError && accessDenied(error.status)){record.reload();throw error;}
      if(uncertainWrite(error)){
        let actual: LessonRecord | null;
        try { actual=await api.getLessonRecord(lesson.id); }
        catch(readError){
          if(readError instanceof ApiError&&accessDenied(readError.status))record.reload();
          else setAnswerCheck(attempt);
          throw error;
        }
        record.setData(actual);
        if(sameAnswer(actual,attempt))return actual!;
      }
      if(error instanceof ApiError)throw error;
      throw new ApiError('Проверьте соединение и попробуйте ещё раз.',0);
    }
  });
  const verifyAnswer=useMutation(async()=>{
    if(!answerCheck)return;
    let actual: LessonRecord|null;
    try{actual=await api.getLessonRecord(lesson.id);}
    catch(error){if(error instanceof ApiError&&accessDenied(error.status))record.reload();throw error;}
    record.setData(actual);
    if(sameAnswer(actual,answerCheck))applyAnswer(actual!,answerCheck);
    setAnswerCheck(null);send.reset();
  });
  const r = record.data;

  useLayoutEffect(() => {
    if (!restoreAfterRetry.current || record.loading) return;
    restoreAfterRetry.current = false;
    const section = recordSection.current;
    if (document.activeElement !== document.body && !section?.contains(document.activeElement)) return;
    focusRecordControl(record.error ? section?.querySelector('button') : section);
  }, [record.loading, record.error]);

  useLayoutEffect(() => {
    if (!send.error || !submitFocus.current) return;
    const previous = submitFocus.current;
    submitFocus.current = null;
    // Keep an active editor in place when the student has already started typing again.
    if (document.activeElement === document.body || document.activeElement === previous) focusRecordControl(answerError.current);
  }, [send.error]);

  if (record.error || !r) {
    if (!record.error && !hasRetried) return null;
    return (
      <Section title="Итог занятия" className="lr-section" ref={recordSection} tabIndex={-1}>
        {record.loading ? <output className="muted">Загружаем итог занятия…</output> : accessDenied(record.status) ? <Note tone="plain">Итог занятия недоступен.</Note> : record.error ? (
          <Note tone="bad" action={<Button variant="line" onClick={() => {
            restoreAfterRetry.current = true;
            setHasRetried(true);
            record.reload();
          }}>Повторить</Button>}>Не удалось загрузить итог занятия.</Note>
        ) : <Note tone="plain">Репетитор пока не добавил итог занятия.</Note>}
      </Section>
    );
  }
  const editable = r.nextTask && ['assigned', 'revision', 'submitted'].includes(r.taskStatus);
  const text = answer ?? r.studentAnswer;
  const hasNewAnswer = text.trim() !== r.studentAnswer.trim();
  const canSend = Boolean(text.trim()) && (r.taskStatus !== 'submitted' || hasNewAnswer);
  const submit = async () => {
    if (!canSend || send.pending || answerCheck) return;
    const attempt={text:text.trim(),draft:answer,previousAnswer:r.studentAnswer};
    submitFocus.current = document.activeElement;
    const updated = await send.run(attempt);
    if (updated) applyAnswer(updated,attempt);
  };
  return (
    <>
      {r.plan && (
        <Section title="План занятия" className="lr-section" ref={!r.covered ? recordSection : undefined} tabIndex={!r.covered ? -1 : undefined}>
          <Card><p className="lr-plan">{r.plan}</p></Card>
        </Section>
      )}
      {r.covered && (
        <Section title="Итог занятия" className="lr-section" ref={recordSection} tabIndex={-1}>
          <Card>
            <Text label="Что разобрали" value={r.covered} />
            <Text label="Что осталось трудным" value={r.difficulties} />
            {r.nextTask && <Text label="Следующее задание" value={r.nextTask} />}
            {r.nextTask && <p className={`lr-status lr-${r.taskStatus}`}>{TASK_LABEL[r.taskStatus]}</p>}
            {r.tutorFeedback && <Text label="Комментарий репетитора" value={r.tutorFeedback} />}
            {editable && (
              <form className="lr-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
                <TextArea label="Ваш ответ на задание" rows={4} value={text} onChange={(e) => setAnswer(e.target.value)} maxLength={3000}
                  aria-describedby={send.error || answerCheck ? answerErrorId : undefined} />
                {answerCheck ? <div ref={answerError} id={answerErrorId} tabIndex={-1}>
                  <Note tone="bad" action={<Button variant="line" size="s" loading={verifyAnswer.pending} onClick={() => void verifyAnswer.run()}>Проверить отправку</Button>}>Не удалось подтвердить отправку. {verifyAnswer.error?'Повторите проверку.':'Ваш ответ остался в поле.'}</Note>
                </div> : send.error && <div className="p-student-answer-feedback" ref={answerError} id={answerErrorId} tabIndex={-1}>
                  <Note tone="bad"><b>Не удалось отправить ответ.</b> {send.error} Текст остался в поле.</Note>
                </div>}
                {r.taskStatus === 'submitted' && hasNewAnswer && <p className="p-student-answer-draft muted sm">Новые изменения ещё не отправлены.</p>}
                {!answerCheck&&<Button type="submit" loading={send.pending} disabled={!canSend}>{r.taskStatus === 'submitted' ? 'Обновить ответ' : 'Отправить ответ'}</Button>}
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

function PlanAssistant({ lesson, record, onSaved, onRefresh }: { lesson: Lesson; record: LessonRecord | null; onSaved: (r: LessonRecord | null) => void; onRefresh: () => void }) {
  const toast = useToast();
  const topicId = useId();
  const planId = useId();
  const revision = useRef(0);
  const [topic, setTopic] = useState(lesson.topic ?? '');
  const [text, setText] = useState<string | null>(null);
  const [source, setSource] = useState<'gigachat' | 'template' | null>(null);
  const draft = useMutation(() => api.draftLessonPlan({ subject: lesson.subject, topic: topic.trim(), studentNote: lesson.topic ?? '', minutes: lesson.durationMin }));
  const [verifyIntent, setVerifyIntent] = useState<PlanAttempt | null>(null);
  const [savingShare, setSavingShare] = useState<boolean | null>(null);
  const save = useMutation(async (intent: PlanAttempt) => {
    try { return await api.saveLessonPlan(lesson.id, intent.text, intent.share); }
    catch (error) {
      if (error instanceof ApiError && accessDenied(error.status)) { onRefresh(); throw error; }
      if (!uncertainWrite(error)) throw error;
      let actual: LessonRecord | null;
      try { actual = await api.getLessonRecord(lesson.id); }
      catch (readError) {
        if (readError instanceof ApiError && accessDenied(readError.status)) onRefresh();
        else setVerifyIntent(intent);
        throw error;
      }
      onSaved(actual);
      if (samePlan(actual, intent)) return actual!;
      // A newer server plan is authoritative, but keep the attempted draft.
      if (actual?.plan !== intent.text) setText(intent.text);
      throw error;
    }
  });
  const verified = useMutation(async () => {
    if (!verifyIntent) return;
    let actual: LessonRecord | null;
    try { actual = await api.getLessonRecord(lesson.id); }
    catch (error) {
      if (error instanceof ApiError && accessDenied(error.status)) onRefresh();
      throw error;
    }
    onSaved(actual);
    if (samePlan(actual, verifyIntent)) {
      setText(null);setSource(null);
      toast(verifyIntent.share ? 'План сохранён и показан ученику' : 'План сохранён');
    } else {
      setText(actual?.plan === verifyIntent.text ? null : verifyIntent.text);
    }
    setVerifyIntent(null);save.reset();
  });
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
    if (!current.trim() || save.pending || verifyIntent || draft.pending) return;
    setSavingShare(share);
    const saved = await save.run({ text: current.trim(), share });
    setSavingShare(null);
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
          <Button variant="line" onClick={() => void generate()} loading={draft.pending} disabled={changed || save.pending || !!verifyIntent || !topic.trim()}>Составить черновик плана</Button>
          <FormError error={draft.error} />
          {(current || text !== null) && (
            <>
              {source && <SourceNote source={source} />}
              <TextArea id={planId} label="План занятия" rows={7} value={current} readOnly={save.pending || !!verifyIntent} onChange={(e) => { revision.current++; setText(e.target.value); }} maxLength={3000} />
              {verifyIntent ? <Note tone="bad" action={<Button variant="line" size="s" loading={verified.pending} onClick={() => void verified.run()}>Проверить видимость</Button>}>
                Не удалось подтвердить видимость плана. {verified.error ? 'Повторите проверку.' : 'Проверьте текущее состояние.'}
              </Note> : <>
                <p className="cap"><output>{save.pending ? 'Сохраняем план…' : changed ? (record?.planShared ? 'Черновик не сохранён. Ученик видит прежний план.' : 'Есть несохранённые изменения.') : record?.planShared ? 'Ученик видит этот план.' : 'План виден только вам.'}</output></p>
                <FormError error={save.error} />
                <div className="trk-actions">
                  <Button variant="line" onClick={() => void store(false)} loading={save.pending && savingShare === false} disabled={save.pending || draft.pending || !current.trim() || (!changed && !record?.planShared)}>Сохранить для себя</Button>
                  <Button onClick={() => void store(true)} loading={save.pending && savingShare === true} disabled={save.pending || draft.pending || !current.trim() || (!changed && record?.planShared)}>Сохранить и показать ученику</Button>
                  {changed && <Button variant="fill" onClick={revert} disabled={save.pending}>Отменить правки</Button>}
                </div>
              </>}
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
  const revision = useRef(0);
  const [verifyRecord, setVerifyRecord] = useState<RecordAttempt | null>(null);
  const values = form ?? { covered: r?.covered ?? '', difficulties: r?.difficulties ?? '', nextTask: r?.nextTask ?? '' };
  const applySaved = (saved: LessonRecord, attempt: RecordAttempt) => {
    record.setData(saved);
    const latest = revision.current === attempt.revision;
    if (latest) setForm(null);
    toast(latest ? 'Итог занятия сохранён, ученик его увидит' : 'Отправленный итог сохранён. Новые правки ещё не отправлены.', latest ? 'ok' : 'info');
  };
  const save = useMutation(async (attempt: RecordAttempt) => {
    try { return await api.saveLessonRecord(lesson.id, attempt.input); }
    catch (error) {
      if (error instanceof ApiError && accessDenied(error.status)) { record.reload(); throw error; }
      if (!uncertainWrite(error)) throw error;
      let actual: LessonRecord | null;
      try { actual = await api.getLessonRecord(lesson.id); }
      catch (readError) {
        if (readError instanceof ApiError && accessDenied(readError.status)) record.reload();
        else setVerifyRecord(attempt);
        throw error;
      }
      record.setData(actual);
      if (sameRecord(actual, attempt.input)) return actual!;
      throw error;
    }
  });
  const checkRecord = useMutation(async () => {
    if (!verifyRecord) return;
    let actual: LessonRecord | null;
    try { actual = await api.getLessonRecord(lesson.id); }
    catch (error) {
      if (error instanceof ApiError && accessDenied(error.status)) record.reload();
      throw error;
    }
    record.setData(actual);
    if (sameRecord(actual, verifyRecord.input)) applySaved(actual!, verifyRecord);
    setVerifyRecord(null);save.reset();
  });
  const review = useMutation((accept: boolean) => api.reviewLessonTask(lesson.id, accept, feedback));
  const completed = lesson.status === 'completed';
  const planOpen = lesson.status === 'confirmed' || completed;
  const set = (key: keyof typeof values, value: string) => {
    revision.current++;
    setForm({ ...values, [key]: value });
  };
  const submit = async () => {
    if (!values.covered.trim() || save.pending || review.pending || verifyRecord) return;
    const attempt={input:{...values},revision:revision.current};
    const saved=await save.run(attempt);
    if(saved)applySaved(saved,attempt);
  };
  const check = async (accept: boolean) => { const done = await review.run(accept); if (done) { record.setData(done); setFeedback(''); toast(accept ? 'Задание принято' : 'Отправлено на доработку'); } };
  if (!planOpen) return null;
  const sectionTitle=completed?'Итог занятия':'План занятия';
  // A failed GET is not an empty record. Do not present an editor that may
  // overwrite unseen existing data, and do not display a revoked snapshot.
  if(record.error) return <Section title={sectionTitle} className="lr-section">
    {accessDenied(record.status)?<Note tone="plain">Данные занятия недоступны.</Note>
      :<Note tone="bad" action={<Button variant="line" size="s" onClick={record.reload}>Повторить</Button>}>Не удалось загрузить данные занятия.</Note>}
  </Section>;
  if(record.data===undefined)return <Section title={sectionTitle} className="lr-section"><LoadingList rows={1} height={110}/></Section>;
  return (
    <>
      <PlanAssistant key={lesson.id} lesson={lesson} record={r} onSaved={record.setData} onRefresh={record.reload} />
      {completed && (
        <Section title="Итог занятия" className="lr-section">
          <Card>
            <form className="lr-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
              <TextArea label="Что разобрали" rows={3} value={values.covered} onChange={(e) => set('covered', e.target.value)} maxLength={3000} />
              <TextArea label="Какие трудности остались" rows={3} value={values.difficulties} onChange={(e) => set('difficulties', e.target.value)} maxLength={3000} />
              <TextArea label="Следующее задание" rows={3} value={values.nextTask} onChange={(e) => set('nextTask', e.target.value)} maxLength={3000} />
              {verifyRecord ? <Note tone="bad" action={<Button variant="line" size="s" loading={checkRecord.pending} onClick={() => void checkRecord.run()}>Проверить сохранение</Button>}>
                Не удалось подтвердить сохранение итога. {checkRecord.error?'Повторите проверку.':'Ваши правки остались в полях.'}
              </Note> : <>
                <FormError error={save.error} />
                <Button type="submit" loading={save.pending} disabled={review.pending || !values.covered.trim()}>{r?.covered ? 'Обновить итог' : 'Сохранить итог'}</Button>
              </>}
            </form>
            {r?.nextTask && <p className={`lr-status lr-${r.taskStatus}`}>{TASK_LABEL[r.taskStatus]}</p>}
            {r?.studentAnswer && <Rows rows={[['Ответ ученика', r.studentAnswer, 'block']]} />}
            {r?.taskStatus === 'submitted' && (
              <div className="lr-form">
                <TextArea label="Комментарий ученику" rows={3} value={feedback} onChange={(e) => setFeedback(e.target.value)} maxLength={3000} />
                <FormError error={review.error} />
                <div className="trk-actions">
                  <Button onClick={() => void check(true)} loading={review.pending} disabled={save.pending || !!verifyRecord}>Принять задание</Button>
                  <Button variant="line" onClick={() => void check(false)} loading={review.pending} disabled={save.pending || !!verifyRecord || !feedback.trim()}>На доработку</Button>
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
