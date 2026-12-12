import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import type { LearningSummary, LessonRecord } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { Button, Card, EmptyState, FormError, Modal, Note, OptionChips, PageHeader, QueryView, SelectField, Section, useToast } from '../../ui';
import { TASK_LABEL } from '../shared/lesson-record';

const ALL = 'Все предметы';

function Summary({ summary }: { summary: LearningSummary }) {
  const { tasks } = summary;
  return (
    <Section title="Сводка" className="lh-summary" reveal={false}>
      <div className="lh-stats">
        <div><b>{summary.completedLessons}</b><span>завершённых занятий</span></div>
        <div><b>{tasks.assigned + tasks.revision}</b><span>заданий ждут ответа</span></div>
        <div><b>{tasks.submitted}</b><span>на проверке</span></div>
        <div><b>{tasks.checked}</b><span>проверено</span></div>
      </div>
      <Note tone="plain" icon="info">Количество занятий не показывает, насколько выросли знания. Ориентируйтесь на темы, задания и комментарии репетиторов.</Note>
      {summary.bySubject.length > 0 && (
        <ul className="lh-subjects">
          {summary.bySubject.map((s) => <li key={s.subject}><b>{s.subject}</b><span>{s.topics.length ? `Темы: ${s.topics.join('; ')}` : `Занятий: ${s.lessons}`}</span></li>)}
        </ul>
      )}
      {summary.openTasks.length > 0 && (
        <div className="lh-open">
          <b>Открытые задания</b>
          {summary.openTasks.map((t) => <Link key={t.lessonId} to={`/me/lessons/${t.lessonId}`}><span>{t.subject}: {t.nextTask}</span><small>{TASK_LABEL[t.status]}</small></Link>)}
        </div>
      )}
    </Section>
  );
}

function ShareModal({ open, selected, onClose, onDone }: { open: boolean; selected: string[]; onClose: () => void; onDone: () => void }) {
  const tutors = useQuery(open ? 'share-tutors' : null, () => api.listTutors({ limit: 50 }).then((page) => page.items));
  const [tutorId, setTutorId] = useState('');
  const share = useMutation(() => api.shareHistory(tutorId, selected));
  const submit = async () => { if (await share.run()) onDone(); };
  return (
    <Modal open={open} onClose={onClose} title="Передать записи репетитору" footer={<><Button variant="line" onClick={onClose}>Не передавать</Button><Button onClick={() => void submit()} disabled={!tutorId} loading={share.pending}>Передать</Button></>}>
      <p className="cap">Репетитор увидит только выбранные записи: что разобрали, трудности и задание. Ваши ответы и переписка не передаются. Доступ можно отозвать в любой момент.</p>
      <SelectField label="Репетитор" value={tutorId} onChange={(e) => setTutorId(e.target.value)}
        options={[{ value: '', label: 'Выберите репетитора' }, ...(tutors.data ?? []).map((t) => ({ value: t.id, label: `${t.name}, ${t.cardSubjects}` }))]} />
      <p className="muted">Выбрано записей: {selected.length}</p>
      <FormError error={share.error} />
    </Modal>
  );
}

/** История обучения: итоги занятий по предметам, задания и передача выбранных записей другому репетитору. */
export default function LearningHistoryPage() {
  const toast = useToast();
  const [subject, setSubject] = useState<string>(ALL);
  const history = useQuery(`learning-history-${subject}`, () => api.getLearningHistory(subject === ALL ? null : subject));
  const summary = useQuery('learning-summary', () => api.getLearningSummary());
  const shares = useQuery('history-shares', () => api.listHistoryShares());
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const revoke = useMutation(async (id: string) => { await api.revokeHistoryShare(id); shares.reload(); toast('Доступ отозван'); });
  const toggle = (id: string) => setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  return (
    <AppLayout role="student">
      <PageHeader title="История обучения" />
      {summary.data && summary.data.completedLessons + summary.data.bySubject.length > 0 && <Summary summary={summary.data} />}
      <QueryView query={history} empty={(data) => (data.items.length || subject !== ALL ? null : (
        <EmptyState icon="book" title="Записей пока нет" text="После занятия репетитор запишет, что вы разобрали и какое задание дал. Записи соберутся здесь." actions={<Button to="/me/lessons">К урокам</Button>} />
      ))}>
        {(data) => (
          <>
            {data.subjects.length > 1 && <OptionChips options={[ALL, ...data.subjects]} value={subject} onChange={setSubject} label="Предмет" />}
            <div className="lh-list">
              {data.items.map((r: LessonRecord) => (
                <Card key={r.id} pad="sm" className="lh-record">
                  <label className="lh-pick"><input type="checkbox" checked={picked.includes(r.id)} onChange={() => toggle(r.id)} /><span>Выбрать для передачи</span></label>
                  <b>{r.subject}, {r.tutorName}</b>
                  <small className="muted">{lessonWhenLabel(r.lessonStart)}</small>
                  <p><b>Разобрали:</b> {r.covered}</p>
                  {r.difficulties && <p><b>Трудности:</b> {r.difficulties}</p>}
                  {r.nextTask && <p><b>Задание:</b> {r.nextTask}</p>}
                  {r.nextTask && <span className={`lr-status lr-${r.taskStatus}`}>{TASK_LABEL[r.taskStatus]}</span>}
                  <Button to={`/me/lessons/${r.lessonId}`} variant="line" size="s">Открыть занятие</Button>
                </Card>
              ))}
            </div>
            {picked.length > 0 && <div className="lh-bar"><span>Выбрано: {picked.length}</span><Button onClick={() => setOpen(true)}>Передать другому репетитору</Button></div>}
          </>
        )}
      </QueryView>
      {shares.data && shares.data.length > 0 && (
        <Section title="Кто видит ваши записи" reveal={false}>
          <div className="lh-list">
            {shares.data.map((s) => (
              <Card key={s.id} pad="sm" className="lh-share">
                <span><b>{s.tutorName}</b><small className="muted"> видит записей: {s.recordIds.length}</small></span>
                <Button variant="line" size="s" loading={revoke.pending} onClick={() => void revoke.run(s.id)}>Отозвать доступ</Button>
              </Card>
            ))}
          </div>
          <FormError error={revoke.error} />
        </Section>
      )}
      <ShareModal open={open} selected={picked} onClose={() => setOpen(false)} onDone={() => { setOpen(false); setPicked([]); shares.reload(); toast('Записи переданы. Доступ можно отозвать ниже'); }} />
    </AppLayout>
  );
}
