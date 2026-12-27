import '../shared/lesson-list-layout.css';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ReadyCard } from './ready';
import {useTutorViewState} from './tutor-view-state';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { Lesson } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { usePolling } from '../../lib/usePolling';
import { Button, EmptyState, FormError, IconButton, LessonCard, LoadingList, Modal, Note, OptionChips, PageHeader, QueryView, Section, SelectField, SearchField, Tabs, TextArea, useToast } from '../../ui';

type Scope = 'upcoming' | 'past';
const DECLINE_REASONS = ['Это время занято', 'Не веду этот предмет', 'Не подходит уровень ученика', 'Другое'];

/** Причина отказа: обязательна, ученик увидит её в карточке урока. */
export function DeclineModal({ lesson, open, onClose, onDone }: { lesson: Lesson; open: boolean; onClose: () => void; onDone: (l: Lesson) => void }) {
  const [reason, setReason] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const decline = useMutation((text: string) => api.declineLesson(lesson.id, text));
  const otherLength = Array.from(other.trim()).length;
  const tooLong = reason === 'Другое' && otherLength > 1000;
  const submit = async () => {
    const text = reason === 'Другое' ? other.trim() : reason ?? '';
    if (!text || tooLong) return;
    const updated = await decline.run(text);
    if (updated) { setReason(null); setOther(''); onDone(updated); }
  };
  const ready = reason !== null && (reason !== 'Другое' || (otherLength > 0 && !tooLong));
  return (
    <Modal open={open} onClose={onClose} dismissible={!decline.pending} title="Отклонить запись?" footer={<><Button variant="fill" onClick={onClose} disabled={decline.pending}>Не отклонять</Button><Button variant="danger" onClick={submit} disabled={!ready} loading={decline.pending}>Отклонить</Button></>}>
      <p className="cap">{lesson.studentName} · {lessonWhenLabel(lesson.start)}</p>
      <OptionChips options={DECLINE_REASONS} value={reason} onChange={next=>{setReason(next);decline.reset();}} label="Причина" isDisabled={() => decline.pending} />
      {reason === 'Другое' && <TextArea label="Что написать ученику" value={other} onChange={(e) => {setOther(e.target.value);decline.reset();}} hint="До 1000 символов. Причину увидит ученик." error={tooLong ? `Сократите причину на ${otherLength - 1000} симв.` : undefined} rows={3} disabled={decline.pending} />}
      <FormError error={decline.error} />
    </Modal>
  );
}

