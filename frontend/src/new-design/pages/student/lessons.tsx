import '../shared/lesson-list-layout.css';
import { useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Button, EmptyState, LessonCard, LoadingList, PageHeader, QueryView, Tabs } from '../../ui';

type Scope = 'upcoming' | 'past';

/** Мои уроки: предстоящие и прошедшие. */
export default function LessonsPage() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const scope: Scope = params.get('scope') === 'past' ? 'past' : 'upcoming';
  function setScope(next: Scope) {
    const query = new URLSearchParams(params);
    if (next === 'past') query.set('scope', 'past');
    else query.delete('scope');
    setParams(query, { replace: true, state: location.state });
  }
  const lessons = useQuery(`lessons-${scope}`, () => api.listLessons(scope));
  return (
    <AppLayout role="student">
      <PageHeader title="Мои уроки" />
      <Tabs<Scope> items={[{ value: 'upcoming', label: 'Предстоящие' }, { value: 'past', label: 'Прошедшие' }]} value={scope} onChange={setScope} />
      <QueryView
        query={lessons}
        loading={<LoadingList rows={3} height={132} />}
        empty={(items) => (items.length ? null : (
          scope === 'upcoming'
            ? <EmptyState icon="cal" title="Пока нет уроков" text="Выберите репетитора в каталоге и запишитесь на бесплатное знакомство или на урок." actions={<Button to="/teachers" size="lg">Найти репетитора</Button>} />
            : <EmptyState icon="cal" title="Прошедших уроков пока нет" text="Здесь появятся состоявшиеся и отменённые уроки." />
        ))}
      >
        {(items) => <div className="trk-list ll-fit">{items.map((l) => <LessonCard key={l.id} lesson={l} role="student" from={scope === 'past' ? '/me/lessons?scope=past' : undefined} />)}</div>}
      </QueryView>
    </AppLayout>
  );
}
