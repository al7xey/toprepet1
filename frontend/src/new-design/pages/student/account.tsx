import { Fragment, useState, useSyncExternalStore } from 'react';
import { previewPrice } from '../../lib/product-terms';
import { TutorAccessRow } from '../tutor/account-access';
import { PersonalPlan } from './personal-plan';
import { QuizResults } from './quiz-results';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { homeFor, useSession } from '../../api/session';
import { AppLayout } from '../../layout/layouts';
import { Avatar, Button, FormError, Icon, IconButton, NavigationRow, PageHeader } from '../../ui';

import './account-glass.css';

type AccountSection = {label:string; to:string; icon:string; description?: string};
const STUDENT_SECTIONS: AccountSection[] = [
  { label: 'Мои занятия', to: '/me/lessons', icon: 'cal' },
  { label: 'Мои репетиторы', to: '/me/tutors', icon: 'school' },
  { label: 'Доступ и чеки', to: '/account/subscription', icon: 'wallet', description: `Plus · ${previewPrice.plus} ₽ за 30 дней` },
  { label: 'Мои заявки', to: '/me/requests', icon: 'list' },
  { label: 'Моя подготовка', to: '/me/practice', icon: 'book' },
  { label: 'Тестирование', to: '/learn', icon: 'book' },
  { label: 'История обучения', to: '/me/history', icon: 'chart' },
  { label: 'Уведомления', to: '/me/notifications', icon: 'bell' },
];
const TUTOR_SECTIONS: AccountSection[] = [
  { label: 'Моя анкета', to: '/tutor/profile', icon: 'user' },
  { label: 'Расписание', to: '/tutor/schedule', icon: 'cal' },
  { label: 'Ученики', to: '/tutor/students', icon: 'person-plus' },
  { label: 'Доступ и чеки', to: '/account/subscription', icon: 'wallet' },
  { label: 'Уведомления', to: '/tutor/notifications', icon: 'bell' },
  { label: 'Материалы', to: '/tutor/materials', icon: 'doc' },
  { label: 'Размещение', to: '/tutor/finance', icon: 'wallet' },
  { label: 'Документы', to: '/tutor/documents', icon: 'doc' },
  { label: 'Отзывы', to: '/tutor/reviews', icon: 'star' },
  { label: 'Тестирование', to: '/learn', icon: 'book' },
];

/** Короткая статистика профиля на компьютере: разделы кабинета там уже есть в левом меню. */
function ProfileStats({ role }: { role: 'student' | 'tutor' }) {
  const upcoming = useQuery('lessons-upcoming', () => api.listLessons('upcoming'));
  const past = useQuery('lessons-past', () => api.listLessons('past'));
  const people = useQuery<unknown[]>(role === 'tutor' ? 'my-students' : 'my-tutors', () => (role === 'tutor' ? api.listMyStudents() : api.listMyTutors()));
  const failed = [upcoming, past, people].filter((query) => query.error);
  const count = (list: unknown[] | undefined) => (list ? list.length : null);
  const items: [string, number | null, string][] = [
    ['cal', count(upcoming.data), 'Предстоящие занятия'],
    // в прошедших есть и отменённые уроки: считаем только проведённые
    ['circle-check', past.data ? past.data.filter((l) => l.status === 'completed').length : null, 'Проведено занятий'],
    [role === 'tutor' ? 'person-plus' : 'school', count(people.data), role === 'tutor' ? 'Ученики' : 'Репетиторы'],
  ];
  return (
    <section className="trh-dk-only trk-profile-stats" aria-label="Статистика">
      {items.map(([icon, value, label], index) => {
        const to = value === null ? undefined : role === 'student'
          ? ['/me/lessons', '/me/lessons?scope=past&result=completed', '/me/tutors'][index]
          : ![upcoming,past,people][index]?.error ? ['/tutor/lessons', '/tutor/lessons?scope=past&result=completed', '/tutor/students'][index] : undefined;
        const contents = <>
          <span className="trk-profile-stat-ic" aria-hidden="true"><Icon name={icon} /></span>
          <b className="tn">{value === null ? '—' : value.toLocaleString('ru-RU')}</b>
          <span className="muted">{label}</span>
        </>;
        return to ? <Link className="trk-profile-stat student-stat-link" key={label} to={to} state={{ from:role==='tutor'?'/tutor/account':'/me/account' }}
          aria-label={label + ': ' + value + '. Открыть список'}>{contents}</Link> :
          <div className="trk-profile-stat" key={label}>{contents}</div>;
      })}
      {failed.length > 0 && <div className="trk-stats-retry" aria-live="polite">
        Не вся статистика загрузилась.
        <Button size="s" variant="line" onClick={() => failed.forEach((query) => query.reload())}>Повторить</Button>
      </div>}
    </section>
  );
}

