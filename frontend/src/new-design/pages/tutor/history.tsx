import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { Card, EmptyState, PageHeader, QueryView, Section } from '../../ui';
import { TASK_LABEL } from '../shared/lesson-record';
import { useStudentsBack } from './student-tools-navigation';

/** Записи, которыми ученики сами поделились. Отозванный доступ исчезает отсюда сразу. */
export default function TutorSharedHistoryPage() {
  const back = useStudentsBack();
  const shared = useQuery('shared-history', () => api.listSharedHistory());
  return (
    <AppLayout role="tutor">
      <PageHeader title="Истории учеников" back={back} />
      <QueryView query={shared} empty={(items) => (items.length ? null : <EmptyState icon="book" title="Пока никто не поделился" text="Когда ученик решит показать вам записи прошлых занятий, они появятся здесь." />)}>
        {(items) => items.map((s) => (
          <Section key={s.shareId} title={s.studentName} reveal={false}>
            <div className="lh-list">
              {s.records.map((r) => (
                <Card key={r.id} pad="sm" className="lh-record">
                  <b>{r.subject}, {r.tutorName}</b>
                  <small className="muted">{lessonWhenLabel(r.lessonStart)}</small>
                  <p><b>Разобрали:</b> {r.covered}</p>
                  {r.difficulties && <p><b>Трудности:</b> {r.difficulties}</p>}
                  {r.nextTask && <p><b>Задание:</b> {r.nextTask}</p>}
                  {r.nextTask && <span className="lr-status">{TASK_LABEL[r.taskStatus]}</span>}
                </Card>
              ))}
            </div>
          </Section>
        ))}
      </QueryView>
    </AppLayout>
  );
}
