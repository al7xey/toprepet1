import '../shared/workspace-records.css';
import './cancellations.css';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import type { Role } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { Button, Card, EmptyState, PageHeader, QueryView, Status } from '../../ui';

const actorLabels: Record<Role, string> = { student: 'Отменил ученик', tutor: 'Отменил репетитор', admin: 'Отменила поддержка' };

// This is an event journal. The scheduled lesson date is not a cancellation timestamp.
const cancellationTime = (value?: string | null) => {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? ms : -Infinity;
};
/** Отмены уроков: кто отменил, почему и была ли отмена поздней (меньше 4 часов до начала). */
export default function AdminCancellationsPage() {
  const list = useQuery('admin-cancellations', () => api.adminCancellations());
  return (
    <AppLayout role="admin">
      <PageHeader title="Отмены" actions={<Button variant="line" size="s" aria-disabled={list.loading}
        onClick={() => { if (!list.loading) list.reload(); }}>{list.loading ? 'Обновляем…' : 'Обновить'}</Button>} />
      <QueryView query={list} empty={(items) => items.length === 0 ? <EmptyState icon="x" title="Отмен пока нет" /> : null}>
        {(items) => (
          <div className="wr-records">
            {[...items].sort((a, b) => {
              const first = cancellationTime(a.cancelledAt), second = cancellationTime(b.cancelledAt);
              return first === second ? 0 : first > second ? -1 : 1;
            }).map((c) => {
              const actor = c.cancelledBy === undefined ? c.by : c.cancelledBy;
              return (
                <Card key={c.lessonId} as="article">
                  <div className="wr-placement-head">
                      <h2 className="trk-cardtitle wr-record-name wr-cancel-people">
                        <span><span className="muted wr-cancel-role">Ученик</span>{' '}{c.studentName}</span>
                        <span><span className="muted wr-cancel-role">Репетитор</span>{' '}{c.tutorName}</span>
                      </h2>
                      {c.late === true ? <Status tone="wait">Менее чем за 4 часа</Status> : c.late === false ? <Status tone="neutral">За 4 часа или раньше</Status> : null}
                  </div>
                  <div className="wr-cancel-facts">
                      <span className="muted">Урок: {lessonWhenLabel(c.at)}</span>
                      <span className="muted">{c.cancelledAt ? `Отмена: ${lessonWhenLabel(c.cancelledAt)}` : 'Время отмены неизвестно'}</span>
                      <span className="muted">{actor ? actorLabels[actor] ?? 'Кто отменил: неизвестно' : 'Кто отменил: неизвестно'}</span>
                  </div>
                  {c.reason && <p className="wr-review-text">Причина: {c.reason}</p>}
                </Card>
              );
            })}
          </div>
        )}
      </QueryView>
    </AppLayout>
  );
}
