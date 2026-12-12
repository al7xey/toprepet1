import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { Card, EmptyState, PageHeader, QueryView, Status } from '../../ui';

/** Отмены уроков: кто отменил, почему и была ли отмена поздней (меньше 4 часов до начала). */
export default function AdminCancellationsPage() {
  const list = useQuery('admin-cancellations', () => api.adminCancellations());
  return (
    <AppLayout role="admin">
      <PageHeader title="Отмены" />
      <QueryView query={list} empty={(items) => items.length === 0 ? <EmptyState icon="x" title="Отмен пока нет" /> : null}>
        {(items) => (
          <div className="trk-list">
            {items.map((c) => (
              <Card key={c.lessonId}>
                <div className="trk-exrow">
                  <div><b>{c.studentName} → {c.tutorName}</b><br /><span className="muted">Урок {lessonWhenLabel(c.at)} · отменил{c.by === 'tutor' ? ' репетитор' : c.by === 'admin' ? 'а поддержка' : ' ученик'}</span></div>
                  {c.late === true ? <Status tone="wait">Менее чем за 4 часа</Status> : c.late === false ? <Status tone="neutral">За 4 часа или раньше</Status> : null}
                </div>
                {c.reason && <p className="cap">Причина: {c.reason}</p>}
              </Card>
            ))}
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}
