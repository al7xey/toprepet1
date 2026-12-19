import { useState } from 'react';
import { subjects } from '../../../entities/lesson';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { Button, Dropdown, EmptyState, LoadingList, PageHeader, QueryView } from '../../ui';
import { RequestCard } from './parts';

const SUBJECTS = subjects.filter((s) => s !== 'Другой предмет');

/** Лента открытых заявок для вошедших учеников и репетиторов. */
export default function RequestsFeedPage() {
  const { user } = useSession();
  const [subject, setSubject] = useState<string | null>(null);
  const feed = useQuery(`open-requests-${subject ?? 'all'}`, () => api.listOpenRequests(subject));
  return (
    <PublicLayout tight>
      <PageHeader title="Заявки учеников" />
      <div><Dropdown label="Предмет" icon="book" value={subject} allLabel="Все предметы" options={SUBJECTS.map((s) => ({ value: s, label: s }))} onChange={setSubject} /></div>
      <QueryView
        query={feed}
        loading={<LoadingList rows={3} height={200} />}
        empty={(list) => {
          if (list.length) return null;
          return subject
            ? <EmptyState icon="list" title="Заявок по этому предмету нет" text="Выберите другой предмет или посмотрите все заявки." actions={<Button variant="line" onClick={() => setSubject(null)}>Сбросить фильтр</Button>} />
            : <EmptyState icon="list" title="Открытых заявок пока нет" text="Загляните позже." />;
        }}
      >
        {(list) => <div className="trk-list">{list.map((r) => <RequestCard key={r.id} request={r} forTutor showStatus={false} actions={user?.role === 'tutor' ? <Button size="s" to={`/tutor/requests/${encodeURIComponent(r.id)}`}>Откликнуться</Button> : undefined} />)}</div>}
      </QueryView>
    </PublicLayout>
  );
}
