import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import type { Role } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { Button, Card, EmptyState, PageHeader, QueryView, Status } from '../../ui';

const actorLabels: Record<Role, string> = { student: 'Отменил ученик', tutor: 'Отменил репетитор', admin: 'Отменила поддержка' };

/** Отмены уроков: кто отменил, почему и была ли отмена поздней (меньше 4 часов до начала). */
export default function AdminCancellationsPage() {
  const list = useQuery('admin-cancellations', () => api.adminCancellations());
  return (
    <AppLayout role="admin">
      <PageHeader title="Отмены" actions={<Button variant="line" size="s" aria-disabled={list.loading}
        onClick={() => { if (!list.loading) list.reload(); }}>{list.loading ? 'Обновляем…' : 'Обновить'}</Button>} />
      <QueryView query={list} empty={(items) => items.length === 0 ? <EmptyState icon="x" title="Отмен пока нет" /> : null}>
        {(items) => (
          <div className="trk-list">
            {items.map((c) => {
              const actor = c.cancelledBy === undefined ? c.by : c.cancelledBy;
              return (
                <Card key={c.lessonId}>
                  <div className="trk-exrow">
                    <div className="g4">
                      <b>{c.studentName} → {c.tutorName}</b>
                      <span className="muted">Урок: {lessonWhenLabel(c.at)}</span>
                      <span className="muted">{c.cancelledAt ? `Отмена: ${lessonWhenLabel(c.cancelledAt)}` : 'Время отмены неизвестно'}</span>
                      <span className="muted">{actor ? actorLabels[actor] ?? 'Кто отменил: неизвестно' : 'Кто отменил: неизвестно'}</span>
                    </div>
                    {c.late === true ? <Status tone="wait">Менее чем за 4 часа</Status> : c.late === false ? <Status tone="neutral">За 4 часа или раньше</Status> : null}
                  </div>
                  {c.reason && <p className="cap">Причина: {c.reason}</p>}
                </Card>
              );
            })}
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}
