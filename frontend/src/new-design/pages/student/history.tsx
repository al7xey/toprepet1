import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../../api';
import { ApiError } from '../../api/contract';
import { useMutation, useQuery } from '../../api/hooks';
import type { HistoryShare, LearningSummary, LessonRecord } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { archivedLessonWhenLabel } from '../../lib/format';
import { Button, Card, EmptyState, FormError, Modal, OptionChips, PageHeader, QueryView, SearchField, SelectField, Section, useToast } from '../../ui';
import { TASK_LABEL } from '../shared/lesson-record';
import { MetricStrip } from '../shared/workspace-records';
import './history.css';
import {StudentWindow} from './list-window';

const ALL = 'Все предметы';
type LessonEntry = { fromLearningHistory: true; historySubject: string; historyFromProfile: boolean };

function Summary({ summary, lessonEntry }: { summary: LearningSummary; lessonEntry: LessonEntry }) {
  const { tasks } = summary;
  return (
    <Section title="Сводка" className="lh-summary" reveal={false}>
      <MetricStrip entries={[[summary.completedLessons, 'завершённых занятий'], [tasks.assigned + tasks.revision, 'заданий ждут ответа'], [tasks.submitted, 'на проверке'], [tasks.checked, 'проверено']]} />
      {summary.bySubject.length > 0 && (
        <ul className="lh-subjects">
          {summary.bySubject.map((s) => <li key={s.subject}><b>{s.subject}</b><span>{s.topics.length ? `Темы: ${s.topics.join('; ')}` : `Занятий: ${s.lessons}`}</span></li>)}
        </ul>
      )}
      {summary.openTasks.length > 0 && (
        <div className="lh-open">
          <b>Открытые задания</b>
          {summary.openTasks.map((t) => <Link key={t.lessonId} to={`/me/lessons/${t.lessonId}`} state={lessonEntry}><span>{t.subject}: {t.nextTask}</span><small>{TASK_LABEL[t.status]}</small></Link>)}
        </div>
      )}
    </Section>
  );
}

type ChosenRecord = Pick<LessonRecord, 'id' | 'subject' | 'lessonStart'>;

// A lost transport/server response may have followed a committed change. Never
// replay the mutation to find out; only the authenticated access list can confirm it.
function uncertainDelivery(error: unknown) {
  return !(error instanceof ApiError) || error.status >= 500 || error.status === 408;
}

