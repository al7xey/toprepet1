import './student-workspace.css';
import '../shared/lesson-list-layout.css';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import type { Lesson } from '../../api/types';
import { usePolling } from '../../lib/usePolling';
import { AppLayout } from '../../layout/layouts';
import { Button, EmptyState, LessonCard, LoadingList, PageHeader, QueryView, SelectField, Tabs } from '../../ui';

type Scope = 'upcoming' | 'past';

/** Мои уроки: предстоящие и прошедшие. */
export default function LessonsPage() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const scope: Scope = params.get('scope') === 'past' ? 'past' : 'upcoming';
  const completedOnly = scope === 'past' && params.get('result') === 'completed';
  function setScope(next: Scope) {
    const query = new URLSearchParams(params);
    query.delete('result');
    if (next === 'past') query.set('scope', 'past');
    else query.delete('scope');
    setParams(query, { replace: true, state: location.state });
  }
  const lessons = useQuery(`lessons-${scope}`, () => api.listLessons(scope));
  const refreshBusy = useRef(lessons.loading);
  useEffect(() => { refreshBusy.current = lessons.loading; }, [lessons.loading]);
  const refresh = () => {
    if (refreshBusy.current || lessons.loading) return;
    refreshBusy.current = true;
    lessons.reload();
  };
  // A tutor can cancel or move a lesson while this read-only list is open.
  // Refresh only in a visible tab, and immediately when the student returns.
  usePolling(refresh, 60_000);
  const [unconfirmed, setUnconfirmed] = useState<Lesson[] | undefined>();
  if (lessons.error && lessons.data !== undefined && lessons.data !== unconfirmed) setUnconfirmed(lessons.data);
  if (!lessons.loading && !lessons.error && unconfirmed !== undefined) setUnconfirmed(undefined);
  // Keep the settled list during a normal background refresh. After a denied
  // or failed GET, never render its old statuses as current during Retry.
  const verifiedItems = lessons.error || (unconfirmed !== undefined && lessons.data === unconfirmed) ? undefined : lessons.data;
  const visibleLessons = {
    ...lessons, reload: refresh,
    data: verifiedItems,
  };
  return (
    <AppLayout role="student">
      <PageHeader title="Мои уроки" />
      <Tabs<Scope> items={[{ value: 'upcoming', label: 'Предстоящие' }, { value: 'past', label: 'Прошедшие' }]} value={scope} onChange={setScope} />
      {scope === 'past' && (completedOnly || (verifiedItems?.some(item => item.status !== 'completed') && verifiedItems?.some(item => item.status === 'completed'))) &&
        <SelectField label="Показать занятия" value={completedOnly ? 'completed' : 'all'}
          options={[{value:'all', label:'Все прошедшие'}, {value:'completed', label:'Только проведенные'}]}
          onChange={event => {
            const query = new URLSearchParams(params);
            if(event.target.value === 'completed') query.set('result','completed'); else query.delete('result');
            setParams(query, {replace:true, state:location.state});
          }} />}
      <QueryView
        query={visibleLessons}
        loading={<LoadingList rows={3} height={132} />}
        empty={(items) => (completedOnly && !items.some(l => l.status === 'completed')
          ? <EmptyState icon="cal" title="Проведенных занятий пока нет" text="Отмененные записи остаются в общем списке." actions={<Button variant="line" onClick={() => setScope('past')}>Все прошедшие</Button>} />
          : items.length ? null : (
          scope === 'upcoming'
            ? <EmptyState icon="cal" title="Пока нет уроков" text="Выберите репетитора в каталоге и запишитесь на бесплатное знакомство или на урок." actions={<Button to="/teachers" size="lg">Найти репетитора</Button>} />
            : <EmptyState icon="cal" title="Прошедших уроков пока нет" text="Здесь появятся состоявшиеся и отменённые уроки." />
        ))}
      >
        {(items) => <div className="trk-list ll-fit student-lesson-list">{items.filter(l => !completedOnly || l.status === 'completed').map((l) => <LessonCard key={l.id} lesson={l} role="student" archiveDate={scope === 'past'} from={completedOnly ? '/me/lessons?scope=past&result=completed' : scope === 'past' ? '/me/lessons?scope=past' : undefined} />)}</div>}
      </QueryView>
    </AppLayout>
  );
}
