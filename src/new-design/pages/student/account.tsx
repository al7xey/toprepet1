import { Link, useLocation } from 'react-router-dom';
import { useSession } from '../../api/session';
import { AppLayout } from '../../layout/layouts';
import { Avatar, IconButton, NavigationRow, PageHeader } from '../../ui';

const STUDENT_SECTIONS = [
  { label: 'Мои заявки', to: '/me/requests', icon: 'list' },
  { label: 'Мои репетиторы', to: '/me/tutors', icon: 'book' },
  { label: 'Уведомления', to: '/me/notifications', icon: 'bell' },
  { label: 'Платежи', to: '/me/payments', icon: 'card' },
];
const TUTOR_SECTIONS = [
  { label: 'Моя анкета', to: '/tutor/profile', icon: 'user' },
  { label: 'Расписание', to: '/tutor/schedule', icon: 'cal' },
  { label: 'Ученики', to: '/tutor/students', icon: 'person-plus' },
  { label: 'Уведомления', to: '/tutor/notifications', icon: 'bell' },
  { label: 'Доход и выплаты', to: '/tutor/finance', icon: 'wallet' },
  { label: 'Документы', to: '/tutor/documents', icon: 'doc' },
  { label: 'Отзывы', to: '/tutor/reviews', icon: 'star' },
];

export function AccountView({ role }: { role: 'student' | 'tutor' }) {
  const { user } = useSession();
  const { pathname } = useLocation();
  const settings = role === 'tutor' ? '/tutor/account/settings' : '/me/account/settings';
  const edit = settings + '?section=data';
  const sections = role === 'tutor' ? TUTOR_SECTIONS : STUDENT_SECTIONS;
  return (
    <AppLayout role={role}>
      <PageHeader title="Профиль" actions={<IconButton icon="settings" label="Настройки" to={settings} />} />
      <div className="trk-profile-layout">
        <section className="trk-profile-identity" aria-label="Личные данные">
          <Link className="trk-profile-edit-identity" to={edit} state={{ from: pathname }} aria-label={`Редактировать профиль ${user?.name ?? ''}`.trim()}>
            <Avatar name={user?.name ?? '•'} photo={user?.photo} size={64} />
            <div className="trk-profile-contact">
              <h2>{user?.name}</h2>
              <span className="muted">{user?.email}</span>
            </div>
          </Link>
          <IconButton icon="pen" label="Изменить фото и личные данные" to={edit} state={{ from: pathname }} />
        </section>
        <nav className="trk-profile-sections" aria-label="Разделы кабинета">
          {sections.map((section) => (
            <NavigationRow key={section.to} icon={section.icon} to={section.to}>
              {section.label}
            </NavigationRow>
          ))}
        </nav>
      </div>
    </AppLayout>
  );
}

export default function AccountPage() {
  return <AccountView role="student" />;
}