function ShareModal({ selected, onClose, onDone, onAccessRead }: {
  selected: ChosenRecord[];
  onClose: (unknown: boolean) => void;
  onDone: (verified: boolean) => void;
  onAccessRead: (access: HistoryShare[]) => void;
}) {
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const cursor = cursors[cursors.length - 1];
  const tutors = useQuery(JSON.stringify(['share-tutors', query, cursor]), () => api.listTutors({ limit: 50, cursor, query }));
  const [tutorId, setTutorId] = useState('');
  const editingQuery = search.trim() !== query;
  const currentTutor = !editingQuery && !tutors.loading && !tutors.error ? tutors.data?.items.find((option) => option.id === tutorId) : undefined;
  const findTutors = (next: string) => {
    setTutorId('');
    setCursors([undefined]);
    if (next === query && cursor === undefined) tutors.reload();
    else setQuery(next);
  };
  const [unknownRecipient, setUnknownRecipient] = useState('');
  const verifyDelivery = async (id: string) => {
    let access: HistoryShare[];
    try { access = await api.listHistoryShares(); }
    catch {
      setUnknownRecipient(id);
      throw new ApiError('Не удалось проверить, переданы ли записи. Проверьте доступ, прежде чем отправлять повторно.');
    }
    onAccessRead(access);
    setUnknownRecipient('');
    if (!access.some(grant => grant.tutorId === id && selected.every(record => grant.recordIds.includes(record.id)))) {
      throw new ApiError('Не все выбранные записи доступны этому репетитору. Проверьте выбор и при необходимости передайте их снова.');
    }
    return true;
  };
  const share = useMutation(async (id: string) => {
    try { await api.shareHistory(id, selected.map(record => record.id)); return { verified: false }; }
    catch (error) {
      if (!uncertainDelivery(error)) throw error;
      await verifyDelivery(id);
      return { verified: true };
    }
  });
  const check = useMutation(verifyDelivery);
  const locked = share.pending || check.pending || Boolean(unknownRecipient);
  const picker = useRef<HTMLDivElement>(null);
  const retryFocus = useRef(false);
  const retry = () => { retryFocus.current = true; tutors.reload(); };
  useLayoutEffect(() => {
    if (!retryFocus.current || tutors.loading) return;
    retryFocus.current = false;
    picker.current?.querySelector<HTMLElement>('select, button')?.focus();
  }, [tutors.loading, tutors.error]);
  const submit = async () => {
    if (!currentTutor || locked) return;
    check.reset();
    const result = await share.run(currentTutor.id);
    if (result) onDone(result.verified);
  };
  const checkAccess = async () => {
    if (!unknownRecipient || share.pending || check.pending) return;
    share.reset();
    if (await check.run(unknownRecipient)) onDone(true);
  };
  const close = () => onClose(Boolean(unknownRecipient));
  return (
    <Modal open dismissible={!share.pending && !check.pending} onClose={close} title="Передать записи репетитору" footer={<>
      <Button onClick={() => void submit()} disabled={!currentTutor || locked} loading={share.pending}>Передать</Button>
      {unknownRecipient && <Button variant="line" onClick={() => void checkAccess()} disabled={share.pending} loading={check.pending}>Проверить доступ</Button>}
      <Button variant="line" disabled={share.pending || check.pending} onClick={close}>{unknownRecipient ? 'Закрыть' : 'Не передавать'}</Button>
    </>}>
      <p className="cap">Только выбранные записи: итоги, трудности и задания. Ответы и переписка не передаются. Доступ можно отозвать.</p>
      <SearchField label="Найти репетитора" placeholder="Имя или предмет" value={search}
        onChange={value => { setSearch(value); setTutorId(''); }} onSubmit={findTutors}
        submitLabel="Найти" disabled={locked} submitDisabled={tutors.loading && !editingQuery} />
      <div ref={picker}>
        <QueryView query={{ ...tutors, reload: retry }} loading={<output className="muted">Загружаем список репетиторов…</output>}>
          {({ items: options }) => options.length > 0
            ? <SelectField label="Репетитор" value={tutorId} disabled={locked || editingQuery || tutors.loading} onChange={(e) => setTutorId(e.target.value)}
                options={[{ value: '', label: 'Выберите репетитора' }, ...options.map((t) => ({ value: t.id, label: `${t.name}, ${t.cardSubjects}` }))]} />
            : <div className="trk-form"><p className="muted">{query ? "Никого не найдено. Попробуйте другое имя или предмет." : "Нет репетиторов, которым сейчас можно передать записи."}</p>{query&&<Button variant="line" size="s" disabled={locked} onClick={()=>{setSearch('');findTutors('');}}>Все репетиторы</Button>}</div>}
        </QueryView>
        {(cursors.length > 1 || tutors.data?.nextCursor) && <nav aria-label="Страницы списка репетиторов" className="mr-actions">
          {cursors.length > 1 && <Button variant="line" size="s" disabled={locked || tutors.loading || editingQuery} onClick={() => { setTutorId(''); setCursors(prev => prev.slice(0, -1)); }}>Предыдущие репетиторы</Button>}
          {tutors.data?.nextCursor && <Button variant="line" size="s" disabled={locked || tutors.loading || editingQuery} onClick={() => { const next = tutors.data?.nextCursor; if (next) { setTutorId(''); setCursors(prev => [...prev, next]); } }}>Следующие репетиторы</Button>}
        </nav>}
      </div>
      <details className="lh-share-preview">
        <summary>Выбранные записи ({selected.length})</summary>
        <ul>{selected.map(record => <li key={record.id}><strong>{record.subject}</strong><time className="muted" dateTime={record.lessonStart}>{archivedLessonWhenLabel(record.lessonStart)}</time></li>)}</ul>
      </details>
      <FormError error={check.error || share.error} />
    </Modal>
  );
}

