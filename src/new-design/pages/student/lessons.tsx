import { useRef, useState } from 'react';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { Button, EmptyState, Icon, IconButton, LessonCard, LoadingList, PageHeader, QueryView, Tabs, TextField, dateKey } from '../../ui';

type Scope = 'upcoming' | 'past';

/** Мои уроки: предстоящие и прошедшие. */
export default function LessonsPage() {
  const [scope, setScope] = useState<Scope>('upcoming');
  const lessons = useQuery(`lessons-${scope}`, () => api.listLessons(scope));
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const start = useRef<{ x: number; y: number } | null>(null);
  const inRange = (value: string) => {
    const day = dateKey(new Date(value));
    return (!from || day >= from) && (!until || day <= until);
  };
  return (
    <AppLayout role="student">
      <PageHeader title="Мои уроки" actions={<IconButton icon="repeat" className={lessons.loading ? 'trk-refresh spinning' : 'trk-refresh'} label="Обновить уроки" onClick={lessons.reload} disabled={lessons.loading} />} />
      <div className="trk-lessons-tools">
      <Tabs<Scope> items={[{ value: 'upcoming', label: 'Предстоящие' }, { value: 'past', label: 'Прошедшие' }]} value={scope} onChange={setScope} />
      <details className="trk-date-range">
        <summary className="btn btn-fill btn-s trk-period-trigger">
          <Icon name="cal" />
          <span>Период</span>
          {(from || until) && <span className="trk-period-mark" aria-label="Выбран период" />}
          <Icon name="down" />
        </summary>
        <div className="trk-date-range-fields">
          <TextField type="date" label="С даты" value={from} max={until || undefined} onChange={(e) => setFrom(e.target.value)} />
          <TextField type="date" label="По дату" value={until} min={from || undefined} onChange={(e) => setUntil(e.target.value)} />
          {(from || until) && <Button variant="line" onClick={() => { setFrom(''); setUntil(''); }}>Сбросить</Button>}
        </div>
      </details>
      </div>
      <div className="trk-refresh-list"
        onTouchStart={(e) => {
          const touch = e.touches[0];
          start.current = e.touches.length === 1 && window.scrollY < 2 ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchCancel={() => { start.current = null; }}
        onTouchEnd={(e) => {
          const origin = start.current;
          start.current = null;
          const touch = e.changedTouches[0];
          if (origin && touch && window.scrollY < 2 && touch.clientY - origin.y > 70 && Math.abs(touch.clientX - origin.x) < 40 && !lessons.loading) lessons.reload();
        }}>
      <QueryView
        query={lessons}
        loading={<LoadingList rows={3} height={132} />}
        empty={(items) => (items.length ? null : (
          scope === 'upcoming'
            ? <EmptyState icon="cal" title="Пока нет уроков" text="Выберите репетитора в каталоге и запишитесь на бесплатное знакомство или на урок." actions={<Button to="/teachers" size="lg">Найти репетитора</Button>} />
            : <EmptyState icon="cal" title="Прошедших уроков пока нет" text="Здесь появятся состоявшиеся и отменённые уроки." />
        ))}
      >
        {(items) => {
          const visible = items.filter((l) => inRange(l.start));
          return visible.length ? <div className="trk-list">{visible.map((l) => <LessonCard key={l.id} lesson={l} role="student" />)}</div>
            : <EmptyState icon="cal" title="За этот период уроков нет" />;
        }}
      </QueryView>
      </div>
    </AppLayout>
  );
}
