import './student-workspace.css';
import {fitsLesson,lessonArchivePath,lessonResult,lessonResults} from '../../lib/student-list-filters';
import {StudentWindow} from './list-window';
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
  const result=scope==='past'?lessonResult(params.get('result')):'all';
  function setScope(next: Scope, reset = false) {
    if (next === scope && !reset) return;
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
  usePolling(() => { if (!lessons.error) refresh(); }, 60_000);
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
      {scope==='past' && (result!=='all'||lessonResults.filter(option=>option.value!=='all'&&verifiedItems?.some(l=>fitsLesson(option.value,l.status))).length>1)&&
        <SelectField label="Показать занятия" value={result}
          options={lessonResults.filter(option=>option.value==='all'||option.value===result||verifiedItems?.some(l=>fitsLesson(option.value,l.status)))}
          onChange={event=>{
            const query=new URLSearchParams(params),next=lessonResult(event.target.value);
            if(next==='all')query.delete('result');else query.set('result',next);
            setParams(query,{replace:true,state:location.state});
          }}/>}
      <QueryView
        query={visibleLessons}
        loading={<LoadingList rows={3} height={132} />}
        empty={(items) => (result!=='all'&&!items.some(l=>fitsLesson(result,l.status))
          ? <EmptyState icon="cal" title={result==='completed'?'Проведенных занятий пока нет':'Нет занятий с этим статусом'} text="Остальные записи остаются в общем списке." actions={<Button variant="line" onClick={() => setScope('past', true)}>Все прошедшие</Button>} />
          : items.length ? null : (
          scope === 'upcoming'
            ? <EmptyState icon="cal" title="Пока нет уроков" text="Выберите репетитора в каталоге и запишитесь на бесплатное знакомство или на урок." actions={<Button to="/teachers" size="lg">Найти репетитора</Button>} />
            : <EmptyState icon="cal" title="Прошедших уроков пока нет" text="Здесь появятся состоявшиеся и отменённые уроки." />
        ))}
      >
        {(items) => <StudentWindow scope={'lessons-'+scope+'-'+result} items={items.filter(l=>fitsLesson(result,l.status))} selector=".trk-lesson">{visible=><div className="trk-list ll-fit student-lesson-list">{visible.map((l) => <LessonCard key={l.id} lesson={l} role="student" archiveDate={scope === 'past'} from={scope==='past'?lessonArchivePath(result):undefined} />)}</div>}</StudentWindow>}
      </QueryView>
    </AppLayout>
  );
}
