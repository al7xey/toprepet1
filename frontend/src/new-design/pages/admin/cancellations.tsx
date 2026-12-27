import { useState } from 'react';
import '../shared/workspace-records.css';
import './cancellations.css';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import type { Role } from '../../api/types';
import { AppLayout } from '../../layout/layouts';
import { archivedLessonWhenLabel } from '../../lib/format';
import { queueAccessLost } from './queue-access';
import {queueSearch} from './queue-search';
import { Button, Card, EmptyState, PageHeader, QueryView, SearchField, SelectField, Status } from '../../ui';

const actorLabels: Record<Role, string> = { student: 'Отменил ученик', tutor: 'Отменил репетитор', admin: 'Отменила поддержка' };

// This is an event journal. The scheduled lesson date is not a cancellation timestamp.
const cancellationTime = (value?: string | null) => {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? ms : -Infinity;
};
/** Отмены уроков: кто отменил, почему и была ли отмена поздней (меньше 4 часов до начала). */
export default function AdminCancellationsPage() {
  const list = useQuery('admin-cancellations', () => api.adminCancellations());
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('');
  const reset = () => { setScope('');setQuery(''); };
  // Participant names never enter the address or persistent storage.
  const needle = query.trim();
  // The journal contains private names/reasons. A denied refresh must not keep
  // the previous successful snapshot visible like an ordinary network failure.
  if (queueAccessLost(list.status)) return <AppLayout role="admin">
    <PageHeader className="admin-workspace-heading" title="Отмены" />
    <Card><div className="trk-form">
      <h2 className="trk-cardtitle">Доступ к журналу закрыт</h2>
      <p role="alert">У вас больше нет доступа к этим данным.</p>
      <Button to="/">На главную</Button>
    </div></Card>
  </AppLayout>;
  return (
    <AppLayout role="admin">
      <PageHeader className="admin-workspace-heading" title="Отмены" actions={!list.error && <Button variant="line" size="s" aria-disabled={list.loading}
        onClick={() => { if (!list.loading) list.reload(); }}>{list.loading ? 'Обновляем…' : 'Обновить'}</Button>} />
      <QueryView query={list} empty={(items) => items.length === 0 ? <EmptyState icon="x" title="Отмен пока нет" /> : null}>
        {(items) => {
          const shown = items.filter(c => {
            return queueSearch(query,c.studentName,c.tutorName) && (!scope || (scope === 'late' ? c.late === true : scope === 'early' ? c.late === false : c.late == null));
          });
          return <div className="wr-records">
            {(items.length > 1 || query || scope) && <div className="admin-cancel-filters">
              <SearchField label="Поиск по участникам" placeholder="Ученик или репетитор" value={query} onChange={setQuery}/>
              <SelectField label="Время отмены" options={[{value:'',label:'Все отмены'},{value:'late',label:'Поздние'},{value:'early',label:'Заранее'},{value:'unknown',label:'Неизвестно'}]} value={scope} onChange={event=>setScope(event.target.value)} />
            </div>}
            {(needle || scope) && <div className="trk-actions"><output>Найдено: {shown.length} из {items.length}</output>{shown.length>0 && scope && <Button variant="line" size="s" onClick={reset}>Сбросить фильтры</Button>}</div>}
            {shown.length===0 && <EmptyState icon="search" title="Отмены не найдены" text="Измените участника или время отмены." actions={<Button variant="line" onClick={reset}>Сбросить фильтры</Button>}/>}
            {shown.sort((a, b) => {
              const first = cancellationTime(a.cancelledAt), second = cancellationTime(b.cancelledAt);
              return first === second ? 0 : first > second ? -1 : 1;
            }).map((c) => {
              const actor = c.cancelledBy === undefined ? c.by : c.cancelledBy;
              const cancelled = cancellationTime(c.cancelledAt);
              const scheduled = cancellationTime(c.at);
              const lateLabel = Number.isFinite(cancelled) && Number.isFinite(scheduled) && cancelled >= scheduled
                ? cancelled === scheduled ? 'В момент начала' : 'После начала'
                : 'Менее чем за 4 часа';
              return (
                <Card key={c.lessonId} as="article">
                  <div className="wr-placement-head">
                      <h2 className="trk-cardtitle wr-record-name wr-cancel-people">
                        <span><span className="muted wr-cancel-role">Ученик</span>{' '}{c.studentName}</span>
                        <span><span className="muted wr-cancel-role">Репетитор</span>{' '}{c.tutorName}</span>
                      </h2>
                      {c.late === true ? <Status tone="wait">{lateLabel}</Status> : c.late === false ? <Status tone="neutral">За 4 часа или раньше</Status> : <Status tone="neutral">{Number.isFinite(cancelled)?'Срок не определен':'Время не указано'}</Status>}
                  </div>
                  <div className="wr-cancel-facts">
                      <span className="muted">Урок: {archivedLessonWhenLabel(c.at)}</span>
                      <span className="muted">{c.cancelledAt && Number.isFinite(cancelled) ? `Отмена: ${archivedLessonWhenLabel(c.cancelledAt)}` : 'Время отмены неизвестно'}</span>
                      <span className="muted">{actor ? actorLabels[actor] ?? 'Кто отменил: неизвестно' : 'Кто отменил: неизвестно'}</span>
                  </div>
                  {c.reason && <p className="wr-review-text">Причина: {c.reason}</p>}
                </Card>
              );
            })}
          </div>;
        }}
      </QueryView>
    </AppLayout>
  );
}
