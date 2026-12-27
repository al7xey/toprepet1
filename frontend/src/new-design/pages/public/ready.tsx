import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { PublicLayout } from '../../layout/layouts';
import { bookingDayKey, bookingTimeLabel, bookingWhenLabel } from '../../lib/format';
import { guestReadyContactState } from '../../lib/guest-contact-return';
import { usePolling } from '../../lib/usePolling';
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
  // An empty list has no expiry to wait for. Refresh visible tabs so a pupil
  // who stays here can see a newly available teacher without reloading.
  usePolling(() => { refresh(); reload(); }, 60_000);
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
  const alternatives = new URL(catalog, 'https://toprepet.invalid');
  alternatives.searchParams.delete('ready');
  const widerCatalog = alternatives.pathname + alternatives.search;
  const active = { ...list, data: data?.filter(({ until }) => new Date(until).getTime() > now) };
  return (
    <PublicLayout tight>
      <PageHeader title="Готовы помочь сейчас" back={{ to: catalog, label: 'Все репетиторы' }} />
      <div className="ready-content"><QueryView query={active} empty={(items) => (items.length ? null : <EmptyState icon="clock" title="Сейчас нет свободных репетиторов" text="В каталоге можно выбрать преподавателя и договориться о другом времени." actions={<Button to={widerCatalog}>К каталогу</Button>} />)}>
        {(items) => (
          <ul className="ready-list" aria-label="Репетиторы онлайн">
            {items.map(({ tutor, until }) => (
              <li key={tutor.id}>
                <TutorCard tutor={tutor} />
                <div className="ready-row">
                  <span className="ready-availability"><Icon name="clock" />До <time dateTime={until}>{bookingDayKey(until) === bookingDayKey(new Date(now)) ? bookingTimeLabel(until) : bookingWhenLabel(until)} МСК</time></span>
                  {(!user || user.role === 'student') && <Button to={`/me/chats/new?tutor=${encodeURIComponent(tutor.id)}`} state={!user ? guestReadyContactState(tutor.id, catalog) : undefined}>Написать в чат</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </QueryView></div>
    </PublicLayout>
  );
}