const desktopStatsMedia = '(min-width: 761px)';
function subscribeToStatsLayout(notify: () => void) {
  const media = window.matchMedia(desktopStatsMedia);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}

function VisibleProfileStats({ role }: { role: 'student' | 'tutor' }) {
  // Do not request private lesson and roster data for a panel hidden on phones.
  const visible = useSyncExternalStore(subscribeToStatsLayout,
    () => window.matchMedia(desktopStatsMedia).matches, () => false);
  return visible ? <ProfileStats role={role} /> : null;
}

export function AccountView({ role }: { role: 'student' | 'tutor' }) {
  const { user, setUser, retry: retrySession } = useSession();
  const navigate = useNavigate();
  const [access,setAccess] = useState<{owner:string;text:string} | null>(null);
  const switchRole = useMutation(async () => {
    if (!api.switchRole || !user) return;
    const target = role === 'tutor' ? 'student' : 'tutor';
    try {
      const changed = await api.switchRole(target);
      if (changed.id !== user.id || changed.role !== target) throw new ApiError('Не удалось подтвердить смену режима.');
      setUser(changed);
      void navigate(homeFor(changed.role), { replace: true });
    } catch (reason) {
      // A lost response can leave the actual session in the other workspace.
      // Do not guess its role or send another decision: read the current session.
      let current;
      try { current = await api.me(); }
      catch {
        // The global session guard blocks all workspace routes during verification
        // and offers a read-only retry if the connection is still unavailable.
        retrySession();
        return;
      }
      if (!current) { setUser(null); return; }
      if (current.id !== user.id) { retrySession(); return; }
      setUser(current);
      if (current.role === role) throw reason;
      void navigate(homeFor(current.role), { replace: true });
    }
  });
  const { pathname } = useLocation();
  const settings = role === 'tutor' ? '/tutor/account/settings' : '/me/account/settings';
  const edit = settings + '?section=data';
  const sections = role === 'tutor' ? TUTOR_SECTIONS : STUDENT_SECTIONS;
  return (
    <AppLayout role={role}>
      <PageHeader title="Профиль" actions={<IconButton icon="settings" label="Настройки" to={settings} />} />
      <div className={`trk-profile-layout trk-profile-layout--${role}`}>
        <section className="trk-profile-identity" aria-label="Личные данные">
          <Link className="trk-profile-edit-identity" to={edit} state={{ from: pathname }}>
            <span className="trk-sr">Редактировать профиль </span>
            <Avatar name={user?.name ?? '•'} photo={user?.photo} size={64} />
            <div className="trk-profile-contact">
              <h2>{user?.name}</h2>
              <span className="trk-profile-role">{role === 'tutor' ? 'Репетитор' : 'Ученик'}</span>
              <span className="muted">{user?.email}</span>
            </div>
            <span className="trk-profile-pencil" aria-hidden="true"><Icon name="pen" /></span>
          </Link>
        </section>
        {user?.canSwitchRole && api.switchRole && <div className="personal-plan trk-form">
          <Button variant="line" loading={switchRole.pending} onClick={() => void switchRole.run()}>
            {role === 'tutor' ? 'Перейти в режим ученика' : 'Перейти в режим преподавателя'}
          </Button>
          {switchRole.error && <FormError error={switchRole.error} />}
        </div>}
        <VisibleProfileStats role={role} />
        <nav className="pearl-shortcuts" aria-label="Быстрые действия">
          {role === 'student' ? <>
            <Link to="/me/requests/new">Создать заявку</Link>
          </> : <>
            <Link to="/tutor/requests">Найти учеников</Link>
            <Link to="/tutor/schedule?view=week">Настроить расписание</Link>
          </>}
        </nav>
        <nav className="trk-profile-sections" aria-label="Разделы кабинета">
          {sections.map((section) => section.to === '/account/subscription'
            ? role === 'tutor' ? <TutorAccessRow key={section.to} owner={user?.id} />
              : <div key={section.to} className="student-access-row plan-surface plan-surface--plus">
                  <NavigationRow icon="wallet" to="/account/subscription?product=plus"
                    description={access && access.owner===user?.id ? access.text : api.practice ? 'Проверяем доступ Plus…' : `Plus · ${previewPrice.plus} ₽ за 30 дней · План и практика`}>
                    Доступ и чеки
                  </NavigationRow>
                </div>
            : (
            <NavigationRow key={section.to} icon={section.icon} to={section.to} description={section.description}>
              {section.label}
            </NavigationRow>
          ))}
        </nav>
        {role === 'student' && user && <Fragment key={user.id}>
          {api.practice && <PersonalPlan student={user.id} timezone={user.timezone} onAccess={setAccess} />}
          <QuizResults studentId={user.id} timezone={user.timezone} />
        </Fragment>}
      </div>
    </AppLayout>
  );
}

export default function AccountPage() {
  return <AccountView role="student" />;
}