/** История обучения: итоги занятий по предметам, задания и передача выбранных записей другому репетитору. */
export default function LearningHistoryPage() {
  const toast = useToast();
  const { state } = useLocation();
  const [subject, setSubject] = useState<string>(() => typeof state?.historySubject === 'string' ? state.historySubject : ALL);
  const lessonEntry: LessonEntry = { fromLearningHistory: true, historySubject: subject, historyFromProfile: state?.from === '/me/account' };
  const history = useQuery(`learning-history-${subject}`, () => api.getLearningHistory(subject === ALL ? null : subject));
  const [knownSubjects, setKnownSubjects] = useState<string[]>([]);
  const subjects = history.data?.subjects ?? knownSubjects;
  const changeSubject = (next: string) => {
    if (next === subject) return;
    // Keep the focused filter mounted while the next set of records loads.
    setKnownSubjects(subjects);
    setSubject(next);
  };
  const summary = useQuery('learning-summary', () => api.getLearningSummary());
  const shares = useQuery('history-shares', () => api.listHistoryShares());
  const [picked, setPicked] = useState<ChosenRecord[]>([]);
  const [open, setOpen] = useState(false);
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [shareDeliveryUnknown, setShareDeliveryUnknown] = useState(false);
  const retryAccess = () => { setCheckingAccess(true); shares.reload(); };
  const [unknownRevocation, setUnknownRevocation] = useState('');
  const verifyRevocation = async (id: string) => {
    let access: HistoryShare[];
    try { access = await api.listHistoryShares(); }
    catch {
      setUnknownRevocation(id);
      throw new ApiError('Не удалось проверить, отозван ли доступ. Проверьте доступ, прежде чем повторять действие.');
    }
    shares.setData(access);
    setUnknownRevocation('');
    if (access.some(grant => grant.id === id)) {
      throw new ApiError('Доступ всё ещё открыт. При необходимости отзовите его снова.');
    }
    toast('Доступ отозван');
  };
  const revoke = useMutation(async (id: string) => {
    try { await api.revokeHistoryShare(id); }
    catch (error) {
      if (!uncertainDelivery(error) && !(error instanceof ApiError && error.status === 404)) throw error;
      await verifyRevocation(id);
      return;
    }
    shares.setData(previous => previous?.filter(grant => grant.id !== id) ?? []);
    shares.reload();
    toast('Доступ отозван');
  });
  const checkRevocation = useMutation(verifyRevocation);
  const retryRevocation = () => {
    revoke.reset();
    void checkRevocation.run(unknownRevocation);
  };
  const revokeBusy = revoke.pending || checkRevocation.pending || Boolean(unknownRevocation);
  const toggle = ({ id, subject, lessonStart }: ChosenRecord) => setPicked(previous =>
    previous.some(record => record.id === id) ? previous.filter(record => record.id !== id) : [...previous, { id, subject, lessonStart }]);
  const emptyHistory = subject === ALL && !history.loading && !history.error && history.data?.items.length === 0;
  const summaryPanel = summary.data && summary.data.completedLessons + summary.data.bySubject.length > 0 ? <Summary summary={summary.data} lessonEntry={lessonEntry} /> : null;
  return (
    <AppLayout role="student">
      <PageHeader title="История обучения" />
      {emptyHistory && summaryPanel}
      {subjects.length > 1 && <OptionChips options={[ALL, ...subjects]} value={subject} onChange={changeSubject} label="Предмет" />}
      <QueryView query={history} empty={(data) => (data.items.length ? null : subject!==ALL?<EmptyState icon="book" title="По этому предмету пока нет записей" text="Откройте общий список занятий." actions={<Button variant="line" onClick={()=>changeSubject(ALL)}>Все предметы</Button>}/>: (
        <EmptyState icon="book" title="Пока нет конспектов от репетиторов" text="Здесь появятся итоги занятий и задания, которые преподаватели добавят после уроков." actions={<Button to="/me/lessons">К урокам</Button>} />
      ))}>
        {(data) => (
          <>
            <StudentWindow scope={"learning-history-"+subject} items={data.items} selector=".lh-record">{visible=><div className="lh-list">
              {visible.map((r: LessonRecord) => (
                <Card key={r.id} pad="sm" className="lh-record">
                  <h2 className="trk-cardtitle wr-record-name">{r.subject}, {r.tutorName}</h2>
                  <small className="muted">{archivedLessonWhenLabel(r.lessonStart)}</small>
                  <label className="lh-pick"><input type="checkbox" checked={picked.some(record => record.id === r.id)} onChange={() => toggle(r)} /><span>Выбрать для передачи</span></label>
                  <p><b>Разобрали:</b> {r.covered}</p>
                  {r.difficulties && <p><b>Трудности:</b> {r.difficulties}</p>}
                  {r.nextTask && <p><b>Задание:</b> {r.nextTask}</p>}
                  {r.nextTask && <span className={`lr-status lr-${r.taskStatus}`}>{TASK_LABEL[r.taskStatus]}</span>}
                  <Button to={`/me/lessons/${r.lessonId}`} state={lessonEntry} variant="line" size="s">Открыть занятие</Button>
                </Card>
              ))}
            </div>}</StudentWindow>
          </>
        )}
      </QueryView>
      {picked.length > 0 && <div className="lh-bar"><span>Выбрано: {picked.length}</span><Button variant="line" size="s" onClick={()=>setPicked([])}>Снять выбор</Button><Button disabled={history.loading||Boolean(history.error)||shares.loading || Boolean(shares.error) || revokeBusy} onClick={() => { setShareDeliveryUnknown(false); setOpen(true); }}>Передать другому репетитору</Button></div>}
      {(Boolean(unknownRevocation) || Boolean(shares.error) || Boolean(shares.data?.length) || (checkingAccess && shares.loading)) && (
        <Section title="Кто видит ваши записи" reveal={false}>
          {unknownRevocation ? <div className="trk-form">
            <FormError error={checkRevocation.error || revoke.error || 'Проверяем, отозван ли доступ.'} />
            <Button size="s" variant="line" loading={checkRevocation.pending} disabled={revoke.pending} onClick={retryRevocation}>Проверить доступ</Button>
          </div> : shares.error ? <div role="alert" className="trk-form">
            <p>{shareDeliveryUnknown ? 'Не удалось проверить, переданы ли записи. Проверьте доступ, прежде чем отправлять повторно.' : 'Не удалось загрузить список доступа. Уже выданный доступ не изменился.'}</p>
            <Button size="s" variant="line" onClick={retryAccess}>Повторить</Button>
          </div> : shares.loading ? <output className="muted">Проверяем доступ…</output> : <div className="lh-list">
            {shares.data?.map((s) => (
              <Card key={s.id} pad="sm" className="lh-share">
                <div><b>{s.tutorName}</b><details className="lh-share-preview">
                  <summary>Открыт доступ к записям: {s.recordIds.length}</summary>
                  <ul>{s.recordIds.map(id => { const r = s.records?.find(record => record.id === id); return <li key={id}>{r ? <><strong>{r.subject}</strong><time className="muted" dateTime={r.lessonStart}>{archivedLessonWhenLabel(r.lessonStart)}</time></> : 'Сведения о занятии недоступны'}</li>; })}</ul>
                </details></div>
                <Button variant="line" size="s" disabled={revokeBusy || shares.loading} loading={revoke.pending} onClick={() => { checkRevocation.reset(); void revoke.run(s.id); }}>Отозвать доступ</Button>
              </Card>
            ))}
          </div>}
          {!unknownRevocation && <FormError error={checkRevocation.error || revoke.error} />}
        </Section>
      )}
      {/* Show completed lessons before an empty record list. With records present,
          keep the independent summary below interactive records and sharing. */}
      {!emptyHistory && summaryPanel}
      {open && <ShareModal selected={picked} onAccessRead={shares.setData}
        onClose={(unknown) => { setOpen(false); if (unknown) { setShareDeliveryUnknown(true); retryAccess(); } }}
        onDone={(verified) => { setOpen(false); setPicked([]); if (!verified) shares.reload(); toast(verified ? 'Доступ к выбранным записям подтверждён' : 'Записи переданы. Доступ можно отозвать ниже'); }} />}
    </AppLayout>
  );
}
