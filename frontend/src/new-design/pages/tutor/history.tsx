import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { Card, EmptyState, PageHeader, QueryView, Section, Status } from '../../ui';
import { TASK_LABEL } from '../shared/lesson-record';
import '../shared/member-records.css';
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
            <div className="mr-list">
              {s.records.map((r) => (
                <Card key={r.id} as="article" className="mr-history-record">
                  <header className="mr-history-head">
                    <div><h3 className="mr-title">{r.subject}, {r.tutorName}</h3>
                      <time dateTime={r.lessonStart}>{lessonWhenLabel(r.lessonStart)}</time>
                    </div>
                    {r.nextTask && <Status tone="neutral">{TASK_LABEL[r.taskStatus]}</Status>}
                  </header>
                  <dl className="mr-history-detail">
                    <div><dt>Разобрали</dt><dd>{r.covered}</dd></div>
                    {r.difficulties && <div><dt>Трудности</dt><dd>{r.difficulties}</dd></div>}
                    {r.nextTask && <div><dt>Задание</dt><dd>{r.nextTask}</dd></div>}
                  </dl>
                </Card>
              ))}
            </div>
          </Section>
        ))}
      </QueryView>
    </AppLayout>
  );
}
