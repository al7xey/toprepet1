import { useId } from 'react';
import { useSearchParams } from 'react-router-dom';
import { subjects } from '../../../entities/lesson';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { count } from '../../lib/format';
import { Button, EmptyState, LoadingList, PageHeader, QueryView, SelectField, Status } from '../../ui';
import { RequestCard } from './parts';
import './feed.css';

const SUBJECTS = subjects.filter((s) => s !== 'Другой предмет');

/** Лента открытых заявок для вошедших учеников и репетиторов. */
export default function RequestsFeedPage() {
  const { user } = useSession();
  const subjectId = useId();
  const [params, setParams] = useSearchParams();
  const subject = SUBJECTS.find((option) => option === params.get('subject')) ?? null;
  function setSubject(next: string | null) {
    const search = new URLSearchParams(params);
    if (next) search.set('subject', next);
    else search.delete('subject');
    setParams(search, { replace: true });
  }
  const feed = useQuery(`open-requests-${subject ?? 'all'}`, () => api.listOpenRequests(subject));
  return (
    <PublicLayout tight>
      <PageHeader title="Заявки учеников" />
      <div className="p-request-feed">
        <div className="p-request-feed-toolbar">
          <SelectField id={subjectId} label="Предмет" options={[{ value: '', label: 'Все предметы' }, ...SUBJECTS]} value={subject ?? ''} onChange={event => setSubject(event.target.value || null)} />
          <output className="p-request-feed-count muted sm" htmlFor={subjectId}>
            {!feed.loading && !feed.error && feed.data ? `В списке: ${count(feed.data.length, 'заявка', 'заявки', 'заявок')}` : ''}
          </output>
        </div>
        <QueryView
          query={feed}
          loading={<LoadingList rows={3} height={200} />}
          empty={(list) => {
            if (list.length) return null;
            return subject
              ? <EmptyState icon="list" title="Заявок по этому предмету нет" text="Выберите другой предмет или посмотрите все заявки." actions={<Button variant="line" onClick={() => { setSubject(null); document.getElementById(subjectId)?.focus(); }}>Сбросить фильтр</Button>} />
              : <EmptyState icon="list" title="Открытых заявок пока нет" text="Загляните позже." />;
          }}
        >
          {(list) => <div className="trk-list">{list.map((r) => <RequestCard key={r.id} request={r} forTutor showStatus={false} actions={user?.role === 'tutor' ? (r.respondedByMe ? <Status tone="ok" icon="check">Вы откликнулись</Status> : <Button size="s" to={`/tutor/requests/${encodeURIComponent(r.id)}`}>Откликнуться</Button>) : undefined} />)}</div>}
        </QueryView>
      </div>
    </PublicLayout>
  );
}