/** Уроки репетитора: сверху — записи, которые ждут ответа; ниже — предстоящие и прошедшие. */
export default function TutorLessonsPage() {
  const toast = useToast();
  const now = useNow();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const scope: Scope = params.get('scope') === 'past' ? 'past' : 'upcoming';
  const completedOnly=scope==='past'&&params.get('result')==='completed';
  const [pastQuery,setPastQuery]=useTutorViewState('lessons-past-query');
  function setScope(next: Scope) {
    if (operation.current) return;
    const query = new URLSearchParams(params);
    query.delete('result');
    if (next === 'past') query.set('scope', 'past');
    else query.delete('scope');
    setParams(query, { replace: true, state: location.state });
  }
  const [declining, setDeclining] = useState<Lesson | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const profile = useQuery('my-profile', () => api.getMyProfile());
  const placement = useQuery(scope === 'upcoming' ? 'placement' : null, () => api.getPlacement());
  const lessons = useQuery(`lessons-${scope}`, () => api.listLessons(scope));
  const confirm = useMutation((id: string) => api.confirmLesson(id));
  const result = useMutation((input: { id: string; result: 'happened' | 'no_show_student' }) => api.markLessonResult(input.id, input.result));

  const operation = useRef<'action' | 'decline' | null>(null);
  const refreshBusy = useRef(lessons.loading);
  const lastRefreshAt = useRef(-Infinity);
  const decisionReadPending = useRef(false);
  const [awaitingDecisionRead, setAwaitingDecisionRead] = useState(false);
  useEffect(() => { refreshBusy.current = lessons.loading; }, [lessons.loading]);
  const refresh = () => {
    if (document.visibilityState !== 'visible' || operation.current || refreshBusy.current || lessons.loading) return;
    refreshBusy.current = true;
    decisionReadPending.current = false;
    setAwaitingDecisionRead(false);
    lastRefreshAt.current = Date.now();
    lessons.reload();
  };
  const refreshAfterDecision = () => {
    // A user may leave the tab before their explicit decision returns.
    // Keep its action blocked until a fresh read on the next visible turn.
    decisionReadPending.current = true;
    setAwaitingDecisionRead(true);
    refresh();
  };
  // A student can cancel or move a booking in another tab. The teacher's
  // list should follow current server state, but never interrupt a decision.
  // A visibility event can coincide with a completed decision or the timer.
  // Coalesce that immediate duplicate, but never suppress an explicit Retry.
  usePolling(() => {
    if (decisionReadPending.current || (!lessons.error && Date.now() - lastRefreshAt.current >= 1000)) refresh();
  }, 60_000);
  const [unconfirmed, setUnconfirmed] = useState<Lesson[] | undefined>();
  if (lessons.error && lessons.data !== undefined && lessons.data !== unconfirmed) setUnconfirmed(lessons.data);
  if (!lessons.loading && !lessons.error && unconfirmed !== undefined) setUnconfirmed(undefined);
  const visibleData = lessons.error || (unconfirmed !== undefined && lessons.data === unconfirmed) ? undefined : lessons.data;
  const visibleLessons = { ...lessons, reload: refresh, data: visibleData };
  const actionsDisabled = awaitingDecisionRead || lessons.loading || !!lessons.error || !visibleData || busy !== null || declining !== null;
  const canAct = () => !actionsDisabled && !refreshBusy.current && !decisionReadPending.current && operation.current === null;
  const beginDecline = (l: Lesson) => {
    if (!canAct()) return;
    operation.current = 'decline';
    setDeclining(l);
  };
  const endDecline = () => {
    operation.current = null;
    setDeclining(null);
    refreshAfterDecision();
  };
  const answer = async (l: Lesson) => {
    if (!canAct() || (l.confirmBy && Date.parse(l.confirmBy) <= Date.now())) return;
    operation.current = 'action';
    setBusy(l.id);
    const done = await confirm.run(l.id);
    setBusy(null);
    operation.current = null;
    if (done) toast('Запись подтверждена');
    refreshAfterDecision();
  };
  const mark = async (l: Lesson, value: 'happened' | 'no_show_student') => {
    if (!canAct()) return;
    operation.current = 'action';
    setBusy(l.id);
    const done = await result.run({ id: l.id, result: value });
    setBusy(null);
    operation.current = null;
    if (done) toast(value === 'happened' ? 'Урок отмечен как состоявшийся' : 'Отметили: ученик не пришёл');
    refreshAfterDecision();
  };
  const ended = (l: Lesson) => l.status === 'confirmed' && new Date(l.start).getTime() + l.durationMin * 60_000 <= now;

  const canEnableReady = placement.data?.visible === true && !placement.error;
  return (
    <AppLayout role="tutor">
      <PageHeader title="Уроки" actions={<IconButton icon="clock" label="Расписание" to="/tutor/schedule" />} />
      <Tabs<Scope> reserveLabelWidth items={[{ value: 'upcoming', label: 'Предстоящие' }, { value: 'past', label: 'Прошедшие' }]} value={scope} onChange={setScope} />
      {scope==='past'&&(completedOnly || (visibleData?.some(l=>l.status==='completed') && visibleData.some(l=>l.status!=='completed'))) &&
        <SelectField label="Показать занятия" value={completedOnly?'completed':'all'} options={[{value:'all',label:'Все прошедшие'},{value:'completed',label:'Только проведенные'}]}
          onChange={event=>{const query=new URLSearchParams(params);if(event.target.value==='completed')query.set('result','completed');else query.delete('result');setParams(query,{replace:true,state:location.state});}}/>}
      {profile.data?.status === 'draft' && (
        <Note tone="info" icon="edit" action={<Button size="s" to="/tutor/profile/edit">Заполнить анкету</Button>}>Анкета ещё не опубликована: ученики вас не видят. Это займёт около трёх минут.</Note>
      )}
      <FormError error={confirm.error ?? result.error} />
      <QueryView
        query={visibleLessons}
        loading={<LoadingList rows={3} height={132} />}
        empty={(items) => (completedOnly&&!items.some(l=>l.status==='completed')?<EmptyState icon="cal" title="Проведенных занятий пока нет" actions={<Button variant="line" onClick={()=>setScope('past')}>Все прошедшие</Button>}/>:items.length ? null : (
          scope === 'upcoming'
            ? <EmptyState icon="cal" title="Пока нет записей" text="Когда ученик запишется, урок появится здесь. Проверьте, что в расписании открыто время." actions={<Button to="/tutor/schedule">Открыть расписание</Button>} />
            : <EmptyState icon="cal" title="Прошедших уроков пока нет" text="Здесь появятся состоявшиеся и отменённые уроки." />
        ))}
      >
        {(items) => {
          // Use one result for the whole tab: a second request could hide
          // pending lessons on failure or briefly put one lesson in both lists.
          const needsAnswer = scope === 'upcoming' ? items.filter(l => l.status === 'pending').sort((a,b) => Date.parse(a.confirmBy ?? a.start) - Date.parse(b.confirmBy ?? b.start)) : [];
          const others = scope === 'upcoming' ? items.filter(l => l.status !== 'pending') : completedOnly?items.filter(l=>l.status==='completed'):items;
          const normalize=(text:string)=>text.toLocaleLowerCase('ru').replaceAll('ё','е').trim();
          const query=normalize(pastQuery);
          const shown=scope==='past'&&query?others.filter(l=>normalize(l.studentName+' '+l.subject+' '+(l.topic??'')).includes(query)):others;
          const results=scope==='upcoming'?shown.filter(ended):[];
          const entries=scope==='upcoming'?shown.filter(l=>!ended(l)):shown;
          const schedule = entries.length > 0 && <div className="trk-list ll-fit">
            {entries.map((l) => (
              <LessonCard key={l.id} lesson={l} role="tutor" archiveDate={scope==='past'} from={completedOnly?'/tutor/lessons?scope=past&result=completed':scope === 'past' ? '/tutor/lessons?scope=past' : undefined} />
            ))}
          </div>;
          return <>
            {scope==='past'&&(others.length>3||!!query)&&<SearchField label="Поиск прошедших уроков" placeholder="Ученик, предмет или тема" value={pastQuery} onChange={setPastQuery}/>}
            {scope==='past'&&query&&<output className="muted sm">{shown.length?'Найдено: '+shown.length:'Уроки не найдены'}</output>}
            {scope==='past'&&query&&!shown.length&&<Button variant="line" size="s" onClick={()=>setPastQuery('')}>Все уроки</Button>}
            {needsAnswer.length > 0 && <Section title="Ждут подтверждения">
              <div className="trk-list ll-fit">{needsAnswer.map((l) => (
                <LessonCard key={l.id} lesson={l} role="tutor" actions={<>
                  <Button size="s" onClick={() => answer(l)} disabled={actionsDisabled || (!!l.confirmBy && Date.parse(l.confirmBy)<=now)} loading={busy === l.id}>{l.confirmBy && Date.parse(l.confirmBy)<=now ? 'Срок истек' : 'Подтвердить запись'}</Button>
                  <Button size="s" variant="fill" onClick={() => beginDecline(l)} disabled={actionsDisabled || (!!l.confirmBy && Date.parse(l.confirmBy)<=now)}>Отклонить</Button>
                </>} />
              ))}</div>
            </Section>}
            {results.length>0&&<Section title="Нужно отметить результат"><div className="trk-list ll-fit">
              {results.map(l=><LessonCard key={l.id} lesson={l} role="tutor" archiveDate actions={<>
                <Button size="s" onClick={() => mark(l, 'happened')} disabled={actionsDisabled} loading={busy === l.id}>Урок состоялся</Button>
                <Button size="s" variant="fill" onClick={() => mark(l, 'no_show_student')} disabled={actionsDisabled}>Ученик не пришёл</Button>
              </>}/>)}
            </div></Section>}
            {(needsAnswer.length>0||results.length>0) && schedule ? <Section title="В расписании">{schedule}</Section> : schedule}
          </>;
        }}
      </QueryView>
      {scope === 'upcoming' && <ReadyCard canEnable={canEnableReady} />}
      {declining && <DeclineModal lesson={declining} open onClose={endDecline} onDone={() => { toast('Запись отклонена'); endDecline(); }} />}
    </AppLayout>
  );
}
