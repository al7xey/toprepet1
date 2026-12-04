import { useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { timeLabel as clockLabel } from '../../lib/format';
import { Button, EmptyState, PageHeader, QueryView, TutorCard } from '../../ui';

/** Репетиторы, которые отметили «Готов помочь сейчас». Список обновляется сам, когда срок отметки заканчивается. */
export default function ReadyTutorsPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const list = useQuery('ready-tutors', () => api.listReadyTutors());
  const write = (tutorId: string) => navigate(user ? `/me/chats/new?tutor=${tutorId}` : '/login');
  return (
    <PublicLayout tight>
      <PageHeader title="Готовы помочь сейчас" back={{ to: '/teachers', label: 'Все репетиторы' }} />
      <QueryView query={list} empty={(items) => (items.length ? null : <EmptyState icon="clock" title="Сейчас никто не отметился" text="Репетиторы включают отметку на 30 минут, час или два. Загляните позже или выберите анкету из каталога." actions={<Button to="/teachers">К каталогу</Button>} />)}>
        {(items) => (
          <ul className="ready-list">
            {items.map(({ tutor, until }) => (
              <li key={tutor.id}>
                <TutorCard tutor={tutor} />
                <div className="ready-row">
                  <span className="muted">Готов помочь до {clockLabel(until)}</span>
                  {(!user || user.role === 'student') && <Button onClick={() => write(tutor.id)}>Написать в чат</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </PublicLayout>
  );
}
