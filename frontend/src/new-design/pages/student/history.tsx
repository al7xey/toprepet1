import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { LearningSummary, LessonRecord } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { archivedLessonWhenLabel } from '../../lib/format';
import { Button, Card, EmptyState, FormError, Modal, OptionChips, PageHeader, QueryView, SearchField, SelectField, Section, useToast } from '../../ui';
import { TASK_LABEL } from '../shared/lesson-record';
import { MetricStrip } from '../shared/workspace-records';
import './history.css';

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

function ShareModal({ selected, onClose, onDone }: { selected: ChosenRecord[]; onClose: () => void; onDone: () => void }) {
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
  const share = useMutation((id: string) => api.shareHistory(id, selected.map(record => record.id)));
  const picker = useRef<HTMLDivElement>(null);
  const retryFocus = useRef(false);
  const retry = () => { retryFocus.current = true; tutors.reload(); };
  useLayoutEffect(() => {
    if (!retryFocus.current || tutors.loading) return;
    retryFocus.current = false;
    picker.current?.querySelector<HTMLElement>('select, button')?.focus();
  }, [tutors.loading, tutors.error]);
  const submit = async () => { if (currentTutor && await share.run(currentTutor.id)) onDone(); };
  return (
    <Modal open dismissible={!share.pending} onClose={onClose} title="Передать записи репетитору" footer={<><Button onClick={() => void submit()} disabled={!currentTutor} loading={share.pending}>Передать</Button><Button variant="line" disabled={share.pending} onClick={onClose}>Не передавать</Button></>}>
      <p className="cap">Только выбранные записи: итоги, трудности и задания. Ответы и переписка не передаются. Доступ можно отозвать.</p>
      <SearchField label="Найти репетитора" placeholder="Имя или предмет" value={search}
        onChange={value => { setSearch(value); setTutorId(''); }} onSubmit={findTutors}
        submitLabel="Найти" disabled={share.pending} submitDisabled={tutors.loading && !editingQuery} />
      <div ref={picker}>
        <QueryView query={{ ...tutors, reload: retry }} loading={<output className="muted">Загружаем список репетиторов…</output>}>
          {({ items: options }) => options.length > 0
            ? <SelectField label="Репетитор" value={tutorId} disabled={share.pending || editingQuery || tutors.loading} onChange={(e) => setTutorId(e.target.value)}
                options={[{ value: '', label: 'Выберите репетитора' }, ...options.map((t) => ({ value: t.id, label: `${t.name}, ${t.cardSubjects}` }))]} />
            : <p className="muted">{query ? "Никого не найдено. Попробуйте другое имя или предмет." : "Нет репетиторов, которым сейчас можно передать записи."}</p>}
        </QueryView>
        {(cursors.length > 1 || tutors.data?.nextCursor) && <nav aria-label="Страницы списка репетиторов" className="mr-actions">
          {cursors.length > 1 && <Button variant="line" size="s" disabled={share.pending || tutors.loading || editingQuery} onClick={() => { setTutorId(''); setCursors(prev => prev.slice(0, -1)); }}>Предыдущие репетиторы</Button>}
          {tutors.data?.nextCursor && <Button variant="line" size="s" disabled={share.pending || tutors.loading || editingQuery} onClick={() => { const next = tutors.data?.nextCursor; if (next) { setTutorId(''); setCursors(prev => [...prev, next]); } }}>Следующие репетиторы</Button>}
        </nav>}
      </div>
      <details className="lh-share-preview">
        <summary>Выбранные записи ({selected.length})</summary>
        <ul>{selected.map(record => <li key={record.id}><strong>{record.subject}</strong><time className="muted" dateTime={record.lessonStart}>{archivedLessonWhenLabel(record.lessonStart)}</time></li>)}</ul>
      </details>
      <FormError error={share.error} />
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
  const retryAccess = () => { setCheckingAccess(true); shares.reload(); };
  const revoke = useMutation(async (id: string) => { await api.revokeHistoryShare(id); shares.reload(); toast('Доступ отозван'); });
  const toggle = ({ id, subject, lessonStart }: ChosenRecord) => setPicked(previous =>
    previous.some(record => record.id === id) ? previous.filter(record => record.id !== id) : [...previous, { id, subject, lessonStart }]);
  const emptyHistory = subject === ALL && !history.loading && !history.error && history.data?.items.length === 0;
  const summaryPanel = summary.data && summary.data.completedLessons + summary.data.bySubject.length > 0 ? <Summary summary={summary.data} lessonEntry={lessonEntry} /> : null;
  return (
    <AppLayout role="student">
      <PageHeader title="История обучения" />
      {emptyHistory && summaryPanel}
      {subjects.length > 1 && <OptionChips options={[ALL, ...subjects]} value={subject} onChange={changeSubject} label="Предмет" />}
      <QueryView query={history} empty={(data) => (data.items.length || subject !== ALL ? null : (
        <EmptyState icon="book" title="Пока нет конспектов от репетиторов" text="Здесь появятся итоги занятий и задания, которые преподаватели добавят после уроков." actions={<Button to="/me/lessons">К урокам</Button>} />
      ))}>
        {(data) => (
          <>
            <div className="lh-list">
              {data.items.map((r: LessonRecord) => (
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
            </div>
            {picked.length > 0 && <div className="lh-bar"><span>Выбрано: {picked.length}</span><Button disabled={shares.loading || Boolean(shares.error)} onClick={() => setOpen(true)}>Передать другому репетитору</Button></div>}
          </>
        )}
      </QueryView>
      {(Boolean(shares.error) || Boolean(shares.data?.length) || (checkingAccess && shares.loading)) && (
        <Section title="Кто видит ваши записи" reveal={false}>
          {shares.error ? <div role="alert" className="trk-form">
            <p>Не удалось загрузить список доступа. Уже выданный доступ не изменился.</p>
            <Button size="s" variant="line" onClick={retryAccess}>Повторить</Button>
          </div> : shares.loading ? <output className="muted">Проверяем доступ…</output> : <div className="lh-list">
            {shares.data?.map((s) => (
              <Card key={s.id} pad="sm" className="lh-share">
                <div><b>{s.tutorName}</b><details className="lh-share-preview">
                  <summary>Открыт доступ к записям: {s.recordIds.length}</summary>
                  <ul>{s.recordIds.map(id => { const r = s.records?.find(record => record.id === id); return <li key={id}>{r ? <><strong>{r.subject}</strong><time className="muted" dateTime={r.lessonStart}>{archivedLessonWhenLabel(r.lessonStart)}</time></> : 'Сведения о занятии недоступны'}</li>; })}</ul>
                </details></div>
                <Button variant="line" size="s" loading={revoke.pending} onClick={() => void revoke.run(s.id)}>Отозвать доступ</Button>
              </Card>
            ))}
          </div>}
          <FormError error={revoke.error} />
        </Section>
      )}
      {/* Show completed lessons before an empty record list. With records present,
          keep the independent summary below interactive records and sharing. */}
      {!emptyHistory && summaryPanel}
      {open && <ShareModal selected={picked} onClose={() => setOpen(false)} onDone={() => { setOpen(false); setPicked([]); shares.reload(); toast('Записи переданы. Доступ можно отозвать ниже'); }} />}
    </AppLayout>
  );
}
