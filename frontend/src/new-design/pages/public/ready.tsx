import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { timeLabel as clockLabel } from '../../lib/format';
import { Button, EmptyState, Icon, PageHeader, QueryView, TutorCard } from '../../ui';
import './ready.css';

/** Репетиторы, которые отметили «Готов помочь сейчас». Список обновляется сам, когда срок отметки заканчивается. */
export default function ReadyTutorsPage() {
  const { user } = useSession();
  // Keep the search on this history entry only: a direct /ready visit starts clean.
  const back = (useLocation().state as { catalogBack?: string } | null)?.catalogBack;
  const catalog = typeof back === 'string' && /^\/teachers\/?(?:\?|$)/u.test(back) ? back : '/teachers';
  const list = useQuery('ready-tutors', () => api.listReadyTutors());
  const [now, setNow] = useState(Date.now);
  const { data, reload } = list;
  const refresh = () => setNow(Date.now());
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      refresh();
      reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);
  useEffect(() => {
    const expires = data?.map(({ until }) => new Date(until).getTime()).filter((value) => value > now);
    if (!expires?.length) return;
    const next = Math.min(...expires);
    const timer = setTimeout(() => {
      refresh();
      reload();
    }, Math.max(0, next - Date.now()));
    return () => clearTimeout(timer);
  }, [data, now, reload]);
  const active = { ...list, data: data?.filter(({ until }) => new Date(until).getTime() > now) };
  return (
    <PublicLayout tight>
      <PageHeader title="Готовы помочь сейчас" back={{ to: catalog, label: 'Все репетиторы' }} />
      <QueryView query={active} empty={(items) => (items.length ? null : <EmptyState icon="clock" title="Сейчас никто не отметился" text="Репетиторы включают отметку на 30 минут, час или два. Загляните позже или выберите анкету из каталога." actions={<Button to={catalog}>К каталогу</Button>} />)}>
        {(items) => (
          <ul className="ready-list" aria-label="Репетиторы онлайн">
            {items.map(({ tutor, until }) => (
              <li key={tutor.id}>
                <TutorCard tutor={tutor} />
                <div className="ready-row">
                  <span className="ready-availability"><Icon name="clock" />До <time dateTime={until}>{clockLabel(until)}</time></span>
                  {(!user || user.role === 'student') && <Button to={`/me/chats/new?tutor=${encodeURIComponent(tutor.id)}`}>Написать в чат</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </PublicLayout>
  );
}
