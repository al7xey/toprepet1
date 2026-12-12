import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { Button, Card, EmptyState, PageHeader, Person, QueryView, Rows } from '../../ui';

/** Ученики: с кем были уроки и когда следующий. */
export default function TutorStudentsPage() {
  const students = useQuery('my-students', () => api.listMyStudents());
  return (
    <AppLayout role="tutor">
      <PageHeader title="Ученики" />
      <nav className="trk-student-tools" aria-label="Работа с учениками">
        <Button to="/tutor/history" variant="line" size="s">Истории учеников</Button>
        <Button to="/tutor/materials" variant="line" size="s">Материалы</Button>
      </nav>
      <QueryView query={students} empty={(items) => (items.length ? null : <EmptyState icon="person-plus" title="Учеников пока нет" text="Когда кто-то запишется на урок или знакомство, он появится здесь." />)}>
        {(items) => (
          <div className="trk-list">
            {items.map((s) => (
              <Card key={s.id} pad="sm">
                <Person name={s.name} sub={s.note} />
                <Rows boxed rows={[['Следующий урок', s.nextLesson ? lessonWhenLabel(s.nextLesson) : 'Не назначен'], ['Проведено уроков', String(s.lessonsCount)]]} />
              </Card>
            ))}
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}
